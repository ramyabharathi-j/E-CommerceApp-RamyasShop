/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `npm run dev` serves the app on http://localhost:5173 and forwards /api to the Node API.
// Start the API with `docker compose up -d db backend` (port 8082) or set API_URL to point elsewhere.
const apiUrl = process.env['API_URL'] ?? 'http://localhost:8082';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: apiUrl, changeOrigin: true } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: apiUrl, changeOrigin: true } },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        // React, the router and TanStack Query change rarely: keep them in their own long-cached file.
        manualChunks: (id) =>
          /node_modules[\\/](react|react-dom|react-router|scheduler|@tanstack)[\\/]/.test(id) ? 'vendor' : undefined,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
    globals: true,
    restoreMocks: true,
  },
});
