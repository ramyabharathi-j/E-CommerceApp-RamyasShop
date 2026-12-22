import { describe, expect, it } from 'vitest';
import { discountPercent, shippingFor, toCents } from '../src/domain/money.js';
import { langFromHeader, pick } from '../src/i18n/lang.js';
import { message } from '../src/i18n/messages.js';
import { productSvg } from '../src/routes/images.js';
import { JavaRandom } from '../src/seed/java-random.js';

describe('money', () => {
  it('converts euros to cents without floating-point surprises', () => {
    expect(toCents('24.99')).toBe(2499);
    expect(toCents(0.1 + 0.2)).toBe(30);
  });

  it('charges 3.99 € delivery below 29 € and nothing for an empty cart', () => {
    expect(shippingFor(0)).toBe(0);
    expect(shippingFor(2899)).toBe(399);
    expect(shippingFor(2900)).toBe(0);
  });

  it('rounds the discount half up like BigDecimal.HALF_UP', () => {
    expect(discountPercent(1999, 2999)).toBe(33);
    expect(discountPercent(199, 200)).toBe(1); // exactly 0.5 % rounds up
    expect(discountPercent(1000, 1000)).toBe(0);
    expect(discountPercent(1000, 900)).toBe(0);
  });
});

describe('language', () => {
  it('reads the first language of Accept-Language', () => {
    expect(langFromHeader('de')).toBe('de');
    expect(langFromHeader('de-AT,en;q=0.5')).toBe('de');
    expect(langFromHeader('en-GB,de;q=0.9')).toBe('en');
    expect(langFromHeader(undefined)).toBe('en');
  });

  it('falls back to English when there is no German text', () => {
    expect(pick('de', 'Lamp', 'Lampe')).toBe('Lampe');
    expect(pick('de', 'Lamp', '  ')).toBe('Lamp');
    expect(pick('en', 'Lamp', 'Lampe')).toBe('Lamp');
  });

  it('fills the placeholders', () => {
    expect(message('de', 'order.itemLimited', [2, 'Lampe'])).toBe('Von Lampe sind nur noch 2 auf Lager');
  });
});

describe('JavaRandom', () => {
  // Reference values printed by jshell: new Random(42) -> nextInt(10), nextInt(100), nextInt(8), nextDouble()
  it('repeats java.util.Random exactly', () => {
    const r = new JavaRandom(42);
    expect([r.nextInt(10), r.nextInt(100), r.nextInt(8)]).toEqual([0, 63, 5]);
    expect(r.nextDouble()).toBe(0.047939305137387644);
  });

  it('shuffles like Collections.shuffle(list, new Random(42))', () => {
    const list = [1, 2, 3, 4, 5];
    new JavaRandom(42).shuffle(list);
    expect(list).toEqual([2, 3, 4, 5, 1]);
  });
});

describe('product pictures', () => {
  it('escapes the icon so it cannot inject markup', () => {
    expect(productSvg('<b>', 0)).toContain('&lt;b&gt;');
  });
});
