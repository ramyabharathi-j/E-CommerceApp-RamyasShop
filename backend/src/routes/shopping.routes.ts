import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { PAYMENT_METHODS } from '../db/schema.js';
import { idParam, optionalText, paging, parseBody, parseParams, requiredText } from '../http/validate.js';
import * as addressesService from '../services/address.service.js';
import * as cart from '../services/cart.service.js';
import * as ordersService from '../services/order.service.js';
import * as wishlist from '../services/wishlist.service.js';

/** Everything that belongs to the signed-in customer: cart, wish list, addresses and orders. */
export const shoppingRouter = Router();
// Sign-in is required for every path that starts with one of these prefixes.
shoppingRouter.use(['/cart', '/wishlist', '/addresses', '/orders'], requireAuth);

const productIdParam = z.object({ productId: z.coerce.number().int().positive().max(2_147_483_647) });
/** A quantity from 1 to 99. The cart service enforces the smaller per-item limit as well. */
const quantity = z.number().int().min(1).max(99);

/** A delivery address. The phone number may only contain digits, spaces, "+" and "-" (7 to 20 characters). */
const addressBody = z.object({
  fullName: requiredText(100),
  phone: z
    .string()
    .trim()
    .min(1)
    .regex(/^[0-9+\- ]{7,20}$/, { message: 'validation.phone' }),
  line1: requiredText(200),
  line2: optionalText(200),
  city: requiredText(100),
  state: requiredText(100),
  postalCode: requiredText(20),
  country: requiredText(100),
  defaultAddress: z.boolean().default(false),
});

const checkoutBody = z.object({
  addressId: z.number().int().positive(),
  paymentMethod: z.enum(PAYMENT_METHODS),
});

// ---------- Cart ----------
shoppingRouter.get('/cart', async (req, res) => {
  res.json(await cart.getCart(currentUser(req).id, req.lang));
});

/** Adds a product (quantity defaults to 1). Adding to a quantity already in the cart adds to it. */
shoppingRouter.post('/cart/items', async (req, res) => {
  const body = parseBody(z.object({ productId: z.number().int().positive(), quantity: quantity.default(1) }), req.body);
  res.json(await cart.addToCart(currentUser(req).id, body.productId, body.quantity, req.lang));
});

shoppingRouter.put('/cart/items/:productId', async (req, res) => {
  const { productId } = parseParams(productIdParam, req.params);
  const body = parseBody(z.object({ quantity }), req.body);
  res.json(await cart.updateCartItem(currentUser(req).id, productId, body.quantity, req.lang));
});

shoppingRouter.delete('/cart/items/:productId', async (req, res) => {
  const { productId } = parseParams(productIdParam, req.params);
  res.json(await cart.removeCartItem(currentUser(req).id, productId, req.lang));
});

shoppingRouter.delete('/cart', async (req, res) => {
  res.json(await cart.clearCart(currentUser(req).id, req.lang));
});

// ---------- Wish list ----------
shoppingRouter.get('/wishlist', async (req, res) => {
  res.json(await wishlist.listWishlist(currentUser(req).id, req.lang));
});

shoppingRouter.post('/wishlist/:productId', async (req, res) => {
  const { productId } = parseParams(productIdParam, req.params);
  res.json(await wishlist.addToWishlist(currentUser(req).id, productId, req.lang));
});

shoppingRouter.delete('/wishlist/:productId', async (req, res) => {
  const { productId } = parseParams(productIdParam, req.params);
  res.json(await wishlist.removeFromWishlist(currentUser(req).id, productId, req.lang));
});

// ---------- Addresses ----------
shoppingRouter.get('/addresses', async (req, res) => {
  res.json(await addressesService.listAddresses(currentUser(req).id));
});

shoppingRouter.post('/addresses', async (req, res) => {
  res.status(201).json(await addressesService.createAddress(currentUser(req).id, parseBody(addressBody, req.body)));
});

shoppingRouter.put('/addresses/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await addressesService.updateAddress(currentUser(req).id, id, parseBody(addressBody, req.body)));
});

shoppingRouter.post('/addresses/:id/default', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await addressesService.makeDefaultAddress(currentUser(req).id, id));
});

shoppingRouter.delete('/addresses/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  await addressesService.deleteAddress(currentUser(req).id, id);
  res.status(204).end();
});

// ---------- Orders ----------
shoppingRouter.post('/orders', async (req, res) => {
  res.status(201).json(await ordersService.checkout(currentUser(req).id, parseBody(checkoutBody, req.body), req.lang));
});

/** The customer's own orders, newest first, one page at a time (10 per page by default). */
shoppingRouter.get('/orders', async (req, res) => {
  const { page, size } = parseParams(z.object(paging(10, 50)), req.query);
  res.json(await ordersService.myOrders(currentUser(req).id, page, size, req.lang));
});

/** One of the customer's orders. Another customer's order answers 404. */
shoppingRouter.get('/orders/:id', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await ordersService.myOrder(currentUser(req).id, id, req.lang));
});

/** Cancels the customer's own order, as long as it has not shipped yet. */
shoppingRouter.post('/orders/:id/cancel', async (req, res) => {
  const { id } = parseParams(idParam, req.params);
  res.json(await ordersService.cancelMyOrder(currentUser(req).id, id, req.lang));
});
