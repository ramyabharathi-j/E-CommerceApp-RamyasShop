import { useEffect } from 'react';
import { Outlet, ScrollRestoration, useNavigate } from 'react-router';
import { useI18n } from '../i18n/i18n';
import { SESSION_EXPIRED_EVENT } from '../lib/api';
import { refreshSession, signOut } from '../lib/queries';
import { AssistantWidget } from './assistant/AssistantWidget';
import { Footer } from './Footer';
import { Header } from './Header';
import { Toasts } from './Toasts';

export function Layout() {
  const { t } = useI18n();
  const navigate = useNavigate();

  // Once per visit: check the saved sign-in with the server, so a changed name or role shows up.
  useEffect(() => {
    void refreshSession();
  }, []);

  // An expired or revoked token: forget the session and ask the visitor to sign in again, then come back here.
  useEffect(() => {
    const onExpired = () => {
      signOut();
      const here = window.location.pathname + window.location.search;
      void navigate(`/login?expired=1&returnUrl=${encodeURIComponent(here)}`);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [navigate]);

  return (
    <>
      <a href="#main" className="skip-link">
        {t('Skip to main content')}
      </a>
      <Header />
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
      <AssistantWidget />
      <Toasts />
      <ScrollRestoration />
    </>
  );
}
