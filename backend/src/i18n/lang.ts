import type { Lang } from './messages.js';

/**
 * The language a request wants. The frontend sends `Accept-Language: de` or `en`; a header whose
 * first language is German (de, de-DE, de-AT …) means German, anything else means English.
 */
export function langFromHeader(header: string | undefined): Lang {
  // Only the first language in the list is used, e.g. "de-DE,de;q=0.9,en;q=0.8" -> "de-de".
  const first = header?.split(',')[0]?.trim().toLowerCase() ?? '';
  return first === 'de' || first.startsWith('de-') || first.startsWith('de;') ? 'de' : 'en';
}

/** The German text when German was asked for and one exists, otherwise the English one. */
export function pick(lang: Lang, english: string, german: string | null | undefined): string {
  return lang === 'de' && german != null && german.trim() !== '' ? german : english;
}

/** Like pick, for optional texts: null stays null when there is no English text either. */
export function pickOptional(lang: Lang, english: string | null, german: string | null): string | null {
  return lang === 'de' && german != null && german.trim() !== '' ? german : english;
}
