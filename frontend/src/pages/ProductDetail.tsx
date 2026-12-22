import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { Img } from '../components/Img';
import { ProductRow } from '../components/ProductRow';
import { Spinner } from '../components/Spinner';
import { Stars } from '../components/Stars';
import { useI18n } from '../i18n/i18n';
import { api, errorMessage } from '../lib/api';
import { useProduct, useRelated, useReviews, useReviewSummary } from '../lib/catalog';
import { FREE_SHIPPING_FROM, SHIPPING_FEE } from '../lib/config';
import type { Product, Review, ReviewSummary } from '../lib/models';
import { useSession, useShopActions } from '../lib/queries';
import { rememberViewed } from '../lib/recently-viewed';
import { toast } from '../lib/toast';
import styles from './ProductDetail.module.css';

export default function ProductDetail() {
  const id = Number(useParams().id);
  // A new key per product resets the quantity, gallery and review form when moving to a related product.
  return <ProductPage key={id} id={id} />;
}

function ProductPage({ id }: { id: number }) {
  const { t, price, num, date } = useI18n();
  const location = useLocation();
  const actions = useShopActions();
  const { data: p, isError } = useProduct(id);
  const related = useRelated(id).data ?? [];
  const [activeImage, setActiveImage] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  // The delivery date is an estimate: 3 days after the page was opened.
  const [deliveryDate] = useState(() => Date.now() + 3 * 86_400_000);

  // Remember this product for the "Your browsing history" shelf on the home page.
  useEffect(() => {
    if (p) rememberViewed(p.id);
  }, [p]);

  // Links like /product/5#reviews jump to the reviews once the page has content.
  useEffect(() => {
    if (p && location.hash === '#reviews') document.getElementById('reviews')?.scrollIntoView();
  }, [p, location.hash]);

  if (isError || !Number.isInteger(id)) {
    return (
      <div className="container">
        <title>{`${t('Product not found')} – RamyasShop`}</title>
        <div className="panel empty">
          <h2>{t("Sorry, we couldn't find that page")}</h2>
          <p className="muted">{t('The product may have been removed or is no longer available.')}</p>
          <Link to="/" className="btn btn-primary">
            {t('Go to the homepage')}
          </Link>
        </div>
      </div>
    );
  }
  if (!p) return <Spinner />;

  const shown = activeImage ?? p.images[0] ?? p.imageUrl;
  const qtyOptions = Array.from({ length: Math.min(p.stock, 10) }, (_, i) => i + 1);

  const addToCart = async () => {
    setBusy(true);
    await actions.addToCart(p.id, quantity, p.name);
    setBusy(false);
  };

  return (
    <div className={styles.page}>
      <title>{`${p.name} – RamyasShop`}</title>
      <nav className={`${styles.crumbs} small`} aria-label="Breadcrumb">
        <Link to={`/search?category=${p.category.slug}`}>{p.category.name}</Link> ›{' '}
        <Link to={`/search?category=${p.category.slug}&brand=${encodeURIComponent(p.brand)}`}>{p.brand}</Link>
      </nav>

      <div className={styles.main}>
        <div className={styles.gallery}>
          <div className={styles.thumbs}>
            {p.images.map((img, i) => (
              <button
                key={img}
                type="button"
                className={img === shown ? styles.on : undefined}
                onMouseEnter={() => setActiveImage(img)}
                onClick={() => setActiveImage(img)}
                aria-label={`${p.name} ${i + 1}`}
              >
                <Img src={img} alt="" />
              </button>
            ))}
          </div>
          <div className={styles.big}>
            <Img src={shown} alt={p.name} loading="eager" />
          </div>
        </div>

        <div>
          <h1 className={styles.title}>{p.name}</h1>
          <Link className={styles.brand} to={`/search?brand=${encodeURIComponent(p.brand)}`}>
            {t('Visit the {brand} Store', { brand: p.brand })}
          </Link>
          {p.reviewCount > 0 && (
            <div className={styles.ratingLine}>
              <span>{num(p.rating, 1)}</span> <Stars rating={p.rating} />
              <a href="#reviews">{t('{n} ratings', { n: p.reviewCount })}</a>
            </div>
          )}
          <hr className="divider" />
          {p.discountPercent > 0 && <span className={styles.dealBadge}>{t('Limited time deal')}</span>}
          <div className={styles.priceLine}>
            {p.discountPercent > 0 && <span className={styles.pct}>-{p.discountPercent}%</span>}
            <span className={styles.price}>{price(p.price)}</span>
          </div>
          {p.discountPercent > 0 && (
            <div className="muted small">
              {t('List Price:')} <s>{price(p.listPrice)}</s>
            </div>
          )}
          <div className="small">{t('Inclusive of VAT')}</div>
          <div className={styles.perks}>
            <div>
              <span aria-hidden="true">🚚</span>
              {t('Free Delivery')}
            </div>
            <div>
              <span aria-hidden="true">↩</span>
              {t('30 days Return')}
            </div>
            <div>
              <span aria-hidden="true">🔒</span>
              {t('Secure transaction')}
            </div>
            <div>
              <span aria-hidden="true">💵</span>
              {t('Pay on Delivery')}
            </div>
          </div>
          <hr className="divider" />
          {p.features.length > 0 && (
            <>
              <h3 className={styles.h3}>{t('About this item')}</h3>
              <ul className={styles.features}>
                {p.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className={`${styles.buybox} box`}>
          <div className={styles.buyPrice}>{price(p.price)}</div>
          <div className="small">
            {t(p.price >= FREE_SHIPPING_FROM ? 'FREE delivery' : '{fee} delivery', { fee: price(SHIPPING_FEE) })}{' '}
            <b>{date(deliveryDate, 'day')}</b>.
            {p.price < FREE_SHIPPING_FROM && (
              <div className="muted">
                {t('FREE delivery on orders over {amount}.', { amount: price(FREE_SHIPPING_FROM) })}
              </div>
            )}
          </div>
          {p.stock === 0 ? (
            <>
              <div className={`${styles.stock} red`}>{t('Currently unavailable.')}</div>
              <p className="small muted">{t("We don't know when or if this item will be back in stock.")}</p>
            </>
          ) : (
            <>
              <div className={`${styles.stock} ${p.stock > 5 ? 'green' : 'red'}`}>
                {t(p.stock > 5 ? 'In stock' : 'Only {n} left in stock - order soon.', { n: p.stock })}
              </div>
              {/* Seller line: fixed display text, not taken from the product data. */}
              <div className={`small ${styles.seller}`}>
                <span className="muted">{t('Ships from')}</span> RamyasShop
                <br />
                <span className="muted">{t('Sold by')}</span> {p.brand} Retail
              </div>
              <label className={styles.qty}>
                {t('Quantity:')}
                <select value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
                  {qtyOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn-primary btn-block" type="button" disabled={busy} onClick={() => addToCart()}>
                {t('Add to Cart')}
              </button>
              {/* Buy Now is disabled because checkout is not available yet. */}
              <button className="btn btn-accent btn-block" type="button" disabled>
                {t('Buy Now')}
              </button>
            </>
          )}
          <hr className="divider" />
          <button className="btn btn-block" type="button" onClick={() => void actions.toggleWishlist(p.id)}>
            {t(actions.inWishlist(p.id) ? '♥ In your Wish List' : '♡ Add to Wish List')}
          </button>
        </div>
      </div>

      {p.description && (
        <section className={`panel ${styles.desc}`}>
          <h2>{t('Product description')}</h2>
          <p>{p.description}</p>
        </section>
      )}

      <ProductRow
        title="Products related to this item"
        products={related}
        link={`/search?category=${p.category.slug}`}
      />

      <Reviews product={p} />
    </div>
  );
}

function pct(s: ReviewSummary, star: number): number {
  return s.total ? Math.round(((s.distribution[star] ?? 0) / s.total) * 100) : 0;
}

/**
 * The reviews section: the rating summary with bars, a form to write or edit your own review, and the list of reviews.
 * You can delete your own reviews, and admins can delete any review.
 */
function Reviews({ product: p }: { product: Product }) {
  const { t, num, date } = useI18n();
  const queryClient = useQueryClient();
  const { user, isAdmin } = useSession();
  const actions = useShopActions();
  const summary = useReviewSummary(p.id).data;
  const [pages, setPages] = useState(1); // how many batches of 5 reviews are loaded
  const reviewsPage = useReviews(p.id, pages).data;
  const reviews = reviewsPage?.content ?? [];
  // "See more" is offered while reviews remain, up to 10 batches (50 reviews).
  const hasMore = !!reviewsPage && reviews.length < reviewsPage.totalElements && pages < 10;
  // The review form. null = closed; otherwise the values being typed.
  const [form, setForm] = useState<{ rating: number; title: string; comment: string } | null>(null);
  const [busy, setBusy] = useState(false);

  /** After a change, reload the reviews and the product (its rating changes too). */
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reviews', p.id] }),
      queryClient.invalidateQueries({ queryKey: ['product', p.id] }),
    ]);

  /** Opens the form. If the visitor already reviewed this product, the form starts with that review. */
  const openForm = () => {
    if (!actions.requireLogin()) return;
    const mine = reviews.find((r) => r.userId === user?.id);
    setForm({ rating: mine?.rating ?? 0, title: mine?.title ?? '', comment: mine?.comment ?? '' });
  };

  /** Saves the review. The server decides whether it is new or an update. */
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      await api.post(`/products/${p.id}/reviews`, form);
      setForm(null);
      toast.success(t('Thank you! Your review has been published.'));
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: Review) => {
    if (!window.confirm(t('Delete this review?'))) return;
    try {
      await api.delete(`/reviews/${r.id}`);
      toast.info(t('Review deleted'));
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <section className={`panel ${styles.reviews}`} id="reviews">
      <div>
        <h2>{t('Customer reviews')}</h2>
        {summary && (
          <>
            <div className={styles.avg}>
              <Stars rating={summary.average} size="lg" />{' '}
              <b>{t('{avg} out of 5', { avg: num(summary.average, 1) })}</b>
            </div>
            <div className="muted small">{t('{n} global ratings', { n: summary.total })}</div>
            <div className={styles.bars}>
              {[5, 4, 3, 2, 1].map((star) => (
                <div key={star} className={styles.barRow}>
                  <span>{t('{n} star', { n: star })}</span>
                  <div
                    className={styles.bar}
                    role="meter"
                    aria-valuenow={pct(summary, star)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={t('{n} star', { n: star })}
                  >
                    <div style={{ width: `${pct(summary, star)}%` }} />
                  </div>
                  <span>{pct(summary, star)}%</span>
                </div>
              ))}
            </div>
          </>
        )}
        <hr className="divider" />
        <h3 className={styles.h3}>{t('Review this product')}</h3>
        <p className="small">{t('Share your thoughts with other customers')}</p>
        {!form ? (
          <button className="btn btn-block" type="button" onClick={openForm}>
            {t('Write a product review')}
          </button>
        ) : (
          <form className={styles.reviewForm} onSubmit={submit}>
            <div className={styles.starPicker} role="radiogroup" aria-label={t('Rating')}>
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={form.rating === s}
                  className={s <= form.rating ? styles.on : undefined}
                  onClick={() => setForm({ ...form, rating: s })}
                  aria-label={t('{n} stars', { n: s })}
                >
                  ★
                </button>
              ))}
            </div>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={t('Headline (optional)')}
              aria-label={t('Headline (optional)')}
              maxLength={150}
            />
            <textarea
              value={form.comment}
              onChange={(e) => setForm({ ...form, comment: e.target.value })}
              rows={4}
              placeholder={t('What did you like or dislike?')}
              aria-label={t('What did you like or dislike?')}
              maxLength={2000}
              required
            />
            {/* Submit needs a star rating and a comment. */}
            <div className={styles.rowActions}>
              <button className="btn btn-primary" type="submit" disabled={busy || !form.rating || !form.comment.trim()}>
                {t('Submit')}
              </button>
              <button className="btn" type="button" onClick={() => setForm(null)}>
                {t('Cancel')}
              </button>
            </div>
          </form>
        )}
      </div>

      <div>
        <h3 className={styles.h3}>{t('Top reviews')}</h3>
        {reviews.length === 0 && <p className="muted">{t('No reviews yet. Be the first to review this product!')}</p>}
        {reviews.map((r) => (
          <article key={r.id} className={styles.review}>
            <div className={styles.who}>
              <span className={styles.avatar} aria-hidden="true">
                {r.userName.charAt(0)}
              </span>
              {r.userName}
            </div>
            <div className={styles.rHead}>
              <Stars rating={r.rating} /> <b>{r.title}</b>
            </div>
            <div className="small muted">{t('Reviewed on {date}', { date: date(r.createdAt, 'long') })}</div>
            {r.verifiedPurchase && <div className={`small ${styles.verified}`}>{t('Verified Purchase')}</div>}
            <p>{r.comment}</p>
            {(user?.id === r.userId || isAdmin) && (
              <button className="linkbtn small" type="button" onClick={() => remove(r)}>
                {t('Delete')}
              </button>
            )}
          </article>
        ))}
        {hasMore && (
          <button className="btn" type="button" onClick={() => setPages((n) => n + 1)}>
            {t('See more reviews')}
          </button>
        )}
      </div>
    </section>
  );
}
