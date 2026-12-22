// Stock and the per-item limit are checked here, against the live product data.
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/client.js';
import { cartItems, products, type ProductRow } from '../db/schema.js';
import { euros, FREE_SHIPPING_FROM_CENTS, shippingFor, toCents } from '../domain/money.js';
import { ApiError } from '../http/errors.js';
import { pick } from '../i18n/lang.js';
import type { Lang } from '../i18n/messages.js';
import { requireUser } from './auth.service.js';

export const MAX_QTY_PER_ITEM = 10;

export interface CartItemDto {
  productId: number;
  name: string;
  brand: string;
  imageUrl: string;
  price: number;
  listPrice: number;
  quantity: number;
  stock: number;
  lineTotal: number;
}

export interface CartDto {
  items: CartItemDto[];
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  total: number;
  freeShippingThreshold: number;
}

/**
 * The cart with totals. Totals are worked out in cents from the current prices. Products that
 * are no longer active are removed from the cart as a side effect.
 */
export async function getCart(userId: number, lang: Lang): Promise<CartDto> {
  const rows = await db
    .select({ item: cartItems, product: products })
    .from(cartItems)
    .innerJoin(products, eq(cartItems.productId, products.id))
    .where(eq(cartItems.userId, userId))
    .orderBy(asc(cartItems.id));

  // Products removed from the store drop out of the cart.
  const gone = rows.filter((r) => !r.product.active).map((r) => r.item.id);
  if (gone.length) await db.delete(cartItems).where(inArray(cartItems.id, gone));

  let subtotal = 0;
  let itemCount = 0;
  const items: CartItemDto[] = [];
  for (const { item, product: p } of rows.filter((r) => r.product.active)) {
    const price = toCents(p.price);
    const line = price * item.quantity;
    items.push({
      productId: p.id,
      name: pick(lang, p.name, p.nameDe),
      brand: p.brand,
      imageUrl: p.imageUrl,
      price: euros(price),
      listPrice: euros(toCents(p.listPrice)),
      quantity: item.quantity,
      stock: p.stock,
      lineTotal: euros(line),
    });
    subtotal += line;
    itemCount += item.quantity;
  }
  const shipping = shippingFor(subtotal);
  return {
    items,
    itemCount,
    subtotal: euros(subtotal),
    shippingFee: euros(shipping),
    total: euros(subtotal + shipping),
    freeShippingThreshold: euros(FREE_SHIPPING_FROM_CENTS),
  };
}

/** Loads a product that can be bought. Inactive or missing products answer 404. */
async function activeProduct(productId: number): Promise<ProductRow> {
  const p = await db.query.products.findFirst({ where: eq(products.id, productId) });
  if (!p?.active) throw ApiError.notFound('product.notFound');
  return p;
}

function checkQuantity(p: ProductRow, qty: number, lang: Lang): number {
  if (p.stock <= 0) throw ApiError.badRequest('product.outOfStock', pick(lang, p.name, p.nameDe));
  if (qty > p.stock) throw ApiError.badRequest('product.onlyLeft', p.stock);
  if (qty > MAX_QTY_PER_ITEM) throw ApiError.badRequest('product.maxQuantity', MAX_QTY_PER_ITEM);
  return qty;
}

function findItem(userId: number, productId: number) {
  return db.query.cartItems.findFirst({
    where: and(eq(cartItems.userId, userId), eq(cartItems.productId, productId)),
  });
}

export type CartChange = { type: 'add'; quantity: number } | { type: 'set'; quantity: number } | { type: 'remove' };

/**
 * Checks a cart change without making it, with the same rules as the change itself: the assistant
 * proposes a change and the customer confirms it later. Returns the product and the quantity that
 * would be in the cart afterwards (0 when removed).
 */
export async function previewCartChange(
  userId: number,
  productId: number,
  change: CartChange,
  lang: Lang,
): Promise<{ product: ProductRow; quantity: number }> {
  const existing = await findItem(userId, productId);
  // Only adding can start a new line; changing or removing needs a line that is already there.
  if (change.type !== 'add' && !existing) throw ApiError.notFound('cart.itemMissing');
  const product = await activeProduct(productId);
  if (change.type === 'remove') return { product, quantity: 0 };
  const total = change.type === 'add' ? (existing?.quantity ?? 0) + change.quantity : change.quantity;
  return { product, quantity: checkQuantity(product, total, lang) };
}

/** Adds to the cart. If the product is already there, the quantities are added together. */
export async function addToCart(userId: number, productId: number, quantity: number, lang: Lang): Promise<CartDto> {
  await requireUser(userId);
  const p = await activeProduct(productId);
  const existing = await findItem(userId, productId);
  const qty = checkQuantity(p, (existing?.quantity ?? 0) + quantity, lang);
  await db
    .insert(cartItems)
    .values({ userId, productId, quantity: qty })
    .onConflictDoUpdate({ target: [cartItems.userId, cartItems.productId], set: { quantity: qty } });
  return getCart(userId, lang);
}

export async function updateCartItem(
  userId: number,
  productId: number,
  quantity: number,
  lang: Lang,
): Promise<CartDto> {
  const existing = await findItem(userId, productId);
  if (!existing) throw ApiError.notFound('cart.itemMissing');
  const qty = checkQuantity(await activeProduct(productId), quantity, lang);
  await db.update(cartItems).set({ quantity: qty }).where(eq(cartItems.id, existing.id));
  return getCart(userId, lang);
}

/** Removes one product from the cart. Removing something that is not there is not an error. */
export async function removeCartItem(userId: number, productId: number, lang: Lang): Promise<CartDto> {
  await db.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.productId, productId)));
  return getCart(userId, lang);
}

export async function clearCart(userId: number, lang: Lang): Promise<CartDto> {
  await db.delete(cartItems).where(eq(cartItems.userId, userId));
  return getCart(userId, lang);
}
