// Small pop-up notifications ("Added to cart", errors). Each one disappears by itself after a few seconds.
import { createStore } from './store';

export interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

export const toastStore = createStore<Toast[]>([]);
let nextId = 1;

export function dismissToast(id: number): void {
  toastStore.set((list) => list.filter((t) => t.id !== id));
}

/** Adds a toast, keeps at most the 4 newest, and removes it after 3.5 seconds. */
function show(message: string, type: Toast['type']): void {
  const id = nextId++;
  toastStore.set((list) => [...list.slice(-3), { id, message, type }]);
  setTimeout(() => dismissToast(id), 3500);
}

export const toast = {
  success: (message: string) => show(message, 'success'),
  error: (message: string) => show(message, 'error'),
  info: (message: string) => show(message, 'info'),
};
