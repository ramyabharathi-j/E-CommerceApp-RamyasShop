import { randomInt } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '../db/client.js';
import {
  addresses,
  cartItems,
  orderItems,
  orders,
  ORDER_STATUSES,
  products,
  users,
  type OrderRow,
  type OrderStatus,
  type PaymentMethod,
} from '../db/schema.js';
import { pageOf, toOrderDto, type OrderDto, type PageDto } from '../domain/dto.js';
import { shippingFor, toCents, toDb } from '../domain/money.js';
import { ApiError } from '../http/errors.js';
import { pick } from '../i18n/lang.js';
import type { Lang } from '../i18n/messages.js';
import { requireUser } from './auth.service.js';

/** "123-4567890-1234567", random and hard to guess. */
function newOrderNumber(): string {
  // randomInt is the cryptographically secure generator, so the number cannot be predicted.
  const part = (digits: number) => String(randomInt(10 ** digits)).padStart(digits, '0');
  return `${100 + randomInt(900)}-${part(7)}-${part(7)}`;
}

/** Builds the API answer for several orders with two extra queries (items, customers), never one per order. */
async function toDtos(tx: Tx | typeof db, rows: OrderRow[], lang: Lang): Promise<OrderDto[]> {
  if (!rows.length) return [];
  const ids = rows.map((o) => o.id);
  const userIds = [...new Set(rows.map((o) => o.userId))];
  const [items, customers] = await Promise.all([
    tx.select().from(orderItems).where(inArray(orderItems.orderId, ids)).orderBy(asc(orderItems.id)),
    tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, userIds)),
  ]);
  const customerById = new Map(customers.map((c) => [c.id, c]));
  return rows.map((o) =>
    toOrderDto(
      o,
      items.filter((i) => i.orderId === o.id),
      customerById.get(o.userId) ?? { name: '', email: '' },
      lang,
    ),
  );
}

async function toDto(tx: Tx | typeof db, row: OrderRow, lang: Lang): Promise<OrderDto> {
  return (await toDtos(tx, [row], lang))[0]!;
}

/**
 * Turns the cart into an order in one transaction: locks the products, checks and takes the stock,
 * snapshots names, prices and the address, and empties the cart. Two shoppers buying the last item
 * at the same moment cannot both get it: the second one waits for the lock and then sees stock 0.
 */
export async function checkout(
  userId: number,
  input: { addressId: number; paymentMethod: PaymentMethod },
  lang: Lang,
): Promise<OrderDto> {
  return db.transaction(async (tx) => {
    await requireUser(userId, tx);
    // The address must belong to the buyer.
    const address = await tx.query.addresses.findFirst({
      where: and(eq(addresses.id, input.addressId), eq(addresses.userId, userId)),
    });
    if (!address) throw ApiError.badRequest('order.badAddress');

    const cart = await tx.select().from(cartItems).where(eq(cartItems.userId, userId)).orderBy(asc(cartItems.id));
    if (!cart.length) throw ApiError.badRequest('order.cartEmpty');

    // Lock in id order, so two checkouts never wait for each other's locks in a circle (deadlock).
    const locked = await tx
      .select()
      .from(products)
      .where(
        inArray(
          products.id,
          cart.map((c) => c.productId),
        ),
      )
      .orderBy(asc(products.id))
      .for('update');
    const byId = new Map(locked.map((p) => [p.id, p]));

    let subtotal = 0;
    const lines = [];
    for (const item of cart) {
      const p = byId.get(item.productId);
      if (!p?.active) throw ApiError.badRequest('order.itemGone');
      if (p.stock < item.quantity) {
        // Stock 0 and "only some left" have their own messages.
        const name = pick(lang, p.name, p.nameDe);
        throw p.stock === 0
          ? ApiError.badRequest('order.itemOutOfStock', name)
          : ApiError.badRequest('order.itemLimited', p.stock, name);
      }
      // Take the stock now, inside the transaction, so it cannot be sold twice.
      await tx
        .update(products)
        .set({ stock: sql`${products.stock} - ${item.quantity}` })
        .where(eq(products.id, p.id));
      const unit = toCents(p.price);
      subtotal += unit * item.quantity;
      // Keep the names and prices as they are now, so the order does not change if the product is edited later.
      lines.push({
        productId: p.id,
        productName: p.name,
        productNameDe: p.nameDe,
        imageUrl: p.imageUrl,
        unitPrice: toDb(unit),
        quantity: item.quantity,
      });
    }
    const shipping = shippingFor(subtotal);

    const [order] = await tx
      .insert(orders)
      .values({
        orderNumber: newOrderNumber(),
        userId,
        paymentMethod: input.paymentMethod,
        // Demo store: card and SEPA payments are simulated as successful; COD is collected on delivery.
        paymentStatus: input.paymentMethod === 'COD' ? 'PENDING' : 'PAID',
        subtotal: toDb(subtotal),
        shippingFee: toDb(shipping),
        total: toDb(subtotal + shipping),
        // Copy the address into the order, so later edits to the address book do not change this order.
        shipFullName: address.fullName,
        shipPhone: address.phone,
        shipLine1: address.line1,
        shipLine2: address.line2,
        shipCity: address.city,
        shipState: address.state,
        shipPostalCode: address.postalCode,
        shipCountry: address.country,
      })
      .returning();
    await tx.insert(orderItems).values(lines.map((l) => ({ ...l, orderId: order!.id })));
    // The cart is emptied only after the order exists.
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    return toDto(tx, order!, lang);
  });
}

