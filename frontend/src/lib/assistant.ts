import { useQuery } from '@tanstack/react-query';
import { translate } from '../i18n/i18n';
import { api, API, ApiError, apiHeaders, errorMessage } from './api';
import type { Cart, Order, ProductSummary } from './models';
import { PRIVATE, queryClient, storeFreshCart, storeFreshWishlist } from './queries';
import { sessionStore } from './session';
import { createStore, storage } from './store';

/*
 * The AI shopping assistant on the client: a reader for the server-sent event stream of
 * POST /api/ai/chat, and a small store with the chat, so it survives moving between pages.
 */

// ---------- What the server sends; mirrors backend/src/ai/runtime/events.ts ----------

/** A button to a page of the shop (the server names the page, never an address). */
export type ChatLink =
  | { kind: 'signIn' }
  | { kind: 'cart' }
  | { kind: 'wishlist' }
  | { kind: 'orders' }
  | { kind: 'order'; orderId: number };

export type ActionStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED' | 'FAILED' | 'EXPIRED';

/** A change the assistant proposed; nothing happens until the customer confirms it. */
export interface ActionCard {
  id: string;
  type: 'CART_ADD' | 'CART_SET_QUANTITY' | 'CART_REMOVE' | 'MOVE_TO_WISHLIST' | 'CANCEL_ORDER';
  status: ActionStatus;
  expiresAt: string; // after this time the card can no longer be confirmed
  product?: { id: number; name: string; imageUrl: string; price: number };
  quantity?: number;
  order?: { id: number; orderNumber: string; total: number; itemCount: number; paid: boolean };
}

/** One piece of the answer as it streams in. The stream ends with 'done', or with 'error'. */
export type ChatEvent =
  | { type: 'conversation'; id: string } // the id of the saved chat, sent first
  | { type: 'status'; text: string }
  | { type: 'text'; delta: string }
  | { type: 'products'; products: ProductSummary[] }
  | { type: 'action'; action: ActionCard }
  | { type: 'link'; link: ChatLink }
  | { type: 'done' }
  | { type: 'error'; message: string };

/** A card in the chat, with what the customer's click is doing to it. */
export interface ActionState extends ActionCard {
  busy?: boolean;
  /** Why confirming did not work. */
  problem?: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  products: ProductSummary[];
  actions: ActionState[];
  links: ChatLink[];
  /** Set while tools run, before any text has arrived. */
  status?: string;
  error?: boolean;
}

export interface AssistantState {
  open: boolean;
  conversationId: string | null;
  messages: ChatMessage[];
  busy: boolean;
  /** The saved chat was loaded (or there was none). */
  loaded: boolean;
}

/** The longest message the customer may send; longer text is cut off. */
export const MAX_MESSAGE_LENGTH = 1000;
/** localStorage key that remembers which chat to reopen after a page reload. */
const CONVERSATION_KEY = 'ramyasshop_ai_conversation';

/** Splits a byte stream of server-sent events into parsed events. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      // stream: true keeps a character that is split across two chunks intact.
      // Windows-style line endings are turned into \n so one rule can split the events.
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let end: number;
      // An empty line ("\n\n") ends one event; cut every complete event out of the buffer.
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        // Lines starting with ":" are keep-alive comments.
        // Only "data:" lines carry the JSON payload; several of them are joined with newlines.
        const data = frame
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (data) yield JSON.parse(data) as ChatEvent;
      }
    }
  } finally {
    reader.releaseLock(); // let the stream be used or cancelled again
  }
}

/** What the client sends with each message. `context` tells the assistant which product the visitor is looking at. */
export interface ChatRequest {
  conversationId?: string;
  message: string;
  context?: { productId?: number };
}

/** Sends a message and yields the answer as it streams in. */
export async function* streamChat(body: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
  let res: Response;
  try {
    res = await fetch(`${API}/ai/chat`, {
      method: 'POST',
      headers: { ...apiHeaders('text/event-stream'), 'Content-Type': 'application/json' }, // ask for a stream, not JSON
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0, translate('Unable to reach the server. Please check your connection.'));
  }
  // A failed request (for example too many messages in a short time) comes back as normal JSON, not as a stream.
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, data?.message || translate('Something went wrong. Please try again.'));
  }
  yield* readEvents(res.body);
}

