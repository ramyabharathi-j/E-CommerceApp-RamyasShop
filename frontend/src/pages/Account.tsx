// The "Your Account" page. Three tabs, chosen with the ?tab= address: overview (default), security, and addresses.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AddressForm } from '../components/AddressForm';
import { useI18n } from '../i18n/i18n';
import { refreshAddresses, useAddresses } from '../lib/account';
import { api, errorMessage } from '../lib/api';
import { cityLine } from '../lib/config';
import type { Address, User } from '../lib/models';
import { signOut, useSession } from '../lib/queries';
import { updateSessionUser } from '../lib/session';
import { toast } from '../lib/toast';
import styles from './Account.module.css';

type Tab = 'overview' | 'security' | 'addresses';

export default function Account() {
  const { t, date } = useI18n();
  const { user, isAdmin } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Only the known tab names are accepted from the URL; anything else shows the overview.
  const raw = params.get('tab');
  const tab: Tab = raw === 'security' || raw === 'addresses' ? raw : 'overview';
  /** Switches tab by changing the URL. `replace` keeps the browser's Back button from stepping through tabs. */
  const setTab = (next: Tab) => setParams({ tab: next }, { replace: true });

  if (!user) return null; // the route guard normally prevents this; nothing to show without a user

  return (
    <div className="container narrow">
      <title>{`${t('Your Account')} – RamyasShop`}</title>
      <h1 className="page-title">{t('Your Account')}</h1>
      <div className={styles.tiles}>
        <Link className={`${styles.tile} box`} to="/orders">
          <span aria-hidden="true">📦</span>
          <div>
            <h3>{t('Your Orders')}</h3>
            <p>{t('Track, return, or buy things again')}</p>
          </div>
        </Link>
        <button
          type="button"
          className={`${styles.tile} box ${tab === 'security' ? styles.sel : ''}`}
          aria-pressed={tab === 'security'}
          onClick={() => setTab('security')}
        >
          <span aria-hidden="true">🔐</span>
          <div>
            <h3>{t('Login & security')}</h3>
            <p>{t('Edit name and password')}</p>
          </div>
        </button>
        <button
          type="button"
          className={`${styles.tile} box ${tab === 'addresses' ? styles.sel : ''}`}
          aria-pressed={tab === 'addresses'}
          onClick={() => setTab('addresses')}
        >
          <span aria-hidden="true">📍</span>
          <div>
            <h3>{t('Your Addresses')}</h3>
            <p>{t('Edit addresses for orders')}</p>
          </div>
        </button>
        <Link className={`${styles.tile} box`} to="/wishlist">
          <span aria-hidden="true">♡</span>
          <div>
            <h3>{t('Your Wish List')}</h3>
            <p>{t('Items you saved for later')}</p>
          </div>
        </Link>
        {isAdmin && (
          <Link className={`${styles.tile} box`} to="/admin">
            <span aria-hidden="true">⚙</span>
            <div>
              <h3>{t('Admin Dashboard')}</h3>
              <p>{t('Manage products, orders and customers')}</p>
            </div>
          </Link>
        )}
      </div>

      {tab === 'overview' && (
        <div className="box">
          <h2>{t('Hello, {name}', { name: user.name })}</h2>
          <p className="muted">
            {user.email} · {t('Member since {date}', { date: date(user.createdAt, 'month') })}
          </p>
          <button
            className="btn"
            type="button"
            onClick={() => {
              signOut();
              void navigate('/');
            }}
          >
            {t('Sign out')}
          </button>
        </div>
      )}
      {tab === 'security' && <Security user={user} />}
      {tab === 'addresses' && <Addresses />}
    </div>
  );
}