async function page(where: SQL | undefined, pageNo: number, size: number, lang: Lang): Promise<PageDto<OrderDto>> {
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(where)
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(size)
      .offset(pageNo * size),
    db.select({ n: count() }).from(orders).where(where),
  ]);
  return pageOf(await toDtos(db, rows, lang), pageNo, size, total?.n ?? 0);
}

export function myOrders(userId: number, pageNo: number, size: number, lang: Lang): Promise<PageDto<OrderDto>> {
  return page(eq(orders.userId, userId), pageNo, size, lang);
}

/** One order of the customer. Another customer's order is reported as not found, so ids cannot be probed. */
export async function myOrder(userId: number, orderId: number, lang: Lang): Promise<OrderDto> {
  const o = await db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.userId, userId)) });
  if (!o) throw ApiError.notFound('order.notFound');
  return toDto(db, o, lang);
}

/** Puts the stock back and refunds a paid order. */
async function applyCancellation(tx: Tx, order: OrderRow): Promise<OrderRow> {
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  for (const item of items) {
    // A line whose product was deleted has productId null; there is no stock to return for it.
    if (item.productId !== null) {
      await tx
        .update(products)
        .set({ stock: sql`${products.stock} + ${item.quantity}` })
        .where(eq(products.id, item.productId));
    }
  }
  // A paid order becomes REFUNDED; a cash-on-delivery order keeps its payment status.
  const [updated] = await tx
    .update(orders)
    .set({
      status: 'CANCELLED',
      paymentStatus: order.paymentStatus === 'PAID' ? 'REFUNDED' : order.paymentStatus,
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id))
    .returning();
  return updated!;
}

/** The order row, locked until the transaction ends, so it cannot be cancelled twice at the same time. */
async function lockOrder(tx: Tx, where: SQL | undefined): Promise<OrderRow> {
  const [o] = await tx.select().from(orders).where(where).for('update');
  if (!o) throw ApiError.notFound('order.notFound');
  return o;
}

/** Customers may cancel an order only until it ships. Throws the reason when they may not. */
export function checkCustomerMayCancel(status: OrderStatus): void {
  if (status === 'CANCELLED') throw ApiError.badRequest('order.final.CANCELLED');
  if (status !== 'PLACED') throw ApiError.badRequest('order.alreadyShipped');
}

export async function cancelMyOrder(userId: number, orderId: number, lang: Lang): Promise<OrderDto> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, and(eq(orders.id, orderId), eq(orders.userId, userId)));
    checkCustomerMayCancel(order.status);
    return toDto(tx, await applyCancellation(tx, order), lang);
  });
}

// ---------- Admin ----------

export function allOrders(status: OrderStatus | undefined, pageNo: number, size: number, lang: Lang) {
  return page(status ? eq(orders.status, status) : undefined, pageNo, size, lang);
}

/** Status moves forward only (placed → shipped → out for delivery → delivered); cancelling is always allowed until the end. */
export async function updateOrderStatus(orderId: number, next: OrderStatus, lang: Lang): Promise<OrderDto> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, eq(orders.id, orderId));
    const current = order.status;
    if (current === next) return toDto(tx, order, lang);
    // Cancelled and delivered orders are final.
    if (current === 'CANCELLED' || current === 'DELIVERED') throw ApiError.badRequest(`order.final.${current}`);
    if (next === 'CANCELLED') return toDto(tx, await applyCancellation(tx, order), lang);
    // ORDER_STATUSES is listed in pipeline order, so a smaller index means an earlier step.
    if (ORDER_STATUSES.indexOf(next) < ORDER_STATUSES.indexOf(current)) throw ApiError.badRequest('order.onlyForward');

    const [updated] = await tx
      .update(orders)
      .set({
        status: next,
        // Cash on delivery is paid when the parcel arrives.
        paymentStatus: next === 'DELIVERED' && order.paymentMethod === 'COD' ? 'PAID' : order.paymentStatus,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId))
      .returning();
    return toDto(tx, updated!, lang);
  });
}
