import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { guessLanguage } from '../src/ai/rag/documents.js';
import { startSearchIndexing } from '../src/ai/rag/indexer.js';
import { loadKnowledge, parsePolicy } from '../src/ai/rag/knowledge.js';
import { retrievePassages } from '../src/ai/rag/retriever.js';
import type { ActionCard } from '../src/ai/runtime/events.js';
import { db } from '../src/db/client.js';
import { aiActions } from '../src/db/schema.js';
import { answerText, lastToolResults, ofType, scriptedApp, text, toolUse, type SseEvent } from './ai-fakes.js';
import { ADDRESS, ADMIN, api, bearer, login, newCustomer, productInStock } from './helpers.js';

/*
 * The specialists behind the router: product Q&A, cart, order support and policies. The model is
 * scripted; everything else (tools, services, database, confirmations) is real.
 */

const cardsOf = (events: SseEvent[]) => ofType(events, 'action').map((e) => e.action as ActionCard);
const toolNames = (tools: { name: string }[]) => tools.map((t) => t.name);

/** A placed (not yet shipped) order of the customer, paid by card. */
async function placeOrder(token: string) {
  const auth = bearer(token);
  const address = await api().post('/api/addresses').set(auth).send(ADDRESS).expect(201);
  const product = await productInStock(5, 100);
  await api().post('/api/cart/items').set(auth).send({ productId: product.id, quantity: 1 }).expect(200);
  const order = await api()
    .post('/api/orders')
    .set(auth)
    .send({ addressId: address.body.id, paymentMethod: 'CARD' })
    .expect(201);
  return { order: order.body as { id: number; orderNumber: string }, product };
}

describe('shop knowledge', () => {
  it('has every policy in English and German, with the amounts from the code', () => {
    const sections = loadKnowledge();
    const en = sections.filter((s) => s.lang === 'en');
    const de = sections.filter((s) => s.lang === 'de');
    expect(en.length).toBe(de.length);
    expect(new Set(en.map((s) => s.doc))).toEqual(
      new Set(['account', 'delivery', 'payment', 'privacy', 'returns', 'warranty']),
    );
    const delivery = (lang: string) =>
      sections
        .filter((s) => s.doc === 'delivery' && s.lang === lang)
        .map((s) => s.text)
        .join('\n');
    expect(delivery('en')).toContain('€29.00');
    expect(delivery('en')).toContain('€3.99');
    expect(delivery('de')).toContain('29,00 €');
    expect(delivery('de')).toContain('3,99 €');
    expect(sections.some((s) => s.text.includes('{{'))).toBe(false);
  });

  it('refuses unknown placeholders and splits documents at their sections', () => {
    expect(() => parsePolicy('x', 'en', '# X\n\n## A\n{{nope}}')).toThrow('Unknown placeholder {{nope}}');
    const sections = parsePolicy('x', 'en', '# Title\n\nIntro.\n\n## First\nOne.\n\n## Second\nTwo.');
    expect(sections.map((s) => [s.heading, s.text])).toEqual([
      ['Title', 'Intro.'],
      ['First', 'One.'],
      ['Second', 'Two.'],
    ]);
  });

  it('guesses the language of customer reviews', () => {
    expect(guessLanguage('Das Produkt ist sehr gut und ich bin zufrieden.')).toBe('de');
    expect(guessLanguage('It is very good and the sound is great.')).toBe('en');
  });

  it('indexes a new customer review in the language it was written in', async () => {
    const stop = startSearchIndexing();
    try {
      const customer = await newCustomer();
      await api()
        .post('/api/products/2/reviews')
        .set(bearer(customer.token))
        .send({ rating: 4, title: 'Prima', comment: 'Der Zwitscherklang ist sehr angenehm und ich bin zufrieden.' })
        .expect(200);
      await vi.waitFor(async () => {
        const [found] = await retrievePassages(
          { keywords: ['Zwitscherklang'], sourceTypes: ['REVIEW'], productId: 2 },
          3,
        );
        expect(found).toMatchObject({ sourceType: 'REVIEW', lang: 'de' });
      });
    } finally {
      stop();
    }
  });
});

