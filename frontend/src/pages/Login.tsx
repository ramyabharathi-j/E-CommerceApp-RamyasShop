// The sign-in page. After a successful sign-in the visitor returns to the page they came from (returnUrl).
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../i18n/i18n';
import { errorMessage } from '../lib/api';
import { safeReturnUrl } from '../lib/config';
import { login } from '../lib/queries';
import styles from './Auth.module.css';

export default function Login() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Only a safe address inside the site is used (see safeReturnUrl).
  const returnUrl = safeReturnUrl(params.get('returnUrl'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(email.trim(), password);
      void navigate(returnUrl, { replace: true }); // replace: the login page is not kept in the history
    } catch (err) {
      setLoading(false);
      setError(errorMessage(err, 'Incorrect email or password'));
    }
  };

  return (
    <div className={styles.auth}>
      <title>{`${t('Sign in')} – RamyasShop`}</title>
      <Link to="/" className={styles.logo}>
        ramyas<span>shop</span>
      </Link>
      <div className={styles.card}>
        <h1>{t('Sign in')}</h1>
        {/* Shown when the visitor was sent here because their session expired (see Layout). */}
        {params.get('expired') && (
          <div className="alert alert-info" role="status">
            {t('Your session has expired. Please sign in again.')}
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        <form className={styles.form} onSubmit={submit}>
          <label>
            {t('Email address')}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </label>
          <label>
            {t('Password')}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          <button className="btn btn-primary btn-block" type="submit" disabled={loading || !email || !password}>
            {t(loading ? 'Signing in…' : 'Sign in')}
          </button>
        </form>
        <p className={styles.hint}>
          {t("By continuing, you agree to RamyasShop's Conditions of Use and Privacy Notice.")}
        </p>
      </div>
      <div className={styles.sep}>{t('New to RamyasShop?')}</div>
      {/* Keeps the return address, so the visitor also comes back to the same page after registering. */}
      <Link className={`btn btn-block ${styles.wide}`} to={`/register?returnUrl=${encodeURIComponent(returnUrl)}`}>
        {t('Create your RamyasShop account')}
      </Link>
    </div>
  );
}
