import type { AuthUser } from '../../auth/jwt.js';
import { message, type Lang } from '../../i18n/messages.js';
import { logger } from '../../logger.js';
import { actionCards } from '../actions/actions.service.js';
import { DEFAULT_AGENT, type AgentRegistry } from '../agents/registry.js';
import { addUsage, type LlmClient, type MessageParam, type Usage } from '../llm/llm-client.js';
import * as store from '../memory/conversation.store.js';
import { runAgent } from '../runtime/agent-runner.js';
import type { ActionCard, ChatEventSink, ChatLink } from '../runtime/events.js';
import type { TurnState } from '../tools/tool.js';
import type { Router } from './router.js';

/*
 * One chat turn, end to end: open the conversation, route the message, check what the chosen
 * specialist requires (sign-in, an open product page), let it answer (streaming), and store both
 * sides. This is the supervisor of the multi-agent design; the specialists are AgentSpecs.
 */

export interface ChatRequest {
  /** The chat to continue; a new one is started when this is missing. */
  conversationId?: string;
  message: string;
  /** The product page the customer is on, if any. */
  productId?: number;
  user?: AuthUser;
  /** The shop's interface language (Accept-Language): product cards are shown in it. */
  uiLang: Lang;
}

export interface ChatService {
  handle(request: ChatRequest, emit: ChatEventSink, signal?: AbortSignal): Promise<void>;
}

const LANGUAGE_NAME: Record<Lang, string> = { en: 'English', de: 'German' };

const ACTION_STATE: Record<ActionCard['status'], string> = {
  PENDING: 'waiting for the customer to click the button on the card',
  CONFIRMED: 'confirmed by the customer, done',
  DISMISSED: 'dismissed by the customer',
  FAILED: 'could not be done',
  EXPIRED: 'expired without an answer',
};

/** One line for the model about a card it proposed earlier and what became of it. */
export function describeAction(a: ActionCard): string {
  const product = `product #${a.product?.id ?? '?'}`;
  const what = {
    CART_ADD: `add ${a.quantity ?? '?'} × ${product} to the cart`,
    CART_SET_QUANTITY: `set ${product} to ${a.quantity ?? '?'} in the cart`,
    CART_REMOVE: `remove ${product} from the cart`,
    MOVE_TO_WISHLIST: `move ${product} to the wish list`,
    CANCEL_ORDER: `cancel order ${a.order?.orderNumber ?? '?'} (#${a.order?.id ?? '?'})`,
  }[a.type];
  return `${what} (${ACTION_STATE[a.status]})`;
}

