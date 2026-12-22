import { useQuery } from '@tanstack/react-query';
import { langStore } from '../i18n/i18n';
import { api, toQuery } from './api';
import type { Address, Order, Page } from './models';
import { PRIVATE, queryClient } from './queries';
import { useStore } from './store';

export function useAddresses() {
  return useQuery({
    queryKey: [PRIVATE, 'addresses'],
    queryFn: ({ signal }) => api.get<Address[]>('/addresses', signal),
  });
}

export const refreshAddresses = () => queryClient.invalidateQueries({ queryKey: [PRIVATE, 'addresses'] });

export function useMyOrders(page: number) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: [PRIVATE, 'orders', page, lang],
    queryFn: ({ signal }) => api.get<Page<Order>>(`/orders${toQuery({ page, size: 10 })}`, signal),
  });
}

export function useMyOrder(id: number) {
  return useQuery({
    queryKey: [PRIVATE, 'order', id],
    queryFn: ({ signal }) => api.get<Order>(`/orders/${id}`, signal),
    enabled: Number.isInteger(id) && id > 0, // wait until a valid id is known
  });
}

/** Cancels an order and updates the cached copies right away, so the screen shows "Cancelled" without a reload. */
export async function cancelMyOrder(id: number): Promise<Order> {
  const order = await api.post<Order>(`/orders/${id}/cancel`);
  queryClient.setQueryData([PRIVATE, 'order', id], order);
  await queryClient.invalidateQueries({ queryKey: [PRIVATE, 'orders'] });
  return order;
}
