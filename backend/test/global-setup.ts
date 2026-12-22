/**
 * Gives every test run a fresh database: drops all tables in shopdb_test, applies the migrations
 * and seeds the demo catalog (the same data as production, so tests use realistic products).
 */
export default async function setup(): Promise<() => Promise<void>> {
  process.env['NODE_ENV'] = 'test';
  process.env['DATABASE_URL'] ??= process.env['TEST_DATABASE_URL'] ?? 'postgres://shop:shop@localhost:5434/shopdb_test';
  if (!/_test\b/.test(process.env['DATABASE_URL'])) {
    throw new Error('Refusing to reset a database whose name does not end in _test');
  }
  const { pool, runMigrations } = await import('../src/db/client.js');
  const { seedIfEmpty } = await import('../src/seed/seed.js');
  const { syncSearchIndex } = await import('../src/ai/rag/indexer.js');
  await pool.query(
    'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;',
  );
  await runMigrations();
  await seedIfEmpty();
  await syncSearchIndex();
  return async () => {
    await pool.end();
  };
}
