import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { langStore } from './i18n/i18n';
import { queryClient } from './lib/queries';
import { router } from './router';
import '@fontsource-variable/inter'; // self-hosted Inter font, no external request
import './styles/global.css';

// Set the page language before anything renders, so the browser and screen readers know it.
document.documentElement.lang = langStore.get();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
