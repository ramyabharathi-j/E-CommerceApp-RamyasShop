// Thin HTTP client for the RamyasShop API: adds the auth and language headers, turns failures into ApiError,
// and gives every page one place to handle a rejected sign-in.
import { langStore, translate } from '../i18n/i18n';
import { sessionStore } from './session';

/** All calls are relative: nginx (Docker) or the Vite dev server forwards /api to the Node API. */
export const API = '/api';

/** An error answer from the API. `status` 0 means the server could not be reached. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type QueryValue = string | number | boolean | null | undefined | (string | number)[];

/**
 * Builds a query string from an object, e.g. { q: 'lamp', brand: ['A', 'B'] } -> "?q=lamp&brand=A&brand=B".
 * Empty values (undefined, null, '') are left out, and arrays repeat their key.
 */
export function toQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) value.forEach((v) => search.append(key, String(v)));
    else search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

/** Raised once when a signed-in request is rejected with 401, so the app can send the visitor to sign in. */
export const SESSION_EXPIRED_EVENT = 'ramyasshop:session-expired';

/** The headers every API call sends: the language, and the token when signed in. */
export function apiHeaders(accept = 'application/json'): Record<string, string> {
  const token = sessionStore.get().token;
  const headers: Record<string, string> = { Accept: accept, 'Accept-Language': langStore.get() };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

/**
 * Sends one request and returns the parsed JSON body (or undefined for 204 No Content).
 * Throws ApiError for any failed answer; an AbortError (cancelled request) is passed on unchanged.
 */
async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const token = sessionStore.get().token;
  const headers = apiHeaders();
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    // The request never got an answer (offline, server down). A cancelled request is not an error to show.
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0, translate('Unable to reach the server. Please check your connection.'));
  }

  // The token was rejected. Login itself answers 401 for a wrong password, so that case is excluded.
  if (res.status === 401 && token && !path.startsWith('/auth/login')) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  if (!res.ok) {
    // Prefer the server's own message (already in the right language); fall back to a generic one.
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, data?.message || translate('Something went wrong. Please try again.'));
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Shorthand helpers, one per HTTP method. `get` accepts an AbortSignal so React Query can cancel stale requests. */
export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
};

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  return err instanceof ApiError && err.message ? err.message : translate(fallback);
}
