// The admin form to add a new product (no id in the URL) or edit an existing one (/admin/products/:id).
// Texts are entered in English and German; the German ones are shown to German-speaking visitors.
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Img } from '../../components/Img';
import { Spinner } from '../../components/Spinner';
import { useI18n } from '../../i18n/i18n';
import { ADMIN_KEY, useAdminProduct } from '../../lib/admin';
import { api, errorMessage } from '../../lib/api';
import type { AdminProduct, ProductRequest } from '../../lib/models';
import { useCategories } from '../../lib/queries';
import { toast } from '../../lib/toast';
import styles from './Admin.module.css';

/** The form's fields. Numbers are kept as text while they are typed and converted when saving. */
interface FormValues {
  name: string;
  nameDe: string;
  brand: string;
  categoryId: string;
  price: string;
  listPrice: string; // empty = no separate list price
  stock: string;
  imageUrl: string;
  images: string; // one URL per line
  features: string; // one feature per line
  featuresDe: string;
  description: string;
  descriptionDe: string;
  active: boolean;
}

const EMPTY: FormValues = {
  name: '',
  nameDe: '',
  brand: '',
  categoryId: '',
  price: '',
  listPrice: '',
  stock: '0',
  imageUrl: '',
  images: '',
  features: '',
  featuresDe: '',
  description: '',
  descriptionDe: '',
  active: true,
};

function fromProduct(p: AdminProduct): FormValues {
  return {
    name: p.name,
    nameDe: p.nameDe ?? '',
    brand: p.brand,
    categoryId: String(p.category.id),
    price: String(p.price),
    listPrice: String(p.listPrice),
    stock: String(p.stock),
    imageUrl: p.imageUrl,
    images: p.images.join('\n'),
    features: p.features.join('\n'),
    featuresDe: p.featuresDe.join('\n'),
    description: p.description ?? '',
    descriptionDe: p.descriptionDe ?? '',
    active: p.active,
  };
}

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/** Checks the required fields and their limits. The server checks again when saving. */
function isValid(v: FormValues): boolean {
  const price = Number(v.price);
  const stock = Number(v.stock);
  const list = v.listPrice.trim() === '' ? null : Number(v.listPrice); // an empty list price is allowed
  return (
    !!v.name.trim() &&
    v.name.length <= 300 &&
    !!v.brand.trim() &&
    v.brand.length <= 100 &&
    !!v.categoryId &&
    v.price.trim() !== '' &&
    price >= 0.01 &&
    (list === null || list >= 0.01) &&
    v.stock.trim() !== '' &&
    Number.isInteger(stock) &&
    stock >= 0 &&
    !!v.imageUrl.trim()
  );
}

export default function AdminProductForm() {
  const { id } = useParams();
  const productId = id ? Number(id) : null; // null = a new product
  const { data, error } = useAdminProduct(productId);

  if (productId !== null && error) {
    return (
      <div className="alert alert-error" role="alert">
        {errorMessage(error, 'Product not found')}
      </div>
    );
  }
  if (productId !== null && !data) return <Spinner />;
  // The key gives the form fresh starting values when moving from one product to another.
  return <ProductForm key={productId ?? 'new'} productId={productId} initial={data ? fromProduct(data) : EMPTY} />;
}

