// Tests for the sign-in page: no demo credentials on screen, signing in and returning to the previous page,
// server error messages in German, and refusing return links to other sites.
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '../i18n/i18n';
import { sessionStore } from '../lib/session';
import { mockApi, renderAt } from '../test/render';
import Login from './Login';

const user = {
  id: 2,
  name: 'Max Mustermann',
  email: 'demo@ramyasshop.de',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00Z',
};

describe('Login page', () => {
  it('does not show any demo account details', () => {
    renderAt(<Login />, { path: '/login', route: '/login' });
    expect(screen.queryByText(/demo123|admin123/)).not.toBeInTheDocument();
  });

  it('signs in and goes back to the page the visitor came from', async () => {
    const calls = mockApi({ 'POST /api/auth/login': { body: { token: 'jwt-token', user } } });
    const { router } = renderAt(<Login />, { path: '/login?returnUrl=%2Forders', route: '/login' });

    await userEvent.type(screen.getByLabelText('Email address'), 'demo@ramyasshop.de');
    await userEvent.type(screen.getByLabelText('Password'), 'demo123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/orders'));
    expect(calls[0]).toMatchObject({ method: 'POST', body: { email: 'demo@ramyasshop.de', password: 'demo123' } });
    expect(calls[0]!.headers['Accept-Language']).toBe('en');
    expect(sessionStore.get()).toEqual({ token: 'jwt-token', user });
    expect(localStorage.getItem('ramyasshop_token')).toBe('jwt-token');
  });

  it('shows the message the server sends, in German', async () => {
    setLang('de');
    const calls = mockApi({
      'POST /api/auth/login': { status: 401, body: { message: 'E-Mail-Adresse oder Passwort ist falsch' } },
    });
    renderAt(<Login />, { path: '/login', route: '/login' });

    await userEvent.type(screen.getByLabelText('E-Mail-Adresse'), 'x@example.com');
    await userEvent.type(screen.getByLabelText('Passwort'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Anmelden' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('E-Mail-Adresse oder Passwort ist falsch');
    expect(calls[0]!.headers['Accept-Language']).toBe('de');
    expect(sessionStore.get().token).toBeNull();
  });

  it('never follows a return link to another site', async () => {
    mockApi({ 'POST /api/auth/login': { body: { token: 't', user } } });
    const { router } = renderAt(<Login />, { path: '/login?returnUrl=https%3A%2F%2Fevil.example', route: '/login' });
    await userEvent.type(screen.getByLabelText('Email address'), 'demo@ramyasshop.de');
    await userEvent.type(screen.getByLabelText('Password'), 'demo123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});
