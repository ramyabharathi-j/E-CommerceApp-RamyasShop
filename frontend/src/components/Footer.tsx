import { Link } from 'react-router';
import { useI18n } from '../i18n/i18n';
import { FREE_SHIPPING_FROM } from '../lib/config';
import styles from './Footer.module.css';

export function Footer() {
  const { t, price } = useI18n();
  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.brandCol}>
          <span className={styles.logo}>
            ramyas<b>shop</b>
          </span>
          <p>{t('FREE delivery on orders over {amount}', { amount: price(FREE_SHIPPING_FROM) })}</p>
          <button className={styles.top} type="button" onClick={toTop}>
            ↑ {t('Back to top')}
          </button>
        </div>
        {/* Link columns. Some links are placeholders that point to the home page. */}
        <div className={styles.links}>
          <div>
            <h4>{t('Get to Know Us')}</h4>
            <Link to="/">{t('About RamyasShop')}</Link>
            <Link to="/">{t('Careers')}</Link>
            <Link to="/">{t('Press Releases')}</Link>
          </div>
          <div>
            <h4>{t('Shop with Us')}</h4>
            <Link to="/search?sort=discount">{t("Today's Deals")}</Link>
            <Link to="/search?sort=newest">{t('New Arrivals')}</Link>
            <Link to="/search?sort=rating">{t('Top Rated')}</Link>
          </div>
          <div>
            <h4>{t('Let Us Help You')}</h4>
            <Link to="/account">{t('Your Account')}</Link>
            <Link to="/orders">{t('Returns Centre')}</Link>
            <Link to="/wishlist">{t('Your Wish List')}</Link>
          </div>
          <div>
            <h4>{t('Shipping')}</h4>
            <span>{t('Secure payments')}</span>
            <span>{t('Easy returns')}</span>
          </div>
        </div>
      </div>
      <div className={styles.bottom}>
        <span>
          © {new Date().getFullYear()} {t('RamyasShop demo store. All products and brands are fictional.')}
        </span>
      </div>
    </footer>
  );
}
