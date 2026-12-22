import { useState } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/i18n';
import { FREE_SHIPPING_FROM } from '../lib/config';
import type { ProductSummary } from '../lib/models';
import { useShopActions } from '../lib/queries';
import { Img } from './Img';
import styles from './ProductCard.module.css';
import { Stars } from './Stars';

/**
 * `compact` is the small version used on shelves: no stock notes, no button, no "deal" badge.
 */
export function ProductCard({ product: p, compact = false }: { product: ProductSummary; compact?: boolean }) {
  const { t, price } = useI18n();
  const actions = useShopActions();
  const [adding, setAdding] = useState(false);
  const inList = actions.inWishlist(p.id);

  const add = async () => {
    setAdding(true);
    await actions.addToCart(p.id, 1, p.name);
    setAdding(false);
  };

  return (
    <div className={`${styles.card} ${compact ? styles.compact : ''}`}>
      {/* The picture is a link too, but hidden from keyboard and screen readers (the title link covers it). */}
      <Link className={styles.img} to={`/product/${p.id}`} tabIndex={-1} aria-hidden="true">
        <Img src={p.imageUrl} alt="" />
        {p.discountPercent >= 30 && !compact && <span className={styles.deal}>{t('Limited time deal')}</span>}
      </Link>
      <button
        className={`${styles.heart} ${inList ? styles.on : ''}`}
        type="button"
        onClick={() => void actions.toggleWishlist(p.id)}
        aria-pressed={inList}
        aria-label={t(inList ? 'Remove from Wish List' : 'Add to Wish List')}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"
            fill={inList ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <div className={styles.body}>
        <span className={styles.brand}>{p.brand}</span>
        <Link className={styles.title} to={`/product/${p.id}`} title={p.name}>
          {p.name}
        </Link>
        {p.reviewCount > 0 && (
          <Link className={styles.rating} to={`/product/${p.id}#reviews`}>
            <Stars rating={p.rating} /> <span>({p.reviewCount})</span>
          </Link>
        )}
        <div className={styles.priceRow}>
          <span className={styles.price}>{price(p.price)}</span>
          {p.discountPercent > 0 && (
            <>
              <s className={styles.mrp}>
                <span className="sr-only">{t('List Price:')} </span>
                {price(p.listPrice)}
              </s>
              <span className={styles.pct}>-{p.discountPercent}%</span>
            </>
          )}
        </div>
        {!compact &&
          (p.stock === 0 ? (
            <div className={styles.oos}>{t('Currently unavailable')}</div>
          ) : (
            <>
              <div className={styles.meta}>
                {p.price >= FREE_SHIPPING_FROM && <span className={styles.ship}>{t('FREE delivery')}</span>}
                {p.stock <= 5 && <span className={styles.low}>{t('Only {n} left in stock.', { n: p.stock })}</span>}
              </div>
              <button className={`btn btn-primary btn-sm ${styles.add}`} type="button" disabled={adding} onClick={add}>
                {t(adding ? 'Adding…' : 'Add to cart')}
              </button>
            </>
          ))}
      </div>
    </div>
  );
}
