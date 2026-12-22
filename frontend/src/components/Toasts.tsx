// The stack of pop-up messages in the corner of the screen. Clicking a message closes it early.
import { useStore } from '../lib/store';
import { dismissToast, toastStore } from '../lib/toast';
import styles from './Toasts.module.css';

const ICON = { success: '✓', error: '!', info: 'i' } as const;

export function Toasts() {
  const toasts = useStore(toastStore);
  // aria-live="polite" makes screen readers announce new messages without interrupting.
  return (
    <div className={styles.toasts} aria-live="polite" role="status">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`${styles.toast} ${styles[t.type]}`}
          onClick={() => dismissToast(t.id)}
        >
          <span className={styles.icon} aria-hidden="true">
            {ICON[t.type]}
          </span>
          {t.message}
        </button>
      ))}
    </div>
  );
}
