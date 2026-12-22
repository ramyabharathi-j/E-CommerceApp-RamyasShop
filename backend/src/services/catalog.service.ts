import { and, asc, count, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db/client.js';
import { cartItems, categories, products, wishlistItems, type ProductRow } from '../db/schema.js';
import {
  pageOf,
  toAdminProductDto,
  toCategoryDto,
  toProductDto,
  toSummary,
  type AdminProductDto,
  type CategoryDto,
  type PageDto,
  type ProductDto,
  type ProductSummaryDto,
} from '../domain/dto.js';
import { emitProductChanged } from '../domain/events.js';
import { discountPercent, toCents, toDb } from '../domain/money.js';
import { ApiError } from '../http/errors.js';
import type { Lang } from '../i18n/messages.js';

export const MAX_PAGE_SIZE = 48;

export const SORTS = ['featured', 'price_asc', 'price_desc', 'rating', 'newest', 'discount'] as const;
export type Sort = (typeof SORTS)[number];

/** Everything the search form can ask for. Only set fields are used as filters. */
export interface SearchQuery {
  q?: string;
  category?: string;
  brands: string[];
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  inStock: boolean;
  sort: string;
  page: number;
  size: number;
  /** The admin list shows inactive products too; the shop does not. */
  includeInactive: boolean;
}

export async function listCategories(lang: Lang): Promise<CategoryDto[]> {
  const rows = await db.select().from(categories).orderBy(asc(categories.id));
  return rows.map((c) => toCategoryDto(c, lang));
}

/** Escapes % and _ so a search for "50%" means the text "50%". */
export const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The ORDER BY clauses for a sort choice. The product id breaks ties so the paging is stable. */
function orderFor(sort: string): SQL[] {
  const tiebreak = asc(products.id);
  switch (sort) {
    case 'price_asc':
      return [asc(products.price), tiebreak];
    case 'price_desc':
      return [desc(products.price), tiebreak];
    case 'rating':
      return [desc(products.rating), desc(products.reviewCount), tiebreak];
    case 'newest':
      return [desc(products.createdAt), tiebreak];
    case 'discount':
      return [desc(products.discountPercent), tiebreak];
    default: // "featured": most reviewed first
      return [desc(products.reviewCount), desc(products.rating), tiebreak];
  }
}

function filters(q: SearchQuery): SQL | undefined {
  const where: (SQL | undefined)[] = [];
  if (!q.includeInactive) where.push(eq(products.active, true));
  if (q.q?.trim()) {
    // Every word must appear somewhere: name, brand, description or category, in either language.
    for (const term of q.q.trim().toLowerCase().split(/\s+/)) {
      const like = likePattern(term);
      where.push(
        or(
          ilike(products.name, like),
          ilike(products.nameDe, like),
          ilike(products.brand, like),
          ilike(products.description, like),
          ilike(products.descriptionDe, like),
          ilike(categories.name, like),
          ilike(categories.nameDe, like),
        ),
      );
    }
  }
  if (q.category) where.push(eq(categories.slug, q.category));
  if (q.brands.length) where.push(inArray(products.brand, q.brands));
  // Prices are compared as cents-precise text, the same form they are stored in.
  if (q.minPrice !== undefined) where.push(gte(products.price, toDb(toCents(q.minPrice))));
  if (q.maxPrice !== undefined) where.push(lte(products.price, toDb(toCents(q.maxPrice))));
  if (q.minRating !== undefined) where.push(gte(products.rating, q.minRating));
  if (q.inStock) where.push(sql`${products.stock} > 0`);
  return and(...where);
}

export async function search(q: SearchQuery, lang: Lang): Promise<PageDto<ProductSummaryDto>> {
  const where = filters(q);
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .where(where)
      .orderBy(...orderFor(q.sort))
      .limit(q.size)
      .offset(q.page * q.size),
    db.select({ n: count() }).from(products).innerJoin(categories, eq(products.categoryId, categories.id)).where(where),
  ]);
  return pageOf(
    rows.map((r) => toSummary(r.products, r.categories, lang)),
    q.page,
    q.size,
    total?.n ?? 0,
  );
}

/** Products in the given order; unknown and inactive ones are skipped ("your browsing history"). */
export async function byIds(ids: number[], lang: Lang): Promise<ProductSummaryDto[]> {
  // Remove duplicates and cap the list; the answer keeps the order the ids were asked in.
  const wanted = [...new Set(ids)].slice(0, MAX_PAGE_SIZE);
  if (!wanted.length) return [];
  const rows = await db
    .select()
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(inArray(products.id, wanted), eq(products.active, true)));
  const byId = new Map(rows.map((r) => [r.products.id, r]));
  return wanted.flatMap((id) => {
    const r = byId.get(id);
    return r ? [toSummary(r.products, r.categories, lang)] : [];
  });
}

