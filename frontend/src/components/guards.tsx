// Route guards: wrappers used in the route table (router.tsx) that decide whether a page may be shown.
import { Navigate, Outlet, useLocation } from 'react-router';
import { useSession } from '../lib/queries';

function useLoginRedirect() {
  const location = useLocation();
  return `/login?returnUrl=${encodeURIComponent(location.pathname + location.search)}`;
}

/** Pages for signed-in customers. The server checks the token again on every request; this only saves a round trip. */
export function RequireAuth() {
  const { isLoggedIn } = useSession();
  const login = useLoginRedirect();
  return isLoggedIn ? <Outlet /> : <Navigate to={login} replace />;
}

/** The admin area: guests go to sign in, signed-in customers who are not admins go to the home page. */
export function RequireAdmin() {
  const { isLoggedIn, isAdmin } = useSession();
  const login = useLoginRedirect();
  if (!isLoggedIn) return <Navigate to={login} replace />;
  return isAdmin ? <Outlet /> : <Navigate to="/" replace />;
}

/** Sign-in and sign-up make no sense when already signed in. */
export function GuestOnly() {
  const { isLoggedIn } = useSession();
  return isLoggedIn ? <Navigate to="/" replace /> : <Outlet />;
}
