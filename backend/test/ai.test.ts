import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { modelMessages } from '../src/ai/orchestrator/chat.service.js';
import { productChunks } from '../src/ai/rag/documents.js';
import { cleanKeywords, reciprocalRankFusion, retrieveProducts } from '../src/ai/rag/retriever.js';
import { startSearchIndexing } from '../src/ai/rag/indexer.js';
import { searchProducts } from '../src/ai/tools/catalog.tools.js';
import { toToolDefinition } from '../src/ai/tools/tool.js';
import type { CategoryRow, ProductRow } from '../src/db/schema.js';
import { answerText, lastToolResults, ofType, parseSse, scriptedApp, text, toolUse } from './ai-fakes.js';
import { ADMIN, api, bearer, login, newCustomer } from './helpers.js';

/** The ids a scripted search_products call returned to the model. */
function searchedIds(messages: Parameters<typeof lastToolResults>[0]): number[] {
  const [result] = lastToolResults(messages);
  return (result!.content as { matches: { id: number }[] }).matches.map((m) => m.id);
}

describe('retrieval', () => {
  it('fuses ranked lists, rewarding ids that several legs agree on', () => {
    expect(
      reciprocalRankFusion([
        [1, 2, 3],
        [3, 4],
      ]),
    ).toEqual([3, 1, 2, 4]);
    expect(reciprocalRankFusion([])).toEqual([]);
  });

  it('cleans keywords: trims, drops duplicates and blanks', () => {
    expect(cleanKeywords(['  Coffee  ', 'coffee', '', 'french   press'])).toEqual(['Coffee', 'french press']);
  });

  it('indexes one chunk per language that has its own text', () => {
    const product = {
      id: 7,
      name: 'Kettle',
      nameDe: 'Wasserkocher',
      description: 'Boils fast',
      descriptionDe: null,
      brand: 'Brewster',
      features: ['1.7 l'],
      featuresDe: [],
    } as unknown as ProductRow;
    const category = { name: 'Kitchen', nameDe: 'Küche' } as CategoryRow;
    const [en, de] = productChunks(product, category);
    expect(en).toMatchObject({ lang: 'en', title: 'Kettle', keywords: 'Brewster. Kitchen. 1.7 l', body: 'Boils fast' });
    expect(de).toMatchObject({ lang: 'de', title: 'Wasserkocher', keywords: 'Brewster. Küche. 1.7 l' });
    expect(productChunks({ ...product, nameDe: null }, category)).toHaveLength(1);
  });

  it('finds products from English and from German words, stemmed', async () => {
    const names = async (keywords: string[]) => {
      const ids = await retrieveProducts({ keywords }, 5);
      const res = await api()
        .get('/api/products/by-ids')
        .query({ ids: ids.join(',') });
      return (res.body as { name: string }[]).map((p) => p.name);
    };
    expect(await names(['headphones'])).toContain('Zentrix Over-Ear Noise Cancelling Headphones');
    expect(await names(['Kopfhörer'])).toContain('Zentrix Over-Ear Noise Cancelling Headphones');
    // A German compound word: found by the substring leg, not by full text.
    expect(await names(['Kaffee'])).toContain('Brewster Drip Coffee Maker');
  });

  it('applies price, category and stock filters on the live catalog', async () => {
    const ids = await retrieveProducts({ keywords: ['headphones', 'earbuds'], maxPrice: 80, inStockOnly: true }, 10);
    const res = await api()
      .get('/api/products/by-ids')
      .query({ ids: ids.join(',') });
    const found = res.body as { price: number; stock: number; categorySlug: string }[];
    expect(found.length).toBeGreaterThan(0);
    for (const p of found) {
      expect(p.price).toBeLessThanOrEqual(80);
      expect(p.stock).toBeGreaterThan(0);
    }

    const browse = await retrieveProducts({ keywords: [], categorySlug: 'books', maxPrice: 15 }, 5);
    const books = await api()
      .get('/api/products/by-ids')
      .query({ ids: browse.join(',') });
    expect((books.body as { categorySlug: string }[]).every((b) => b.categorySlug === 'books')).toBe(true);
  });

  it('keeps the index in step when the admin adds and removes a product', async () => {
    const stop = startSearchIndexing();
    try {
      const admin = await login(ADMIN);
      const created = await api()
        .post('/api/admin/products')
        .set(bearer(admin))
        .send({
          name: 'Quokkaplex Teapot',
          nameDe: 'Quokkaplex Teekanne',
          brand: 'Quokkaplex',
          price: 24.5,
          stock: 5,
          imageUrl: '/api/images/placeholder.svg',
          categoryId: 4,
          active: true,
        })
        .expect(201);
      const id = created.body.id as number;
      await vi.waitFor(async () => expect(await retrieveProducts({ keywords: ['Teekanne'] }, 5)).toContain(id));

      await api().delete(`/api/admin/products/${id}`).set(bearer(admin)).expect(204);
      await vi.waitFor(async () => expect(await retrieveProducts({ keywords: ['quokkaplex'] }, 5)).not.toContain(id));
    } finally {
      stop();
    }
  });
});

