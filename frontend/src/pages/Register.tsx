// The account creation page. On success the new customer is signed in and sent to the return address.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../i18n/i18n';
import { errorMessage } from '../lib/api';
import { safeReturnUrl } from '../lib/config';
import { register } from '../lib/queries';
import { toast } from '../lib/toast';
import styles from './Auth.module.css';

export default function Register() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnUrl = safeReturnUrl(params.get('returnUrl'));
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Show the mismatch hint only once the second password has been typed.
  const mismatch = form.confirm !== '' && form.password !== form.confirm;
  // The button is enabled only when the form is complete: a name, an email, a password of at least 6 characters, and a matching repeat.
  const valid = form.name.trim() && form.email && form.password.length >= 6 && form.password === form.confirm;

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setLoading(true);
    setError('');
    try {
      const user = await register(form.name.trim(), form.email.trim(), form.password);
      toast.success(t('Welcome to RamyasShop, {name}!', { name: user.name.split(' ')[0] ?? user.name }));
      void navigate(returnUrl, { replace: true });
    } catch (err) {
      setLoading(false);
      setError(errorMessage(err));
    }
  };

  return (
    <div className={styles.auth}>
      <title>{`${t('Create Account')} – RamyasShop`}</title>
      <Link to="/" className={styles.logo}>
        ramyas<span>shop</span>
      </Link>
      <div className={styles.card}>
        <h1>{t('Create Account')}</h1>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        <form className={styles.form} onSubmit={submit}>
          <label>
            {t('Your name')}
            <input
              value={form.name}
              onChange={set('name')}
              required
              maxLength={100}
              placeholder={t('First and last name')}
              autoComplete="name"
            />
          </label>
          <label>
            {t('Email')}
            <input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
          </label>
          <label>
            {t('Password')}
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              required
              minLength={6}
              placeholder={t('At least 6 characters')}
              autoComplete="new-password"
            />
          </label>
          <label>
            {t('Re-enter password')}
            <input
              type="password"
              value={form.confirm}
              onChange={set('confirm')}
              required
              autoComplete="new-password"
              aria-invalid={mismatch}
            />
          </label>
          {mismatch && <div className="field-error">{t('Passwords must match')}</div>}
          <button className="btn btn-primary btn-block" type="submit" disabled={loading || !valid}>
            {t(loading ? 'Creating account…' : 'Create your RamyasShop account')}
          </button>
        </form>
        <p className={styles.hint}>
          {t('Already have an account?')}{' '}
          <Link to={`/login?returnUrl=${encodeURIComponent(returnUrl)}`}>{t('Sign in')} ›</Link>
        </p>
      </div>
    </div>
  );
}