describe('routing to the specialists', () => {
  it('asks signed-out customers to sign in before cart or order help, without running an agent', async () => {
    const { llm, chat } = scriptedApp();
    llm.routes.push({ agent: 'order-support', language: 'de' });
    const events = await chat({ message: 'Wo ist meine Bestellung?' });

    expect(answerText(events)).toBe(
      'Bitte melden Sie sich zuerst an, dann helfe ich Ihnen bei Warenkorb und Bestellungen.',
    );
    expect(ofType(events, 'link').map((e) => e.link)).toEqual([{ kind: 'signIn' }]);
    expect(llm.turnRequests).toHaveLength(0);
    expect(String(llm.routerRequests[0]!.messages[0]!.content)).toContain('Customer signed in: no');
  });

  it('sends a product question without an open product page to the shopping assistant', async () => {
    const { llm, chat } = scriptedApp();
    llm.routes.push({ agent: 'product-qa' });
    llm.turns.push(() => ({ blocks: [text('Which product do you mean?')] }));
    await chat({ message: 'does it work with an iPhone?' });
    expect(toolNames(llm.turnRequests[0]!.tools)).toContain('search_products');
  });
});

describe('product Q&A', () => {
  it('answers from the product on screen: its page, matching passages and its reviews', async () => {
    const { llm, chat } = scriptedApp();
    const productId = 1;
    const reviews = (await api().get(`/api/products/${productId}/reviews`).query({ size: 50 }).expect(200)).body
      .content as { id: number; comment: string }[];
    const review = reviews[0]!;
    const word = review.comment.split(/[^A-Za-z]+/).sort((a, b) => b.length - a.length)[0]!;

    llm.routes.push({ agent: 'product-qa', language: 'de' });
    let results: ReturnType<typeof lastToolResults> = [];
    llm.turns.push(
      () => ({
        blocks: [
          toolUse('get_product', {}),
          toolUse('search_product_knowledge', { keywords: [word] }),
          toolUse('get_review_summary', {}),
        ],
      }),
      (req) => {
        results = lastToolResults(req.messages);
        return { blocks: [text('Laut zwei Bewertungen …')] };
      },
    );
    await chat({ message: 'Was sagen die Kunden dazu?', context: { productId } });

    expect(toolNames(llm.turnRequests[0]!.tools)).toEqual([
      'get_product',
      'search_product_knowledge',
      'get_review_summary',
    ]);
    expect(results.every((r) => !r.isError)).toBe(true);
    expect(results[0]!.content).toMatchObject({ source: 'product:1', product: { id: productId } });

    // Only this product's own texts and reviews come back, each with its source.
    const sources = (results[1]!.content as { sources: { source: string }[] }).sources.map((s) => s.source);
    expect(sources).toContain(`review:${review.id}`);
    const own = new Set([`product:${productId}`, ...reviews.map((r) => `review:${r.id}`)]);
    expect(sources.every((s) => own.has(s))).toBe(true);
    expect(results[2]!.content).toMatchObject({ productId });
  });
});

