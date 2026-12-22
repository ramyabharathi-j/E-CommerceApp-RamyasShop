// The search and product-list page. Every filter is stored in the URL, so a search can be bookmarked or shared.
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Pagination } from '../components/Pagination';
import { ProductCard } from '../components/ProductCard';
import { Stars } from '../components/Stars';
import { useI18n } from '../i18n/i18n';
import { useBrands, useProducts } from '../lib/catalog';
import type { SearchParams } from '../lib/models';
import { parseSearch, toSearchParams } from '../lib/search-params';
import { useCategories } from '../lib/queries';
import styles from './Search.module.css';

/** Price filter buckets in euros. A missing min or max means "no limit on that side". */
const PRICE_RANGES: { min?: number; max?: number }[] = [
  { max: 25 },
  { min: 25, max: 50 },
  { min: 50, max: 100 },
  { min: 100, max: 500 },
  { min: 500 },
];
const SKELETONS = Array.from({ length: 8 }, (_, i) => i);

export default function Search() {
  const { t, price } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const params = parseSearch(searchParams);
  const categories = useCategories().data ?? [];
  const brands = useBrands(params.category).data ?? [];
  // 24 products per page. keepPrevious keeps the old results on screen while new ones load.
  const { data: result, isPending, isPlaceholderData } = useProducts({ ...params, size: 24 }, { keepPrevious: true });
  const categoryName = categories.find((c) => c.slug === params.category)?.name ?? '';
  const hasFilters = !!(
    params.category ||
    params.brand?.length ||
    params.minPrice !== undefined ||
    params.maxPrice !== undefined ||
    params.minRating ||
    params.inStock
  );

  /**
   * Merges changes into the URL. Changing a filter goes back to page 1; changing the page keeps the filters
   * and scrolls to the top.
   */
  const update = (change: Partial<SearchParams>, resetPage = true) => {
    const next: SearchParams = { ...params, ...change };
    if (resetPage) next.page = undefined;
    setSearchParams(toSearchParams(next));
    if (!resetPage) window.scrollTo({ top: 0 });
  };

  const toggleBrand = (b: string) => {
    const cur = params.brand ?? [];
    update({ brand: cur.includes(b) ? cur.filter((x) => x !== b) : [...cur, b] });
  };

  const rangeLabel = (r: { min?: number; max?: number }) => {
    if (r.min === undefined) return t('Under {amount}', { amount: price(r.max!, true) });
    if (r.max === undefined) return t('Over {amount}', { amount: price(r.min, true) });
    return `${price(r.min, true)} – ${price(r.max, true)}`;
  };

  return (
    <>
      <title>{`${params.q ? `${params.q} – ` : ''}${t('Search')} – RamyasShop`}</title>
      <div className={styles.bar}>
        <div aria-live="polite">
          {result && (
            <>
              {t('{from}-{to} of {total} results', {
                from: result.totalElements === 0 ? 0 : result.page * result.size + 1,
                to: result.page * result.size + result.content.length,
                total: result.totalElements,
              })}
              {params.q && (
                <>
                  {' '}
                  {t('for')} <b className="price-red">"{params.q}"</b>
                </>
              )}
              {categoryName && (
                <>
                  {' '}
                  {t('in')} <b>{categoryName}</b>
                </>
              )}
            </>
          )}
        </div>
        <label className={styles.sort}>
          {t('Sort by:')}
          <select value={params.sort || 'featured'} onChange={(e) => update({ sort: e.target.value })}>
            <option value="featured">{t('Featured')}</option>
            <option value="price_asc">{t('Price: Low to High')}</option>
            <option value="price_desc">{t('Price: High to Low')}</option>
            <option value="rating">{t('Avg. Customer Review')}</option>
            <option value="newest">{t('Newest Arrivals')}</option>
            <option value="discount">{t('Best Discount')}</option>
          </select>
        </label>
      </div>

      <div className={styles.layout}>
        <aside className={styles.aside}>
          <h4>{t('Category')}</h4>
          <FilterOption selected={!params.category} onClick={() => update({ category: undefined, brand: [] })}>
            {t('All departments')}
          </FilterOption>
          {/* Changing the category also clears the brand filter, because brands depend on the category. */}
          {categories.map((c) => (
            <FilterOption
              key={c.id}
              selected={params.category === c.slug}
              onClick={() => update({ category: c.slug, brand: [] })}
            >
              {c.name}
            </FilterOption>
          ))}

          {/* Minimum rating: clicking the selected one again removes the filter. */}
          <h4>{t('Customer Reviews')}</h4>
          {[4, 3, 2].map((r) => (
            <FilterOption
              key={r}
              selected={params.minRating === r}
              onClick={() => update({ minRating: params.minRating === r ? undefined : r })}
            >
              <Stars rating={r} /> {t('& Up')}
            </FilterOption>
          ))}

          <h4>{t('Price')}</h4>
          {PRICE_RANGES.map((pr) => (
            <FilterOption
              key={`${pr.min}-${pr.max}`}
              selected={params.minPrice === pr.min && params.maxPrice === pr.max}
              onClick={() => update({ minPrice: pr.min, maxPrice: pr.max })}
            >
              {rangeLabel(pr)}
            </FilterOption>
          ))}
          {/* Own min/max values. The key resets the form whenever the URL's values change. */}
          <PriceForm
            key={`${params.minPrice}-${params.maxPrice}`}
            min={params.minPrice}
            max={params.maxPrice}
            onApply={(minPrice, maxPrice) => update({ minPrice, maxPrice })}
          />
          {(params.minPrice !== undefined || params.maxPrice !== undefined) && (
            <button
              type="button"
              className={`linkbtn ${styles.clear}`}
              onClick={() => update({ minPrice: undefined, maxPrice: undefined })}
            >
              ‹ {t('Clear price')}
            </button>
          )}

          {/* Brands are offered only when there are some (they depend on the category). */}
          {brands.length > 0 && (
            <>
              <h4>{t('Brand')}</h4>
              {brands.map((b) => (
                <label key={b} className={styles.check}>
                  <input type="checkbox" checked={!!params.brand?.includes(b)} onChange={() => toggleBrand(b)} /> {b}
                </label>
              ))}
            </>
          )}

          <h4>{t('Availability')}</h4>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={!!params.inStock}
              onChange={() => update({ inStock: !params.inStock || undefined })}
            />{' '}
            {t('In stock only')}
          </label>

          {/* Removes every filter, but keeps the search text and the sort order. */}
          {hasFilters && (
            <button
              className={`btn btn-sm ${styles.clearAll}`}
              type="button"
              onClick={() => setSearchParams(toSearchParams({ q: params.q, sort: params.sort }))}
            >
              {t('Clear all filters')}
            </button>
          )}
        </aside>

        <section className={styles.results} aria-busy={isPending || isPlaceholderData}>
          <h2>{t('Results')}</h2>
          {isPending ? (
            <div className="grid-products">
              {SKELETONS.map((i) => (
                <div key={i} className="skeleton" style={{ height: 360 }} />
              ))}
            </div>
          ) : result?.content.length ? (
            <>
              <div className={`grid-products ${isPlaceholderData ? styles.stale : ''}`}>
                {result.content.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              <Pagination
                page={result.page}
                totalPages={result.totalPages}
                onPageChange={(page) => update({ page }, false)}
              />
            </>
          ) : (
            <div className="panel empty">
              <h2>{t('No results found')}</h2>
              <p className="muted">{t('Try checking your spelling or use more general terms.')}</p>
              <Link to="/search" className="btn">
                {t('See all products')}
              </Link>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/** One clickable line in the filter panel. `aria-pressed` tells screen readers whether it is the active filter. */
function FilterOption({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`${styles.opt} ${selected ? styles.sel : ''}`}
      aria-pressed={selected}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** The two small number boxes (from / to in euros). An empty box means "no limit". */
function PriceForm({
  min,
  max,
  onApply,
}: {
  min?: number;
  max?: number;
  onApply: (min?: number, max?: number) => void;
}) {
  const { t } = useI18n();
  const [minInput, setMin] = useState(min === undefined ? '' : String(min));
  const [maxInput, setMax] = useState(max === undefined ? '' : String(max));
  const toNum = (v: string) => (v.trim() === '' || isNaN(Number(v)) ? undefined : Number(v));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onApply(toNum(minInput), toNum(maxInput));
  };
  return (
    <form className={styles.priceForm} onSubmit={submit}>
      <input
        type="number"
        min="0"
        placeholder={t('€ Min')}
        aria-label={t('€ Min')}
        value={minInput}
        onChange={(e) => setMin(e.target.value)}
      />
      <input
        type="number"
        min="0"
        placeholder={t('€ Max')}
        aria-label={t('€ Max')}
        value={maxInput}
        onChange={(e) => setMax(e.target.value)}
      />
      <button className="btn btn-sm" type="submit">
        {t('Go')}
      </button>
    </form>
  );
}
