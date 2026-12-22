import type { NextFunction, Request, Response } from 'express';
import { PG_CHECK_VIOLATION, PG_UNIQUE_VIOLATION } from '../db/client.js';
import { langFromHeader } from '../i18n/lang.js';
import { fieldLabel, message, type MessageKey } from '../i18n/messages.js';
import { ApiError, ValidationError } from './errors.js';

/** Every error answer has this shape, in the language of the request. */
export interface ErrorBody {
  status: number;
  message: string;
  timestamp: string;
}

function send(res: Response, status: number, text: string): void {
  const body: ErrorBody = { status, message: text, timestamp: new Date().toISOString() };
  res.status(status).json(body);
}

/** Unknown /api routes. */
export function notFound(req: Request, _res: Response, next: NextFunction): void {
  next(ApiError.notFound());
}

/**
 * Postgres errors that point to bad input rather than a bug. Returns the message key for them, or null.
 * The code is read from the error itself, or from its `cause` (the driver sometimes wraps it).
 */
function databaseError(err: unknown): MessageKey | null {
  const code =
    (err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code;
  if (code === PG_UNIQUE_VIOLATION || code === PG_CHECK_VIOLATION) return 'error.conflict';
  return null;
}

/**
 * The last middleware: turns any thrown error into a JSON answer. Unexpected errors are logged, never shown.
 * Express recognises this as an error handler because it has four parameters.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const lang = req.lang ?? langFromHeader(req.get('accept-language'));

  if (err instanceof ApiError) {
    return send(res, err.status, message(lang, err.key, err.args));
  }
  // Several invalid fields: all problems are joined into one sentence, e.g. "Phone must be ...; Email is invalid".
  if (err instanceof ValidationError) {
    const text = err.problems
      .map((p) => `${fieldLabel(lang, p.field)} ${message(lang, p.key, p.args)}`.trim())
      .join('; ');
    return send(res, 400, text || message(lang, 'error.invalid'));
  }
  // express.json() could not read the body (broken JSON, wrong content, too large).
  const type = (err as { type?: string }).type;
  if (type === 'entity.parse.failed' || type === 'entity.too.large' || type === 'encoding.unsupported') {
    return send(res, 400, message(lang, 'error.malformed'));
  }
  // A database constraint (duplicate or invalid value) is a conflict with existing data, not a server fault.
  const dbKey = databaseError(err);
  if (dbKey) {
    return send(res, 409, message(lang, dbKey));
  }

  // Anything else is a bug or an outage: log the details on the server, send only a generic message.
  req.log?.error({ err }, 'Unhandled error');
  send(res, 500, message(lang, 'error.generic'));
}
