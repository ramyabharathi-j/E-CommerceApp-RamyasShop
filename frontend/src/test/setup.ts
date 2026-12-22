// Runs before every test file. Adds the jest-dom matchers (e.g. toBeInTheDocument), and after each test
// clears the rendered page, the query cache, the saved session and the browser storage, and sets the language back to English.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { setLang } from '../i18n/i18n';
import { queryClient } from '../lib/queries';
import { clearSession } from '../lib/session';

afterEach(() => {
  cleanup();
  queryClient.clear();
  clearSession();
  localStorage.clear();
  setLang('en');
});
