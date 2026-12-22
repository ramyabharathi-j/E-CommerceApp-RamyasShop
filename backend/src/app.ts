// Builds the Express application: security headers, CORS, logging, JSON parsing, then the route groups.
// Route order matters: specific prefixes first, the 404 handler and the error handler last.
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { createAiModule, type LlmClient } from './ai/index.js';
import { identify } from './auth/middleware.js';
import { config, corsOrigins } from './config.js';
import { pool } from './db/client.js';
import { errorHandler, notFound } from './http/error-handler.js';
import { logger } from './logger.js';
import { adminRouter } from './routes/admin.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { catalogRouter } from './routes/catalog.routes.js';
import { imagesRouter } from './routes/images.js';
import { shoppingRouter } from './routes/shopping.routes.js';

export interface AppOptions {
  /** The model client for the AI assistant; by default the Claude API when a key is configured. */
  llm?: LlmClient;
}

/** Builds the Express application (without listening), so tests can drive it with supertest. */
export function createApp(options: AppOptions = {}): Express {
  const app = express();

  // Do not advertise the framework in the X-Powered-By header.
  app.disable('x-powered-by');
  // Behind nginx and Caddy the client IP arrives in X-Forwarded-For (used by the rate limiter).
  app.set('trust proxy', config.TRUST_PROXY);
  // Use Node's simple query parser: ?a=1&a=2 gives a string, not an array.
  app.set('query parser', 'simple');

  // Logs one line per request. The authorization and cookie headers are blanked out of the log.
  app.use(
    pinoHttp({
      logger,
      // Health checks every few seconds would drown the log.
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    }),
  );
  // An API that only returns JSON and SVG: the strict defaults fit, except that product
  // pictures are loaded by the shop's own pages.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(
    '/api',
    cors({
      origin: corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'Accept-Language'],
      maxAge: 3600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  // Works out the language and the signed-in user for every request (see auth/middleware.ts).
  app.use(identify);

  /** Used by Docker: healthy when the database answers. */
  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('select 1');
      res.json({ status: 'UP' });
    } catch {
      res.status(503).json({ status: 'DOWN' });
    }
  });

  app.use('/api/images', imagesRouter);
  app.use('/api', authRouter);
  app.use('/api', catalogRouter);
  app.use('/api', shoppingRouter);
  app.use('/api', createAiModule({ llm: options.llm }));
  // Admin routes check the admin role themselves (see requireAdmin).
  app.use('/api/admin', adminRouter);

  // Unknown paths get a JSON 404; any error thrown above ends up in errorHandler.
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
