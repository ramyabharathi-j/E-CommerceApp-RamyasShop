import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { AuthUser } from '../../auth/jwt.js';
import { db } from '../../db/client.js';
import { aiActions, orderItems, orders, products, type AiActionRow } from '../../db/schema.js';
import type { OrderDto, ProductSummaryDto } from '../../domain/dto.js';
import { euros, toCents } from '../../domain/money.js';
import { ApiError } from '../../http/errors.js';
import { pick } from '../../i18n/lang.js';
import type { Lang } from '../../i18n/messages.js';
import * as cart from '../../services/cart.service.js';
import * as ordersService from '../../services/order.service.js';
import * as wishlist from '../../services/wishlist.service.js';
import type { ActionCard } from '../runtime/events.js';

/*
 * Confirm before write (docs/AI_AGENTS_PLAN.md section 6). An agent can only *propose* a change: the
 * proposal is checked against the same rules as the change itself and stored as a pending action.
 * The customer's click confirms it, and only then does the normal service (cart, wish list, order)
 * run, with the customer's own identity. The model takes no part in confirming.
 */

/** A proposal nobody answers expires; it is never carried out after that. */
export const ACTION_TTL_MS = 10 * 60 * 1000;

export type Proposal =
  | { type: 'CART_ADD'; productId: number; quantity: number }
  | { type: 'CART_SET_QUANTITY'; productId: number; quantity: number }
  | { type: 'CART_REMOVE'; productId: number }
  | { type: 'MOVE_TO_WISHLIST'; productId: number }
  | { type: 'CANCEL_ORDER'; orderId: number };

export interface ConfirmResult {
  action: ActionCard;
  /** The changed data, so the page can update at once. */
  cart?: cart.CartDto;
  wishlist?: ProductSummaryDto[];
  order?: OrderDto;
}

/** Throws the same error the change itself would throw (out of stock, order already shipped, …). */
async function check(user: AuthUser, p: Proposal, lang: Lang): Promise<void> {
  switch (p.type) {
    case 'CART_ADD':
      await cart.previewCartChange(user.id, p.productId, { type: 'add', quantity: p.quantity }, lang);
      return;
    case 'CART_SET_QUANTITY':
      await cart.previewCartChange(user.id, p.productId, { type: 'set', quantity: p.quantity }, lang);
      return;
    case 'CART_REMOVE':
      await cart.previewCartChange(user.id, p.productId, { type: 'remove' }, lang);
      return;
    case 'MOVE_TO_WISHLIST': {
      const product = await db.query.products.findFirst({ where: eq(products.id, p.productId) });
      if (!product?.active) throw ApiError.notFound('product.notFound');
      return;
    }
    case 'CANCEL_ORDER': {
      // Only the customer's own order can be proposed for cancellation.
      const order = await db.query.orders.findFirst({
        where: and(eq(orders.id, p.orderId), eq(orders.userId, user.id)),
      });
      if (!order) throw ApiError.notFound('order.notFound');
      ordersService.checkCustomerMayCancel(order.status);
      return;
    }
  }
}

export async function propose(user: AuthUser, conversationId: string, p: Proposal, lang: Lang): Promise<ActionCard> {
  await check(user, p, lang);
  const [row] = await db
    .insert(aiActions)
    .values({
      userId: user.id,
      conversationId,
      type: p.type,
      productId: 'productId' in p ? p.productId : null,
      quantity: 'quantity' in p ? p.quantity : null,
      orderId: 'orderId' in p ? p.orderId : null,
      expiresAt: new Date(Date.now() + ACTION_TTL_MS),
    })
    .returning();
  const [card] = await toCards([row!], lang);
  return card!;
}

/** The cards for stored actions, in the order of `rows`, with live names and prices. */
async function toCards(rows: AiActionRow[], lang: Lang): Promise<ActionCard[]> {
  const productIds = [...new Set(rows.flatMap((r) => (r.productId === null ? [] : [r.productId])))];
  const orderIds = [...new Set(rows.flatMap((r) => (r.orderId === null ? [] : [r.orderId])))];
  // Three queries, each run only when it has something to look up: products, orders, and item counts per order.
  const [productRows, orderRows, itemCounts] = await Promise.all([
    productIds.length ? db.select().from(products).where(inArray(products.id, productIds)) : [],
    orderIds.length ? db.select().from(orders).where(inArray(orders.id, orderIds)) : [],
    orderIds.length
      ? db
          .select({ orderId: orderItems.orderId, n: sql<number>`sum(${orderItems.quantity})::int` })
          .from(orderItems)
          .where(inArray(orderItems.orderId, orderIds))
          .groupBy(orderItems.orderId)
      : [],
  ]);
  const productById = new Map(productRows.map((p) => [p.id, p]));
  const orderById = new Map(orderRows.map((o) => [o.id, o]));
  const countByOrder = new Map(itemCounts.map((c) => [c.orderId, c.n]));
  const now = Date.now();

  return rows.map((r) => {
    const p = r.productId === null ? undefined : productById.get(r.productId);
    const o = r.orderId === null ? undefined : orderById.get(r.orderId);
    return {
      id: r.id,
      type: r.type,
      // A card still waiting after its time limit is shown as EXPIRED, even though the row still says PENDING.
      status: r.status === 'PENDING' && r.expiresAt.getTime() <= now ? 'EXPIRED' : r.status,
      expiresAt: r.expiresAt.toISOString(),
      ...(p && {
        product: { id: p.id, name: pick(lang, p.name, p.nameDe), imageUrl: p.imageUrl, price: euros(toCents(p.price)) },
      }),
      ...(r.quantity !== null && { quantity: r.quantity }),
      ...(o && {
        order: {
          id: o.id,
          orderNumber: o.orderNumber,
          total: euros(toCents(o.total)),
          itemCount: countByOrder.get(o.id) ?? 0,
          paid: o.paymentStatus === 'PAID',
        },
      }),
    };
  });
}

