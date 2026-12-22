/** Free delivery from this price (mirrors FREE_SHIPPING_FROM_CENTS in the backend). */
export const FREE_SHIPPING_FROM = 29;
/** Delivery fee below that amount (mirrors SHIPPING_FEE_CENTS). */
export const SHIPPING_FEE = 3.99;

/**
 * Shown when a product picture fails to load.
 * It is an inline SVG (a grey box with a parcel icon) encoded as a data: URL, so it needs no extra file or request.
 */
export const PLACEHOLDER_IMAGE =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#f2f0eb"/>` +
      `<path d="M105 120l45-25 45 25v60l-45 25-45-25z" fill="none" stroke="#c9c5bd" stroke-width="6" stroke-linejoin="round"/>` +
      `<path d="M105 120l45 25 45-25M150 145v60" fill="none" stroke="#c9c5bd" stroke-width="6" stroke-linejoin="round"/></svg>`,
  );

/** English labels; they are translation keys too. */
export const ORDER_STATUS_LABEL: Record<string, string> = {
  PLACED: 'Ordered',
  SHIPPED: 'Shipped',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export const PAYMENT_LABEL: Record<string, string> = {
  CARD: 'Credit / Debit card',
  SEPA: 'SEPA direct debit',
  COD: 'Cash on Delivery',
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  PAID: 'Paid',
  REFUNDED: 'Refunded',
};

/** "10115 Berlin" (postal code first, as written in Germany); the state only when it adds information. */
export function cityLine(a: { postalCode: string; city: string; state: string }): string {
  const line = `${a.postalCode} ${a.city}`.trim();
  // Skip the state when it is just the city name again (e.g. city "Berlin", state "Berlin").
  return a.state && a.state.trim().toLowerCase() !== a.city.trim().toLowerCase() ? `${line}, ${a.state}` : line;
}

/**
 * Only follow return URLs inside this site, so a crafted link cannot send a visitor elsewhere after sign-in.
 * "//evil.com" and "/\evil.com" are rejected too: browsers read both as other websites. Login pages are rejected to avoid loops.
 */
export function safeReturnUrl(url: string | null | undefined): string {
  const ok = url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') && !url.startsWith('/login');
  return ok ? url : '/';
}
