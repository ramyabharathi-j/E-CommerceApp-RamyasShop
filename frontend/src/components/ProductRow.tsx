import { Link } from 'react-router';
import { useI18n } from '../i18n/i18n';
import type { ProductSummary } from '../lib/models';
import { ProductCard } from './ProductCard';
import styles from './ProductRow.module.css';

/** A horizontally scrolling shelf of products, like "Today's Deals". `title` is an English translation key. */
export function ProductRow({ title, products, link }: { title: string; products: ProductSummary[]; link?: string }) {
  const { t } = useI18n();
  if (!products.length) return null;
  return (
    <section className={styles.row}>
      <div className={styles.head}>
        <h2>{t(title)}</h2>
        {link && (
          <Link to={link} className={styles.all}>
            {t('See all')} <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
      <div className={styles.shelf}>
        {products.map((p) => (
          <div key={p.id} className={styles.item}>
            <ProductCard product={p} compact />
          </div>
        ))}
      </div>
    </section>
  );
}
