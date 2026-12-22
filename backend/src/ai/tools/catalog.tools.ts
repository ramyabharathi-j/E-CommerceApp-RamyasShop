// Catalogue tools for the shopping assistant: search, product details, categories and brands.
import { asc, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { categories, products } from '../../db/schema.js';
import { pick } from '../../i18n/lang.js';
import * as catalog from '../../services/catalog.service.js';
import { retrieveProducts } from '../rag/retriever.js';
import { productBriefs, productDetails } from './product-views.js';
import { defineTool } from './tool.js';

const productId = z.number().int().positive().max(2_147_483_647);

export const searchProducts = defineTool({
  name: 'search_products',
  description:
    'Search the shop catalog. Returns matching products, best match first, with live price, rating and stock. ' +
    'Put every useful search term in `keywords`, in BOTH English and German, including synonyms and related ' +
    'product types (for a coffee lover: "coffee", "Kaffee", "espresso", "coffee grinder", "Kaffeemühle", "mug", ' +
    '"Tasse"). Turn constraints from the request into filters instead of keywords. Leave `keywords` empty to ' +
    'browse the best-rated products that pass the filters. Call it several times, in parallel, to explore ' +
    'different ideas for vague or gift requests.',
  status: 'ai.status.searching',
  input: z.object({
    keywords: z
      .array(z.string().min(1).max(80))
      .max(16)
      .describe('Search terms in English and German; each may be one or a few words.'),
    category: z.string().max(100).optional().describe('Category slug from list_categories, e.g. "electronics".'),
    brands: z.array(z.string().max(100)).max(10).optional().describe('Exact brand names.'),
    minPrice: z.number().min(0).optional().describe('In euros.'),
    maxPrice: z.number().min(0).optional().describe('In euros.'),
    minRating: z.number().min(0).max(5).optional().describe('Average customer rating, 0 to 5.'),
    inStockOnly: z.boolean().optional().describe('Default true. Set false only when asked about unavailable items.'),
    excludeProductIds: z
      .array(productId)
      .max(50)
      .optional()
      .describe('Leave out these products, e.g. ones already suggested.'),
    limit: z.number().int().min(1).max(12).optional().describe('Default 8.'),
  }),
  async run(input, ctx) {
    // The retriever finds product ids by text; in stock only unless the model asks otherwise.
    const ids = await retrieveProducts(
      {
        keywords: input.keywords,
        categorySlug: input.category,
        brands: input.brands,
        minPrice: input.minPrice,
        maxPrice: input.maxPrice,
        minRating: input.minRating,
        inStockOnly: input.inStockOnly ?? true,
        excludeIds: input.excludeProductIds,
      },
      input.limit ?? 8,
    );
    const matches = await productBriefs(ids, ctx.lang);
    // Remember these ids: the model may show them later with show_products.
    matches.forEach((m) => ctx.turn.knownProductIds.add(m.id));
    return matches.length
      ? { matches }
      : { matches, hint: 'Nothing matched. Try broader or different keywords, or relax a filter.' };
  },
});

export const getProductDetails = defineTool({
  name: 'get_product_details',
  description:
    'Full details of one to four products: description, all features, price, rating, stock. Use it to check ' +
    'whether a product really fits a requirement, or to compare products side by side.',
  status: 'ai.status.readingProducts',
  input: z.object({ productIds: z.array(productId).min(1).max(4) }),
  async run({ productIds }, ctx) {
    const found = await productDetails(productIds, ctx.lang);
    found.forEach((p) => ctx.turn.knownProductIds.add(p.id));
    // Report ids that were not found (or are inactive), so the model does not rely on them.
    const missing = productIds.filter((id) => !found.some((p) => p.id === id));
    return missing.length ? { products: found, notFound: missing } : { products: found };
  },
});

export const listCategories = defineTool({
  name: 'list_categories',
  description: 'All shop categories with their slug (for the search filter) and number of products.',
  status: 'ai.status.browsingCatalog',
  input: z.object({}),
  async run(_input, ctx) {
    const rows = await db
      .select({ slug: categories.slug, name: categories.name, nameDe: categories.nameDe, products: count() })
      .from(categories)
      .innerJoin(products, eq(products.categoryId, categories.id))
      .where(eq(products.active, true))
      .groupBy(categories.id)
      .orderBy(asc(categories.id));
    return {
      categories: rows.map((r) => ({ slug: r.slug, name: pick(ctx.lang, r.name, r.nameDe), products: r.products })),
    };
  },
});

export const listBrands = defineTool({
  name: 'list_brands',
  description: 'Brand names in the shop, optionally only those in one category.',
  status: 'ai.status.browsingCatalog',
  input: z.object({ category: z.string().max(100).optional().describe('Category slug.') }),
  async run({ category }) {
    return { brands: await catalog.brands(category) };
  },
});
