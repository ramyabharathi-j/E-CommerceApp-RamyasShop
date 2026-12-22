// Route table of the single-page app. Each route names the page file it loads.
// Nesting decides which wrapper applies: Layout (header/footer) around everything,
// GuestOnly for login/register, RequireAuth for customer pages, RequireAdmin for /admin.
import { createBrowserRouter, type RouteObject } from 'react-router';
import { GuestOnly, RequireAdmin, RequireAuth } from './components/guards';
import { Layout } from './components/Layout';
import { RouteError } from './components/RouteError';

/** Each page is its own file that the browser downloads only when the page is first opened. */
const page = (load: () => Promise<{ default: React.ComponentType }>): Pick<RouteObject, 'lazy'> => ({
  lazy: async () => ({ Component: (await load()).default }),
});

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          // ---- public pages
          { index: true, ...page(() => import('./pages/Home')) },
          { path: 'search', ...page(() => import('./pages/Search')) },
          { path: 'product/:id', ...page(() => import('./pages/ProductDetail')) },
          // ---- only for visitors who are NOT signed in
          {
            element: <GuestOnly />,
            children: [
              { path: 'login', ...page(() => import('./pages/Login')) },
              { path: 'register', ...page(() => import('./pages/Register')) },
            ],
          },
          // ---- only for signed-in customers (others are sent to /login)
          {
            element: <RequireAuth />,
            children: [
              { path: 'cart', ...page(() => import('./pages/Cart')) },
              { path: 'orders', ...page(() => import('./pages/Orders')) },
              { path: 'orders/:id', ...page(() => import('./pages/OrderDetail')) },
              { path: 'wishlist', ...page(() => import('./pages/Wishlist')) },
              { path: 'account', ...page(() => import('./pages/Account')) },
            ],
          },
          // ---- admin area: only admins; AdminLayout adds the admin sidebar
          {
            path: 'admin',
            element: <RequireAdmin />,
            children: [
              {
                ...page(() => import('./pages/admin/AdminLayout')),
                children: [
                  { index: true, ...page(() => import('./pages/admin/AdminDashboard')) },
                  { path: 'products', ...page(() => import('./pages/admin/AdminProducts')) },
                  // the same form page serves "new" (no id) and "edit" (with id)
                  { path: 'products/new', ...page(() => import('./pages/admin/AdminProductForm')) },
                  { path: 'products/:id', ...page(() => import('./pages/admin/AdminProductForm')) },
                  { path: 'orders', ...page(() => import('./pages/admin/AdminOrders')) },
                  { path: 'users', ...page(() => import('./pages/admin/AdminUsers')) },
                  { path: 'support', ...page(() => import('./pages/admin/AdminSupport')) },
                ],
              },
            ],
          },
          // ---- catch-all for unknown addresses; must stay last
          { path: '*', ...page(() => import('./pages/NotFound')) },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
