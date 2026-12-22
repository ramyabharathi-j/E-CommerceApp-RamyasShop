// Test helpers: render a component the way the app does (router + query client), and replace the network with canned answers.
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { queryClient } from '../lib/queries';

/** Renders a page inside a real router and the app's query client, starting at `path`. */
export function renderAt(element: ReactElement, { path = '/', route = '/' } = {}) {
  const router = createMemoryRouter(
    [
      { path: route, element },
      { path: '*', element: <p>other page</p> },
    ],
    { initialEntries: [path] },
  );
  const result = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

/** Replaces fetch with canned JSON answers, keyed by "METHOD /api/path" (query string ignored). */
export function mockApi(routes: Record<string, { status?: number; body?: unknown }>) {
  const calls: { method: string; url: string; body: unknown; headers: Record<string, string> }[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    const match = routes[`${method} ${url.split('?')[0]}`];
    if (!match) return new Response(JSON.stringify({ message: 'not mocked' }), { status: 404 });
    return new Response(JSON.stringify(match.body ?? null), {
      status: match.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}
