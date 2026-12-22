import { Link } from 'react-router';
import { Img } from '../../components/Img';
import { Spinner } from '../../components/Spinner';
import { useI18n } from '../../i18n/i18n';
import { useAdminStats } from '../../lib/admin';
import { ORDER_STATUS_LABEL } from '../../lib/config';
import styles from './Admin.module.css';

export default function AdminDashboard() {
  const { t, price, date } = useI18n();
  const { data: s } = useAdminStats();

  if (!s) return <Spinner />;
  const entries = Object.entries(s.ordersByStatus);
  const maxStatus = Math.max(0, ...entries.map(([, v]) => v));

  return (
    <>
      <title>{`Admin – ${t('Dashboard')}`}</title>
      <h1 className="page-title">{t('Dashboard')}</h1>
      <div className={styles.cards}>
        <div className={`box ${styles.stat}`}>
          <span>{t('Revenue')}</span>
          <b>{price(s.revenue)}</b>
          <small className="muted">{t('excluding cancelled orders')}</small>
        </div>
        <div className={`box ${styles.stat}`}>
          <span>{t('Orders')}</span>
          <b>{s.totalOrders}</b>
          <Link to="/admin/orders" className="small">
            {t('Manage orders')}
          </Link>
        </div>
        <div className={`box ${styles.stat}`}>
          <span>{t('Active products')}</span>
          <b>{s.totalProducts}</b>
          <Link to="/admin/products" className="small">
            {t('Manage products')}
          </Link>
        </div>
        <div className={`box ${styles.stat}`}>
          <span>{t('Customers')}</span>
          <b>{s.totalUsers}</b>
          <Link to="/admin/users" className="small">
            {t('View customers')}
          </Link>
        </div>
      </div>

      <div className={styles.two}>
        {/* Bar chart: the length of each bar is relative to the status with the most orders. */}
        <div className="box">
          <h3 className={styles.h3}>{t('Orders by status')}</h3>
          {entries.map(([key, value]) => (
            <div key={key} className={styles.statusRow}>
              <span className={`badge badge-${key}`}>{t(ORDER_STATUS_LABEL[key] ?? key)}</span>
              <div className={styles.bar}>
                <div style={{ width: `${maxStatus ? (value / maxStatus) * 100 : 0}%` }} />
              </div>
              <b>{value}</b>
            </div>
          ))}
        </div>
        <div className="box">
          <h3 className={styles.h3}>
            {t('Low stock')} <span className="muted small">({t('fewer than 10 left')})</span>
          </h3>
          <table className="table">
            <tbody>
              {s.lowStock.length === 0 && (
                <tr>
                  <td className="muted">{t('All products are well stocked.')}</td>
                </tr>
              )}
              {s.lowStock.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Img className="thumb" src={p.imageUrl} alt="" />
                  </td>
                  <td>
                    <Link to={`/admin/products/${p.id}`}>{p.name}</Link>
                  </td>
                  <td className={p.stock === 0 ? 'red' : undefined}>
                    <b>{p.stock}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="box">
        <h3 className={styles.h3}>{t('Recent orders')}</h3>
        <div className={styles.tableWrap}>
          <table className="table">
            <thead>
              <tr>
                <th>{t('Order #')}</th>
                <th>{t('Date')}</th>
                <th>{t('Customer')}</th>
                <th>{t('Items')}</th>
                <th>{t('Total')}</th>
                <th>{t('Status')}</th>
              </tr>
            </thead>
            <tbody>
              {s.recentOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    {t('No orders yet. Place one from the store to see it here.')}
                  </td>
                </tr>
              )}
              {s.recentOrders.map((o) => (
                <tr key={o.id}>
                  <td>{o.orderNumber}</td>
                  <td>{date(o.createdAt, 'dateTime')}</td>
                  <td>
                    {o.customerName}
                    <br />
                    <span className="muted small">{o.customerEmail}</span>
                  </td>
                  <td>{o.itemCount}</td>
                  <td>{price(o.total)}</td>
                  <td>
                    <span className={`badge badge-${o.status}`}>{t(ORDER_STATUS_LABEL[o.status] ?? o.status)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
