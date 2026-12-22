import { describe, expect, it } from 'vitest';
import { ADDRESS, ADMIN, api, bearer, login, newCustomer, productInStock } from './helpers.js';

async function addressFor(token: string): Promise<number> {
  const res = await api().post('/api/addresses').set(bearer(token)).send(ADDRESS).expect(201);
  return res.body.id;
}

describe('cart', () => {
  it('adds, changes and removes items and charges delivery below 29 €', async () => {
    const me = await newCustomer();
    const p = await productInStock(20, 20);

    const added = await api().post('/api/cart/items').set(bearer(me.token)).send({ productId: p.id }).expect(200);
    expect(added.body).toMatchObject({ itemCount: 1, subtotal: p.price, shippingFee: 3.99, freeShippingThreshold: 29 });

    const more = await api().put(`/api/cart/items/${p.id}`).set(bearer(me.token)).send({ quantity: 3 }).expect(200);
    expect(more.body.items[0]).toMatchObject({ quantity: 3, lineTotal: Math.round(p.price * 300) / 100 });

    const tooMany = await api().put(`/api/cart/items/${p.id}`).set(bearer(me.token)).send({ quantity: 11 }).expect(400);
    expect(tooMany.body.message).toBe('You can buy at most 10 of this item');

    const empty = await api().delete(`/api/cart/items/${p.id}`).set(bearer(me.token)).expect(200);
    expect(empty.body).toMatchObject({ items: [], itemCount: 0, total: 0, shippingFee: 0 });
  });

  it('refuses out-of-stock products, in German too', async () => {
    const me = await newCustomer();
    const list = await api().get('/api/products').query({ size: 48, sort: 'price_asc' });
    const soldOut = list.body.content.find((x: { stock: number }) => x.stock === 0);
    const res = await api()
      .post('/api/cart/items')
      .set(bearer(me.token))
      .set('Accept-Language', 'de')
      .send({ productId: soldOut.id })
      .expect(400);
    expect(res.body.message).toMatch(/ist derzeit nicht auf Lager$/);
  });

  it('is only for signed-in customers', async () => {
    await api().get('/api/cart').expect(401);
  });
});

describe('addresses', () => {
  it('makes the first address the default and moves the default when it is deleted', async () => {
    const me = await newCustomer();
    const first = await addressFor(me.token);
    const second = await addressFor(me.token);
    let list = await api().get('/api/addresses').set(bearer(me.token)).expect(200);
    expect(list.body.map((a: { id: number; defaultAddress: boolean }) => [a.id, a.defaultAddress])).toEqual([
      [first, true],
      [second, false],
    ]);

    await api().delete(`/api/addresses/${first}`).set(bearer(me.token)).expect(204);
    list = await api().get('/api/addresses').set(bearer(me.token)).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id: second, defaultAddress: true })]);
  });

  it('checks the phone number', async () => {
    const me = await newCustomer();
    const res = await api()
      .post('/api/addresses')
      .set(bearer(me.token))
      .send({ ...ADDRESS, phone: 'abc' })
      .expect(400);
    expect(res.body.message).toBe('Phone must be a valid phone number');
  });

  it("hides other customers' addresses", async () => {
    const a = await newCustomer();
    const b = await newCustomer();
    const id = await addressFor(a.token);
    await api().delete(`/api/addresses/${id}`).set(bearer(b.token)).expect(404);
  });
});

describe('checkout and orders', () => {
  it('turns the cart into an order, takes the stock and empties the cart', async () => {
    const me = await newCustomer();
    const p = await productInStock(20, 100);
    const addressId = await addressFor(me.token);
    await api().post('/api/cart/items').set(bearer(me.token)).send({ productId: p.id, quantity: 2 }).expect(200);

    const order = await api()
      .post('/api/orders')
      .set(bearer(me.token))
      .send({ addressId, paymentMethod: 'CARD' })
      .expect(201);
    expect(order.body).toMatchObject({
      status: 'PLACED',
      paymentStatus: 'PAID',
      itemCount: 2,
      orderNumber: expect.stringMatching(/^\d{3}-\d{7}-\d{7}$/),
      shippingAddress: expect.objectContaining({ city: 'München' }),
    });

    const product = await api().get(`/api/products/${p.id}`).expect(200);
    expect(product.body.stock).toBe(p.stock - 2);
    const cart = await api().get('/api/cart').set(bearer(me.token)).expect(200);
    expect(cart.body.items).toEqual([]);

    // Cancelling gives the stock back and refunds the card payment.
    const cancelled = await api().post(`/api/orders/${order.body.id}/cancel`).set(bearer(me.token)).expect(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' });
    const restored = await api().get(`/api/products/${p.id}`).expect(200);
    expect(restored.body.stock).toBe(p.stock);

    // A second cancel changes nothing: the stock must not be given back twice.
    const again = await api().post(`/api/orders/${order.body.id}/cancel`).set(bearer(me.token)).expect(400);
    expect(again.body.message).toBe("A cancelled order can't be changed");
    expect((await api().get(`/api/products/${p.id}`)).body.stock).toBe(p.stock);
  });

  it('refuses an empty cart and a foreign address', async () => {
    const me = await newCustomer();
    const other = await newCustomer();
    const mine = await addressFor(me.token);
    const theirs = await addressFor(other.token);
    const empty = await api()
      .post('/api/orders')
      .set(bearer(me.token))
      .send({ addressId: mine, paymentMethod: 'COD' })
      .expect(400);
    expect(empty.body.message).toBe('Your cart is empty');
    const foreign = await api()
      .post('/api/orders')
      .set(bearer(me.token))
      .send({ addressId: theirs, paymentMethod: 'COD' })
      .expect(400);
    expect(foreign.body.message).toBe('Please choose a valid delivery address');
    await api()
      .post('/api/orders')
      .set(bearer(me.token))
      .send({ addressId: mine, paymentMethod: 'BITCOIN' })
      .expect(400);
  });

  it('sells the last item only once when two customers check out at the same moment', async () => {
    const adminToken = await login(ADMIN);
    const p = await productInStock(20, 100);
    const detail = await api().get(`/api/admin/products/${p.id}`).set(bearer(adminToken)).expect(200);
    const body = { ...detail.body, categoryId: detail.body.category.id, stock: 1 };
    await api().put(`/api/admin/products/${p.id}`).set(bearer(adminToken)).send(body).expect(200);

    const buyers = await Promise.all([newCustomer(), newCustomer()]);
    const addressIds = await Promise.all(buyers.map((b) => addressFor(b.token)));
    for (const b of buyers) {
      await api().post('/api/cart/items').set(bearer(b.token)).send({ productId: p.id }).expect(200);
    }
    const results = await Promise.all(
      buyers.map((b, i) =>
        api().post('/api/orders').set(bearer(b.token)).send({ addressId: addressIds[i], paymentMethod: 'COD' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(results.find((r) => r.status === 400)!.body.message).toMatch(/is out of stock/);

    const after = await api().get(`/api/admin/products/${p.id}`).set(bearer(adminToken)).expect(200);
    expect(after.body.stock).toBe(0);
    await api()
      .put(`/api/admin/products/${p.id}`)
      .set(bearer(adminToken))
      .send({ ...body, stock: p.stock })
      .expect(200);
  });
});
