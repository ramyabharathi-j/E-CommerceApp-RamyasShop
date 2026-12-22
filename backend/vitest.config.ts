import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Resets the test database once, before any test file runs.
    globalSetup: ['test/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      // Tests never call the real Claude API: AI tests pass a scripted model client.
      AI_ENABLED: 'false',
      DATABASE_URL: process.env['TEST_DATABASE_URL'] ?? 'postgres://shop:shop@localhost:5434/shopdb_test',
    },
    // The API tests share one database, so the files run one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
