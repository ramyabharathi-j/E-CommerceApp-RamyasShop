import { and, asc, count, desc, eq, lt, ne, sum } from 'drizzle-orm';
import { db } from '../db/client.js';
import { categories, orders, ORDER_STATUSES, products, users } from '../db/schema.js';
import {
  pageOf,
  toSummary,
  toUserDto,
  type OrderDto,
  type PageDto,
  type ProductSummaryDto,
  type UserDto,
} from '../domain/dto.js';
import { euros, toCents } from '../domain/money.js';
import type { Lang } from '../i18n/messages.js';
import { allOrders } from './order.service.js';

export interface AdminStatsDto {
  totalProducts: number;
  totalUsers: number;
  totalOrders: number;
  /** Sum of all orders except cancelled ones. */
  revenue: number;
  /** Number of orders for each status; statuses with no orders show 0. */
  ordersByStatus: Record<string, number>;
  recentOrders: OrderDto[];
  /** Active products with fewer than 10 left in stock, lowest stock first. */
  lowStock: ProductSummaryDto[];
}

export async function stats(lang: Lang): Promise<AdminStatsDto> {
  const [[productCount], [userCount], [orderCount], [revenue], byStatus, recent, low] = await Promise.all([
    db.select({ n: count() }).from(products).where(eq(products.active, true)),
    db.select({ n: count() }).from(users),
    db.select({ n: count() }).from(orders),
    db
      .select({ total: sum(orders.total) })
      .from(orders)
      .where(ne(orders.status, 'CANCELLED')),
    db.select({ status: orders.status, n: count() }).from(orders).groupBy(orders.status),
    allOrders(undefined, 0, 5, lang),
    db
      .select()
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .where(and(eq(products.active, true), lt(products.stock, 10)))
      .orderBy(asc(products.stock), asc(products.id))
      .limit(10),
  ]);

  const ordersByStatus: Record<string, number> = {};
  for (const s of ORDER_STATUSES) ordersByStatus[s] = 0;
  for (const row of byStatus) ordersByStatus[row.status] = row.n;

  return {
    totalProducts: productCount?.n ?? 0,
    totalUsers: userCount?.n ?? 0,
    totalOrders: orderCount?.n ?? 0,
    revenue: euros(toCents(revenue?.total ?? 0)),
    ordersByStatus,
    recentOrders: recent.content,
    lowStock: low.map((r) => toSummary(r.products, r.categories, lang)),
  };
}

export async function listUsers(page: number, size: number): Promise<PageDto<UserDto>> {
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(users)
      .orderBy(desc(users.createdAt), asc(users.id))
      .limit(size)
      .offset(page * size),
    db.select({ n: count() }).from(users),
  ]);
  return pageOf(rows.map(toUserDto), page, size, total?.n ?? 0);
}
