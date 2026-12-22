import { Link } from 'react-router';
import { useI18n } from '../i18n/i18n';

export default function NotFound() {
  const { t } = useI18n();
  return (
    <div className="container">
      <title>{`${t("Sorry, we couldn't find that page")} – RamyasShop`}</title>
      <meta name="robots" content="noindex" />
      <div className="panel empty">
        <h1 style={{ fontSize: 96, margin: 0, fontWeight: 800, letterSpacing: '-0.05em', color: 'var(--accent)' }}>
          404
        </h1>
        <h2>{t("Sorry, we couldn't find that page")}</h2>
        <p className="muted">{t('Try searching or go to the homepage.')}</p>
        <Link to="/" className="btn btn-primary">
          {t('Go to the RamyasShop homepage')}
        </Link>
      </div>
    </div>
  );
}
