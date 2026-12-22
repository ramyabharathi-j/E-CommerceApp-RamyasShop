import { and, asc, count, desc, eq, ne } from 'drizzle-orm';
import type { AuthUser } from '../auth/jwt.js';
import { db, type Tx } from '../db/client.js';
import { orderItems, orders, products, reviews, users } from '../db/schema.js';
import { pageOf, toReviewDto, type PageDto, type ReviewDto } from '../domain/dto.js';
import { emitReviewsChanged } from '../domain/events.js';
import { ApiError } from '../http/errors.js';
import type { Lang } from '../i18n/messages.js';
import { requireUser } from './auth.service.js';

export interface ReviewSummaryDto {
  average: number;
  total: number;
  distribution: Record<string, number>;
}

export async function listReviews(
  productId: number,
  page: number,
  size: number,
  lang: Lang,
): Promise<PageDto<ReviewDto>> {
  const [rows, [total]] = await Promise.all([
    db
      .select({ review: reviews, userName: users.name })
      .from(reviews)
      .innerJoin(users, eq(reviews.userId, users.id))
      .where(eq(reviews.productId, productId))
      .orderBy(desc(reviews.createdAt), asc(reviews.id))
      .limit(size)
      .offset(page * size),
    db.select({ n: count() }).from(reviews).where(eq(reviews.productId, productId)),
  ]);
  return pageOf(
    rows.map((r) => toReviewDto(r.review, r.userName, lang)),
    page,
    size,
    total?.n ?? 0,
  );
}

async function distribution(tx: Tx | typeof db, productId: number): Promise<Map<number, number>> {
  const rows = await tx
    .select({ rating: reviews.rating, n: count() })
    .from(reviews)
    .where(eq(reviews.productId, productId))
    .groupBy(reviews.rating);
  return new Map(rows.map((r) => [r.rating, r.n]));
}

export async function reviewSummary(productId: number): Promise<ReviewSummaryDto> {
  const product = await db.query.products.findFirst({ where: eq(products.id, productId) });
  if (!product) throw ApiError.notFound('product.notFound');
  const dist = await distribution(db, productId);
  const out: Record<string, number> = {};
  // Build the keys "5" down to "1", so the summary lists the highest stars first.
  for (let star = 5; star >= 1; star--) out[star] = dist.get(star) ?? 0;
  return { average: product.rating, total: product.reviewCount, distribution: out };
}

/**
 * Keeps the product's average rating and review count in step with its reviews. The average is
 * rounded to one decimal place and stored on the product, so lists can sort by it cheaply.
 */
async function recalculate(tx: Tx, productId: number): Promise<void> {
  let total = 0;
  let sum = 0;
  for (const [rating, n] of await distribution(tx, productId)) {
    total += n;
    sum += rating * n;
  }
  const rating = total === 0 ? 0 : Math.round((sum * 10) / total) / 10;
  await tx.update(products).set({ reviewCount: total, rating }).where(eq(products.id, productId));
}

/** One review per customer and product: posting again replaces the earlier review. */
export async function upsertReview(
  userId: number,
  productId: number,
  input: { rating: number; title: string | null; comment: string },
  lang: Lang,
): Promise<ReviewDto> {
  const saved = await db.transaction(async (tx) => {
    const product = await tx.query.products.findFirst({ where: eq(products.id, productId) });
    if (!product?.active) throw ApiError.notFound('product.notFound');
    const user = await requireUser(userId, tx);

    // A review counts as "verified" when the customer has bought this product in an order that was not cancelled.
    const [bought] = await tx
      .select({ n: count() })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(eq(orders.userId, userId), eq(orderItems.productId, productId), ne(orders.status, 'CANCELLED')));

    const values = {
      rating: input.rating,
      title: input.title,
      comment: input.comment,
      // Customer reviews are shown in the language they were written in.
      titleDe: null,
      commentDe: null,
      verifiedPurchase: (bought?.n ?? 0) > 0,
      createdAt: new Date(),
    };
    // The unique (product, user) index makes this an update when the customer already reviewed the product.
    const [review] = await tx
      .insert(reviews)
      .values({ productId, userId, ...values })
      .onConflictDoUpdate({ target: [reviews.productId, reviews.userId], set: values })
      .returning();
    await recalculate(tx, productId);
    return toReviewDto(review!, user.name, lang);
  });
  // Sent after the transaction has committed, so listeners see the saved review.
  emitReviewsChanged(productId);
  return saved;
}

/** Deletes a review. Its author or an admin may delete it; anyone else gets 403. */
export async function deleteReview(user: AuthUser, reviewId: number): Promise<void> {
  const productId = await db.transaction(async (tx) => {
    const review = await tx.query.reviews.findFirst({ where: eq(reviews.id, reviewId) });
    if (!review) throw ApiError.notFound('review.notFound');
    if (user.role !== 'ADMIN' && review.userId !== user.id) throw ApiError.forbidden('review.notYours');
    await tx.delete(reviews).where(eq(reviews.id, reviewId));
    await recalculate(tx, review.productId);
    return review.productId;
  });
  emitReviewsChanged(productId);
}
