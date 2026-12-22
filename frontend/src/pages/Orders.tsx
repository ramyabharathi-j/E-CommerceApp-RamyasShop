import { useState } from 'react';
import { Link } from 'react-router';
import { Img } from '../components/Img';
import { Pagination } from '../components/Pagination';
import { Spinner } from '../components/Spinner';
import { useI18n } from '../i18n/i18n';
import { cancelMyOrder, useMyOrders } from '../lib/account';
import { errorMessage } from '../lib/api';
import { ORDER_STATUS_LABEL } from '../lib/config';
import type { Order } from '../lib/models';
import { useShopActions } from '../lib/queries';
import { toast } from '../lib/toast';
import styles from './Orders.module.css';

const IN_TRANSIT = new Set(['PLACED', 'SHIPPED', 'OUT_FOR_DELIVERY']);
/** A fixed estimate: delivery is expected 4 days after the order was placed. */
const eta = (o: Order) => new Date(o.createdAt).getTime() + 4 * 86_400_000;

export default function Orders() {
  const { t, price, date } = useI18n();
  const actions = useShopActions();
  const [page, setPage] = useState(0);
  const { data } = useMyOrders(page);

  const cancel = async (o: Order) => {
    if (!window.confirm(t('Cancel order {number}?', { number: o.orderNumber }))) return;
    try {
      await cancelMyOrder(o.id);
      toast.info(t('Your order has been cancelled'));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="container narrow">
      <title>{`${t('Your Orders')} – RamyasShop`}</title>
      <nav className="small" aria-label="Breadcrumb">
        <Link to="/account">{t('Your Account')}</Link> › <span className="price-red">{t('Your Orders')}</span>
      </nav>
      <h1 className="page-title">{t('Your Orders')}</h1>

      {!data ? (
        <Spinner />
      ) : data.content.length === 0 ? (
        <div className="panel empty">
          <h2>{t('You have not placed any orders yet')}</h2>
          <Link to="/" className="btn btn-primary">
            {t('Start shopping')}
          </Link>
        </div>
      ) : (
        <>
          <p>
            <b>{t(data.totalElements === 1 ? '{n} order placed' : '{n} orders placed', { n: data.totalElements })}</b>
          </p>
          {data.content.map((o) => (
            <article key={o.id} className={styles.order}>
              <div className={styles.ohead}>
                <div>
                  <span>{t('ORDER PLACED')}</span>
                  {date(o.createdAt, 'long')}
                </div>
                <div>
                  <span>{t('TOTAL')}</span>
                  {price(o.total)}
                </div>
                <div className={styles.hideSm}>
                  <span>{t('SHIP TO')}</span>
                  {o.shippingAddress.fullName}
                </div>
                <div className={styles.right}>
                  <span>
                    {t('ORDER #')} {o.orderNumber}
                  </span>
                  <Link to={`/orders/${o.id}`}>{t('View order details')}</Link>
                </div>
              </div>
              <div className={styles.obody}>
                <div>
                  <h3 className={o.status === 'CANCELLED' ? 'red' : o.status === 'DELIVERED' ? 'green' : undefined}>
                    {t(ORDER_STATUS_LABEL[o.status] ?? o.status)}
                    {IN_TRANSIT.has(o.status) && (
                      <span className="small muted"> – {t('arriving {date}', { date: date(eta(o), 'dayShort') })}</span>
                    )}
                  </h3>
                  {o.items.map((it, i) => (
                    <div key={i} className={styles.it}>
                      <Img src={it.imageUrl} alt="" />
                      <div>
                        {it.productId ? <Link to={`/product/${it.productId}`}>{it.productName}</Link> : it.productName}
                        <div className="small muted">
                          {t('Qty: {n}', { n: it.quantity })} · {price(it.unitPrice)}
                        </div>
                        {it.productId && (
                          <button
                            className="btn btn-primary btn-sm"
                            type="button"
                            onClick={() => void actions.addToCart(it.productId!, 1, it.productName)}
                          >
                            ↻ {t('Buy it again')}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className={styles.side}>
                  <Link className="btn btn-block" to={`/orders/${o.id}`}>
                    {t('Track package')}
                  </Link>
                  {o.status === 'PLACED' && (
                    <button className="btn btn-block" type="button" onClick={() => cancel(o)}>
                      {t('Cancel order')}
                    </button>
                  )}
                  {o.items[0]?.productId && (
                    <Link className="btn btn-block" to={`/product/${o.items[0].productId}#reviews`}>
                      {t('Write a product review')}
                    </Link>
                  )}
                </div>
              </div>
            </article>
          ))}
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            onPageChange={(p) => {
              setPage(p);
              window.scrollTo({ top: 0 });
            }}
          />
        </>
      )}
    </div>
  );
}
