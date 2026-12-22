// Tests for ProductCard: what it shows, German text, the sign-in redirect for guests, and sold-out products.
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '../i18n/i18n';
import type { ProductSummary } from '../lib/models';
import { mockApi, renderAt } from '../test/render';
import { ProductCard } from './ProductCard';

const lamp: ProductSummary = {
  id: 7,
  name: 'Lumina Desk Lamp',
  brand: 'Lumina',
  price: 19.99,
  listPrice: 29.99,
  discountPercent: 33,
  stock: 3,
  imageUrl: '/api/images/product.svg?icon=💡&seed=7',
  rating: 4.5,
  reviewCount: 12,
  categorySlug: 'home-kitchen',
  categoryName: 'Home & Kitchen',
  active: true,
};

describe('ProductCard', () => {
  it('shows the price, the discount and low stock', () => {
    renderAt(<ProductCard product={lamp} />);
    expect(screen.getByRole('link', { name: 'Lumina Desk Lamp' })).toHaveAttribute('href', '/product/7');
    expect(screen.getByText('€19.99')).toBeInTheDocument();
    expect(screen.getByText('-33%')).toBeInTheDocument();
    expect(screen.getByText('Limited time deal')).toBeInTheDocument();
    expect(screen.getByText('Only 3 left in stock.')).toBeInTheDocument();
  });

  it('speaks German when the visitor chose German', () => {
    setLang('de');
    renderAt(<ProductCard product={lamp} />);
    expect(screen.getByText(/19,99\s€/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'In den Warenkorb' })).toBeInTheDocument();
  });

  it('sends visitors who are not signed in to the sign-in page', async () => {
    const calls = mockApi({});
    const { router } = renderAt(<ProductCard product={lamp} />, { path: '/search?q=lamp', route: '/search' });
    await userEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe('?returnUrl=%2Fsearch%3Fq%3Dlamp');
    expect(calls).toHaveLength(0);
  });

  it('says when a product is sold out', () => {
    renderAt(<ProductCard product={{ ...lamp, stock: 0 }} />);
    expect(screen.getByText('Currently unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to cart' })).not.toBeInTheDocument();
  });
});
