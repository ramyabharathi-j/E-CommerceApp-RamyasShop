// The shopping assistant on screen: a floating button, and the chat panel with messages, product cards, action cards
// (changes waiting for the customer's confirmation) and buttons to shop pages.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useMatch } from 'react-router';
import { useI18n } from '../../i18n/i18n';
import {
  assistantStore,
  closeAssistant,
  confirmAction,
  dismissAction,
  MAX_MESSAGE_LENGTH,
  newChat,
  openAssistant,
  sendMessage,
  stopAnswer,
  useAssistantStatus,
  type ActionState,
  type ChatLink,
  type ChatMessage,
} from '../../lib/assistant';
import { useStore } from '../../lib/store';
import { Img } from '../Img';
import { ProductCard } from '../ProductCard';
import styles from './AssistantWidget.module.css';

/** English texts (translation keys): the visitor's language is used when the visitor taps one. */
const SUGGESTIONS = [
  'A quiet gift for a coffee lover under €50',
  'Noise-cancelling headphones for commuting',
  'Where is my last order?',
  'How long do I have to return something?',
];
const PRODUCT_SUGGESTIONS = [
  'What do customers like and dislike about it?',
  'What are its main features?',
  'Is it a good gift?',
];

/** What confirming a card does, in the customer's words: title, details and the button label. */
function useActionTexts(a: ActionState) {
  const { t, price } = useI18n();
  const name = a.product?.name ?? '';
  switch (a.type) {
    case 'CART_ADD':
      return {
        title: t('Add to cart'),
        detail: `${a.quantity ?? 1} × ${name}`,
        amount: a.product ? price(a.product.price * (a.quantity ?? 1)) : '',
        confirm: t('Add to cart'),
      };
    case 'CART_SET_QUANTITY':
      return {
        title: t('Change quantity'),
        detail: t('{name}: {quantity} in the cart', { name, quantity: a.quantity ?? 1 }),
        amount: '',
        confirm: t('Update cart'),
      };
    case 'CART_REMOVE':
      return { title: t('Remove from cart'), detail: name, amount: '', confirm: t('Remove') };
    case 'MOVE_TO_WISHLIST':
      return { title: t('Move to wish list'), detail: name, amount: '', confirm: t('Move to wish list') };
    case 'CANCEL_ORDER':
      return {
        title: t('Cancel order {number}', { number: a.order?.orderNumber ?? '' }),
        // Two optional notes joined with " · ": the item count, and a refund notice when the order was paid.
        detail: [
          t('{n} items', { n: a.order?.itemCount ?? 0 }),
          a.order?.paid ? t('The payment will be refunded.') : '',
        ]
          .filter(Boolean)
          .join(' · '),
        amount: a.order ? price(a.order.total) : '',
        confirm: t('Cancel order'),
      };
  }
}

/** A proposed change: nothing happens until the customer clicks Confirm. */
function ActionCardView({ action: a }: { action: ActionState }) {
  const { t } = useI18n();
  const texts = useActionTexts(a);
  const outcome = {
    PENDING: '',
    CONFIRMED: t('Done'),
    DISMISSED: t('Dismissed'),
    EXPIRED: t('This suggestion has expired. Ask again if you still want it.'),
    FAILED: t('This could not be done.'),
  }[a.status];
  return (
    <div className={`${styles.action} ${a.status !== 'PENDING' ? styles.actionDone : ''}`}>
      <div className={styles.actionBody}>
        {a.product && <Img src={a.product.imageUrl} alt="" className={styles.actionImg} />}
        <div className={styles.actionText}>
          <b>{texts.title}</b>
          <span>{texts.detail}</span>
          {texts.amount && <span className={styles.actionAmount}>{texts.amount}</span>}
        </div>
      </div>
      {a.status === 'PENDING' ? (
        <div className={styles.actionButtons}>
          <button
            type="button"
            className={`btn btn-sm ${a.type === 'CANCEL_ORDER' ? 'btn-danger' : 'btn-accent'}`}
            disabled={a.busy}
            onClick={() => void confirmAction(a.id)}
          >
            {texts.confirm}
          </button>
          <button type="button" className="btn btn-sm" disabled={a.busy} onClick={() => void dismissAction(a.id)}>
            {t('Not now')}
          </button>
        </div>
      ) : (
        <p className={`${styles.actionOutcome} ${a.status === 'CONFIRMED' ? styles.ok : ''}`} role="status">
          {a.status === 'CONFIRMED' && '✓ '}
          {outcome}
        </p>
      )}
      {a.problem && <p className={styles.actionProblem}>{a.problem}</p>}
    </div>
  );
}

/** A button to a page of the shop. Clicking it also closes the chat, so the page is visible. */
function LinkButton({ link }: { link: ChatLink }) {
  const { t } = useI18n();
  const location = useLocation();
  const target = {
    signIn: { to: `/login?returnUrl=${encodeURIComponent(location.pathname + location.search)}`, label: t('Sign in') },
    cart: { to: '/cart', label: t('Go to your cart') },
    wishlist: { to: '/wishlist', label: t('Open your wish list') },
    orders: { to: '/orders', label: t('Your Orders') },
    order: { to: link.kind === 'order' ? `/orders/${link.orderId}` : '/orders', label: t('View order') },
  }[link.kind];
  return (
    <Link to={target.to} className="btn btn-sm btn-dark" onClick={closeAssistant}>
      {target.label} →
    </Link>
  );
}

function SparkleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        d="M12 3l1.8 4.9L18.7 9.7l-4.9 1.8L12 16.4l-1.8-4.9L5.3 9.7l4.9-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"
        fill="currentColor"
      />
    </svg>
  );
}

function Message({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return <div className={`${styles.bubble} ${styles.user}`}>{message.text}</div>;
  }
  return (
    <div className={styles.answer}>
      {message.status && !message.text && (
        <div className={styles.status} role="status">
          <span className={styles.dots} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          {message.status}
        </div>
      )}
      {message.text && (
        <div className={`${styles.bubble} ${styles.bot} ${message.error ? styles.error : ''}`}>{message.text}</div>
      )}
      {message.products.length > 0 && (
        <div className={styles.shelf}>
          {message.products.map((p) => (
            <div key={p.id} className={styles.card}>
              <ProductCard product={p} />
            </div>
          ))}
        </div>
      )}
      {message.actions.map((a) => (
        <ActionCardView key={a.id} action={a} />
      ))}
      {message.links.length > 0 && (
        <div className={styles.links}>
          {message.links.map((l) => (
            <LinkButton key={JSON.stringify(l)} link={l} />
          ))}
        </div>
      )}
    </div>
  );
}

function Panel() {
  const { t } = useI18n();
  const { messages, busy } = useStore(assistantStore);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  // On a product page the assistant knows which product the visitor is looking at.
  const productMatch = useMatch('/product/:id');
  const productId = Number(productMatch?.params.id);
  const onProductPage = Number.isInteger(productId) && productId > 0;

  useEffect(() => input.current?.focus(), []);
  // Follow the answer as it streams in.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);

  /** Sends a message (typed or a suggestion). Ignored while an answer is still being written. */
  const send = (text: string) => {
    if (!text.trim() || busy) return;
    setDraft('');
    void sendMessage(text, onProductPage ? { productId } : {});
    input.current?.focus();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter starts a new line.
    // isComposing: ignore Enter while an input method (e.g. for Asian languages) is still composing text.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(draft);
    }
  };

  return (
    <section
      className={styles.panel}
      role="dialog"
      aria-labelledby="assistant-title"
      onKeyDown={(e) => e.key === 'Escape' && closeAssistant()}
    >
      <header className={styles.head}>
        <span className={styles.avatar}>
          <SparkleIcon size={18} />
        </span>
        <div className={styles.heading}>
          <h2 id="assistant-title">{t('Shopping assistant')}</h2>
          <p>{t('AI answers can be wrong. Prices and stock on the cards are live.')}</p>
        </div>
        {messages.length > 0 && (
          <button type="button" className={styles.iconBtn} onClick={newChat} title={t('New chat')}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span className="sr-only">{t('New chat')}</span>
          </button>
        )}
        <button type="button" className={styles.iconBtn} onClick={closeAssistant} title={t('Close')}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span className="sr-only">{t('Close')}</span>
        </button>
      </header>

      <div className={styles.log} ref={log} role="log" aria-live="polite" aria-busy={busy}>
        {messages.length === 0 ? (
          <div className={styles.welcome}>
            <p className={styles.hello}>{t('Hi! How can I help you?')}</p>
            <p>
              {t(
                onProductPage
                  ? 'Ask me anything about this product: I answer from its description and the customer reviews.'
                  : 'I find products that fit what you describe, and help with your cart, your orders and questions about the shop.',
              )}
            </p>
            <p className={styles.try}>{t('For example:')}</p>
            <ul className={styles.suggestions}>
              {(onProductPage ? PRODUCT_SUGGESTIONS : SUGGESTIONS).map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => send(t(s))}>
                    {t(s)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          messages.map((m) => <Message key={m.id} message={m} />)
        )}
      </div>

      {/* The message box. While an answer is streaming, the send button becomes a Stop button. */}
      <form className={styles.composer} onSubmit={submit}>
        <label htmlFor="assistant-input" className="sr-only">
          {t('Message')}
        </label>
        <textarea
          id="assistant-input"
          ref={input}
          rows={1}
          value={draft}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder={t('Ask a question or describe what you need…')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {busy ? (
          <button type="button" className={styles.send} onClick={stopAnswer} title={t('Stop')}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
            </svg>
            <span className="sr-only">{t('Stop')}</span>
          </button>
        ) : (
          <button type="submit" className={styles.send} disabled={!draft.trim()} title={t('Send')}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M5 12h14M13 6l6 6-6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="sr-only">{t('Send')}</span>
          </button>
        )}
      </form>
    </section>
  );
}

/** The floating assistant: a button on every shop page that opens the chat panel. Hidden when the shop has no AI key. */
export function AssistantWidget() {
  const { t } = useI18n();
  const { data } = useAssistantStatus();
  const { open } = useStore(assistantStore);
  const launcher = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open); // remembers the previous value, to notice when the panel has just closed

  // Give the keyboard focus back to the button when the panel closes.
  useEffect(() => {
    if (wasOpen.current && !open) launcher.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (!data?.enabled) return null;
  if (open) return <Panel />;
  return (
    <button
      ref={launcher}
      type="button"
      className={styles.launcher}
      onClick={openAssistant}
      aria-label={t('Open the shopping assistant')}
    >
      <SparkleIcon />
      <span>{t('Ask the assistant')}</span>
    </button>
  );
}
