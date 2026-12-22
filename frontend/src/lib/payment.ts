// Client-side checks for the demo payment form (card and SEPA bank details).
import type { PaymentMethod } from './models';

export interface CardDetails {
  number: string;
  name: string;
  expiry: string; // "MM/YY"
  cvv: string;
}

/** Checks length and the mod-97 checksum of an IBAN; spaces are ignored. */
export function validIban(input: string): boolean {
  const iban = input.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false; // country code, check digits, account part
  // ISO 13616 check: move the first 4 characters to the end, turn letters into numbers (A=10 ... Z=35),
  // and the whole number must give remainder 1 when divided by 97.
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const digits = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch; // 'A' (65) -> '10'
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97; // long division, one digit at a time
  }
  return remainder === 1;
}

/**
 * Light checks on the demo payment fields. They never leave the browser: the server only learns the payment method.
 * Returns the English message key of the first problem, or null.
 */
export function paymentProblem(method: PaymentMethod, card: CardDetails, iban: string): string | null {
  if (method === 'CARD') {
    if (!/^\d{12,19}$/.test(card.number.replace(/\s/g, ''))) return 'Please enter a valid card number.';
    if (!card.name.trim()) return 'Please enter the name on the card.';
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.expiry)) return 'Please enter the expiry date as MM/YY.';
    if (!/^\d{3,4}$/.test(card.cvv)) return 'Please enter a valid CVV.';
  }
  if (method === 'SEPA' && !validIban(iban)) return 'Please enter a valid IBAN.';
  return null; // cash on delivery needs no extra details
}
