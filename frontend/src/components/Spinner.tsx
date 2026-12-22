// A loading indicator. The visible spinner is in CSS; the text is only for screen readers.
import { useI18n } from '../i18n/i18n';

export function Spinner() {
  const { t } = useI18n();
  return (
    <div className="spinner" role="status">
      <span className="sr-only">{t('Loading…')}</span>
    </div>
  );
}