describe('cart assistant', () => {
  it('proposes changes as cards; the cart changes only when the customer confirms', async () => {
    const { llm, app, chat } = scriptedApp();
    const customer = await newCustomer();
    const auth = bearer(customer.token);
    const product = await productInStock(20, 50);

    llm.routes.push({ agent: 'cart-assistant' });
    let cartSeen: unknown;
    llm.turns.push(
      () => ({ blocks: [toolUse('get_cart', {})] }),
      (req) => {
        cartSeen = lastToolResults(req.messages)[0]!.content;
        return { blocks: [toolUse('propose_cart_change', { productId: product.id, change: 'add', quantity: 2 })] };
      },
      () => ({ blocks: [text('Please confirm with the button below.')] }),
    );
    const events = await chat({ message: 'add two of these', context: { productId: product.id } }, auth);

    expect(cartSeen).toMatchObject({ items: [], itemCount: 0 });
    const [card] = cardsOf(events);
    expect(card).toMatchObject({ type: 'CART_ADD', status: 'PENDING', quantity: 2, product: { id: product.id } });
    expect((await request(app).get('/api/cart').set(auth)).body.itemCount).toBe(0);

    // Only the customer it was proposed to can confirm it.
    await request(app).post(`/api/ai/actions/${card!.id}/confirm`).expect(401);
    const other = await newCustomer();
    await request(app).post(`/api/ai/actions/${card!.id}/confirm`).set(bearer(other.token)).expect(404);

    const confirmed = await request(app).post(`/api/ai/actions/${card!.id}/confirm`).set(auth).expect(200);
    expect(confirmed.body.action.status).toBe('CONFIRMED');
    expect(confirmed.body.cart.items).toMatchObject([{ productId: product.id, quantity: 2 }]);
    // A second click changes nothing.
    const again = await request(app)
      .post(`/api/ai/actions/${card!.id}/confirm`)
      .set(auth)
      .set('Accept-Language', 'de')
      .expect(409);
    expect(again.body.message).toBe('Auf diesen Vorschlag wurde bereits geantwortet.');
    expect((await request(app).get('/api/cart').set(auth)).body.itemCount).toBe(2);

    // The next turn knows what became of the card, and the saved chat shows it.
    const conversationId = events[0]!.id as string;
    llm.routes.push({ agent: 'cart-assistant' });
    llm.turns.push(() => ({ blocks: [text('Yes, they are in your cart.')] }));
    await chat({ conversationId, message: 'did it work?' }, auth);
    expect(String(llm.turnRequests.at(-1)!.messages.at(-1)!.content)).toContain(
      `add 2 × product #${product.id} to the cart (confirmed by the customer, done)`,
    );
    const saved = await request(app).get(`/api/ai/conversations/${conversationId}`).set(auth).expect(200);
    expect(saved.body.messages[1].actions).toMatchObject([{ id: card!.id, status: 'CONFIRMED' }]);
  });

  it('checks the shop rules when proposing, and handles dismissed, expired and wish-list proposals', async () => {
    const { llm, app, chat } = scriptedApp();
    const customer = await newCustomer();
    const auth = bearer(customer.token);
    const product = await productInStock(5, 1000);
    await request(app).post('/api/cart/items').set(auth).send({ productId: product.id, quantity: 1 }).expect(200);

    llm.routes.push({ agent: 'cart-assistant' });
    let results: ReturnType<typeof lastToolResults> = [];
    llm.turns.push(
      () => ({
        blocks: [
          // 1 in the cart + 10 is over the limit of 10 per item.
          toolUse('propose_cart_change', { productId: product.id, change: 'add', quantity: 10 }),
          toolUse('propose_cart_change', { productId: 2_000_000, change: 'remove' }),
          toolUse('propose_move_to_wishlist', { productId: product.id }),
          toolUse('propose_cart_change', { productId: product.id, change: 'set_quantity', quantity: 2 }),
          toolUse('propose_cart_change', { productId: product.id, change: 'add', quantity: 1 }),
          toolUse('show_link', { page: 'cart' }),
        ],
      }),
      (req) => {
        results = lastToolResults(req.messages);
        return { blocks: [text('Here you go.')] };
      },
    );
    const events = await chat({ message: 'sort out my cart' }, auth);

    expect(results.map((r) => r.isError)).toEqual([true, true, false, false, false, false]);
    expect(results[0]!.content).toBe('You can buy at most 10 of this item');
    expect(results[1]!.content).toBe('Item is not in your cart');
    expect(ofType(events, 'link').map((e) => e.link)).toEqual([{ kind: 'cart' }]);
    const cards = cardsOf(events);
    const byType = (type: ActionCard['type']) => cards.find((c) => c.type === type)!;
    expect(cards.map((c) => c.type).sort()).toEqual(['CART_ADD', 'CART_SET_QUANTITY', 'MOVE_TO_WISHLIST']);

    const moved = await request(app)
      .post(`/api/ai/actions/${byType('MOVE_TO_WISHLIST').id}/confirm`)
      .set(auth)
      .expect(200);
    expect(moved.body.wishlist.map((p: { id: number }) => p.id)).toContain(product.id);
    expect(moved.body.cart.itemCount).toBe(0);

    const dismissed = await request(app)
      .post(`/api/ai/actions/${byType('CART_SET_QUANTITY').id}/dismiss`)
      .set(auth)
      .expect(200);
    expect(dismissed.body.action.status).toBe('DISMISSED');
    await request(app)
      .post(`/api/ai/actions/${byType('CART_SET_QUANTITY').id}/confirm`)
      .set(auth)
      .expect(409);

    // An unanswered proposal expires and is never carried out.
    await db
      .update(aiActions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(aiActions.id, byType('CART_ADD').id));
    const expired = await request(app)
      .post(`/api/ai/actions/${byType('CART_ADD').id}/confirm`)
      .set(auth)
      .expect(409);
    expect(expired.body.message).toBe('This suggestion has expired. Please ask the assistant again.');
    expect((await request(app).get('/api/cart').set(auth)).body.itemCount).toBe(0);
  });
});