/** Loads a product together with its category; a missing product answers 404. */
async function findWithCategory(id: number) {
  const [row] = await db
    .select()
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(eq(products.id, id));
  if (!row) throw ApiError.notFound('product.notFound');
  return row;
}

/** One product for the shop's product page. Inactive products are not shown. */
export async function getProduct(id: number, lang: Lang): Promise<ProductDto> {
  const row = await findWithCategory(id);
  if (!row.products.active) throw ApiError.notFound('product.notFound');
  return toProductDto(row.products, row.categories, lang);
}

export async function getProductForAdmin(id: number): Promise<AdminProductDto> {
  const row = await findWithCategory(id);
  return toAdminProductDto(row.products, row.categories);
}

/** Up to 8 other active products from the same category, best rated first (shown on the product page). */
export async function related(id: number, lang: Lang): Promise<ProductSummaryDto[]> {
  const { products: p } = await findWithCategory(id);
  const rows = await db
    .select()
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.categoryId, p.categoryId), ne(products.id, id), eq(products.active, true)))
    .orderBy(desc(products.rating), desc(products.reviewCount), asc(products.id))
    .limit(8);
  return rows.map((r) => toSummary(r.products, r.categories, lang));
}

export async function brands(categorySlug: string | undefined): Promise<string[]> {
  const rows = await db
    .selectDistinct({ brand: products.brand })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.active, true), categorySlug ? eq(categories.slug, categorySlug) : undefined))
    .orderBy(asc(products.brand));
  return rows.map((r) => r.brand);
}

// ---------- Admin ----------

export interface ProductInput {
  name: string;
  nameDe: string | null;
  description: string | null;
  descriptionDe: string | null;
  brand: string;
  price: number;
  /** null when the list price was left empty: the price is then used as the list price. */
  listPrice: number | null;
  stock: number;
  imageUrl: string;
  images: string[];
  features: string[];
  featuresDe: string[];
  categoryId: number;
  active: boolean;
}

const clean = (values: string[]) => values.map((v) => v.trim()).filter(Boolean);

/**
 * Turns the form input into a database row. Computes the discount, makes sure the list price is
 * never below the price, and puts the main image first in the image list.
 */
async function toRow(input: ProductInput): Promise<Omit<typeof products.$inferInsert, 'id'>> {
  const category = await db.query.categories.findFirst({ where: eq(categories.id, input.categoryId) });
  if (!category) throw ApiError.badRequest('category.unknown');
  const price = toCents(input.price);
  // No list price means no discount; a list price below the price is raised to the price.
  const list = input.listPrice === null ? price : Math.max(toCents(input.listPrice), price);
  const images = clean(input.images);
  if (!images.includes(input.imageUrl)) images.unshift(input.imageUrl);
  return {
    name: input.name,
    nameDe: input.nameDe,
    description: input.description,
    descriptionDe: input.descriptionDe,
    brand: input.brand,
    price: toDb(price),
    listPrice: toDb(list),
    discountPercent: discountPercent(price, list),
    stock: input.stock,
    imageUrl: input.imageUrl,
    images,
    features: clean(input.features),
    featuresDe: clean(input.featuresDe),
    categoryId: input.categoryId,
    active: input.active,
  };
}

/** Creates a product and tells the search index about it. */
export async function createProduct(input: ProductInput, lang: Lang): Promise<ProductDto> {
  const [created] = await db
    .insert(products)
    .values(await toRow(input))
    .returning();
  emitProductChanged(created!.id);
  return productDto(created!, lang);
}

/** Saves changes to a product and tells the search index about it. */
export async function updateProduct(id: number, input: ProductInput, lang: Lang): Promise<ProductDto> {
  const values = await toRow(input);
  const [updated] = await db.update(products).set(values).where(eq(products.id, id)).returning();
  if (!updated) throw ApiError.notFound('product.notFound');
  emitProductChanged(id);
  return productDto(updated, lang);
}

async function productDto(p: ProductRow, lang: Lang): Promise<ProductDto> {
  const category = await db.query.categories.findFirst({ where: eq(categories.id, p.categoryId) });
  return toProductDto(p, category!, lang);
}

/** Soft delete: keeps order history intact, removes the product from carts and wish lists. */
export async function deactivateProduct(id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const [p] = await tx
      .update(products)
      .set({ active: false })
      .where(eq(products.id, id))
      .returning({ id: products.id });
    if (!p) throw ApiError.notFound('product.notFound');
    await tx.delete(cartItems).where(eq(cartItems.productId, id));
    await tx.delete(wishlistItems).where(eq(wishlistItems.productId, id));
  });
  emitProductChanged(id);
}