/** Whether the shop runs the assistant (it is off without an API key on the server). */
export function useAssistantStatus() {
  return useQuery({
    queryKey: ['ai-status'],
    queryFn: ({ signal }) => api.get<{ enabled: boolean }>('/ai/status', signal),
    staleTime: 10 * 60_000, // the answer rarely changes, so it is kept for 10 minutes
    retry: false, // if the check fails, just hide the assistant; do not retry
  });
}

// ---------- Chat state ----------

/** The chat state for the whole app. It lives here, not in the widget, so the chat survives page changes. */
export const assistantStore = createStore<AssistantState>({
  open: false,
  conversationId: storage.get(CONVERSATION_KEY), // reopen the saved chat after a reload
  messages: [],
  busy: false,
  loaded: false,
});

let nextId = 1; // a local id for each chat bubble (used as React keys)
let running: AbortController | null = null; // cancels the answer that is currently streaming

function setConversation(id: string | null): void {
  if (id) storage.set(CONVERSATION_KEY, id);
  else storage.remove(CONVERSATION_KEY);
  assistantStore.set((s) => ({ ...s, conversationId: id }));
}

function updateMessage(id: number, change: (m: ChatMessage) => ChatMessage): void {
  assistantStore.set((s) => ({ ...s, messages: s.messages.map((m) => (m.id === id ? change(m) : m)) }));
}

/** Shows the saved chat again after a reload. A chat that is gone (or someone else's) is forgotten. */
async function loadSavedChat(): Promise<void> {
  const { conversationId, loaded } = assistantStore.get();
  if (loaded) return;
  assistantStore.set((s) => ({ ...s, loaded: true }));
  if (!conversationId) return;
  try {
    const saved = await api.get<{
      messages: {
        role: ChatMessage['role'];
        content: string;
        products: ProductSummary[];
        actions: ActionCard[];
        links: ChatLink[];
      }[];
    }>(`/ai/conversations/${conversationId}`);
    assistantStore.set((s) => ({
      ...s,
      // Messages typed while loading stay after the saved ones.
      messages: [
        ...saved.messages.map((m) => ({
          id: nextId++,
          role: m.role,
          text: m.content,
          products: m.products,
          actions: m.actions,
          links: m.links,
        })),
        ...s.messages,
      ],
    }));
  } catch {
    setConversation(null); // the saved chat cannot be opened: start fresh next time
  }
}

export function openAssistant(): void {
  assistantStore.set((s) => ({ ...s, open: true }));
  void loadSavedChat();
}

/** Hides the chat window. The conversation itself is kept. */
export function closeAssistant(): void {
  assistantStore.set((s) => ({ ...s, open: false }));
}

export function stopAnswer(): void {
  running?.abort();
}

export function newChat(): void {
  stopAnswer();
  setConversation(null);
  assistantStore.set((s) => ({ ...s, messages: [], busy: false }));
}

/*
 * A chat started while signed in belongs to that account: forget it when the customer signs out or
 * another account signs in. A chat started signed out carries over when the customer signs in.
 */
let sessionUserId = sessionStore.get().user?.id ?? null;
sessionStore.subscribe(() => {
  const userId = sessionStore.get().user?.id ?? null;
  if (userId === sessionUserId) return; // the same account (or still signed out): keep the chat
  const hadUser = sessionUserId !== null;
  sessionUserId = userId;
  if (hadUser) newChat(); // a signed-in chat is dropped on sign-out or on switching accounts
});

/**
 * Sends the customer's message and streams the answer into the chat. Adds a user bubble and an empty assistant
 * bubble straight away, then fills the assistant bubble as each event arrives.
 */
