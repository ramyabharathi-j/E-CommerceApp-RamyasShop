import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FREE_SHIPPING_FROM_CENTS, SHIPPING_FEE_CENTS } from '../../domain/money.js';
import type { Lang } from '../../i18n/messages.js';
import { MAX_QTY_PER_ITEM } from '../../services/cart.service.js';
import { contentHash, type ChunkDraft } from './documents.js';

/*
 * The shop's policies and help texts (delivery, returns, warranty, payment, privacy, account): one
 * Markdown file per topic and language in backend/knowledge/{en,de}/, versioned in git. Each "## "
 * section becomes one chunk. Amounts are placeholders filled from the same constants the cart and
 * checkout use, so the texts can never disagree with the real rules.
 */

export const KNOWLEDGE_DIR = fileURLToPath(new URL('../../../knowledge/', import.meta.url));
const LANGS: readonly Lang[] = ['en', 'de'];

/** One section of a policy document, in one language. */
export interface PolicySection {
  /** File name without ".md": "returns". */
  doc: string;
  lang: Lang;
  /** Position of the section within its document (0 for the text before the first "## " heading). */
  sectionNo: number;
  docTitle: string;
  /** The section heading ("## ..."), or the document title for section 0. */
  heading: string;
  text: string;
}

/** Formats an amount in cents as money for the language: "3,99 €" in German, "€3.99" in English. */
const euro = (cents: number, lang: Lang) =>
  lang === 'de' ? `${(cents / 100).toFixed(2).replace('.', ',')} €` : `€${(cents / 100).toFixed(2)}`;

/** Replaces {{name}} placeholders with the current shop values. An unknown name is an error, so typos are caught. */
function fillPlaceholders(text: string, lang: Lang, file: string): string {
  const values: Record<string, string> = {
    freeShippingFrom: euro(FREE_SHIPPING_FROM_CENTS, lang),
    shippingFee: euro(SHIPPING_FEE_CENTS, lang),
    maxPerItem: String(MAX_QTY_PER_ITEM),
  };
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`Unknown placeholder {{${name}}} in ${file}`);
    return value;
  });
}

/** "# Title", then "## Section" blocks; text before the first section belongs to section 0 under the title. */
export function parsePolicy(doc: string, lang: Lang, markdown: string, file = doc): PolicySection[] {
  const text = fillPlaceholders(markdown.replace(/<!--[\s\S]*?-->/g, ''), lang, file);
  const docTitle = /^# (.+)$/m.exec(text)?.[1]?.trim();
  if (!docTitle) throw new Error(`${file} needs a "# Title" line`);
  const parts = text.replace(/^# .+$/m, '').split(/^## /m);
  const sections: PolicySection[] = [];
  parts.forEach((part, i) => {
    const [first = '', ...rest] = part.split('\n');
    const heading = i === 0 ? docTitle : first.trim();
    const body = (i === 0 ? part : rest.join('\n')).trim();
    if (body) sections.push({ doc, lang, sectionNo: sections.length, docTitle, heading, text: body });
  });
  return sections;
}

/** Every policy section in both languages. Each topic must exist in both, with the same sections. */
export function loadKnowledge(dir = KNOWLEDGE_DIR): PolicySection[] {
  const byLang = LANGS.map((lang) => {
    const files = readdirSync(join(dir, lang))
      .filter((f) => f.endsWith('.md'))
      .sort();
    return files.flatMap((f) =>
      parsePolicy(f.slice(0, -3), lang, readFileSync(join(dir, lang, f), 'utf8'), `knowledge/${lang}/${f}`),
    );
  });
  const outline = (sections: PolicySection[]) => sections.map((s) => `${s.doc}#${s.sectionNo}`).join(',');
  const [en = [], de = []] = byLang;
  if (outline(en) !== outline(de)) {
    throw new Error('knowledge/en and knowledge/de must have the same files with the same number of sections');
  }
  return [...en, ...de];
}

export function policyChunks(sections: PolicySection[]): ChunkDraft[] {
  return sections.map((s) => ({
    sourceType: 'POLICY',
    sourceId: s.doc,
    productId: null,
    lang: s.lang,
    chunkNo: s.sectionNo,
    title: s.heading,
    keywords: s.docTitle,
    body: s.text,
    contentHash: contentHash(s.docTitle, s.heading, s.text),
  }));
}
