import { useI18n } from '../i18n/i18n';
import { pageItems } from '../lib/pages';
import styles from './Pagination.module.css';

interface Props {
  page: number; // the current page, from 0
  totalPages: number;
  onPageChange: (page: number) => void;
}

/** Renders nothing when there is only one page. */
export function Pagination({ page, totalPages, onPageChange }: Props) {
  const { t } = useI18n();
  if (totalPages <= 1) return null;
  const go = (p: number) => {
    if (p >= 0 && p < totalPages && p !== page) onPageChange(p);
  };
  return (
    <nav className={styles.pager} aria-label={t('Pagination')}>
      <button type="button" disabled={page === 0} onClick={() => go(page - 1)}>
        ‹ {t('Previous')}
      </button>
      {/* -1 from pageItems marks a gap ("…"); every other value is a page number. */}
      {pageItems(page, totalPages).map((p, i) =>
        p === -1 ? (
          <span key={`gap${i}`} className={styles.gap}>
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            className={p === page ? styles.active : undefined}
            aria-current={p === page ? 'page' : undefined}
            onClick={() => go(p)}
          >
            {/* Pages are stored from 0, but shown from 1. */}
            {p + 1}
          </button>
        ),
      )}
      <button type="button" disabled={page >= totalPages - 1} onClick={() => go(page + 1)}>
        {t('Next')} ›
      </button>
    </nav>
  );
}