describe('order support', () => {
  it("works only on the customer's own orders, and cancels only after a click", async () => {
    const { llm, app, chat } = scriptedApp();
    const customer = await newCustomer();
    const auth = bearer(customer.token);
    const stranger = await newCustomer();
    const { order, product } = await placeOrder(customer.token);
    const { order: strangersOrder } = await placeOrder(stranger.token);
    const stockBefore = (await api().get(`/api/products/${product.id}`).expect(200)).body.stock as number;

    llm.routes.push({ agent: 'order-support' });
    let results: ReturnType<typeof lastToolResults> = [];
    llm.turns.push(
      () => ({
        blocks: [
          toolUse('list_my_orders', {}),
          toolUse('get_my_order', { orderId: strangersOrder.id }),
          toolUse('propose_cancel_order', { orderId: order.id }),
        ],
      }),
      (req) => {
        results = lastToolResults(req.messages);
        return { blocks: [text('Please confirm the cancellation below.')] };
      },
    );
    const events = await chat({ message: 'cancel my last order' }, auth);

    expect(results[0]!.content).toMatchObject({
      totalOrders: 1,
      orders: [{ orderId: order.id, status: 'PLACED', canCancel: true }],
    });
    expect(results[1]).toEqual({ isError: true, content: 'Order not found' });
    const [card] = cardsOf(events);
    expect(card).toMatchObject({
      type: 'CANCEL_ORDER',
      order: { id: order.id, orderNumber: order.orderNumber, paid: true, itemCount: 1 },
    });
    expect((await api().get(`/api/orders/${order.id}`).set(auth)).body.status).toBe('PLACED');

    const confirmed = await request(app).post(`/api/ai/actions/${card!.id}/confirm`).set(auth).expect(200);
    expect(confirmed.body.order).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' });
    expect((await api().get(`/api/products/${product.id}`)).body.stock).toBe(stockBefore + 1);
  });

  it('will not cancel a shipped order, and hands the request to a person instead', async () => {
    const { llm, chat } = scriptedApp();
    const customer = await newCustomer();
    const { order } = await placeOrder(customer.token);
    const admin = bearer(await login(ADMIN));
    await api().patch(`/api/admin/orders/${order.id}/status`).set(admin).send({ status: 'SHIPPED' }).expect(200);

    const ticket = { subject: 'Return request', message: 'The customer wants to return the order.', orderId: order.id };
    llm.routes.push({ agent: 'order-support' });
    const results: ReturnType<typeof lastToolResults> = [];
    llm.turns.push(
      () => ({ blocks: [toolUse('propose_cancel_order', { orderId: order.id })] }),
      (req) => {
        results.push(...lastToolResults(req.messages));
        return { blocks: [toolUse('create_support_ticket', ticket)] };
      },
      (req) => {
        results.push(...lastToolResults(req.messages));
        return { blocks: [toolUse('create_support_ticket', ticket)] };
      },
      (req) => {
        results.push(...lastToolResults(req.messages));
        return { blocks: [text('Our support team will reply by email.')] };
      },
    );
    const events = await chat({ message: 'I want to cancel, it is too late?' }, bearer(customer.token));

    expect(cardsOf(events)).toHaveLength(0);
    expect(results[0]).toEqual({
      isError: true,
      content: 'This order has already shipped and can no longer be cancelled',
    });
    const first = results[1]!.content as { ticketNumber: number; alreadyOpen: boolean };
    expect(first.alreadyOpen).toBe(false);
    // Asking again in the same chat does not open a second ticket.
    expect(results[2]!.content).toMatchObject({ ticketNumber: first.ticketNumber, alreadyOpen: true });

    const open = await api()
      .get('/api/admin/support-tickets')
      .query({ status: 'OPEN', size: 100 })
      .set(admin)
      .expect(200);
    expect(open.body.content).toContainEqual(
      expect.objectContaining({
        id: first.ticketNumber,
        customerEmail: customer.email,
        orderNumber: order.orderNumber,
      }),
    );
    const closed = await api().post(`/api/admin/support-tickets/${first.ticketNumber}/close`).set(admin).expect(200);
    expect(closed.body.status).toBe('CLOSED');
    await api().get('/api/admin/support-tickets').set(bearer(customer.token)).expect(403);
  });
});

describe('policy and FAQ', () => {
  it('answers from the knowledge folder at low effort, quoting it in the language of the question', async () => {
    const { llm, chat } = scriptedApp();
    llm.routes.push({ agent: 'policy-faq', language: 'de' });
    let results: ReturnType<typeof lastToolResults> = [];
    llm.turns.push(
      () => ({ blocks: [toolUse('search_policies', { keywords: ['return', 'returns', 'Rückgabe'] })] }),
      (req) => {
        results = lastToolResults(req.messages);
        return { blocks: [text('Sie können Artikel innerhalb von 30 Tagen zurückgeben.')] };
      },
    );
    await chat({ message: 'Wie lange kann ich etwas zurückgeben?' });

    expect(llm.turnRequests[0]!.effort).toBe('low');
    const sections = (results[0]!.content as { sections: { source: string; document: string; text: string }[] })
      .sections;
    expect(sections[0]).toMatchObject({ source: 'policy:returns', document: 'Rückgabe, Stornierung und Erstattung' });
    expect(sections.map((s) => s.text).join(' ')).toContain('30 Tagen');
  });
});
