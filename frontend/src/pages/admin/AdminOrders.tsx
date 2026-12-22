import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { Pagination } from '../../components/Pagination';
import { Spinner } from '../../components/Spinner';
import { useI18n } from '../../i18n/i18n';
import { ADMIN_KEY, isBackwards, ORDER_STATUSES, useAdminOrders } from '../../lib/admin';
import { api, errorMessage } from '../../lib/api';
import { cityLine, ORDER_STATUS_LABEL, PAYMENT_LABEL, PAYMENT_STATUS_LABEL } from '../../lib/config';
import type { Order, OrderStatus } from '../../lib/models';
import { toast } from '../../lib/toast';
import styles from './Admin.module.css';

export default function AdminOrders() {
  const { t, price, date } = useI18n();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<OrderStatus | ''>(''); // '' = all statuses
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const { data: pg, refetch } = useAdminOrders(filter, page);
  const label = (s: string) => t(ORDER_STATUS_LABEL[s] ?? s);

  const choose = (s: OrderStatus | '') => {
    setFilter(s);
    setPage(0);
  };

  /**
   * Saves a new status for one order. Cancelling asks first and gives the stock back.
   * On failure, the list is reloaded so the drop-down shows the real status again.
   */
  const changeStatus = async (o: Order, status: OrderStatus) => {
    if (
      status === 'CANCELLED' &&
      !window.confirm(t('Cancel order {number}? Stock will be restored.', { number: o.orderNumber }))
    ) {
      void refetch(); // reset the drop-down to the old value
      return;
    }
    setBusyId(o.id);
    try {
      const updated = await api.patch<Order>(`/admin/orders/${o.id}/status`, { status });
      toast.success(
        t('Order {number} is now "{status}"', { number: updated.orderNumber, status: label(updated.status) }),
      );
      void queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
    } catch (e) {
      toast.error(errorMessage(e));
      void refetch();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <title>{`Admin – ${t('Orders')}`}</title>
      <h1 className="page-title">{t('Orders')}</h1>
      <div className={styles.tabs} role="group" aria-label={t('Status')}>
        <button
          type="button"
          className={filter === '' ? styles.on : undefined}
          aria-pressed={filter === ''}
          onClick={() => choose('')}
        >
          {t('All')}
        </button>
        {ORDER_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            className={filter === s ? styles.on : undefined}
            aria-pressed={filter === s}
            onClick={() => choose(s)}
          >
            {label(s)}
          </button>
        ))}
      </div>

      {!pg ? (
        <Spinner />
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Order #')}</th>
                  <th>{t('Date')}</th>
                  <th>{t('Customer')}</th>
                  <th>{t('Items')}</th>
                  <th>{t('Total')}</th>
                  <th>{t('Payment')}</th>
                  <th>{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {pg.content.length === 0 && (
                  <tr>
                    <td colSpan={7} className="muted">
                      {t('No orders found.')}
                    </td>
                  </tr>
                )}
                {pg.content.map((o) => (
                  <Fragment key={o.id}>
                    <tr className={styles.row} onClick={() => setExpanded((cur) => (cur === o.id ? null : o.id))}>
                      <td>
                        <button
                          type="button"
                          className="linkbtn"
                          aria-expanded={expanded === o.id}
                          onClick={(e) => {
                            e.stopPropagation(); // the row's own click handler must not run as well
                            setExpanded((cur) => (cur === o.id ? null : o.id));
                          }}
                        >
                          <b>{o.orderNumber}</b>
                        </button>
                      </td>
                      <td>{date(o.createdAt, 'dateTime')}</td>
                      <td>
                        {o.customerName}
                        <br />
                        <span className="muted small">{o.customerEmail}</span>
                      </td>
                      <td>{o.itemCount}</td>
                      <td>{price(o.total)}</td>
                      <td>
                        {t(PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod)}
                        <br />
                        <span className="muted small">
                          {t(PAYMENT_STATUS_LABEL[o.paymentStatus] ?? o.paymentStatus)}
                        </span>
                      </td>
                      {/* Delivered and cancelled orders are final: shown as a badge. Others get a status drop-down. */}
                      <td onClick={(e) => e.stopPropagation()}>
                        {o.status === 'CANCELLED' || o.status === 'DELIVERED' ? (
                          <span className={`badge badge-${o.status}`}>{label(o.status)}</span>
                        ) : (
                          <select
                            className={styles.statusSelect}
                            value={o.status}
                            disabled={busyId === o.id}
                            aria-label={t('Status')}
                            onChange={(e) => changeStatus(o, e.target.value as OrderStatus)}
                          >
                            {/* Earlier statuses are disabled: orders only move forward. */}
                            {ORDER_STATUSES.map((s) => (
                              <option key={s} value={s} disabled={isBackwards(o.status, s)}>
                                {label(s)}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                    {expanded === o.id && (
                      <tr className={styles.detail}>
                        <td colSpan={7}>
                          <div className={styles.detailGrid}>
                            <div>
                              <b>{t('Ship to')}</b>
                              <br />
                              {o.shippingAddress.fullName}, {o.shippingAddress.line1}
                              {o.shippingAddress.line2 ? `, ${o.shippingAddress.line2}` : ''},{' '}
                              {cityLine(o.shippingAddress)} · {o.shippingAddress.phone}
                            </div>
                            <div>
                              <b>{t('Items')}</b>
                              {o.items.map((it, i) => (
                                <div key={i} className="small">
                                  {it.quantity} × {it.productName} — {price(it.lineTotal)}
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={pg.page} totalPages={pg.totalPages} onPageChange={setPage} />
        </>
      )}
    </>
  );
}
