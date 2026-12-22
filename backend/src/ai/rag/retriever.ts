import { and, desc, eq, gte, ilike, inArray, lte, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { categories, products, ragChunks, type RagSourceType } from '../../db/schema.js';
import { toCents, toDb } from '../../domain/money.js';
import { likePattern } from '../../services/catalog.service.js';

/*
 * Retrieval: products for the shopping assistant, and text passages (product texts, reviews,
 * policies) for the Q&A and FAQ agents. Each "leg" ranks its own way; reciprocal rank fusion merges them.
 * Today: Postgres full text (stemmed, English and German) and a substring leg for German compound
 * words. A vector leg (pgvector + a multilingual embedding model, docs/AI_AGENTS_PLAN.md section 7)
 * plugs into LEGS without changing the tools or agents. Hard filters always run on the live
 * products table, so price, rating and stock are never stale.
 */

export interface ProductQuery {
  /** Search terms; the agent supplies them in both English and German, with synonyms. */
  keywords: string[];
  categorySlug?: string;
  brands?: string[];
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  inStockOnly?: boolean;
  excludeIds?: number[];
}

export interface RetrievalLeg {
  readonly name: string;
  /** Product ids, best first; at most `depth`. */
  search(query: ProductQuery, depth: number): Promise<number[]>;
}

/** How many candidates each leg contributes before the lists are merged. */
const LEG_DEPTH = 40;

/** Filters on the live catalog, shared by every leg. Expects products joined with categories. */
function catalogFilters(q: ProductQuery): SQL[] {
  const where: SQL[] = [eq(products.active, true)];
  if (q.categorySlug) where.push(eq(categories.slug, q.categorySlug));
  if (q.brands?.length) where.push(inArray(products.brand, q.brands));
  if (q.minPrice !== undefined) where.push(gte(products.price, toDb(toCents(q.minPrice))));
  if (q.maxPrice !== undefined) where.push(lte(products.price, toDb(toCents(q.maxPrice))));
  if (q.minRating !== undefined) where.push(gte(products.rating, q.minRating));
  if (q.inStockOnly) where.push(sql`${products.stock} > 0`);
  if (q.excludeIds?.length) where.push(notInArray(products.id, q.excludeIds));
  return where;
}

/** Keywords as search phrases: trimmed, without duplicates, at most 16. */
export function cleanKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keywords) {
    const k = raw.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (k && !seen.has(k.toLowerCase())) {
      seen.add(k.toLowerCase());
      out.push(k);
    }
  }
  return out.slice(0, 16);
}

function keywordQuery(terms: string[]): SQL {
  const tsquery = (config: 'english' | 'german') =>
    sql.join(
      terms.map((t) => sql`plainto_tsquery(${sql.raw(`'${config}'`)}::regconfig, ${t})`),
      sql` || `,
    );
  return sql`(case when ${ragChunks.lang} = 'de' then ${tsquery('german')} else ${tsquery('english')} end)`;
}

/** Single words of four letters or more, for substring matching inside German compound words. */
function substringWords(keywords: string[]): string[] {
  return [
    ...new Set(
      cleanKeywords(keywords)
        .flatMap((k) => k.toLowerCase().split(' '))
        .filter((w) => w.length >= 4),
    ),
  ].slice(0, 16);
}

/**
 * Full text: any keyword may match (OR); within a keyword all words must match. Each chunk is
 * searched with the stemming of its own language, so "Kopfhörer" matches German text and
 * "headphones" English text. Products matching more and rarer terms rank higher.
 */
export const fullTextLeg: RetrievalLeg = {
  name: 'full-text',
  async search(q, depth) {
    const terms = cleanKeywords(q.keywords);
    if (!terms.length) return [];
    const query = keywordQuery(terms);
    // Each product gets the best score of any of its chunks.
    const score = sql<number>`max(ts_rank_cd(${ragChunks.tsv}, ${query}, 32))`;
    const rows = await db
      .select({ id: ragChunks.productId, score })
      .from(ragChunks)
      .innerJoin(products, eq(products.id, ragChunks.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(ragChunks.sourceType, 'PRODUCT'), sql`${ragChunks.tsv} @@ ${query}`, ...catalogFilters(q)))
      .groupBy(ragChunks.productId)
      .orderBy(desc(score), ragChunks.productId)
      .limit(depth);
    return rows.flatMap((r) => (r.id === null ? [] : [r.id]));
  },
};