/** Facts about this request for the agent; written by the server, so the model can rely on them. */
function contextBlock(request: ChatRequest, replyLang: Lang, lastShown: number[], lastActions: ActionCard[]): string {
  const lines = [
    `Reply language: ${LANGUAGE_NAME[replyLang]}`,
    `Shop language (product names and cards): ${LANGUAGE_NAME[request.uiLang]}`,
    `Customer signed in: ${request.user ? 'yes' : 'no'}`,
  ];
  if (request.productId) lines.push(`Customer is viewing product #${request.productId}`);
  if (lastShown.length)
    lines.push(`Products shown with your previous answer, in order: ${lastShown.map((id) => `#${id}`).join(', ')}`);
  if (lastActions.length)
    lines.push(`Confirmation cards from your previous answer: ${lastActions.map(describeAction).join('; ')}`);
  return `<context>\n${lines.join('\n')}\n</context>`;
}

/** Earlier turns as plain text, then the new message with its context block. */
export function modelMessages(
  history: store.StoredMessage[],
  request: ChatRequest,
  replyLang: Lang,
  lastActions: ActionCard[] = [],
): MessageParam[] {
  // The model's input must start with the customer.
  const first = history.findIndex((m) => m.role === 'user');
  const earlier: MessageParam[] = (first < 0 ? [] : history.slice(first)).map((m) => ({
    role: m.role,
    content: m.content,
  }));
  const lastShown = lastAssistant(history)?.productIds ?? [];
  return [
    ...earlier,
    { role: 'user', content: `${contextBlock(request, replyLang, lastShown, lastActions)}\n\n${request.message}` },
  ];
}

const lastAssistant = (history: store.StoredMessage[]) => [...history].reverse().find((m) => m.role === 'assistant');

export function createChatService(deps: { llm: LlmClient; registry: AgentRegistry; router: Router }): ChatService {
  return {
    async handle(request, emit, signal) {
      const started = Date.now();
      // Continue the given chat, or start a new one; the browser learns the id straight away.
      const conversationId = await store.openConversation(request.conversationId, request.user);
      emit({ type: 'conversation', id: conversationId });

      const history = await store.recentMessages(conversationId);
      // The customer's message is stored before the answer is produced, so it is kept even if the answer fails.
      await store.appendMessage(conversationId, {
        role: 'user',
        content: request.message,
        productIds: [],
        actionIds: [],
        links: [],
      });
      emit({ type: 'status', text: message(request.uiLang, 'ai.status.thinking') });

      const decision = await deps.router.route(
        {
          transcript: history.map((m) => ({ role: m.role, text: m.content })),
          message: request.message,
          uiLang: request.uiLang,
          signedIn: request.user !== undefined,
          productPage: request.productId !== undefined,
        },
        signal,
      );

      /** An answer that needs no agent: the router's own reply, or a request to sign in. */
      const replyDirectly = async (text: string, links: ChatLink[], usage: Usage) => {
        emit({ type: 'text', delta: text });
        links.forEach((link) => emit({ type: 'link', link }));
        await store.appendMessage(conversationId, {
          role: 'assistant',
          agent: 'router',
          content: text,
          productIds: [],
          actionIds: [],
          links,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          latencyMs: Date.now() - started,
        });
        emit({ type: 'done' });
      };

      let agent = decision.kind === 'agent' ? deps.registry.get(decision.agentId) : undefined;
      // A product question without an open product page: the shopping assistant can look products up.
      if (agent?.requires?.productPage && request.productId === undefined) agent = deps.registry.get(DEFAULT_AGENT);

      if (!agent) {
        const text = decision.kind === 'reply' ? decision.text : message(decision.language, 'ai.clarify');
        return replyDirectly(text, [], decision.usage);
      }
      // The specialist needs a signed-in customer: answer with a sign-in button instead.
      if (agent.requires?.signIn && !request.user) {
        return replyDirectly(message(decision.language, 'ai.signInRequired'), [{ kind: 'signIn' }], decision.usage);
      }

      // The cards of the previous answer, so the agent knows what the customer is looking at.
      const previous = lastAssistant(history);
      const lastActions = await actionCards(previous?.actionIds ?? [], request.user?.id, request.uiLang);
      // What this turn has shown or proposed; the tools add to it as they run.
      const turn: TurnState = {
        // Products from earlier answers may be shown again ("show me the first one again").
        knownProductIds: new Set(history.flatMap((m) => m.productIds)),
        shownProductIds: [],
        actionIds: [],
        links: [],
      };
      const result = await runAgent({
        agent,
        llm: deps.llm,
        messages: modelMessages(history, request, decision.language, lastActions),
        ctx: {
          conversationId,
          lang: request.uiLang,
          replyLang: decision.language,
          user: request.user,
          productId: request.productId,
          turn,
          emit,
        },
        signal,
      });

      let text = result.text.trim();
      if (!text) {
        // Nothing visible was written (declined, or cut off before any text): say something useful.
        text = message(decision.language, result.outcome === 'declined' ? 'ai.declined' : 'ai.failed');
        emit({ type: 'text', delta: text });
      }
      const usage = addUsage(decision.usage, result.usage);
      await store.appendMessage(conversationId, {
        role: 'assistant',
        agent: agent.id,
        content: text,
        productIds: turn.shownProductIds,
        actionIds: turn.actionIds,
        links: turn.links,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        latencyMs: Date.now() - started,
      });
      logger.info(
        {
          conversationId,
          agent: agent.id,
          outcome: result.outcome,
          tools: result.toolCalls,
          products: turn.shownProductIds.length,
          actions: turn.actionIds.length,
          ...usage,
          latencyMs: Date.now() - started,
        },
        'AI chat turn',
      );
      emit({ type: 'done' });
    },
  };
}