function Security({ user }: { user: User }) {
  const { t } = useI18n();
  const [name, setName] = useState(user.name);
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [pwError, setPwError] = useState('');

  /** Saves the new name and updates the stored profile straight away, so the header shows it. */
  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    try {
      updateSessionUser(await api.put<User>('/users/me', { name: name.trim() }));
      toast.success(t('Name updated'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError('');
    try {
      await api.put('/users/me/password', { currentPassword, newPassword });
      setCurrent('');
      setNew('');
      toast.success(t('Password changed'));
    } catch (err) {
      setPwError(errorMessage(err));
    }
  };

  return (
    <div className={`box ${styles.section}`}>
      <h2>{t('Login & security')}</h2>
      <form className={styles.form} onSubmit={saveName}>
        <label>
          {t('Name')}
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoComplete="name" />
        </label>
        <label>
          {t('Email')}
          {/* Shown for reference; the email address cannot be changed here. */}
          <input value={user.email} disabled />
        </label>
        <button className="btn btn-primary" type="submit" disabled={!name.trim()}>
          {t('Save name')}
        </button>
      </form>
      <hr className="divider" />
      <h3>{t('Change password')}</h3>
      {pwError && (
        <div className="alert alert-error" role="alert">
          {pwError}
        </div>
      )}
      <form className={styles.form} onSubmit={changePassword}>
        {/* Lets password managers know which account this is. */}
        <input type="email" value={user.email} autoComplete="username" readOnly hidden />
        <label>
          {t('Current password')}
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrent(e.target.value)}
            required
            autoComplete="current-password"
          />
        </label>
        <label>
          {t('New password')}
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNew(e.target.value)}
            required
            minLength={6}
            autoComplete="new-password"
          />
        </label>
        <button className="btn btn-primary" type="submit" disabled={!currentPassword || newPassword.length < 6}>
          {t('Change password')}
        </button>
      </form>
    </div>
  );
}

function Addresses() {
  const { t } = useI18n();
  const list = useAddresses().data ?? [];
  /** undefined = list view, null = new address, Address = editing it. */
  const [editing, setEditing] = useState<Address | null | undefined>(undefined);

  const act = async (action: () => Promise<unknown>, done: string, success = false) => {
    try {
      await action();
      (success ? toast.success : toast.info)(t(done));
      await refreshAddresses();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = (a: Address) => {
    if (window.confirm(t('Remove this address?'))) void act(() => api.delete(`/addresses/${a.id}`), 'Address removed');
  };

  return (
    <div className={styles.section}>
      <h2>{t('Your Addresses')}</h2>
      {editing !== undefined ? (
        <div className="box">
          <AddressForm
            address={editing}
            onSaved={() => {
              setEditing(undefined);
              toast.success(t('Address saved'));
              void refreshAddresses();
            }}
            onCancel={() => setEditing(undefined)}
          />
        </div>
      ) : (
        <div className={styles.addresses}>
          <button className={styles.addCard} type="button" onClick={() => setEditing(null)}>
            <span aria-hidden="true">+</span>
            {t('Add address')}
          </button>
          {list.map((a) => (
            <div key={a.id} className={styles.addrCard}>
              {a.defaultAddress && <div className={styles.default}>{t('Default')}</div>}
              <address className={styles.addrBody}>
                <b>{a.fullName}</b>
                <br />
                {a.line1}
                <br />
                {a.line2 && (
                  <>
                    {a.line2}
                    <br />
                  </>
                )}
                {cityLine(a)}
                <br />
                {a.country}
                <br />
                {t('Phone number:')} {a.phone}
              </address>
              <div className={`${styles.addrActions} small`}>
                <button className="linkbtn" type="button" onClick={() => setEditing(a)}>
                  {t('Edit')}
                </button>{' '}
                |{' '}
                <button className="linkbtn" type="button" onClick={() => remove(a)}>
                  {t('Remove')}
                </button>
                {!a.defaultAddress && (
                  <>
                    {' '}
                    |{' '}
                    <button
                      className="linkbtn"
                      type="button"
                      onClick={() =>
                        void act(() => api.post(`/addresses/${a.id}/default`), 'Default address updated', true)
                      }
                    >
                      {t('Set as Default')}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
