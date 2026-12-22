import { describe, expect, it } from 'vitest';
import { api, bearer, login, DEMO, ADMIN } from './helpers.js';

describe('catalog', () => {
  it('lists the eight categories in English and German', async () => {
    const en = await api().get('/api/categories').expect(200);
    expect(en.body).toHaveLength(8);
    expect(en.body[0]).toMatchObject({ name: 'Electronics', slug: 'electronics' });
    const de = await api().get('/api/categories').set('Accept-Language', 'de').expect(200);
    expect(de.body[0].name).toBe('Elektronik');
  });

  it('pages through the products', async () => {
    const res = await api().get('/api/products').query({ size: 10, page: 1 }).expect(200);
    expect(res.body).toMatchObject({ page: 1, size: 10, totalElements: 106, totalPages: 11 });
    expect(res.body.content).toHaveLength(10);
  });

  it('caps the page size', async () => {
    const res = await api().get('/api/products').query({ size: 1000 }).expect(200);
    expect(res.body.size).toBe(48);
  });

  it('finds products by every word, in either language', async () => {
    const en = await api().get('/api/products').query({ q: 'wireless earbuds' }).expect(200);
    expect(en.body.content.map((p: { name: string }) => p.name)).toEqual([expect.stringContaining('Wireless Earbuds')]);
    const de = await api().get('/api/products').query({ q: 'Ohrhörer' }).set('Accept-Language', 'de').expect(200);
    expect(de.body.totalElements).toBe(1);
  });

  it('treats % and _ in a search as text, not as wildcards', async () => {
    const percent = await api().get('/api/products').query({ q: '70%' }).expect(200);
    expect(percent.body.content.map((p: { name: string }) => p.name)).toEqual([
      expect.stringContaining('70% Dark Chocolate'),
    ]);
    const underscore = await api().get('/api/products').query({ q: '_' }).expect(200);
    expect(underscore.body.totalElements).toBe(0);
  });

  it('filters by category, brand, price and stock, and sorts by price', async () => {
    const res = await api()
      .get('/api/products')
      .query({ category: 'books', minPrice: 10, maxPrice: 20, inStock: true, sort: 'price_asc', size: 48 })
      .expect(200);
    const prices = res.body.content.map((p: { price: number }) => p.price);
    expect(prices.length).toBeGreaterThan(0);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    for (const p of res.body.content) {
      expect(p.categorySlug).toBe('books');
      expect(p.price).toBeGreaterThanOrEqual(10);
      expect(p.price).toBeLessThanOrEqual(20);
      expect(p.stock).toBeGreaterThan(0);
    }
    const brands = await api().get('/api/products/brands').query({ category: 'books' }).expect(200);
    const byBrand = await api().get('/api/products').query({ brand: brands.body[0] }).expect(200);
    expect(byBrand.body.content.every((p: { brand: string }) => p.brand === brands.body[0])).toBe(true);
  });

  it('shows a product with German features and a 404 for unknown ones', async () => {
    const res = await api().get('/api/products/1').set('Accept-Language', 'de').expect(200);
    expect(res.body.features).toContain('2 Jahre Herstellergarantie');
    expect(res.body.images).toHaveLength(4);
    const missing = await api().get('/api/products/99999').expect(404);
    expect(missing.body.message).toBe('Product not found');
    await api().get('/api/products/abc').expect(400);
  });

  it('returns several products in the order asked for', async () => {
    const res = await api()
      .get('/api/products/by-ids')
      .query({ ids: [5, 2, 99999, 5] })
      .expect(200);
    expect(res.body.map((p: { id: number }) => p.id)).toEqual([5, 2]);
  });

  it('serves the generated product pictures', async () => {
    const res = await api().get('/api/images/product.svg').query({ icon: '🎧', seed: 4 }).expect(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.headers['cache-control']).toContain('immutable');
    expect(String(res.body)).toContain('🎧');
  });
});

describe('reviews', () => {
  it('lets a customer review once, updates the average, and only the author or an admin may delete it', async () => {
    const before = await api().get('/api/products/3/reviews/summary').expect(200);

    const demo = await login(DEMO);
    const body = { rating: 5, title: 'Super', comment: 'Works great' };
    await api().post('/api/products/3/reviews').set(bearer(demo)).send(body).expect(200);
    const again = await api()
      .post('/api/products/3/reviews')
      .set(bearer(demo))
      .send({ ...body, rating: 4 })
      .expect(200);
    expect(again.body).toMatchObject({ rating: 4, userName: 'Max Mustermann', verifiedPurchase: false });

    const after = await api().get('/api/products/3/reviews/summary').expect(200);
    expect(after.body.total).toBe(before.body.total + 1);

    const other = await api()
      .post('/api/auth/register')
      .send({ name: 'X', email: 'x-reviews@example.com', password: 'secret123' });
    const denied = await api().delete(`/api/reviews/${again.body.id}`).set(bearer(other.body.token)).expect(403);
    expect(denied.body.message).toBe('You can only delete your own reviews');

    await api()
      .delete(`/api/reviews/${again.body.id}`)
      .set(bearer(await login(ADMIN)))
      .expect(204);
    const restored = await api().get('/api/products/3/reviews/summary').expect(200);
    expect(restored.body).toEqual(before.body);
  });

  it('validates the rating', async () => {
    const demo = await login(DEMO);
    const res = await api()
      .post('/api/products/3/reviews')
      .set(bearer(demo))
      .send({ rating: 6, comment: 'x' })
      .expect(400);
    expect(res.body.message).toBe('Rating must be at most 5');
  });
});
