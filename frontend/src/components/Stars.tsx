// A star rating bar: the stars are drawn by CSS, and the filled part's width shows the rating.
import { useI18n } from '../i18n/i18n';
import styles from './Stars.module.css';

/** `rating` is 0 to 5, and can have decimals (4.3 stars fills 86 % of the bar). `size` picks the small or large version. */
export function Stars({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'lg' }) {
  const { t, num } = useI18n();
  const label = t('{rating} out of 5 stars', { rating: num(rating, 1) });
  // Width as a percentage, kept between 0 and 100 even for bad input.
  const pct = Math.max(0, Math.min(100, (rating / 5) * 100));
  return (
    <span className={`${styles.stars} ${size === 'lg' ? styles.lg : ''}`} role="img" aria-label={label} title={label}>
      <span className={styles.fill} style={{ width: `${pct}%` }} />
    </span>
  );
}
