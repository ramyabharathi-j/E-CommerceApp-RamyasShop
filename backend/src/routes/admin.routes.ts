import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.js';
import { ORDER_STATUSES, SUPPORT_TICKET_STATUSES } from '../db/schema.js';
import { idParam, optionalText, paging, parseBody, parseParams, requiredText } from '../http/validate.js';
import * as admin from '../services/admin.service.js';
import * as catalog from '../services/catalog.service.js';
import * as ordersService from '../services/order.service.js';
import * as support from '../services/support.service.js';

/** Store management ("Seller Central"). Every route needs the ADMIN role. */
export const adminRouter = Router();
// Applies to every route in this router: 401 without a sign-in, 403 for a customer account.
adminRouter.use(requireAdmin);

/** An optional list of texts (such as image URLs) that is sent as an empty list when missing. */
const textList = (max: number) =>
  z
    .array(z.string().max(max))
    .nullish()
    .transform((v) => v ?? []);

/** The product form. Optional fields that are left out get their default values here. */
const productBody = z.object({
  name: requiredText(300),
  nameDe: optionalText(300),
  description: z
    .string()
    .max(4000)
    .nullish()
    .transform((v) => v ?? null),
  descriptionDe: optionalText(4000),
  brand: requiredText(100),
  price: z.number().min(0.01).max(9_999_999_999),
  // Null when the list price box is left empty; the catalog service then uses the price.
  listPrice: z
    .number()
    .min(0.01)
    .max(9_999_999_999)
    .nullish()
    .transform((v) => v ?? null),
  stock: z.number().int().min(0).max(1_000_000),
  imageUrl: requiredText(1000),
  images: textList(1000),
  features: textList(500),
  featuresDe: textList(500),
  categoryId: z.number().int().positive(),
  // Products are active (visible in the shop) unless the form says otherwise.
  active: z
    .boolean()
    .nullish()
    .transform((v) => v ?? true),
});

adminRouter.get('/stats', async (req, res) => {
  res.json(await admin.stats(req.lang));
});

/** Product list for the admin table. Unlike the shop, inactive products are included. */
adminRouter.get('/products', async (req, res) => {
  const q = parseParams(
    z.object({
      q: z.string().optional(),
      category: z.string().optional(),
      sort: z.string().default('newest'),
      ...paging(20, catalog.MAX_PAGE_SIZE),
    }),
    req.query,
  );
  res.json(
    await catalog.search(
      { ...q, category: q.category || undefined, brands: [], inStock: false, includeInactive: true },
      req.lang,
    ),
  );
});

adminRouter.get('/products/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await catalog.getProductForAdmin(id));
});

adminRouter.post('/products', async (req, res) => {
  res.status(201).json(await catalog.createProduct(parseBody(productBody, req.body), req.lang));
});

adminRouter.put('/products/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await catalog.updateProduct(id, parseBody(productBody, req.body), req.lang));
});

/**
 * "Delete" hides the product from the shop (it is deactivated, not removed) so existing orders
 * and the history stay intact. Answers 204 (no content).
 */
adminRouter.delete('/products/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  await catalog.deactivateProduct(id);
  res.status(204).end();
});

/** All orders, optionally filtered by status. An empty status parameter means "no filter". */
adminRouter.get('/orders', async (req, res) => {
  const q = parseParams(
    z.object({
      status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(ORDER_STATUSES).optional()),
      ...paging(20, 100),
    }),
    req.query,
  );
  res.json(await ordersService.allOrders(q.status, q.page, q.size, req.lang));
});

/** Moves an order to a new status. The service rejects moves that go backwards. */
adminRouter.patch('/orders/:id/status', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  const { status } = parseBody(z.object({ status: z.enum(ORDER_STATUSES) }), req.body);
  res.json(await ordersService.updateOrderStatus(id, status, req.lang));
});

adminRouter.get('/users', async (req, res) => {
  const { page, size } = parseParams(z.object(paging(20, 100)), req.query);
  res.json(await admin.listUsers(page, size));
});

// ---------- Support tickets (opened by the order assistant) ----------
adminRouter.get('/support-tickets', async (req, res) => {
  const q = parseParams(
    z.object({
      status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(SUPPORT_TICKET_STATUSES).optional()),
      ...paging(20, 100),
    }),
    req.query,
  );
  res.json(await support.listTickets(q.status, q.page, q.size));
});

adminRouter.post('/support-tickets/:id/close', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await support.closeTicket(id));
});
