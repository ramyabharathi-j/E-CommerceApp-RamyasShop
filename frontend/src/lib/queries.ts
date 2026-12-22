// The React Query setup (the app's server-data cache) and the hooks for session, categories, cart and wish list.
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { langStore, translate, type Lang } from '../i18n/i18n';
import { api, ApiError, errorMessage } from './api';
import { FREE_SHIPPING_FROM } from './config';
import type { AuthResponse, Cart, Category, ProductSummary, User } from './models';
import { clearSession, sessionStore, startSession, updateSessionUser } from './session';
import { useStore } from './store';
import { toast } from './toast';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000, // data counts as fresh for one minute; within that time it is not refetched
      refetchOnWindowFocus: false, // do not refetch every time the browser tab gets focus
      // A 4xx answer will not change by asking again.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

/** Everything that belongs to the signed-in customer lives under this key, so signing out can forget it at once. */
export const PRIVATE = 'me';

// ---------------------------------------------------------------- session

/** React hook: the current visitor. `isLoggedIn` needs both a user and a token; `isAdmin` checks the role. */
export function useSession() {
  const { user, token } = useStore(sessionStore);
  return { user, token, isLoggedIn: user !== null && token !== null, isAdmin: user?.role === 'ADMIN' };
}

/** Signs in. The private cache is cleared first so nothing from a previous account is shown. */
export async function login(email: string, password: string): Promise<User> {
  const r = await api.post<AuthResponse>('/auth/login', { email, password });
  queryClient.removeQueries({ queryKey: [PRIVATE] });
  startSession(r.token, r.user);
  return r.user;
}

export async function register(name: string, email: string, password: string): Promise<User> {
  const r = await api.post<AuthResponse>('/auth/register', { name, email, password });
  queryClient.removeQueries({ queryKey: [PRIVATE] });
  startSession(r.token, r.user);
  return r.user;
}

export function signOut(): void {
  clearSession();
  queryClient.removeQueries({ queryKey: [PRIVATE] });
}

/** Re-validates a stored session on startup (the name or role may have changed). */
export async function refreshSession(): Promise<void> {
  if (!sessionStore.get().token) return;
  try {
    updateSessionUser(await api.get<User>('/auth/me'));
  } catch {
    /* a 401 is handled by the session-expired event; anything else can wait for the next request */
  }
}

// ---------------------------------------------------------------- catalog

/** The product categories for the menu. They are fetched once and then kept (`staleTime: Infinity`). */
export function useCategories() {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: ['categories', lang],
    queryFn: ({ signal }) => api.get<Category[]>('/categories', signal),
    staleTime: Infinity,
  });
}

// ---------------------------------------------------------------- cart & wish list

export const EMPTY_CART: Cart = {
  items: [],
  itemCount: 0,
  subtotal: 0,
  shippingFee: 0,
  total: 0,
  freeShippingThreshold: FREE_SHIPPING_FROM,
};

/** Stores a fresh server answer for the current language and marks copies in other languages as out of date. */
function storeFresh<T>(kind: string, lang: Lang, data: T): T {
  queryClient.setQueryData([PRIVATE, kind, lang], data);
  void queryClient.invalidateQueries({
    queryKey: [PRIVATE, kind],
    predicate: (q) => q.queryKey[2] !== lang, // only the other language's copies
    refetchType: 'none', // mark them stale; they are fetched when next needed
  });
  return data;
}

/** React hook: the signed-in customer's cart. Guests get EMPTY_CART and no request is made. */
export function useCart() {
  const { isLoggedIn } = useSession();
  const lang = useStore(langStore);
  const query = useQuery({
    queryKey: [PRIVATE, 'cart', lang],
    queryFn: ({ signal }) => api.get<Cart>('/cart', signal),
    enabled: isLoggedIn,
  });
  return { ...query, cart: (isLoggedIn && query.data) || EMPTY_CART };
}

/** A cart the server just returned (also from the assistant), shown everywhere at once. */
export const storeFreshCart = (cart: Cart) => storeFresh('cart', langStore.get(), cart);
export const storeFreshWishlist = (items: ProductSummary[]) => storeFresh('wishlist', langStore.get(), items);

/** Cart changes. Each call saves the server's new cart in the cache straight away, so the header count updates at once. */
export const cartApi = {
  add: async (productId: number, quantity = 1) =>
    storeFresh('cart', langStore.get(), await api.post<Cart>('/cart/items', { productId, quantity })),
  update: async (productId: number, quantity: number) =>
    storeFresh('cart', langStore.get(), await api.put<Cart>(`/cart/items/${productId}`, { quantity })),
  remove: async (productId: number) =>
    storeFresh('cart', langStore.get(), await api.delete<Cart>(`/cart/items/${productId}`)),
};

/** React hook: the signed-in customer's wish list, plus `has(id)` to check whether a product is in it. */
export function useWishlist() {
  const { isLoggedIn } = useSession();
  const lang = useStore(langStore);
  const query = useQuery({
    queryKey: [PRIVATE, 'wishlist', lang],
    queryFn: ({ signal }) => api.get<ProductSummary[]>('/wishlist', signal),
    enabled: isLoggedIn,
  });
  const items = (isLoggedIn && query.data) || [];
  return { ...query, items, has: (id: number) => items.some((p) => p.id === id) };
}

/** Wish list changes, with the same cache update as the cart. */
export const wishlistApi = {
  add: async (productId: number) =>
    storeFresh('wishlist', langStore.get(), await api.post<ProductSummary[]>(`/wishlist/${productId}`)),
  remove: async (productId: number) =>
    storeFresh('wishlist', langStore.get(), await api.delete<ProductSummary[]>(`/wishlist/${productId}`)),
};

/** Cart and wish list actions used on many pages, with the sign-in redirect and feedback built in. */
export function useShopActions() {
  const { isLoggedIn } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const wishlist = useWishlist();

  /**
   * Call before a cart or wish list action. For guests it sends them to /login and remembers the current page
   * (returnUrl), so they come back here after signing in. Returns true when the visitor is signed in.
   */
  const requireLogin = useCallback(() => {
    if (isLoggedIn) return true;
    void navigate(`/login?returnUrl=${encodeURIComponent(location.pathname + location.search)}`);
    return false;
  }, [isLoggedIn, navigate, location]);

  const addToCart = useCallback(
    async (productId: number, quantity = 1, name?: string): Promise<boolean> => {
      if (!requireLogin()) return false;
      try {
        await cartApi.add(productId, quantity);
        toast.success(name ? translate('Added to cart: {name}', { name }) : translate('Added to cart'));
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      }
    },
    [requireLogin],
  );

  const toggleWishlist = useCallback(
    async (productId: number) => {
      if (!requireLogin()) return;
      const inList = wishlist.has(productId);
      try {
        await (inList ? wishlistApi.remove(productId) : wishlistApi.add(productId));
        toast.info(translate(inList ? 'Removed from your Wish List' : 'Added to your Wish List'));
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    [requireLogin, wishlist],
  );

  return { requireLogin, addToCart, toggleWishlist, inWishlist: wishlist.has };
}

export { useQueryClient };
