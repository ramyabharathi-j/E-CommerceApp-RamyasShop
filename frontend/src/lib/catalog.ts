import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { langStore } from '../i18n/i18n';
import { api, toQuery } from './api';
import type { Page, Product, ProductSummary, Review, ReviewSummary, SearchParams } from './models';
import { useStore } from './store';

/**
 * A page of products matching the filters. `keepPrevious` keeps the old results on screen while the new ones load,
 * which avoids a flash of empty content when the visitor changes a filter.
 */
export function useProducts(params: SearchParams, options: { keepPrevious?: boolean } = {}) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: ['products', params, lang], // product texts come in the visitor's language, so the language is part of the key
    queryFn: ({ signal }) => api.get<Page<ProductSummary>>(`/products${toQuery({ ...params })}`, signal),
    placeholderData: options.keepPrevious ? keepPreviousData : undefined,
  });
}

/** Summaries for a fixed list of product ids (used for "recently viewed"). Disabled while the list is empty. */
export function useProductsByIds(ids: number[]) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: ['products-by-ids', ids, lang],
    queryFn: ({ signal }) => api.get<ProductSummary[]>(`/products/by-ids${toQuery({ ids })}`, signal),
    enabled: ids.length > 0,
  });
}

/** Brand names for the filter panel, optionally limited to one category. Brands change rarely, so they are cached for 5 minutes. */
export function useBrands(category?: string) {
  return useQuery({
    queryKey: ['brands', category ?? ''],
    queryFn: ({ signal }) => api.get<string[]>(`/products/brands${toQuery({ category })}`, signal),
    staleTime: 5 * 60_000,
  });
}

/** The full details of one product. Disabled until the id from the URL is a valid positive whole number. */
export function useProduct(id: number) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: ['product', id, lang],
    queryFn: ({ signal }) => api.get<Product>(`/products/${id}`, signal),
    enabled: Number.isInteger(id) && id > 0,
  });
}

export function useRelated(id: number) {
  const lang = useStore(langStore);
  return useQuery({
    queryKey: ['related', id, lang],
    queryFn: ({ signal }) => api.get<ProductSummary[]>(`/products/${id}/related`, signal),
  });
}

export function useReviewSummary(id: number) {
  return useQuery({
    queryKey: ['reviews', id, 'summary'],
    queryFn: ({ signal }) => api.get<ReviewSummary>(`/products/${id}/reviews/summary`, signal),
  });
}

/** The reviews shown so far. `pages` counts how many batches of 5 the visitor has asked for. */
export function useReviews(id: number, pages: number) {
  return useQuery({
    queryKey: ['reviews', id, 'list', pages],
    // "See more reviews" grows the list: ask for the first `pages * 5` reviews in one request.
    queryFn: ({ signal }) => api.get<Page<Review>>(`/products/${id}/reviews${toQuery({ size: pages * 5 })}`, signal),
    placeholderData: keepPreviousData, // keep the current list on screen while "See more" loads
  });
}
