// Tests for the shopping assistant panel: hidden when switched off, streaming answers with product cards,
// the conversation and Escape key, action cards that need a confirm click, and error messages.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '../../i18n/i18n';
import { closeAssistant, newChat, type ActionCard } from '../../lib/assistant';
import type { Cart, ProductSummary } from '../../lib/models';
import { PRIVATE, queryClient } from '../../lib/queries';
import { renderAt } from '../../test/render';
import { AssistantWidget } from './AssistantWidget';

const HEADPHONES: ProductSummary = {
  id: 2,
  name: 'Zentrix Over-Ear Noise Cancelling Headphones',
  brand: 'Zentrix',
  price: 99.99,
  listPrice: 129.99,
  discountPercent: 23,
  stock: 40,
  imageUrl: '/api/images/2.svg',
  rating: 4.5,
  reviewCount: 12,
  categorySlug: 'electronics',
  categoryName: 'Electronics',
  active: true,
};

const sse = (...events: object[]) =>
  events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join('');

/**
 * Answers the status check and streams `answer` for every chat message; records the chat requests.
 * `other` answers any further request (confirming a card).
 */
function mockAssistant(enabled: boolean, answer: string, other?: (url: string) => Response | undefined) {
  const chats: { body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/ai/status')) return Response.json({ enabled });
    if (url === '/api/ai/chat') {
      chats.push({ body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> });
      return new Response(answer, { headers: { 'Content-Type': 'text/event-stream' } });
    }
    return other?.(url) ?? Response.json({ message: 'not mocked' }, { status: 404 });
  }) as typeof fetch;
  return chats;
}

const ADD_TWO: ActionCard = {
  id: '0c7d2f7e-5b1a-4f7e-9d3c-2b1a0f9e8d7c',
  type: 'CART_ADD',
  status: 'PENDING',
  expiresAt: '2099-01-01T00:00:00.000Z',
  quantity: 2,
  product: { id: 2, name: HEADPHONES.name, imageUrl: HEADPHONES.imageUrl, price: 99.99 },
};

beforeEach(() => {
  newChat();
  closeAssistant();
});