function ProductForm({ productId, initial }: { productId: number | null; initial: FormValues }) {
  const { t, price } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const categories = useCategories().data ?? [];
  const [v, setV] = useState(initial);
  const [submitted, setSubmitted] = useState(false); // errors are shown only after the first save attempt
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const valid = isValid(v);

  const field =
    (key: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setV((cur) => ({ ...cur, [key]: e.target.value }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid) return;
    const body: ProductRequest = {
      name: v.name.trim(),
      nameDe: v.nameDe.trim(),
      brand: v.brand.trim(),
      categoryId: Number(v.categoryId),
      price: Number(v.price),
      listPrice: v.listPrice.trim() ? Number(v.listPrice) : null,
      stock: Number(v.stock),
      imageUrl: v.imageUrl.trim(),
      images: lines(v.images),
      features: lines(v.features),
      featuresDe: lines(v.featuresDe),
      description: v.description,
      descriptionDe: v.descriptionDe,
      active: v.active,
    };
    setSaving(true);
    setError('');
    try {
      if (productId) await api.put(`/admin/products/${productId}`, body);
      else await api.post('/admin/products', body);
      await queryClient.invalidateQueries({ queryKey: [...ADMIN_KEY] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      toast.success(t('Product saved'));
      void navigate('/admin/products');
    } catch (err) {
      setSaving(false);
      setError(errorMessage(err));
      window.scrollTo({ top: 0, behavior: 'smooth' }); // the error box is at the top of the page
    }
  };

  const title = productId ? t('Edit product #{id}', { id: productId }) : t('Add a product');
  return (
    <>
      <title>{`Admin – ${title}`}</title>
      <div className="small">
        <Link to="/admin/products">← {t('All products')}</Link>
      </div>
      <h1 className="page-title">{title}</h1>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {/* Two columns: the fields on the left, and a live preview on the right. noValidate: our own messages are used. */}
      <form onSubmit={save} className={styles.formLayout} noValidate>
        <div className={`box ${styles.fields}`}>
          <label>
            {t('Product name (English)')} *
            <input
              value={v.name}
              onChange={field('name')}
              maxLength={300}
              required
              aria-invalid={submitted && !v.name.trim()}
            />
          </label>
          <label>
            {t('Product name (German)')}
            <input value={v.nameDe} onChange={field('nameDe')} maxLength={300} lang="de" />
          </label>
          <div className={styles.formTwo}>
            <label>
              {t('Brand')} *
              <input
                value={v.brand}
                onChange={field('brand')}
                maxLength={100}
                required
                aria-invalid={submitted && !v.brand.trim()}
              />
            </label>
            <label>
              {t('Category')} *
              <select
                value={v.categoryId}
                onChange={field('categoryId')}
                required
                aria-invalid={submitted && !v.categoryId}
              >
                <option value="" disabled>
                  {t('Select a category')}
                </option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className={styles.formThree}>
            <label>
              {t('Selling price (€)')} *
              <input type="number" step="0.01" min="0.01" value={v.price} onChange={field('price')} required />
            </label>
            <label>
              {t('List price (€)')}
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={v.listPrice}
                onChange={field('listPrice')}
                placeholder={t('Same as price')}
              />
            </label>
            <label>
              {t('Stock')} *
              <input type="number" min="0" step="1" value={v.stock} onChange={field('stock')} required />
            </label>
          </div>
          <label>
            {t('Main image URL')} *
            <input value={v.imageUrl} onChange={field('imageUrl')} placeholder="https://…" required />
          </label>
          <label>
            <span>
              {t('More image URLs')} <span className="muted small">({t('one per line')})</span>
            </span>
            <textarea rows={3} value={v.images} onChange={field('images')} />
          </label>
          <label>
            <span>
              {t('Key features (English)')}{' '}
              <span className="muted small">({t('one per line, shown as "About this item"')})</span>
            </span>
            <textarea rows={5} value={v.features} onChange={field('features')} />
          </label>
          <label>
            <span>
              {t('Key features (German)')}{' '}
              <span className="muted small">({t('one per line, same order as the English list')})</span>
            </span>
            <textarea rows={5} value={v.featuresDe} onChange={field('featuresDe')} lang="de" />
          </label>
          <label>
            {t('Description (English)')}
            <textarea rows={5} value={v.description} onChange={field('description')} maxLength={4000} />
          </label>
          <label>
            {t('Description (German)')}
            <textarea rows={5} value={v.descriptionDe} onChange={field('descriptionDe')} maxLength={4000} lang="de" />
          </label>
          <p className="muted small">
            {t('Customers who browse in German see the German texts. Leave them empty to show the English ones.')}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={v.active}
              onChange={(e) => setV((cur) => ({ ...cur, active: e.target.checked }))}
            />{' '}
            {t('Active (visible in the store)')}
          </label>
          {submitted && !valid && (
            <div className="field-error">{t('Please fill in all required fields with valid values.')}</div>
          )}
          <div className={styles.formActions}>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {t(saving ? 'Saving…' : 'Save product')}
            </button>
            <Link className="btn" to="/admin/products">
              {t('Cancel')}
            </Link>
          </div>
        </div>
        <div className={`box ${styles.preview}`}>
          <h3>{t('Preview')}</h3>
          <div className={styles.previewImg}>
            {v.imageUrl ? <Img src={v.imageUrl} alt={t('Preview')} /> : <span className="muted">{t('No image')}</span>}
          </div>
          <p>
            <b>{v.name || t('Product name')}</b>
          </p>
          <p className="price-red">{price(Number(v.price) || 0)}</p>
        </div>
      </form>
    </>
  );
}