describe('tool definitions', () => {
  it('sends a plain JSON schema with streamed inputs', () => {
    const def = toToolDefinition(searchProducts);
    expect(def.name).toBe('search_products');
    expect(def.eager_input_streaming).toBe(true);
    expect(def.input_schema).not.toHaveProperty('$schema');
    expect(def.input_schema.type).toBe('object');
    expect(Object.keys(def.input_schema.properties as object)).toContain('keywords');
  });
});

describe('conversation context for the model', () => {
  it('starts with the customer and adds the facts of this request', () => {
    const messages = modelMessages(
      [
        { role: 'assistant', content: 'cut off earlier', productIds: [], actionIds: [], links: [] },
        { role: 'user', content: 'headphones?', productIds: [], actionIds: [], links: [] },
        { role: 'assistant', content: 'Here are two.', productIds: [2, 1], actionIds: [], links: [] },
      ],
      { message: 'cheaper ones?', uiLang: 'en', productId: 9 },
      'de',
    );
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const latest = String(messages.at(-1)!.content);
    expect(latest).toContain('Reply language: German');
    expect(latest).toContain('viewing product #9');
    expect(latest).toContain('previous answer, in order: #2, #1');
    expect(latest.endsWith('cheaper ones?')).toBe(true);
  });
});

describe('POST /api/ai/chat', () => {
  it('is switched off without a model client, and the shop still works', async () => {
    const res = await api().get('/api/ai/status').expect(200);
    expect(res.body).toEqual({ enabled: false });
    const chat = await api().post('/api/ai/chat').set('Accept-Language', 'de').send({ message: 'hallo' }).expect(503);
    expect(chat.body.message).toBe('Der Einkaufsassistent ist gerade nicht verfügbar.');
    await api().get('/api/products').expect(200);
  });

  it('routes to the shopping assistant, searches, shows live product cards and streams the answer', async () => {
    const { llm, app, chat } = scriptedApp();
    await request(app).get('/api/ai/status').expect(200, { enabled: true });

    llm.routes.push({ agent: 'shopping-assistant', language: 'de' });
    llm.turns.push(
      () => ({
        blocks: [
          text('Ich schaue nach.'),
          toolUse('search_products', { keywords: ['headphones', 'Kopfhörer', 'earbuds'], maxPrice: 120 }),
        ],
      }),
      (req) => ({ blocks: [toolUse('show_products', { productIds: searchedIds(req.messages).slice(0, 2) })] }),
      () => ({ blocks: [text('Diese zwei passen gut.')] }),
    );

    const events = await chat({ message: 'Leise Kopfhörer bis 120 €?' }, { 'Accept-Language': 'en' });

    expect(events[0]!.type).toBe('conversation');
    expect(events.at(-1)!.type).toBe('done');
    expect(ofType(events, 'status').map((e) => e.text)).toEqual(['Thinking…', 'Searching products…']);
    expect(answerText(events)).toBe('Ich schaue nach.\n\nDiese zwei passen gut.');

    const [cards] = ofType(events, 'products');
    const products = cards!.products as { name: string; price: number }[];
    expect(products).toHaveLength(2);
    // Cards come in the shop's language (English here), with live prices.
    expect(products.map((p) => p.name)).toContain('Zentrix Over-Ear Noise Cancelling Headphones');
    expect(products.every((p) => p.price <= 120)).toBe(true);

    // The router saw the message; the agent got the facts of the request and only its own tools.
    expect(String(llm.routerRequests[0]!.messages[0]!.content)).toContain('Leise Kopfhörer bis 120 €?');
    const first = llm.turnRequests[0]!;
    expect(first.effort).toBe('high');
    expect(String(first.messages.at(-1)!.content)).toContain('Reply language: German');
    expect(first.tools.map((t) => t.name)).toContain('show_products');
  });

  it('remembers the conversation and the products it showed', async () => {
    const { llm, app, chat } = scriptedApp();
    llm.routes.push({ agent: 'shopping-assistant' });
    llm.turns.push(
      () => ({ blocks: [toolUse('search_products', { keywords: ['coffee', 'Kaffee'] })] }),
      (req) => ({ blocks: [toolUse('show_products', { productIds: searchedIds(req.messages).slice(0, 1) })] }),
      () => ({ blocks: [text('Try this one.')] }),
    );
    const firstTurn = await chat({ message: 'something for a coffee lover' });
    const conversationId = firstTurn[0]!.id as string;
    const shownId = (ofType(firstTurn, 'products')[0]!.products as { id: number }[])[0]!.id;

    llm.routes.push({ agent: 'shopping-assistant' });
    llm.turns.push(
      // A follow-up may show a product from the earlier answer without searching again.
      () => ({ blocks: [toolUse('show_products', { productIds: [shownId] })] }),
      () => ({ blocks: [text('Here it is again.')] }),
    );
    const secondTurn = await chat({ conversationId, message: 'show me that again' });
    expect(secondTurn[0]).toEqual({ type: 'conversation', id: conversationId });
    expect(ofType(secondTurn, 'products')).toHaveLength(1);

    const followUp = llm.turnRequests.at(-2)!.messages;
    expect(followUp.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(followUp[1]!.content).toBe('Try this one.');
    expect(String(followUp[2]!.content)).toContain(`previous answer, in order: #${shownId}`);
    // The router got the transcript for context.
    expect(String(llm.routerRequests[1]!.messages[0]!.content)).toContain('Customer: something for a coffee lover');

    const saved = await request(app).get(`/api/ai/conversations/${conversationId}`).expect(200);
    expect(saved.body.messages.map((m: { role: string }) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(saved.body.messages[1].products[0].id).toBe(shownId);
  });

  it('only shows products that a tool returned, and reports bad tool input back to the model', async () => {
    const { llm, chat } = scriptedApp();
    llm.routes.push({ agent: 'shopping-assistant' });
    let feedback: ReturnType<typeof lastToolResults> = [];
    llm.turns.push(
      () => ({
        blocks: [toolUse('show_products', { productIds: [3] }), toolUse('search_products', { keywords: 'not a list' })],
      }),
      (req) => {
        feedback = lastToolResults(req.messages);
        return { blocks: [text('Sorry, let me look properly.')] };
      },
    );
    const events = await chat({ message: 'anything' });

    expect(ofType(events, 'products')).toHaveLength(0);
    expect(feedback).toHaveLength(2);
    expect(feedback[0]).toMatchObject({ isError: false, content: { shown: [], notShown: [3] } });
    expect(feedback[1]!.isError).toBe(true);
    expect(JSON.stringify(feedback[1]!.content)).toContain('INVALID_INPUT');
  });

  it('answers off-topic and unclear messages with one reply, without running an agent', async () => {
    const { llm, chat } = scriptedApp();
    llm.routes.push({ agent: 'none', reply: 'I can only help with shopping here.' });
    expect(answerText(await chat({ message: 'write my homework' }))).toBe('I can only help with shopping here.');

    llm.routes.push({ agent: 'shopping-assistant', confidence: 0.2, language: 'de', reply: null });
    expect(answerText(await chat({ message: 'hm' }))).toBe(
      'Können Sie mir etwas mehr darüber erzählen, wonach Sie suchen?',
    );
    expect(llm.turnRequests).toHaveLength(0);
  });

  it('falls back to a polite message when the model declines', async () => {
    const { llm, chat } = scriptedApp();
    llm.routes.push({ agent: 'shopping-assistant' });
    llm.turns.push(() => ({ blocks: [], stopReason: 'refusal' }));
    const events = await chat({ message: 'something' });
    expect(answerText(events)).toContain("Sorry, I can't help with that.");
    expect(events.at(-1)!.type).toBe('done');
  });

  it('keeps a signed-in customer’s chat private', async () => {
    const { llm, app, chat } = scriptedApp();
    const owner = await newCustomer();
    const other = await newCustomer();
    llm.routes.push({ agent: 'none', reply: 'Hello!' });
    const events = await chat({ message: 'hi' }, bearer(owner.token));
    const id = events[0]!.id as string;

    await request(app).get(`/api/ai/conversations/${id}`).set(bearer(owner.token)).expect(200);
    await request(app).get(`/api/ai/conversations/${id}`).set(bearer(other.token)).expect(404);
    await request(app).get(`/api/ai/conversations/${id}`).expect(404);

    // Continuing someone else's chat is refused, and nothing is sent to the model.
    const before = llm.routerRequests.length;
    const hijack = parseSse(
      (await request(app).post('/api/ai/chat').set(bearer(other.token)).send({ conversationId: id, message: 'x' }))
        .text,
    );
    expect(hijack.map((e) => e.type)).toEqual(['error']);
    expect(llm.routerRequests).toHaveLength(before);
  });

  it('validates the request', async () => {
    const { app } = scriptedApp();
    await request(app).post('/api/ai/chat').send({ message: '   ' }).expect(400);
    await request(app)
      .post('/api/ai/chat')
      .send({ message: 'x'.repeat(1001) })
      .expect(400);
    await request(app).post('/api/ai/chat').send({ message: 'hi', conversationId: 'nope' }).expect(400);
  });
});
