import { Link, NavLink, Outlet } from 'react-router';
import { useI18n } from '../../i18n/i18n';
import styles from './Admin.module.css';

export default function AdminLayout() {
  const { t } = useI18n();
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? styles.on : undefined);
  return (
    <div className={styles.admin}>
      <nav className={styles.side} aria-label={t('Admin')}>
        <div className={styles.brand}>⚙ {t('Seller Central')}</div>
        {/* "end" makes the dashboard link active only on /admin itself, not on every admin page. */}
        <NavLink to="/admin" end className={cls}>
          📊 {t('Dashboard')}
        </NavLink>
        <NavLink to="/admin/products" className={cls}>
          🏷 {t('Products')}
        </NavLink>
        <NavLink to="/admin/orders" className={cls}>
          📦 {t('Orders')}
        </NavLink>
        <NavLink to="/admin/users" className={cls}>
          👥 {t('Customers')}
        </NavLink>
        <NavLink to="/admin/support" className={cls}>
          💬 {t('Support')}
        </NavLink>
        <Link to="/" className={styles.back}>
          ← {t('Back to store')}
        </Link>
      </nav>
      <section className={styles.content}>
        <Outlet />
      </section>
    </div>
  );
}
