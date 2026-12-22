// Public shop endpoints: categories, product search and product pages, and reviews (under /api).
// Anyone can read these; writing a review needs a sign-in.
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { idParam, listParam, optionalText, paging, parseBody, parseParams, requiredText } from '../http/validate.js';
import * as catalog from '../services/catalog.service.js';
import * as reviewsService from '../services/review.service.js';

export const catalogRouter = Router();

const optionalNumber = z.coerce.number().finite().optional();

/** The filters and paging of the product search. Unknown parameters are ignored. */
const searchQuery = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  brand: listParam,
  minPrice: optionalNumber,
  maxPrice: optionalNumber,
  minRating: optionalNumber,
  inStock: z.enum(['true', 'false']).default('false'),
  sort: z.string().default('featured'),
  ...paging(24, catalog.MAX_PAGE_SIZE),
});

const reviewBody = z.object({
  rating: z.number().int().min(1).max(5),
  title: optionalText(150),
  comment: requiredText(2000),
});

catalogRouter.get('/categories', async (req, res) => {
  res.json(await catalog.listCategories(req.lang));
});

/** Product search and listing. Only active products are shown here. */
catalogRouter.get('/products', async (req, res) => {
  const q = parseParams(searchQuery, req.query);
  res.json(
    await catalog.search({ ...q, brands: q.brand, inStock: q.inStock === 'true', includeInactive: false }, req.lang),
  );
});

/** The brands available, optionally within one category. Declared before /products/:id so "brands" is not read as an id. */
catalogRouter.get('/products/brands', async (req, res) => {
  const { category } = parseParams(z.object({ category: z.string().optional() }), req.query);
  res.json(await catalog.brands(category || undefined));
});

/** For "your browsing history": the ids live in the browser, the texts come from here. */
const idsQuery = z.object({
  ids: listParam.transform((list) => list.map(Number)).pipe(z.array(z.number().int().positive()).min(1)),
});

/** Short product cards for a list of ids, e.g. ?ids=3,7,12. Also declared before /products/:id. */
catalogRouter.get('/products/by-ids', async (req, res) => {
  const { ids } = parseParams(idsQuery, req.query);
  res.json(await catalog.byIds(ids, req.lang));
});

catalogRouter.get('/products/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await catalog.getProduct(id, req.lang));
});

catalogRouter.get('/products/:id/related', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await catalog.related(id, req.lang));
});

/** One page of reviews for a product (5 per page by default, at most 50). */
catalogRouter.get('/products/:id/reviews', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  const { page, size } = parseParams(z.object(paging(5, 50)), req.query);
  res.json(await reviewsService.listReviews(id, page, size, req.lang));
});

catalogRouter.get('/products/:id/reviews/summary', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await reviewsService.reviewSummary(id));
});

/** Writes the signed-in user's review of a product. A second review replaces the first. */
catalogRouter.post('/products/:id/reviews', requireAuth, async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await reviewsService.upsertReview(currentUser(req).id, id, parseBody(reviewBody, req.body), req.lang));
});

/** Deletes a review. The service checks that the review belongs to the caller. */
catalogRouter.delete('/reviews/:id', requireAuth, async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  await reviewsService.deleteReview(currentUser(req), id);
  res.status(204).end();
});