/** The customer's own actions, in the order of `ids`; ids of other customers are left out. */
export async function actionCards(ids: string[], userId: number | undefined, lang: Lang): Promise<ActionCard[]> {
  if (!ids.length || userId === undefined) return [];
  const rows = await db
    .select()
    .from(aiActions)
    .where(and(inArray(aiActions.id, ids), eq(aiActions.userId, userId)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return toCards(
    ids.flatMap((id) => byId.get(id) ?? []),
    lang,
  );
}

/** Why an action can no longer be confirmed or dismissed. */
async function notPending(user: AuthUser, id: string): Promise<ApiError> {
  const row = await db.query.aiActions.findFirst({ where: and(eq(aiActions.id, id), eq(aiActions.userId, user.id)) });
  if (!row) return ApiError.notFound();
  return row.status === 'PENDING' ? ApiError.conflict('ai.action.expired') : ApiError.conflict('ai.action.decided');
}

/** Returns the value, or throws when a field that must be set is missing (a corrupt action). */
const required = (value: number | null): number => {
  if (value === null) throw new Error('Incomplete action');
  return value;
};

async function execute(userId: number, a: AiActionRow, lang: Lang): Promise<Omit<ConfirmResult, 'action'>> {
  switch (a.type) {
    case 'CART_ADD':
      return { cart: await cart.addToCart(userId, required(a.productId), required(a.quantity), lang) };
    case 'CART_SET_QUANTITY':
      return { cart: await cart.updateCartItem(userId, required(a.productId), required(a.quantity), lang) };
    case 'CART_REMOVE':
      return { cart: await cart.removeCartItem(userId, required(a.productId), lang) };
    case 'MOVE_TO_WISHLIST': {
      const list = await wishlist.addToWishlist(userId, required(a.productId), lang);
      return { wishlist: list, cart: await cart.removeCartItem(userId, required(a.productId), lang) };
    }
    case 'CANCEL_ORDER':
      return { order: await ordersService.cancelMyOrder(userId, required(a.orderId), lang) };
  }
}

/**
 * Carries out a pending action. Claiming it is one UPDATE, so a double click cannot run it twice.
 * If the shop's rules refuse the change now (sold out meanwhile, order shipped), the action is marked
 * FAILED and the reason goes back to the customer.
 */
export async function confirmAction(user: AuthUser, id: string, lang: Lang): Promise<ConfirmResult> {
  const [claimed] = await db
    .update(aiActions)
    .set({ status: 'CONFIRMED', decidedAt: new Date() })
    .where(
      and(
        eq(aiActions.id, id),
        eq(aiActions.userId, user.id),
        eq(aiActions.status, 'PENDING'),
        gt(aiActions.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!claimed) throw await notPending(user, id);
  try {
    const result = await execute(user.id, claimed, lang);
    const [card] = await toCards([claimed], lang);
    return { action: card!, ...result };
  } catch (err) {
    // A rule said no: the action is spent. Anything else (database down): it may be tried again.
    await db
      .update(aiActions)
      .set(err instanceof ApiError ? { status: 'FAILED' } : { status: 'PENDING', decidedAt: null })
      .where(eq(aiActions.id, id));
    throw err;
  }
}

export async function dismissAction(user: AuthUser, id: string, lang: Lang): Promise<ActionCard> {
  const [row] = await db
    .update(aiActions)
    .set({ status: 'DISMISSED', decidedAt: new Date() })
    .where(and(eq(aiActions.id, id), eq(aiActions.userId, user.id), eq(aiActions.status, 'PENDING')))
    .returning();
  if (!row) throw await notPending(user, id);
  const [card] = await toCards([row], lang);
  return card!;
}
