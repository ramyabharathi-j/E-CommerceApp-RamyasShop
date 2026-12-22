import { Link, useParams, useSearchParams } from 'react-router';
import { Img } from '../components/Img';
import { Spinner } from '../components/Spinner';
import { useI18n } from '../i18n/i18n';
import { cancelMyOrder, useMyOrder } from '../lib/account';
import { errorMessage } from '../lib/api';
import { cityLine, ORDER_STATUS_LABEL, PAYMENT_LABEL, PAYMENT_STATUS_LABEL } from '../lib/config';
import type { Order, OrderStatus } from '../lib/models';
import { useShopActions } from '../lib/queries';
import { toast } from '../lib/toast';
import styles from './OrderDetail.module.css';

/** The steps of the progress bar, in order. A cancelled order does not use them. */
const STEPS: OrderStatus[] = ['PLACED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export default function OrderDetail() {
  const { t, price, date } = useI18n();
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const actions = useShopActions();
  const { data: o, isError } = useMyOrder(id);

  const cancel = async (order: Order) => {
    if (!window.confirm(t('Cancel order {number}?', { number: order.orderNumber }))) return;
    try {
      await cancelMyOrder(order.id);
      toast.info(t('Your order has been cancelled'));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (isError || !Number.isInteger(id)) {
    return (
      <div className="container narrow">
        <div className="panel empty">
          <h2>{t('Order not found')}</h2>
          <Link to="/orders" className="btn">
            {t('Back to your orders')}
          </Link>
        </div>
      </div>
    );
  }
  if (!o) return <Spinner />;

  const stepIndex = STEPS.indexOf(o.status); // which step the order has reached (-1 when not in the list)
  const a = o.shippingAddress;

  return (
    <div className="container narrow">
      <title>{`${t('Order Details')} – RamyasShop`}</title>
      <nav className="small" aria-label="Breadcrumb">
        <Link to="/account">{t('Your Account')}</Link> › <Link to="/orders">{t('Your Orders')}</Link> ›{' '}
        <span className="price-red">{t('Order Details')}</span>
      </nav>
      {/* Thank-you banner for ?placed=…, which the old checkout used to add. Nothing sets it at the moment. */}
      {params.get('placed') && (
        <div className="alert alert-success" role="status">
          <b>✔ {t('Order placed, thank you!')}</b> {t('Confirmation will be sent to your email. Your order number is')}{' '}
          <b>{o.orderNumber}</b>.
        </div>
      )}
      <h1 className="page-title">{t('Order Details')}</h1>
      <div className={`${styles.meta} small`}>
        {t('Ordered on {date}', { date: date(o.createdAt, 'long') })} <span className={styles.sep}>|</span>{' '}
        {t('Order#')} {o.orderNumber}
      </div>

      <div className={`box ${styles.grid}`}>
        <div>
          <h3>{t('Shipping Address')}</h3>
          <address className="small">
            {a.fullName}
            <br />
            {a.line1}
            <br />
            {a.line2 && (
              <>
                {a.line2}
                <br />
              </>
            )}
            {cityLine(a)}
            <br />
            {a.country}
            <br />
            {t('Phone:')} {a.phone}
          </address>
        </div>
        <div>
          <h3>{t('Payment Method')}</h3>
          <div className="small">{t(PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod)}</div>
          <div className="small muted">
            {t('Payment status:')} {t(PAYMENT_STATUS_LABEL[o.paymentStatus] ?? o.paymentStatus)}
          </div>
        </div>
        <div>
          <h3>{t('Order Summary')}</h3>
          <div className={`${styles.row} small`}>
            <span>{t('Item(s) Subtotal:')}</span>
            <span>{price(o.subtotal)}</span>
          </div>
          <div className={`${styles.row} small`}>
            <span>{t('Shipping:')}</span>
            <span>{price(o.shippingFee)}</span>
          </div>
          <div className={`${styles.row} ${styles.total}`}>
            <span>{t('Grand Total:')}</span>
            <span>{price(o.total)}</span>
          </div>
        </div>
      </div>

      <div className="box">
        {o.status === 'CANCELLED' ? (
          <>
            <h3 className="red">{t('Cancelled')}</h3>
            <p className="small">
              {t('This order was cancelled.')} {o.paymentStatus === 'REFUNDED' && t('Your refund has been initiated.')}
            </p>
          </>
        ) : (
          <>
            <h3>{t(ORDER_STATUS_LABEL[o.status] ?? o.status)}</h3>
            <ol className={styles.steps}>
              {STEPS.map((s, i) => (
                <li
                  key={s}
                  className={`${styles.stepper} ${i <= stepIndex ? styles.done : ''}`}
                  aria-current={i === stepIndex ? 'step' : undefined}
                >
                  <span className={styles.dot} aria-hidden="true">
                    {i <= stepIndex ? '✓' : ''}
                  </span>
                  <span className={styles.label}>{t(ORDER_STATUS_LABEL[s]!)}</span>
                </li>
              ))}
            </ol>
          </>
        )}
        <div>
          {o.items.map((it, i) => (
            <div key={i} className={styles.it}>
              <Img src={it.imageUrl} alt="" />
              <div className={styles.itInfo}>
                {it.productId ? <Link to={`/product/${it.productId}`}>{it.productName}</Link> : it.productName}
                <div className="small muted">{t('Qty: {n}', { n: it.quantity })}</div>
                <div className="price-red">
                  <b>{price(it.unitPrice)}</b>
                </div>
              </div>
              {/* Only items whose product still exists can be bought again or reviewed. */}
              {it.productId && (
                <div className={styles.itActions}>
                  <button
                    className="btn btn-primary btn-sm"
                    type="button"
                    onClick={() => void actions.addToCart(it.productId!, 1, it.productName)}
                  >
                    ↻ {t('Buy it again')}
                  </button>
                  <Link className="btn btn-sm" to={`/product/${it.productId}#reviews`}>
                    {t('Write a product review')}
                  </Link>
                </div>
              )}
            </div>
          ))}
        </div>
        {o.status === 'PLACED' && (
          <button className="btn" type="button" onClick={() => cancel(o)}>
            {t('Cancel this order')}
          </button>
        )}
      </div>
    </div>
  );
}