/**
 * Full text cannot find "Kaffee" inside "Filterkaffeemaschine": German glues words together. This
 * leg matches single words of four letters or more inside product names (trigram index), ranked by
 * how many of them a name contains.
 */
export const substringLeg: RetrievalLeg = {
  name: 'substring',
  async search(q, depth) {
    const words = substringWords(q.keywords);
    if (!words.length) return [];
    const matched = sql.join(
      words.map((w) => sql`(${ragChunks.title} ilike ${likePattern(w)})::int`),
      sql` + `,
    );
    const score = sql<number>`max(${matched})`;
    const rows = await db
      .select({ id: ragChunks.productId, score })
      .from(ragChunks)
      .innerJoin(products, eq(products.id, ragChunks.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(
        and(
          eq(ragChunks.sourceType, 'PRODUCT'),
          or(...words.map((w) => ilike(ragChunks.title, likePattern(w)))),
          ...catalogFilters(q),
        ),
      )
      .groupBy(ragChunks.productId)
      .orderBy(desc(score), ragChunks.productId)
      .limit(depth);
    return rows.flatMap((r) => (r.id === null ? [] : [r.id]));
  },
};

/** No keywords ("show me toys under 20 €"): the best-rated products that pass the filters. */
export const browseLeg: RetrievalLeg = {
  name: 'browse',
  async search(q, depth) {
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(...catalogFilters(q)))
      .orderBy(desc(products.rating), desc(products.reviewCount), products.id)
      .limit(depth);
    return rows.map((r) => r.id);
  },
};

/** Legs used for keyword searches. Add the vector leg here. */
const LEGS: readonly RetrievalLeg[] = [fullTextLeg, substringLeg];

/**
 * Reciprocal rank fusion: score = sum of 1 / (k + rank) over the lists an id appears in. An id
 * ranked high in several lists rises to the top; ties are broken by the smaller id.
 */
export function reciprocalRankFusion(lists: number[][], k = 60): number[] {
  const scores = new Map<number, number>();
  for (const list of lists) {
    list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)));
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
}

/** Ids of the products that best match the query, best first. */
export async function retrieveProducts(q: ProductQuery, limit: number): Promise<number[]> {
  if (!cleanKeywords(q.keywords).length) return browseLeg.search(q, limit);
  const lists = await Promise.all(LEGS.map((leg) => leg.search(q, LEG_DEPTH)));
  return reciprocalRankFusion(lists).slice(0, limit);
}

// ---------- Passages: text that answers a question about one product, or about the shop ----------

export interface PassageQuery {
  /** Search terms in English and German, with synonyms. */
  keywords: string[];
  sourceTypes: RagSourceType[];
  /** Only chunks that belong to this product. */
  productId?: number;
}

export interface Passage {
  sourceType: RagSourceType;
  sourceId: string;
  lang: 'en' | 'de';
  chunkNo: number;
  title: string;
  keywords: string;
  body: string;
}

function passageScope(q: PassageQuery): SQL[] {
  const where = [inArray(ragChunks.sourceType, q.sourceTypes)];
  if (q.productId !== undefined) where.push(eq(ragChunks.productId, q.productId));
  return where;
}

/** Chunk ids ranked by full text. */
async function passagesByFullText(q: PassageQuery, depth: number): Promise<number[]> {
  const terms = cleanKeywords(q.keywords);
  if (!terms.length) return [];
  const query = keywordQuery(terms);
  const score = sql<number>`ts_rank_cd(${ragChunks.tsv}, ${query}, 32)`;
  const rows = await db
    .select({ id: ragChunks.id })
    .from(ragChunks)
    .where(and(...passageScope(q), sql`${ragChunks.tsv} @@ ${query}`))
    .orderBy(desc(score), ragChunks.id)
    .limit(depth);
  return rows.map((r) => r.id);
}

/**
 * Chunk ids ranked by how many search words appear anywhere in their text ("Akku" inside
 * "Akkulaufzeit"). The scope is small (one product's texts, or the policies), so no index is needed.
 */
