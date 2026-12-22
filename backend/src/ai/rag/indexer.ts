import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '../../db/client.js';
import { categories, products, ragChunks, reviews } from '../../db/schema.js';
import { onProductChanged, onReviewsChanged } from '../../domain/events.js';
import { logger } from '../../logger.js';
import { productChunks, reviewChunks, type ChunkDraft } from './documents.js';
import { loadKnowledge, policyChunks } from './knowledge.js';

/*
 * Keeps rag_chunks in step with the shop: products, reviews and the policy documents. Full-text
 * vectors are computed by Postgres (a generated column), so indexing is a plain upsert and runs right
 * after the change. When a vector leg is added, embedding moves to a background job here; callers do
 * not change.
 */

/** The identity of a chunk: source, language and chunk number (the unique key in the table). */
const chunkKey = (c: Pick<ChunkDraft, 'sourceType' | 'sourceId' | 'lang' | 'chunkNo'>) =>
  `${c.sourceType}:${c.sourceId}:${c.lang}:${c.chunkNo}`;

/** Writes the chunks; rows whose text has not changed are left alone. */
async function upsert(exec: Tx, chunks: ChunkDraft[]): Promise<void> {
  for (let i = 0; i < chunks.length; i += 200) {
    await exec
      .insert(ragChunks)
      .values(chunks.slice(i, i + 200))
      .onConflictDoUpdate({
        target: [ragChunks.sourceType, ragChunks.sourceId, ragChunks.lang, ragChunks.chunkNo],
        set: {
          productId: sql`excluded.product_id`,
          title: sql`excluded.title`,
          keywords: sql`excluded.keywords`,
          body: sql`excluded.body`,
          contentHash: sql`excluded.content_hash`,
          updatedAt: sql`now()`,
        },
        setWhere: sql`${ragChunks.contentHash} <> excluded.content_hash`,
      });
  }
}

/** Makes the chunks inside `scope` exactly `chunks`, in one transaction: stale rows go, changed rows are rewritten. */
async function replaceChunks(scope: SQL | undefined, chunks: ChunkDraft[]): Promise<void> {
  await db.transaction(async (tx) => {
    const existing = await tx
      .select({
        id: ragChunks.id,
        sourceType: ragChunks.sourceType,
        sourceId: ragChunks.sourceId,
        lang: ragChunks.lang,
        chunkNo: ragChunks.chunkNo,
      })
      .from(ragChunks)
      .where(scope);
    const wanted = new Set(chunks.map(chunkKey));
    const stale = existing.filter((e) => !wanted.has(chunkKey(e))).map((e) => e.id);
    if (stale.length) await tx.delete(ragChunks).where(inArray(ragChunks.id, stale));
    await upsert(tx, chunks);
  });
}

/** Re-indexes one product; an inactive or deleted product leaves the index. */
export async function indexProduct(productId: number): Promise<void> {
  const [row] = await db
    .select()
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(eq(products.id, productId));
  const chunks = row?.products.active ? productChunks(row.products, row.categories) : [];
  await replaceChunks(and(eq(ragChunks.sourceType, 'PRODUCT'), eq(ragChunks.sourceId, String(productId))), chunks);
}

/** Re-indexes the reviews of one product (a review was written, replaced or deleted). */
export async function indexProductReviews(productId: number): Promise<void> {
  const rows = await db.select().from(reviews).where(eq(reviews.productId, productId));
  await replaceChunks(
    and(eq(ragChunks.sourceType, 'REVIEW'), eq(ragChunks.productId, productId)),
    rows.flatMap(reviewChunks),
  );
}

/** Brings the whole index up to date (startup, tests). Cheap when nothing changed. */
export async function syncSearchIndex(): Promise<{ products: number; reviews: number; policySections: number }> {
  const [productRows, reviewRows] = await Promise.all([
    db
      .select()
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .where(eq(products.active, true)),
    db.select().from(reviews),
  ]);
  const policies = loadKnowledge();
  await replaceChunks(
    eq(ragChunks.sourceType, 'PRODUCT'),
    productRows.flatMap((r) => productChunks(r.products, r.categories)),
  );
  // Reviews of inactive products stay indexed: searches only ever look at active products.
  await replaceChunks(eq(ragChunks.sourceType, 'REVIEW'), reviewRows.flatMap(reviewChunks));
  await replaceChunks(eq(ragChunks.sourceType, 'POLICY'), policyChunks(policies));
  // Each policy section exists in two languages, so the section count is half the number of chunks.
  return { products: productRows.length, reviews: reviewRows.length, policySections: policies.length / 2 };
}

/** Re-indexes products and reviews when they change. Returns a function that stops listening. */
export function startSearchIndexing(): () => void {
  // The next startup sync repairs the index; the change itself has already succeeded.
  const report = (what: string, productId: number) => (err: unknown) =>
    logger.error({ err, productId }, `Could not update the search index (${what})`);
  // Indexing runs in the background; a failure is logged and does not affect the request that changed the data.
  const stopProducts = onProductChanged((productId) => {
    indexProduct(productId).catch(report('product', productId));
  });
  const stopReviews = onReviewsChanged((productId) => {
    indexProductReviews(productId).catch(report('reviews', productId));
  });
  return () => {
    stopProducts();
    stopReviews();
  };
}
