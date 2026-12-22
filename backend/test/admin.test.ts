import { describe, expect, it } from 'vitest';
import { ADDRESS, ADMIN, api, bearer, login, newCustomer, productInStock } from './helpers.js';

describe('admin', () => {
  it('is closed to customers', async () => {
    const me = await newCustomer();
    const res = await api().get('/api/admin/stats').set(bearer(me.token)).expect(403);
    expect(res.body.message).toBe("You don't have permission to do that");
    await api().get('/api/admin/stats').expect(401);
  });

  it('shows the dashboard numbers', async () => {
    const res = await api()
      .get('/api/admin/stats')
      .set(bearer(await login(ADMIN)))
      .expect(200);
    expect(res.body).toMatchObject({ totalProducts: expect.any(Number), totalUsers: expect.any(Number) });
    expect(Object.keys(res.body.ordersByStatus)).toEqual([
      'PLACED',
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED',
    ]);
    expect(res.body.lowStock.every((p: { stock: number }) => p.stock < 10)).toBe(true);
  });

  it('creates a product with the discount worked out, and deactivating removes it from carts', async () => {
    const admin = await login(ADMIN);
    const created = await api()
      .post('/api/admin/products')
      .set(bearer(admin))
      .send({
        name: 'Test Lamp',
        nameDe: 'Testlampe',
        brand: 'Lumina',
        price: 19.99,
        listPrice: 29.99,
        stock: 5,
        imageUrl: '/api/images/product.svg?icon=%F0%9F%92%A1&seed=4',
        images: [],
        features: ['Bright'],
        featuresDe: ['Hell'],
        categoryId: 4,
      })
      .expect(201);
    expect(created.body).toMatchObject({
      discountPercent: 33,
      active: true,
      images: [expect.stringContaining('icon=')],
    });

    const me = await newCustomer();
    await api().post('/api/cart/items').set(bearer(me.token)).send({ productId: created.body.id }).expect(200);
    await api().delete(`/api/admin/products/${created.body.id}`).set(bearer(admin)).expect(204);
    const cart = await api().get('/api/cart').set(bearer(me.token)).expect(200);
    expect(cart.body.items).toEqual([]);
    await api().get(`/api/products/${created.body.id}`).expect(404);
  });

  it('moves orders forward only and marks cash on delivery as paid on delivery', async () => {
    const admin = await login(ADMIN);
    const me = await newCustomer();
    const p = await productInStock(20, 100);
    const address = await api().post('/api/addresses').set(bearer(me.token)).send(ADDRESS).expect(201);
    await api().post('/api/cart/items').set(bearer(me.token)).send({ productId: p.id }).expect(200);
    const order = await api()
      .post('/api/orders')
      .set(bearer(me.token))
      .send({ addressId: address.body.id, paymentMethod: 'COD' })
      .expect(201);
    expect(order.body.paymentStatus).toBe('PENDING');

    const set = (status: string) =>
      api().patch(`/api/admin/orders/${order.body.id}/status`).set(bearer(admin)).send({ status });
    expect((await set('SHIPPED')).body.status).toBe('SHIPPED');
    expect((await set('PLACED')).body.message).toBe('Order status can only move forward');
    const delivered = await set('DELIVERED');
    expect(delivered.body).toMatchObject({ status: 'DELIVERED', paymentStatus: 'PAID' });
    expect((await set('CANCELLED')).body.message).toBe("A delivered order can't be changed");

    const cancelByCustomer = await api().post(`/api/orders/${order.body.id}/cancel`).set(bearer(me.token)).expect(400);
    expect(cancelByCustomer.body.message).toBe('This order has already shipped and can no longer be cancelled');

    const filtered = await api().get('/api/admin/orders').query({ status: 'DELIVERED' }).set(bearer(admin)).expect(200);
    expect(filtered.body.content.every((o: { status: string }) => o.status === 'DELIVERED')).toBe(true);
    await api().get('/api/admin/orders').query({ status: 'NOPE' }).set(bearer(admin)).expect(400);
  });

  it('lists customers', async () => {
    const res = await api()
      .get('/api/admin/users')
      .query({ size: 5 })
      .set(bearer(await login(ADMIN)))
      .expect(200);
    expect(res.body.content).toHaveLength(5);
    expect(res.body.content[0]).not.toHaveProperty('passwordHash');
  });
});
