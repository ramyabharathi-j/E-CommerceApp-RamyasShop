import { Link, useRouteError } from 'react-router';
import { useI18n } from '../i18n/i18n';

/** Shown when a page crashes or its code cannot be loaded (for example after a new version was deployed). */
export function RouteError() {
  const error = useRouteError();
  const { t } = useI18n();
  if (import.meta.env.DEV) console.error(error);
  return (
    <div className="container narrow">
      <div className="box empty" role="alert">
        <h1>{t('Something went wrong')}</h1>
        <p>
          {/* Reload fetches the newest version of the app. */}
          <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
            {t('Reload the page')}
          </button>{' '}
          {/* reloadDocument forces a full page load, so the home page starts clean. */}
          <Link to="/" className="btn" reloadDocument>
            {t('Go to the homepage')}
          </Link>
        </p>
      </div>
    </div>
  );
}
