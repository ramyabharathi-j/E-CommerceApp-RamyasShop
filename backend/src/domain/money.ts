/*
 * Money is computed in whole cents (integers), never in floating-point euros, so 0.1 + 0.2 problems
 * cannot happen. The database stores numeric(12,2); the API sends euros as JSON numbers (24.99).
 */

/** "24.99" (from Postgres) or 24.99 -> 2499 */
export function toCents(value: string | number): number {
  // Multiplying by 100 and rounding removes the tiny binary error (24.99 * 100 is not exactly 2499).
  return Math.round(Number(value) * 100);
}

/** 2499 -> 24.99 for the JSON answer */
export function euros(cents: number): number {
  return cents / 100;
}

/** 2499 -> "24.99" for a numeric column */
export function toDb(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** Store-wide pricing rules, shared by the cart and the checkout so both always agree. */
export const FREE_SHIPPING_FROM_CENTS = 2900;
export const SHIPPING_FEE_CENTS = 399;

/** Shipping for a subtotal: free for an empty cart (no fee on nothing) and from the threshold on. */
export function shippingFor(subtotalCents: number): number {
  return subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_FROM_CENTS ? 0 : SHIPPING_FEE_CENTS;
}

/** Percent saved against the list price, rounded half up: list 29.99, price 19.99 -> 33. */
export function discountPercent(priceCents: number, listPriceCents: number): number {
  if (listPriceCents <= priceCents || listPriceCents <= 0) return 0;
  // floor(x + 0.5) in integer arithmetic, exact for every amount
  return Math.floor(((listPriceCents - priceCents) * 200 + listPriceCents) / (2 * listPriceCents));
}
