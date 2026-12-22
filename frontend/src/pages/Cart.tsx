// The shopping cart page: the items with quantity, delete and "save for later" actions, and an order summary.
// Checkout is not available yet, so the buy button is disabled.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Img } from '../components/Img';
import { useI18n } from '../i18n/i18n';
import { errorMessage } from '../lib/api';
import { FREE_SHIPPING_FROM } from '../lib/config';
import type { CartItem } from '../lib/models';
import { cartApi, useCart, wishlistApi } from '../lib/queries';
import { toast } from '../lib/toast';
import styles from './Cart.module.css';

/** The numbers offered in the quantity drop-down: 1 up to the stock (at most 10). Never below the current quantity. */
function qtyOptions(item: CartItem): number[] {
  const max = Math.max(item.quantity, Math.min(item.stock, 10));
  return Array.from({ length: max }, (_, i) => i + 1);
}

export default function Cart() {
  const { t, price } = useI18n();
  const { cart, refetch } = useCart();
  const [busyId, setBusyId] = useState<number | null>(null);
  const hasStockProblem = cart.items.some((i) => i.stock < i.quantity);
  const freeProgress = Math.min(100, (cart.subtotal / cart.freeShippingThreshold) * 100);
  const itemsLabel = t(cart.itemCount === 1 ? '{n} item' : '{n} items', { n: cart.itemCount });

  // Stock and prices may have changed since the cart was last loaded.
  useEffect(() => {
    void refetch();
  }, [refetch]);

  /**
   * Runs one change for one row: marks the row busy, shows `done` as a message on success, and on failure shows
   * the error and reloads the cart so the screen matches the server again.
   */
  const run = async (item: CartItem, action: () => Promise<unknown>, done?: string) => {
    setBusyId(item.productId);
    try {
      await action();
      if (done) toast.info(done);
    } catch (e) {
      toast.error(errorMessage(e));
      void refetch();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={`container ${styles.layout}`}>
      <title>{`${t('Shopping Cart')} – RamyasShop`}</title>
      <section className={`panel ${styles.items}`}>
        {cart.items.length === 0 ? (
          <div className={styles.emptyCart}>
            <h1>{t('Your RamyasShop Cart is empty')}</h1>
            <p>
              {t('Your shopping cart is waiting. Give it purpose – fill it with books, electronics, fashion and more.')}
            </p>
            <Link to="/" className="btn btn-primary">
              {t('Continue shopping')}
            </Link>
          </div>
        ) : (
          <>
            <div className={styles.head}>
              <h1>{t('Shopping Cart')}</h1>
              <span className="muted small">{t('Price')}</span>
            </div>
            {cart.items.map((item) => (
              <div key={item.productId} className={`${styles.item} ${busyId === item.productId ? styles.busy : ''}`}>
                <Link to={`/product/${item.productId}`} className={styles.img} tabIndex={-1} aria-hidden="true">
                  <Img src={item.imageUrl} alt="" />
                </Link>
                <div className={styles.info}>
                  <Link to={`/product/${item.productId}`} className={styles.name}>
                    {item.name}
                  </Link>
                  {item.stock === 0 ? (
                    <div className="red small">{t('Currently out of stock')}</div>
                  ) : item.stock < item.quantity ? (
                    <div className="red small">
                      {t('Only {n} left – please reduce the quantity', { n: item.stock })}
                    </div>
                  ) : item.stock <= 5 ? (
                    <div className="red small">{t('Only {n} left in stock', { n: item.stock })}</div>
                  ) : (
                    <div className="green small">{t('In stock')}</div>
                  )}
                  {item.price >= FREE_SHIPPING_FROM && (
                    <div className="small muted">{t('Eligible for FREE Shipping')}</div>
                  )}
                  <div className={styles.actions}>
                    <select
                      value={item.quantity}
                      aria-label={t('Quantity')}
                      onChange={(e) => run(item, () => cartApi.update(item.productId, Number(e.target.value)))}
                    >
                      {qtyOptions(item).map((n) => (
                        <option key={n} value={n}>
                          {t('Qty: {n}', { n })}
                        </option>
                      ))}
                    </select>
                    <span className={styles.sep}>|</span>
                    <button
                      className="linkbtn"
                      type="button"
                      onClick={() =>
                        run(
                          item,
                          () => cartApi.remove(item.productId),
                          t('{name} was removed from your cart', { name: item.name }),
                        )
                      }
                    >
                      {t('Delete')}
                    </button>
                    <span className={styles.sep}>|</span>
                    <button
                      className="linkbtn"
                      type="button"
                      onClick={() =>
                        run(
                          item,
                          async () => {
                            await wishlistApi.add(item.productId);
                            await cartApi.remove(item.productId);
                          },
                          t('Moved to your Wish List'),
                        )
                      }
                    >
                      {t('Save for later')}
                    </button>
                  </div>
                </div>
                <div className={styles.price}>
                  <b>{price(item.lineTotal)}</b>
                  {item.listPrice > item.price && (
                    <div className="small muted">
                      <s>{price(item.listPrice * item.quantity)}</s>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div className={styles.subtotal}>
              {t('Subtotal ({n}):', { n: itemsLabel })} <b>{price(cart.subtotal)}</b>
            </div>
          </>
        )}
      </section>

      {cart.items.length > 0 && (
        <aside className={`box ${styles.summary}`}>
          {cart.shippingFee === 0 ? (
            <div className="green small">✔ {t('Your order is eligible for FREE Delivery.')}</div>
          ) : (
            <>
              <div className="small">
                {t('Add {amount} of eligible items to your order for FREE delivery.', {
                  amount: price(cart.freeShippingThreshold - cart.subtotal),
                })}
              </div>
              <div
                className={styles.progress}
                role="progressbar"
                aria-valuenow={Math.round(freeProgress)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div style={{ width: `${freeProgress}%` }} />
              </div>
            </>
          )}
          <div className={styles.sub}>
            {t('Subtotal ({n}):', { n: itemsLabel })} <b>{price(cart.subtotal)}</b>
          </div>
          <button className="btn btn-primary btn-block" type="button" disabled>
            {t('Proceed to Buy')}
          </button>
          <div className="small">{t('Checkout is currently unavailable.')}</div>
          {hasStockProblem && (
            <div className="red small">{t('Some items are unavailable in the requested quantity.')}</div>
          )}
        </aside>
      )}
    </div>
  );
}