describe('AssistantWidget', () => {
  it('stays hidden when the shop runs without the assistant', async () => {
    mockAssistant(false, '');
    renderAt(<AssistantWidget />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Open the shopping assistant' })).not.toBeInTheDocument();
  });

  it('streams an answer with product cards for a suggested question', async () => {
    const chats = mockAssistant(
      true,
      sse(
        { type: 'conversation', id: '6f1c9a4e-2a1b-4c3d-9e8f-0a1b2c3d4e5f' },
        { type: 'status', text: 'Searching products…' },
        { type: 'products', products: [HEADPHONES] },
        { type: 'text', delta: 'These are quiet ' },
        { type: 'text', delta: 'and comfortable.' },
        { type: 'done' },
      ),
    );
    const user = userEvent.setup();
    renderAt(<AssistantWidget />);

    await user.click(await screen.findByRole('button', { name: 'Open the shopping assistant' }));
    const panel = screen.getByRole('dialog', { name: 'Shopping assistant' });
    await user.click(within(panel).getByRole('button', { name: 'Noise-cancelling headphones for commuting' }));

    expect(await within(panel).findByText('These are quiet and comfortable.')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: HEADPHONES.name })).toHaveAttribute('href', '/product/2');
    expect(within(panel).getByText('Noise-cancelling headphones for commuting')).toBeInTheDocument();

    expect(chats[0]!.body).toEqual({ message: 'Noise-cancelling headphones for commuting', context: {} });
    expect(chats[0]!.headers['Accept-Language']).toBe('en');
  });

  it('continues the conversation, sends the product on screen, and closes with Escape', async () => {
    const chats = mockAssistant(
      true,
      sse(
        { type: 'conversation', id: '6f1c9a4e-2a1b-4c3d-9e8f-0a1b2c3d4e5f' },
        { type: 'text', delta: 'Klar.' },
        { type: 'done' },
      ),
    );
    setLang('de');
    const user = userEvent.setup();
    renderAt(<AssistantWidget />, { path: '/product/7', route: '/product/:id' });

    await user.click(await screen.findByRole('button', { name: 'Einkaufsassistent öffnen' }));
    const input = screen.getByRole('textbox', { name: 'Nachricht' });
    await user.type(input, 'Gibt es das günstiger?{Enter}');
    await screen.findByText('Klar.');
    await user.type(input, 'Und in Blau?{Enter}');
    await waitFor(() => expect(chats).toHaveLength(2));

    expect(chats[0]!.body).toEqual({ message: 'Gibt es das günstiger?', context: { productId: 7 } });
    expect(chats[1]!.body['conversationId']).toBe('6f1c9a4e-2a1b-4c3d-9e8f-0a1b2c3d4e5f');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Einkaufsassistent öffnen' })).toHaveFocus();
  });

  it('shows a proposed change as a card that only takes effect when the customer confirms it', async () => {
    const cart: Cart = {
      items: [],
      itemCount: 2,
      subtotal: 199.98,
      shippingFee: 0,
      total: 199.98,
      freeShippingThreshold: 29,
    };
    const confirms: string[] = [];
    mockAssistant(
      true,
      sse(
        { type: 'conversation', id: '6f1c9a4e-2a1b-4c3d-9e8f-0a1b2c3d4e5f' },
        { type: 'text', delta: 'Please confirm with the button below.' },
        { type: 'action', action: ADD_TWO },
        { type: 'link', link: { kind: 'cart' } },
        { type: 'done' },
      ),
      (url) => {
        if (url !== `/api/ai/actions/${ADD_TWO.id}/confirm`) return undefined;
        confirms.push(url);
        return Response.json({ action: { ...ADD_TWO, status: 'CONFIRMED' }, cart });
      },
    );
    const user = userEvent.setup();
    renderAt(<AssistantWidget />);

    await user.click(await screen.findByRole('button', { name: 'Open the shopping assistant' }));
    const panel = screen.getByRole('dialog', { name: 'Shopping assistant' });
    await user.type(within(panel).getByRole('textbox', { name: 'Message' }), 'add two of these{Enter}');

    expect(await within(panel).findByText(`2 × ${HEADPHONES.name}`)).toBeInTheDocument();
    expect(within(panel).getByText('€199.98')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Go to your cart →' })).toHaveAttribute('href', '/cart');
    expect(confirms).toHaveLength(0);

    await user.click(within(panel).getByRole('button', { name: 'Add to cart' }));
    expect(await within(panel).findByText(/Done/)).toBeInTheDocument();
    expect(confirms).toHaveLength(1);
    expect(within(panel).queryByRole('button', { name: 'Add to cart' })).not.toBeInTheDocument();
    // The cart badge and the cart page show the change at once.
    expect(queryClient.getQueryData<Cart>([PRIVATE, 'cart', 'en'])?.itemCount).toBe(2);
  });

  it('tells the customer when a card can no longer be confirmed', async () => {
    mockAssistant(true, sse({ type: 'action', action: ADD_TWO }, { type: 'done' }), (url) =>
      url.endsWith('/confirm')
        ? Response.json({ message: 'This suggestion has expired. Please ask the assistant again.' }, { status: 409 })
        : undefined,
    );
    const user = userEvent.setup();
    renderAt(<AssistantWidget />);

    await user.click(await screen.findByRole('button', { name: 'Open the shopping assistant' }));
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'add two{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Add to cart' }));

    expect(await screen.findByText('This suggestion has expired. Please ask the assistant again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to cart' })).not.toBeInTheDocument();
  });

  it('shows the server’s message when the chat fails', async () => {
    mockAssistant(true, '');
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith('/api/ai/status')
        ? Response.json({ enabled: true })
        : Response.json({ message: 'You have sent a lot of messages.' }, { status: 429 }),
    ) as typeof fetch;
    const user = userEvent.setup();
    renderAt(<AssistantWidget />);

    await user.click(await screen.findByRole('button', { name: 'Open the shopping assistant' }));
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'hello{Enter}');
    expect(await screen.findByText('You have sent a lot of messages.')).toBeInTheDocument();
  });
});
