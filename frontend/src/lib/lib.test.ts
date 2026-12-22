// Unit tests for the small pure helpers: translations and formatting, payment checks, pagination,
// search filters in the URL, return links, and address lines.
import { formatDate, formatPrice, setLang, translate } from '../i18n/i18n';
import { cityLine, safeReturnUrl } from './config';
import { pageItems } from './pages';
import { paymentProblem, validIban } from './payment';
import { parseSearch, toSearchParams } from './search-params';

describe('translations and formats', () => {
  it('uses the English text as the key and falls back to it', () => {
    expect(translate('Add to Cart')).toBe('Add to Cart');
    setLang('de');
    expect(translate('Add to Cart')).toBe('In den Warenkorb');
    expect(translate('Only {n} left in stock.', { n: 3 })).toBe('Nur noch 3 auf Lager.');
    expect(translate('A text nobody translated')).toBe('A text nobody translated');
    expect(document.documentElement.lang).toBe('de');
  });

  it('writes euros the way each language expects', () => {
    expect(formatPrice(1299, 'en')).toBe('€1,299.00');
    expect(formatPrice(1299, 'de')).toMatch(/^1\.299,00\s€$/);
    expect(formatPrice(25, 'de', true)).toMatch(/^25\s€$/);
  });

  it('puts the day before the month in both languages', () => {
    expect(formatDate('2026-12-15T10:00:00Z', 'en')).toBe('15 December 2026');
    expect(formatDate('2026-12-15T10:00:00Z', 'de')).toBe('15. Dezember 2026');
  });
});

describe('checkout checks', () => {
  it('accepts a valid IBAN and rejects a wrong check digit', () => {
    expect(validIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(validIban('DE88 3704 0044 0532 0130 00')).toBe(false);
    expect(validIban('hello')).toBe(false);
  });

  it('explains the first problem with the card', () => {
    const card = { number: '4111 1111 1111 1111', name: 'Erika', expiry: '12/29', cvv: '123' };
    expect(paymentProblem('CARD', card, '')).toBeNull();
    expect(paymentProblem('CARD', { ...card, number: '12' }, '')).toBe('Please enter a valid card number.');
    expect(paymentProblem('CARD', { ...card, expiry: '13/29' }, '')).toBe('Please enter the expiry date as MM/YY.');
    expect(paymentProblem('COD', card, '')).toBeNull();
  });
});

describe('small helpers', () => {
  it('shows first, last and neighbouring pages with gaps', () => {
    expect(pageItems(0, 1)).toEqual([0]);
    expect(pageItems(5, 11)).toEqual([0, -1, 4, 5, 6, -1, 10]);
    expect(pageItems(1, 4)).toEqual([0, 1, 2, 3]);
  });

  it('keeps search filters in the URL and reads them back', () => {
    const params = {
      q: 'lamp',
      category: 'home-kitchen',
      brand: ['A', 'B'],
      minPrice: 10,
      inStock: true as const,
      sort: 'rating',
      page: 2,
    };
    const url = toSearchParams(params);
    expect(url.toString()).toBe(
      'q=lamp&category=home-kitchen&brand=A&brand=B&minPrice=10&inStock=true&sort=rating&page=2',
    );
    expect(parseSearch(url)).toMatchObject(params);
    expect(toSearchParams({ sort: 'featured', page: 0 }).toString()).toBe('');
  });

  it('only follows return links inside this site', () => {
    expect(safeReturnUrl('/orders?x=1')).toBe('/orders?x=1');
    expect(safeReturnUrl('https://evil.example')).toBe('/');
    expect(safeReturnUrl('//evil.example')).toBe('/');
    expect(safeReturnUrl('/login')).toBe('/');
    expect(safeReturnUrl(null)).toBe('/');
  });

  it('writes the postal code before the city, and the state only when it differs', () => {
    expect(cityLine({ postalCode: '10115', city: 'Berlin', state: 'Berlin' })).toBe('10115 Berlin');
    expect(cityLine({ postalCode: '80331', city: 'München', state: 'Bayern' })).toBe('80331 München, Bayern');
  });
});
