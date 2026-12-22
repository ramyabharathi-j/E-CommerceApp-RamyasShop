// Data hooks for the admin area (dashboard, products, orders, customers, support tickets).
// The server checks the admin role on every call; the client only decides what to show.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { langStore } from '../i18n/i18n';
import { api, toQuery } from './api';
import type { AdminProduct, AdminStats, Order, OrderStatus, Page, ProductSummary, SupportTicket, User } from './models';
import { PRIVATE } from './queries';
import { useStore } from './store';

export const ORDER_STATUSES: OrderStatus[] = ['PLACED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];

/** Orders only move forward; cancelling is allowed from any open state (the server checks this too). */
export function isBackwards(current: OrderStatus, target: OrderStatus): boolean {
  return target !== 'CANCELLED' && ORDER_STATUSES.indexOf(target) < ORDER_STATUSES.indexOf(current);
}

/** Admin data is private too, so it is forgotten on sign-out. */
const ADMIN = [PRIVATE, 'admin'] as const;

/** Headline numbers and recent orders for the dashboard. `staleTime: 0` means always refetch when shown. */
export function useAdminStats() {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: [...ADMIN, 'stats', lang],
    queryFn: ({ signal }) => api.get<AdminStats>('/admin/stats', signal),
    staleTime: 0,
  });
}

export function useAdminProducts(params: { q: string; category: string; page: number }) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: [...ADMIN, 'products', params, lang],
    queryFn: ({ signal }) =>
      api.get<Page<ProductSummary>>(`/admin/products${toQuery({ ...params, size: 20 })}`, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

/** One product with all its fields in both languages, for the edit form. `gcTime: 0` drops it from the cache when left. */
export function useAdminProduct(id: number | null) {
  return useQuery({
    queryKey: [...ADMIN, 'product', id],
    queryFn: ({ signal }) => api.get<AdminProduct>(`/admin/products/${id}`, signal),
    enabled: id !== null, // null means "new product": there is nothing to load
    staleTime: 0,
    gcTime: 0,
  });
}

export function useAdminOrders(status: OrderStatus | '', page: number) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: [...ADMIN, 'orders', status, page, lang],
    queryFn: ({ signal }) => api.get<Page<Order>>(`/admin/orders${toQuery({ status, page, size: 20 })}`, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function useAdminUsers(page: number) {
  return useQuery({
    queryKey: [...ADMIN, 'users', page],
    queryFn: ({ signal }) => api.get<Page<User>>(`/admin/users${toQuery({ page, size: 20 })}`, signal),
    placeholderData: keepPreviousData,
  });
}

export function useSupportTickets(status: SupportTicket['status'], page: number) {
  return useQuery({
    queryKey: [...ADMIN, 'support-tickets', status, page],
    queryFn: ({ signal }) =>
      api.get<Page<SupportTicket>>(`/admin/support-tickets${toQuery({ status, page, size: 20 })}`, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export const ADMIN_KEY = ADMIN;
