import type { User } from './models';
import { createStore, storage } from './store';

const TOKEN_KEY = 'ramyasshop_token';
const USER_KEY = 'ramyasshop_user';

export interface Session {
  token: string | null;
  user: User | null;
}

/** Loads the saved session at startup. A broken saved profile is ignored; the token alone is enough to keep the session. */
function readSession(): Session {
  const token = storage.get(TOKEN_KEY);
  if (!token) return { token: null, user: null };
  try {
    return { token, user: JSON.parse(storage.get(USER_KEY) ?? 'null') as User | null };
  } catch {
    return { token, user: null };
  }
}

/**
 * The signed-in user, kept in localStorage so a reload keeps you signed in. The token is a short-lived JWT; the server
 * checks it on every request, so a stale copy here can never grant access by itself.
 */
export const sessionStore = createStore<Session>(readSession());

export function startSession(token: string, user: User): void {
  storage.set(TOKEN_KEY, token);
  storage.set(USER_KEY, JSON.stringify(user));
  sessionStore.set({ token, user });
}

export function updateSessionUser(user: User): void {
  storage.set(USER_KEY, JSON.stringify(user));
  sessionStore.set((s) => ({ ...s, user }));
}

export function clearSession(): void {
  storage.remove(TOKEN_KEY);
  storage.remove(USER_KEY);
  sessionStore.set({ token: null, user: null });
}
