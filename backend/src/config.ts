// Reads and validates all settings from environment variables once at startup.
// If a value is missing or wrong, the server refuses to start and lists the problems.
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
/** Fallback signing key for local development. config.ts refuses to start with it in production. */
const DEV_JWT_SECRET = 'dev-only-secret-change-me-0123456789-abcdefghijklmnop';

/** All settings come from environment variables and are checked once at startup. */
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(8080),
    /** PostgreSQL connection string. The default matches the local Docker database. */
    DATABASE_URL: z.string().min(1).default('postgres://shop:shop@localhost:5434/shopdb'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long').default(DEV_JWT_SECRET),
    /** Token lifetime in seconds (default: 24 hours). */
    JWT_EXPIRES_IN: z.coerce.number().int().positive().default(86_400),
    /** Comma-separated list of browser origins allowed to call the API directly. */
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    /** Number of reverse proxies in front of the app (nginx + Caddy in production), for correct client IPs. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Load the sample catalogue and users when the database is empty. */
    SEED_DATA: bool.default(true),
    /** Passwords given to the sample admin, demo and reviewer accounts (see seed/seed.ts). */
    SEED_ADMIN_PASSWORD: z.string().min(1).default('admin123'),
    SEED_DEMO_PASSWORD: z.string().min(1).default('demo123'),
    SEED_REVIEWER_PASSWORD: z.string().min(1).default('password123'),

    /* ---- AI shopping assistant (src/ai). The shop works fully without it. ---- */
    /** Master switch. The assistant also stays off while ANTHROPIC_API_KEY is empty. */
    AI_ENABLED: bool.default(true),
    /** Read by the Anthropic SDK; backend only, never sent to the browser. */
    ANTHROPIC_API_KEY: z.string().trim().optional(),
    /** Model for the specialist agents. */
    AI_MODEL: z.string().min(1).default('claude-haiku-5-5'),
    /** Model for the router (one short structured-output call per message). Defaults to AI_MODEL. */
    AI_ROUTER_MODEL: z.string().min(1).optional(),
    /** Chat messages allowed per client IP in 10 minutes. */
    AI_CHAT_LIMIT_PER_10_MIN: z.coerce.number().int().positive().default(30),
  })
  // Anyone who knows the built-in secret could sign their own admin tokens: never accept it in production.
  .refine((c) => c.NODE_ENV !== 'production' || c.JWT_SECRET !== DEV_JWT_SECRET, {
    path: ['JWT_SECRET'],
    message: 'set your own JWT_SECRET in production (for example: openssl rand -base64 48)',
  });

export type Config = z.infer<typeof schema>;

function load(): Config {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  return parsed.data;
}

/** Runs once when this module loads, so a bad configuration stops the process at startup. */
export const config = load();

/** True when the AI assistant can run: switched on and a key is configured. */
export const aiEnabled = config.AI_ENABLED && Boolean(config.ANTHROPIC_API_KEY);

export const corsOrigins = config.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
