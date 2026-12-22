import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { LANGUAGES, useI18n } from '../i18n/i18n';
import { signOut, useCart, useCategories, useSession } from '../lib/queries';
import styles from './Header.module.css';

export function Header() {
  const { t } = useI18n();
  const { user, isLoggedIn, isAdmin } = useSession();
  const { cart } = useCart();
  const categories = useCategories().data ?? [];
  const location = useLocation();
  const navigate = useNavigate();
  const firstName = user?.name.split(' ')[0] ?? '';

  // The search box shows the current search; on other pages it starts empty. The key re-creates it on navigation.
  const onSearch = location.pathname === '/search';
  const current = new URLSearchParams(onSearch ? location.search : '');
  const activeCategory = current.get('category');
  // "Today's Deals" is the search page sorted by discount, without a category filter.
  const onDeals = onSearch && current.get('sort') === 'discount' && !activeCategory;

  const logout = () => {
    signOut();
    void navigate('/');
  };

  return (
    <header className={styles.header}>
      <div className={styles.top}>
        <Link to="/" className={styles.logo} aria-label={t('RamyasShop home')}>
          <span className={styles.mark} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path
                d="M6 7h12l-1.2 11.2a2 2 0 0 1-2 1.8H9.2a2 2 0 0 1-2-1.8L6 7Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M9 7V6a3 3 0 0 1 6 0v1"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className={styles.word}>
            ramyas<b>shop</b>
          </span>
        </Link>

        <SearchForm
          key={onSearch ? location.search : 'blank'}
          initialQ={current.get('q') ?? ''}
          initialCategory={activeCategory ?? ''}
        />

        <div className={styles.actions}>
          <LanguageSwitch />

          <div className={styles.account}>
            <button type="button" className={styles.iconBtn} aria-haspopup="true">
              <span className={styles.avatar} aria-hidden="true">
                {isLoggedIn ? (
                  firstName.charAt(0).toUpperCase()
                ) : (
                  <svg viewBox="0 0 24 24" width="18" height="18">
                    <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
                    <path
                      d="M4 21a8 8 0 0 1 16 0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
              </span>
              <span className={styles.accountText}>
                <small>{isLoggedIn ? t('Hello, {name}', { name: firstName }) : t('Hello, sign in')}</small>
                <b>{t('Account & Lists')}</b>
              </span>
            </button>
            <div className={styles.dropdown}>
              {!isLoggedIn && (
                <div className={styles.signin}>
                  <Link to="/login" className="btn btn-primary btn-block">
                    {t('Sign in')}
                  </Link>
                  <small>
                    {t('New customer?')} <Link to="/register">{t('Start here.')}</Link>
                  </small>
                </div>
              )}
              <div className={styles.cols}>
                <div>
                  <h4>{t('Your Lists')}</h4>
                  <Link to="/wishlist">{t('Your Wish List')}</Link>
                  <Link to="/cart">{t('Your Cart')}</Link>
                </div>
                <div>
                  <h4>{t('Your Account')}</h4>
                  <Link to="/account">{t('Your Account')}</Link>
                  <Link to="/orders">{t('Your Orders')}</Link>
                  <Link to="/account?tab=addresses">{t('Your Addresses')}</Link>
                  {isAdmin && (
                    <Link to="/admin" className={styles.adminLink}>
                      {t('Admin Dashboard')}
                    </Link>
                  )}
                </div>
              </div>
              {isLoggedIn && (
                <button type="button" className={styles.signOut} onClick={logout}>
                  {t('Sign Out')}
                </button>
              )}
            </div>
          </div>

          {/* Wish list icon (hidden on small screens, where the account menu has the link). */}
          <Link to="/wishlist" className={`${styles.iconBtn} ${styles.hideSm}`} aria-label={t('Your Wish List')}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path
                d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </Link>

          <Link to="/cart" className={styles.cart} aria-label={t('Cart')}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M6 7h12l-1.2 11.2a2 2 0 0 1-2 1.8H9.2a2 2 0 0 1-2-1.8L6 7Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M9 7V6a3 3 0 0 1 6 0v1"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <span className={styles.cartLabel}>{t('Cart')}</span>
            <span className={styles.count}>{cart.itemCount}</span>
          </Link>
        </div>
      </div>

      <nav className={styles.sub} aria-label={t('Category')}>
        <Link to="/search" className={onSearch && !activeCategory && !onDeals ? styles.on : undefined}>
          {t('All')}
        </Link>
        <Link to="/search?sort=discount" className={`${styles.deals} ${onDeals ? styles.on : ''}`}>
          {t("Today's Deals")}
        </Link>
        {categories.map((c) => (
          <Link
            key={c.id}
            to={`/search?category=${c.slug}`}
            className={activeCategory === c.slug ? styles.on : undefined}
          >
            {c.name}
          </Link>
        ))}
        {isAdmin && (
          <Link to="/admin" className={styles.admin}>
            {t('Admin')}
          </Link>
        )}
      </nav>
    </header>
  );
}

/**
 * The search box with a category selector. Submitting opens the search page with the text and category in the URL.
 * The initial values come from the URL, and the parent re-creates this form when the search changes.
 */
function SearchForm({ initialQ, initialCategory }: { initialQ: string; initialCategory: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const categories = useCategories().data ?? [];
  const [q, setQ] = useState(initialQ);
  const [category, setCategory] = useState(initialCategory);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    const qs = params.toString();
    void navigate(`/search${qs ? `?${qs}` : ''}`);
  };

  return (
    <form className={styles.search} onSubmit={submit} role="search">
      <svg className={styles.searchIcon} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="m16.5 16.5 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        name="q"
        type="search"
        placeholder={t('Search RamyasShop')}
        aria-label={t('Search')}
        autoComplete="off"
      />
      <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('Search in category')}>
        <option value="">{t('All')}</option>
        {categories.map((c) => (
          <option key={c.id} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
      <button type="submit" aria-label={t('Go')}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M5 12h14m-6-6 6 6-6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </form>
  );
}

/** The EN / DE buttons. The active language is highlighted and marked with aria-pressed for screen readers. */
function LanguageSwitch() {
  const { lang, setLang, t } = useI18n();
  return (
    <div className={styles.lang} role="group" aria-label={`${t('Language')} / Language`}>
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          type="button"
          className={lang === l.code ? styles.on : undefined}
          aria-pressed={lang === l.code}
          lang={l.code} // the button's label is read in its own language
          title={l.name}
          onClick={() => setLang(l.code)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
