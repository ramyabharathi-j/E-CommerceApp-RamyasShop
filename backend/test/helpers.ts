import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/client.js';

export const app = createApp();
export const api = () => request(app);

afterAll(async () => {
  await pool.end();
});

export const ADMIN = { email: 'admin@ramyasshop.de', password: 'admin123' };
export const DEMO = { email: 'demo@ramyasshop.de', password: 'demo123' };

export async function login(account: { email: string; password: string }): Promise<string> {
  const res = await api().post('/api/auth/login').send(account).expect(200);
  return res.body.token as string;
}

/** Registers a brand-new customer, so a test never depends on what another test did. */
export async function newCustomer(name = 'Test Kundin'): Promise<{ token: string; id: number; email: string }> {
  const email = `test-${randomUUID()}@example.com`;
  const res = await api().post('/api/auth/register').send({ name, email, password: 'secret123' }).expect(201);
  return { token: res.body.token, id: res.body.user.id, email };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export const ADDRESS = {
  fullName: 'Erika Test',
  phone: '+49 89 1234567',
  line1: 'Teststraße 1',
  line2: '',
  city: 'München',
  state: 'Bayern',
  postalCode: '80331',
  country: 'Deutschland',
  defaultAddress: false,
};

/** An active product with at least `minStock` items in stock and a price below `maxPrice` euros. */
export async function productInStock(
  minStock = 20,
  maxPrice = 1000,
): Promise<{ id: number; price: number; stock: number; name: string }> {
  const res = await api().get('/api/products').query({ inStock: true, size: 48, sort: 'price_asc' }).expect(200);
  const p = (res.body.content as { id: number; price: number; stock: number; name: string }[]).find(
    (x) => x.stock >= minStock && x.price <= maxPrice,
  );
  if (!p) throw new Error('No suitable product in the seed data');
  return p;
}
