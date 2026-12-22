import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../http/errors.js';
import { langFromHeader } from '../i18n/lang.js';
import { type AuthUser, verifyToken } from './jwt.js';

/**
 * Runs on every request: reads the language, and the user from a "Bearer" token if there is one.
 * An invalid or expired token is ignored here, so protected routes answer 401 and public ones still work.
 */
export async function identify(req: Request, _res: Response, next: NextFunction): Promise<void> {
  req.lang = langFromHeader(req.get('accept-language'));
  const header = req.get('authorization');
  // Expected form: "Authorization: Bearer <token>". The 7 characters of "Bearer " are cut off.
  if (header?.startsWith('Bearer ')) {
    req.user = (await verifyToken(header.slice(7).trim())) ?? undefined;
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  next(req.user ? undefined : ApiError.unauthorized());
}

/** Lets the request continue only for an admin. 401 when not signed in, 403 when signed in as a customer. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(ApiError.unauthorized());
  next(req.user.role === 'ADMIN' ? undefined : ApiError.forbidden());
}

/** The signed-in user of a route behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}
