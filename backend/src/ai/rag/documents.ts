import { createHash } from 'node:crypto';
import type { CategoryRow, ProductRow, RagSourceType, ReviewRow } from '../../db/schema.js';
import type { Lang } from '../../i18n/messages.js';

/*
 * Turns shop data into searchable chunks (rows of rag_chunks). Numbers that change (price, rating,
 * stock) never go into the text: searches filter on the live tables and answers read them live.
 */

/** A chunk ready to be written to rag_chunks. */
export interface ChunkDraft {
  sourceType: RagSourceType;
  sourceId: string;
  /** The product a chunk belongs to (products and reviews); null for policies. */
  productId: number | null;
  lang: Lang;
  chunkNo: number;
  /** The most important text (name, headline, section heading). */
  title: string;
  /** Secondary words (brand, category, features; for policies the document title). */
  keywords: string;
  body: string;
  /** Fingerprint of the text; an unchanged fingerprint means the row need not be rewritten. */
  contentHash: string;
}

/** A sha256 fingerprint of some texts (joined with a NUL separator so "ab"+"c" differs from "a"+"bc"). */
export const contentHash = (...parts: string[]) => createHash('sha256').update(parts.join('\u0000')).digest('hex');

const hasText = (v: string | null | undefined): v is string => v != null && v.trim() !== '';

/**
 * The searchable text of a product: one chunk per language that has its own text.
 *
 * A German chunk is only written when the product has German text; a German search still finds an
 * English-only product, because the agents search with keywords in both languages.
 */
export function productChunks(p: ProductRow, c: CategoryRow): ChunkDraft[] {
  const languages: Lang[] = hasText(p.nameDe) || hasText(p.descriptionDe) ? ['en', 'de'] : ['en'];
  return languages.map((lang) => {
    const de = lang === 'de';
    const title = de && hasText(p.nameDe) ? p.nameDe : p.name;
    const category = de && hasText(c.nameDe) ? c.nameDe : c.name;
    const features = de && p.featuresDe.length ? p.featuresDe : p.features;
    const keywords = [p.brand, category, ...features].join('. ');
    const body = (de && hasText(p.descriptionDe) ? p.descriptionDe : p.description) ?? '';
    return {
      sourceType: 'PRODUCT',
      sourceId: String(p.id),
      productId: p.id,
      lang,
      chunkNo: 0,
      title,
      keywords,
      body,
      contentHash: contentHash(title, keywords, body),
    };
  });
}

const GERMAN_WORDS = new Set(
  'und ist nicht ich sehr mit für auf der die das ein eine zu auch aber gut nur noch wie sich es war'.split(' '),
);
const ENGLISH_WORDS = new Set(
  'and is not i very with for on the a an to also but good only still it was this'.split(' '),
);

/**
 * English or German, from common short words. Reviews written by customers have no language field;
 * this picks the stemming for the full-text index. A wrong guess only weakens stemming, and the
 * agents search in both languages anyway.
 */
export function guessLanguage(text: string): Lang {
  let de = 0;
  let en = 0;
  for (const word of text.toLowerCase().split(/[^\p{L}]+/u)) {
    if (GERMAN_WORDS.has(word)) de++;
    if (ENGLISH_WORDS.has(word)) en++;
  }
  // Ties go to English.
  return de > en ? 'de' : 'en';
}

/**
 * One chunk per review and language: the sample reviews have an English and a German version;
 * a customer's review exists only in the language it was written in.
 */
export function reviewChunks(r: ReviewRow): ChunkDraft[] {
  const versions: { lang: Lang; title: string; body: string }[] = hasText(r.commentDe)
    ? [
        { lang: 'en', title: r.title ?? '', body: r.comment },
        { lang: 'de', title: r.titleDe ?? r.title ?? '', body: r.commentDe },
      ]
    : [{ lang: guessLanguage(`${r.title ?? ''} ${r.comment}`), title: r.title ?? '', body: r.comment }];
  return versions.map((v) => ({
    sourceType: 'REVIEW',
    sourceId: String(r.id),
    productId: r.productId,
    lang: v.lang,
    chunkNo: 0,
    title: v.title,
    keywords: '',
    body: v.body,
    contentHash: contentHash(v.title, v.body),
  }));
}
