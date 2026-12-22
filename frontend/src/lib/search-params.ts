import type { SearchParams } from './models';

/** Reads the filters from the URL. Missing or non-numeric values become undefined (= "filter not set"). */
export function parseSearch(qp: URLSearchParams): SearchParams {
  const num = (k: string) => {
    const v = qp.get(k);
    return v !== null && v !== '' && !isNaN(Number(v)) ? Number(v) : undefined;
  };
  return {
    q: qp.get('q') ?? undefined,
    category: qp.get('category') ?? undefined,
    brand: qp.getAll('brand'), // a list: ?brand=A&brand=B
    minPrice: num('minPrice'),
    maxPrice: num('maxPrice'),
    minRating: num('minRating'),
    inStock: qp.get('inStock') === 'true' || undefined,
    sort: qp.get('sort') ?? undefined,
    page: num('page'),
  };
}

/** Writes the filters into URL parameters. Default values are left out to keep the URL short. */
export function toSearchParams(p: SearchParams): URLSearchParams {
  const out = new URLSearchParams();
  if (p.q) out.set('q', p.q);
  if (p.category) out.set('category', p.category);
  p.brand?.forEach((b) => out.append('brand', b));
  if (p.minPrice !== undefined) out.set('minPrice', String(p.minPrice));
  if (p.maxPrice !== undefined) out.set('maxPrice', String(p.maxPrice));
  if (p.minRating) out.set('minRating', String(p.minRating));
  if (p.inStock) out.set('inStock', 'true');
  if (p.sort && p.sort !== 'featured') out.set('sort', p.sort); // 'featured' is the default order
  if (p.page) out.set('page', String(p.page));
  return out;
}
