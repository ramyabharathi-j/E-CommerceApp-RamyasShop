import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { categories, products, type CategoryRow, type ProductRow } from '../../db/schema.js';
import { euros, toCents } from '../../domain/money.js';
import { pick, pickOptional } from '../../i18n/lang.js';
import type { Lang } from '../../i18n/messages.js';

/*
 * What the model sees about a product: compact, live from the database, in the shop's language.
 * Only the fields an answer needs, so results stay small and leave room for the conversation.
 */

export interface ProductBrief {
  id: number;
  name: string;
  brand: string;
  category: string;
  price: number;
  /** Only when discounted. */
  listPrice?: number;
  discountPercent?: number;
  rating: number;
  reviewCount: number;
  inStock: boolean;
  /** Only when few are left. */
  onlyLeft?: number;
  highlights: string[];
}

export interface ProductDetail extends Omit<ProductBrief, 'highlights'> {
  features: string[];
  description: string | null;
}

const DESCRIPTION_LIMIT = 1200;

/** The features in the request language, when the German list is complete; otherwise the English list. */
function localizedFeatures(p: ProductRow, lang: Lang): string[] {
  return lang === 'de' && p.featuresDe.length === p.features.length ? p.featuresDe : p.features;
}

function base(p: ProductRow, c: CategoryRow, lang: Lang): Omit<ProductBrief, 'highlights'> {
  const price = toCents(p.price);
  const list = toCents(p.listPrice);
  return {
    id: p.id,
    name: pick(lang, p.name, p.nameDe),
    brand: p.brand,
    category: pick(lang, c.name, c.nameDe),
    price: euros(price),
    ...(list > price ? { listPrice: euros(list), discountPercent: p.discountPercent } : {}),
    rating: p.rating,
    reviewCount: p.reviewCount,
    inStock: p.stock > 0,
    ...(p.stock > 0 && p.stock <= 5 ? { onlyLeft: p.stock } : {}),
  };
}

async function load(ids: number[]) {
  if (!ids.length) return new Map<number, { products: ProductRow; categories: CategoryRow }>();
  const rows = await db
    .select()
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(inArray(products.id, ids), eq(products.active, true)));
  return new Map(rows.map((r) => [r.products.id, r]));
}

/** Briefs in the order of `ids`; unknown or inactive products are left out. */
export async function productBriefs(ids: number[], lang: Lang): Promise<ProductBrief[]> {
  const rows = await load(ids);
  return ids.flatMap((id) => {
    const r = rows.get(id);
    if (!r) return [];
    return [{ ...base(r.products, r.categories, lang), highlights: localizedFeatures(r.products, lang).slice(0, 3) }];
  });
}

/** Details in the order of `ids`. The description is cut at `descriptionLimit` characters. */
export async function productDetails(
  ids: number[],
  lang: Lang,
  descriptionLimit = DESCRIPTION_LIMIT,
): Promise<ProductDetail[]> {
  const rows = await load(ids);
  return ids.flatMap((id) => {
    const r = rows.get(id);
    if (!r) return [];
    const description = pickOptional(lang, r.products.description, r.products.descriptionDe);
    return [
      {
        ...base(r.products, r.categories, lang),
        features: localizedFeatures(r.products, lang),
        description:
          description && description.length > descriptionLimit
            ? `${description.slice(0, descriptionLimit)}…`
            : description,
      },
    ];
  });
}
