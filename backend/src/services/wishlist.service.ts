import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { categories, products, wishlistItems } from '../db/schema.js';
import { toSummary, type ProductSummaryDto } from '../domain/dto.js';
import { ApiError } from '../http/errors.js';
import type { Lang } from '../i18n/messages.js';
import { requireUser } from './auth.service.js';

/** The wish list as product cards, newest first. Products that are no longer active are left out. */
export async function listWishlist(userId: number, lang: Lang): Promise<ProductSummaryDto[]> {
  const rows = await db
    .select({ product: products, category: categories })
    .from(wishlistItems)
    .innerJoin(products, eq(wishlistItems.productId, products.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(wishlistItems.userId, userId), eq(products.active, true)))
    .orderBy(desc(wishlistItems.createdAt), desc(wishlistItems.id));
  return rows.map((r) => toSummary(r.product, r.category, lang));
}

/** Adding a product that is already on the list changes nothing. */
export async function addToWishlist(userId: number, productId: number, lang: Lang): Promise<ProductSummaryDto[]> {
  await requireUser(userId);
  const p = await db.query.products.findFirst({ where: eq(products.id, productId) });
  if (!p?.active) throw ApiError.notFound('product.notFound');
  await db.insert(wishlistItems).values({ userId, productId }).onConflictDoNothing();
  return listWishlist(userId, lang);
}

export async function removeFromWishlist(userId: number, productId: number, lang: Lang): Promise<ProductSummaryDto[]> {
  await db.delete(wishlistItems).where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)));
  return listWishlist(userId, lang);
}
