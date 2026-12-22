import { useCallback, useMemo } from 'react';
import { createStore, storage, useStore } from '../lib/store';
import { DE } from './de';

export type Lang = 'en' | 'de';
export type Params = Record<string, string | number>;

export const LANGUAGES: { code: Lang; label: string; name: string }[] = [
  { code: 'en', label: 'EN', name: 'English' },
  { code: 'de', label: 'DE', name: 'Deutsch' },
];

const STORAGE_KEY = 'ramyasshop_lang';

/** The current language. Starts with the saved choice, or English if nothing is saved. */
export const langStore = createStore<Lang>(storage.get(STORAGE_KEY) === 'de' ? 'de' : 'en');

export function setLang(lang: Lang): void {
  storage.set(STORAGE_KEY, lang);
  document.documentElement.lang = lang;
  langStore.set(lang);
}

/**
 * Translates an English text. The English text itself is the key: English returns it unchanged, German looks it up
 * in the dictionary and falls back to the English text. `{name}` placeholders are filled from `params`.
 */
export function translate(key: string, params?: Params, lang: Lang = langStore.get()): string {
  let text = lang === 'de' ? (DE[key] ?? key) : key;
  if (params) for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value));
  return text;
}

export type DateStyle = 'long' | 'short' | 'day' | 'dayShort' | 'month' | 'dateTime';

const DATE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  long: { day: 'numeric', month: 'long', year: 'numeric' }, // 15 December 2026 / 15. Dezember 2026
  short: { day: 'numeric', month: 'short', year: 'numeric' },
  day: { weekday: 'long', day: 'numeric', month: 'long' }, // Thursday 18 December / Donnerstag, 18. Dezember
  dayShort: { weekday: 'long', day: 'numeric', month: 'short' },
  month: { month: 'long', year: 'numeric' },
  dateTime: { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
};

// Formatter objects are expensive to create, so each one is built once and reused.
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function cached<F extends Intl.NumberFormat | Intl.DateTimeFormat>(key: string, make: () => F): F {
  let f = formatters.get(key) as F | undefined;
  if (!f) formatters.set(key, (f = make()));
  return f;
}

/** Euros read "€1,299.00" in English and "1.299,00 €" in German; `whole` drops the cents (filter labels). */
export function formatPrice(value: number, lang: Lang, whole = false): string {
  const locale = lang === 'de' ? 'de-DE' : 'en-IE'; // en-IE writes euros in English style: €1,299.00
  const digits = whole ? 0 : 2;
  return cached(
    `p:${locale}:${digits}`,
    () =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'EUR',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }),
  ).format(value);
}

export function formatNumber(value: number, lang: Lang, digits = 0): string {
  const locale = lang === 'de' ? 'de-DE' : 'en-IE';
  return cached(
    `n:${locale}:${digits}`,
    () => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  ).format(value);
}

/** Day before month in both languages. */
export function formatDate(value: string | number | Date, lang: Lang, style: DateStyle = 'long'): string {
  const locale = lang === 'de' ? 'de-DE' : 'en-GB';
  return cached(`d:${locale}:${style}`, () => new Intl.DateTimeFormat(locale, DATE_OPTIONS[style])).format(
    new Date(value),
  );
}

export function useI18n() {
  const lang = useStore(langStore);
  const t = useCallback((key: string, params?: Params) => translate(key, params, lang), [lang]);
  return useMemo(
    () => ({
      lang,
      setLang,
      t,
      price: (value: number, whole = false) => formatPrice(value, lang, whole),
      num: (value: number, digits = 0) => formatNumber(value, lang, digits),
      date: (value: string | number | Date, style?: DateStyle) => formatDate(value, lang, style),
    }),
    [lang, t],
  );
}