export async function sendMessage(text: string, context: ChatRequest['context'] = {}): Promise<void> {
  const message = text.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!message || assistantStore.get().busy) return;

  const answerId = nextId + 1; // the id of the assistant bubble, which is created right after the user bubble
  assistantStore.set((s) => ({
    ...s,
    busy: true,
    messages: [
      ...s.messages,
      { id: nextId++, role: 'user', text: message, products: [], actions: [], links: [] },
      {
        id: nextId++,
        role: 'assistant',
        text: '',
        products: [],
        actions: [],
        links: [],
        status: translate('Thinking…'), // shown until the first text arrives
      },
    ],
  }));

  const controller = new AbortController();
  running = controller;
  try {
    const conversationId = assistantStore.get().conversationId ?? undefined;
    for await (const event of streamChat({ conversationId, message, context }, controller.signal)) {
      switch (event.type) {
        case 'conversation':
          setConversation(event.id);
          break;
        case 'status':
          updateMessage(answerId, (m) => ({ ...m, status: event.text }));
          break;
        case 'text':
          // The first piece of text replaces the "Thinking…" status.
          updateMessage(answerId, (m) => ({ ...m, text: m.text + event.delta, status: undefined }));
          break;
        case 'products':
          // Add product cards, skipping any that are already shown.
          updateMessage(answerId, (m) => ({
            ...m,
            products: [...m.products, ...event.products.filter((p) => !m.products.some((q) => q.id === p.id))],
          }));
          break;
        case 'action':
          updateMessage(answerId, (m) => ({ ...m, actions: [...m.actions, event.action] }));
          break;
        case 'link':
          updateMessage(answerId, (m) => ({ ...m, links: [...m.links, event.link] }));
          break;
        case 'error':
          updateMessage(answerId, (m) => ({ ...m, text: event.message, error: true, status: undefined }));
          break;
        case 'done':
          break;
      }
    }
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === 'AbortError';
    updateMessage(answerId, (m) =>
      aborted
        ? { ...m, status: undefined, text: m.text || translate('Stopped.') }
        : {
            ...m,
            status: undefined,
            error: true,
            text: e instanceof ApiError ? e.message : translate('Something went wrong. Please try again.'),
          },
    );
  } finally {
    if (running === controller) running = null;
    updateMessage(answerId, (m) => ({ ...m, status: undefined }));
    assistantStore.set((s) => ({ ...s, busy: false }));
  }
}

// ---------- Confirming what the assistant proposed ----------

function updateAction(actionId: string, change: (a: ActionState) => ActionState): void {
  assistantStore.set((s) => ({
    ...s,
    messages: s.messages.map((m) =>
      m.actions.some((a) => a.id === actionId)
        ? { ...m, actions: m.actions.map((a) => (a.id === actionId ? change(a) : a)) }
        : m,
    ),
  }));
}

interface ConfirmResult {
  action: ActionCard;
  cart?: Cart;
  wishlist?: ProductSummary[];
  order?: Order;
}

/** The customer's click: the server makes the change, and the cart, wish list or order on screen follow at once. */
export async function confirmAction(actionId: string): Promise<void> {
  updateAction(actionId, (a) => ({ ...a, busy: true, problem: undefined }));
  try {
    const result = await api.post<ConfirmResult>(`/ai/actions/${actionId}/confirm`);
    if (result.cart) storeFreshCart(result.cart);
    if (result.wishlist) storeFreshWishlist(result.wishlist);
    if (result.order) {
      queryClient.setQueryData([PRIVATE, 'order', result.order.id], result.order);
      void queryClient.invalidateQueries({ queryKey: [PRIVATE, 'orders'] });
      // Cancelling puts the items back in stock.
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    }
    updateAction(actionId, () => result.action);
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    // 409: expired or already answered (in another tab); 400: the shop's rules said no.
    const next: ActionStatus | undefined =
      status === 409 ? 'EXPIRED' : status === 400 || status === 404 ? 'FAILED' : undefined;
    // For other errors (e.g. no connection) the card stays open, so the customer can try again.
    updateAction(actionId, (a) => ({ ...a, busy: false, status: next ?? a.status, problem: errorMessage(e) }));
  }
}

export async function dismissAction(actionId: string): Promise<void> {
  updateAction(actionId, (a) => ({ ...a, busy: true, problem: undefined }));
  try {
    const { action } = await api.post<{ action: ActionCard }>(`/ai/actions/${actionId}/dismiss`);
    updateAction(actionId, () => action);
  } catch (e) {
    updateAction(actionId, (a) => ({ ...a, busy: false, problem: errorMessage(e) }));
  }
}
