import { createStore, storage } from './store';

const KEY = 'ramyasshop_recent';
const MAX = 12; // how many product ids are remembered

function read(): number[] {
  try {
    const stored = JSON.parse(storage.get(KEY) ?? '[]') as unknown;
    return Array.isArray(stored) ? stored.filter((id): id is number => Number.isInteger(id)).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/**
 * "Your browsing history". Only the ids are stored; the home page asks the server for the product texts, so they
 * always appear in the current language.
 */
export const recentlyViewedStore = createStore<number[]>(read());

export function rememberViewed(productId: number): void {
  const next = [productId, ...recentlyViewedStore.get().filter((id) => id !== productId)].slice(0, MAX);
  storage.set(KEY, JSON.stringify(next));
  recentlyViewedStore.set(next);
}
