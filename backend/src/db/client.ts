import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';
import * as schema from './schema.js';

// pg returns numeric and bigint columns as strings by default, so no precision is lost. Money is handled as cents.
export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

/** The typed query builder. Pass it to services, or use a transaction handle (Tx) inside a transaction. */
export const db = drizzle(pool, { schema });

export type Db = typeof db;
/** A transaction handle; services accept it so several steps commit or roll back together. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Absolute path of the ./drizzle folder, found relative to this file (works in src and in dist). */
const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** Applies the SQL files in ./drizzle that have not run yet (tracked in drizzle.__drizzle_migrations). */
export async function runMigrations(): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS });
}

/** Postgres error codes the API turns into friendly answers. */
/** 23505: a unique constraint was violated (for example an email that is already registered). */
export const PG_UNIQUE_VIOLATION = '23505';
/** 23514: a CHECK constraint failed (for example stock would go below zero). */
export const PG_CHECK_VIOLATION = '23514';