async function passagesBySubstring(q: PassageQuery, depth: number): Promise<number[]> {
  const words = substringWords(q.keywords);
  if (!words.length) return [];
  const text = sql`(${ragChunks.title} || ' ' || ${ragChunks.keywords} || ' ' || ${ragChunks.body})`;
  const matched = sql<number>`(${sql.join(
    words.map((w) => sql`(${text} ilike ${likePattern(w)})::int`),
    sql` + `,
  )})`;
  const rows = await db
    .select({ id: ragChunks.id })
    .from(ragChunks)
    .where(and(...passageScope(q), sql`${matched} > 0`))
    .orderBy(desc(matched), ragChunks.id)
    .limit(depth);
  return rows.map((r) => r.id);
}

/** The passages that best match the keywords, best first. Several languages of one text may both match. */
export async function retrievePassages(q: PassageQuery, limit: number): Promise<Passage[]> {
  const lists = await Promise.all([passagesByFullText(q, LEG_DEPTH), passagesBySubstring(q, LEG_DEPTH)]);
  const ids = reciprocalRankFusion(lists).slice(0, limit);
  if (!ids.length) return [];
  const rows = await db
    .select({
      id: ragChunks.id,
      sourceType: ragChunks.sourceType,
      sourceId: ragChunks.sourceId,
      lang: ragChunks.lang,
      chunkNo: ragChunks.chunkNo,
      title: ragChunks.title,
      keywords: ragChunks.keywords,
      body: ragChunks.body,
    })
    .from(ragChunks)
    .where(inArray(ragChunks.id, ids));
  // Put the rows back in ranking order (the database does not return them in that order).
  const byId = new Map(rows.map(({ id, ...passage }) => [id, passage]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** All sections of one policy document in one language, in order ("returns"). */
export async function policyDocument(doc: string, lang: 'en' | 'de'): Promise<Passage[]> {
  return db
    .select({
      sourceType: ragChunks.sourceType,
      sourceId: ragChunks.sourceId,
      lang: ragChunks.lang,
      chunkNo: ragChunks.chunkNo,
      title: ragChunks.title,
      keywords: ragChunks.keywords,
      body: ragChunks.body,
    })
    .from(ragChunks)
    .where(and(eq(ragChunks.sourceType, 'POLICY'), eq(ragChunks.sourceId, doc), eq(ragChunks.lang, lang)))
    .orderBy(ragChunks.chunkNo);
}

/** A key that identifies one text (source and chunk), whatever its language. */
const passageKey = (p: Pick<Passage, 'sourceType' | 'sourceId' | 'chunkNo'>) =>
  `${p.sourceType}:${p.sourceId}:${p.chunkNo}`;

/**
 * Each text once, in the reader's language where that version exists: a German question may match
 * the English version of a review, and the German version is then returned in its place. Texts that
 * exist in one language only (most customer reviews) stay as they are. Keeps the ranking.
 */
export async function preferLanguage(passages: Passage[], lang: 'en' | 'de'): Promise<Passage[]> {
  // Remove duplicates (the same text can match in both languages), keeping the first occurrence.
  const unique = [...new Map(passages.map((p) => [passageKey(p), p])).values()];
  const missing = unique.filter((p) => p.lang !== lang);
  if (!missing.length) return unique;
  const translations = await db
    .select({
      sourceType: ragChunks.sourceType,
      sourceId: ragChunks.sourceId,
      lang: ragChunks.lang,
      chunkNo: ragChunks.chunkNo,
      title: ragChunks.title,
      keywords: ragChunks.keywords,
      body: ragChunks.body,
    })
    .from(ragChunks)
    .where(
      and(
        eq(ragChunks.lang, lang),
        or(
          ...missing.map((p) =>
            and(
              eq(ragChunks.sourceType, p.sourceType),
              eq(ragChunks.sourceId, p.sourceId),
              eq(ragChunks.chunkNo, p.chunkNo),
            ),
          ),
        ),
      ),
    );
  const byKey = new Map(translations.map((t) => [passageKey(t), t]));
  return unique.map((p) => byKey.get(passageKey(p)) ?? p);
}
