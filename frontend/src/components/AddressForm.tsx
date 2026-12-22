// The form for a delivery address. Used both to add a new address and to edit a saved one.
import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/i18n';
import { api, errorMessage } from '../lib/api';
import type { Address } from '../lib/models';
import styles from './AddressForm.module.css';

type Fields = Omit<Address, 'id'>;
const PHONE = /^[0-9+\- ]{7,20}$/;

function problems(f: Fields): Set<keyof Fields> {
  const bad = new Set<keyof Fields>();
  if (!f.fullName.trim() || f.fullName.length > 100) bad.add('fullName');
  if (!PHONE.test(f.phone)) bad.add('phone');
  if (!f.line1.trim() || f.line1.length > 200) bad.add('line1');
  if (!f.city.trim()) bad.add('city');
  if (!f.state.trim()) bad.add('state');
  if (!f.postalCode.trim() || f.postalCode.length > 20) bad.add('postalCode');
  if (!f.country.trim()) bad.add('country');
  return bad; // line2 and defaultAddress are optional, so they are not checked
}

interface Props {
  address?: Address | null; // when given, the form edits this address; when missing, it creates a new one
  onSaved: (address: Address) => void;
  onCancel: () => void;
}

export function AddressForm({ address, onSaved, onCancel }: Props) {
  const { t } = useI18n();
  // Start with the saved values (or empty ones). Country defaults to Germany for new addresses.
  const [fields, setFields] = useState<Fields>(() => ({
    fullName: address?.fullName ?? '',
    phone: address?.phone ?? '',
    line1: address?.line1 ?? '',
    line2: address?.line2 ?? '',
    city: address?.city ?? '',
    state: address?.state ?? '',
    postalCode: address?.postalCode ?? '',
    country: address?.country ?? t('Germany'),
    defaultAddress: address?.defaultAddress ?? false,
  }));
  const [submitted, setSubmitted] = useState(false); // errors are shown only after the first submit attempt
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const bad = problems(fields);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((f) => ({ ...f, [key]: value }));
  const text = (key: Exclude<keyof Fields, 'defaultAddress'>, label: string, extra?: object) => (
    <label>
      {t(label)}
      <input
        value={fields[key] ?? ''}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={submitted && bad.has(key)}
        {...extra}
      />
    </label>
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (bad.size) return;
    setSaving(true);
    setError('');
    try {
      const saved = address?.id
        ? await api.put<Address>(`/addresses/${address.id}`, fields)
        : await api.post<Address>('/addresses', fields);
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false); // on success the parent closes the form, so the button stays disabled until then
    }
  };

  return (
    // noValidate: the browser's own checks are switched off, so the messages below are the only ones shown.
    <form onSubmit={submit} className={styles.form} noValidate>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {/* The autoComplete values let the browser fill these fields from saved addresses. */}
      {text('country', 'Country/Region', { autoComplete: 'country-name' })}
      {text('fullName', 'Full name (First and Last name)', { autoComplete: 'name' })}
      {text('phone', 'Phone number', { autoComplete: 'tel', type: 'tel', placeholder: t('e.g. +49 30 12345678') })}
      {text('line1', 'Street and house number', { autoComplete: 'address-line1' })}
      {text('line2', 'Address line 2 (optional)', { autoComplete: 'address-line2' })}
      <div className={styles.grid3}>
        {text('city', 'Town/City', { autoComplete: 'address-level2' })}
        {text('state', 'State', { autoComplete: 'address-level1' })}
        {text('postalCode', 'Postal code', { autoComplete: 'postal-code', placeholder: t('5 digits') })}
      </div>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={fields.defaultAddress}
          onChange={(e) => set('defaultAddress', e.target.checked)}
        />
        {t('Make this my default address')}
      </label>
      {submitted && bad.size > 0 && (
        <div className="field-error">{t('Please fill in all required fields correctly.')}</div>
      )}
      <div className={styles.actions}>
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {t(saving ? 'Saving…' : address?.id ? 'Save changes' : 'Use this address')}
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
}
