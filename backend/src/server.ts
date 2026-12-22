// Entry point of the API: prepares the database and the search index, then starts the HTTP server.
// Run with `npm run dev` (development) or `npm start` (after `npm run build`).
import { startSearchIndexing, syncSearchIndex } from './ai/index.js';
import { createApp } from './app.js';
import { aiEnabled, config } from './config.js';
import { pool, runMigrations } from './db/client.js';
import { logger } from './logger.js';
import { seedIfEmpty } from './seed/seed.js';

async function main(): Promise<void> {
  await runMigrations();
  logger.info('Database schema is up to date');
  if (config.SEED_DATA) await seedIfEmpty();
  // The search index is kept current even while the assistant is off, so switching it on is instant.
  const indexed = await syncSearchIndex();
  startSearchIndexing();
  logger.info(
    `Search index ready (${indexed.products} products, ${indexed.reviews} reviews, ${indexed.policySections} policy sections); ` +
      `AI assistant ${aiEnabled ? 'on' : 'off'}`,
  );

  const server = createApp().listen(config.PORT, () => {
    logger.info(`RamyasShop API listening on port ${config.PORT}`);
  });

  // Docker sends SIGTERM on "docker compose stop": finish running requests, then close the pool.
  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
    // If something keeps the server open, force the exit after 10 seconds.
    // unref() means this timer alone does not keep the process alive.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// A failure during startup is logged and the process exits with code 1, so Docker can restart it.
main().catch((err: unknown) => {
  logger.fatal({ err }, 'Startup failed');
  process.exit(1);
});
