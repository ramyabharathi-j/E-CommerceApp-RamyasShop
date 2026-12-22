import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Img } from '../../components/Img';
import { Pagination } from '../../components/Pagination';
import { Spinner } from '../../components/Spinner';
import { useI18n } from '../../i18n/i18n';
import { ADMIN_KEY, useAdminProducts } from '../../lib/admin';
import { api, errorMessage } from '../../lib/api';
import type { ProductSummary } from '../../lib/models';
import { useCategories } from '../../lib/queries';
import { toast } from '../../lib/toast';
import styles from './Admin.module.css';

export default function AdminProducts() {
  const { t, price, num } = useI18n();
  const queryClient = useQueryClient();
  const categories = useCategories().data ?? [];
  const [q, setQ] = useState(''); // the text in the search box (not applied until Search is pressed)
  // The filters that are actually applied. Changing one of them sends a new request.
  const [filter, setFilter] = useState({ q: '', category: '', page: 0 });
  const { data: pg } = useAdminProducts(filter);

  const search = (e: FormEvent) => {
    e.preventDefault();
    setFilter((f) => ({ ...f, q: q.trim(), page: 0 }));
  };

  /**
   * Hides a product from the store after a confirmation. The product is not deleted: order history keeps it.
   */
  const deactivate = async (p: ProductSummary) => {
    const question = t(
      'Deactivate "{name}"? It will be hidden from the store and removed from carts. Order history is kept.',
      { name: p.name },
    );
    if (!window.confirm(question)) return;
    try {
      await api.delete(`/admin/products/${p.id}`);
      toast.info(t('Product deactivated'));
      await queryClient.invalidateQueries({ queryKey: [...ADMIN_KEY, 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] }); // the shop's own product lists
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      <title>{`Admin – ${t('Products')}`}</title>
      <div className={styles.head}>
        <h1 className="page-title">{t('Products')}</h1>
        <Link className="btn btn-primary" to="/admin/products/new">
          + {t('Add a product')}
        </Link>
      </div>
      {/* Search by text, and by category (the category choice applies at once). */}
      <form className={styles.filters} onSubmit={search} role="search">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('Search by name, brand…')}
          aria-label={t('Search')}
        />
        <select
          value={filter.category}
          onChange={(e) => setFilter((f) => ({ ...f, category: e.target.value, page: 0 }))}
          aria-label={t('Category')}
        >
          <option value="">{t('All categories')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
        <button className="btn" type="submit">
          {t('Search')}
        </button>
      </form>

      {!pg ? (
        <Spinner />
      ) : (
        <>
          <p className="muted small">{t('{n} products', { n: pg.totalElements })}</p>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <th>
                    <span className="sr-only">{t('Preview')}</span>
                  </th>
                  <th>{t('Name')}</th>
                  <th>{t('Category')}</th>
                  <th>{t('Price')}</th>
                  <th>{t('Stock')}</th>
                  <th>{t('Rating')}</th>
                  <th>{t('Status')}</th>
                  <th>
                    <span className="sr-only">{t('Edit')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pg.content.map((p) => (
                  <tr key={p.id} className={p.active ? undefined : styles.inactive}>
                    <td>
                      <Img className="thumb" src={p.imageUrl} alt="" />
                    </td>
                    <td className={styles.name}>
                      <Link to={`/admin/products/${p.id}`}>{p.name}</Link>
                      <div className="muted small">
                        {p.brand} · #{p.id}
                      </div>
                    </td>
                    <td>{p.categoryName}</td>
                    <td>
                      {price(p.price)}
                      {p.discountPercent > 0 && <div className="small muted">-{p.discountPercent}%</div>}
                    </td>
                    <td className={p.stock < 5 ? 'red' : undefined}>
                      <b>{p.stock}</b>
                    </td>
                    <td>{p.reviewCount ? `${num(p.rating, 1)} ★ (${p.reviewCount})` : '—'}</td>
                    <td>
                      {p.active ? (
                        <span className="badge badge-DELIVERED">{t('Active')}</span>
                      ) : (
                        <span className="badge badge-CANCELLED">{t('Inactive')}</span>
                      )}
                    </td>
                    <td className={styles.actions}>
                      <Link className="btn btn-sm" to={`/admin/products/${p.id}`}>
                        {t('Edit')}
                      </Link>
                      {p.active && (
                        <>
                          <Link className="btn btn-sm" to={`/product/${p.id}`} target="_blank" rel="noopener">
                            {t('View')}
                          </Link>
                          <button className="btn btn-sm btn-danger" type="button" onClick={() => deactivate(p)}>
                            {t('Deactivate')}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={pg.page}
            totalPages={pg.totalPages}
            onPageChange={(page) => setFilter((f) => ({ ...f, page }))}
          />
        </>
      )}
    </>
  );
}
