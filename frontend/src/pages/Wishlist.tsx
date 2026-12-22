import { useEffect } from 'react';
import { Link } from 'react-router';
import { ProductCard } from '../components/ProductCard';
import { Spinner } from '../components/Spinner';
import { useI18n } from '../i18n/i18n';
import { useWishlist } from '../lib/queries';

export default function Wishlist() {
  const { t } = useI18n();
  const { items, isPending, refetch } = useWishlist();

  // Reload the list when the page opens, so it is not out of date.
  useEffect(() => {
    void refetch();
  }, [refetch]);

  return (
    <div className="container">
      <title>{`${t('Your Wish List')} – RamyasShop`}</title>
      <h1 className="page-title">{t('Your Wish List')}</h1>
      {isPending ? (
        <Spinner />
      ) : items.length === 0 ? (
        <div className="panel empty">
          <h2>{t('Your Wish List is empty')}</h2>
          <p className="muted">{t('Tap the ♡ on any product to save it here for later.')}</p>
          <Link to="/" className="btn btn-primary">
            {t('Discover products')}
          </Link>
        </div>
      ) : (
        <>
          <p className="muted">{t(items.length === 1 ? '{n} item' : '{n} items', { n: items.length })}</p>
          <div className="grid-products">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
