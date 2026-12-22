import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import { parseBody, password, requiredText } from '../http/validate.js';
import * as auth from '../services/auth.service.js';

export const authRouter = Router();

/** Slows down password guessing: 20 sign-in or sign-up attempts per IP address in 15 minutes. */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  // The tests send many requests in a row; they switch the limit off.
  skip: () => process.env['NODE_ENV'] === 'test',
  handler: (_req, _res, next) => next(new ApiError(429, 'error.tooManyRequests')),
});

const email = z.string().trim().min(1).max(150).pipe(z.email());

const registerBody = z.object({ name: requiredText(100), email, password: password(6, 100) });
const loginBody = z.object({ email, password: z.string().min(1) });
const profileBody = z.object({ name: requiredText(100) });
const passwordBody = z.object({ currentPassword: z.string().min(1), newPassword: password(6, 100) });

/** Creates an account and answers with a token, so the user is signed in straight away. */
authRouter.post('/auth/register', authLimiter, async (req, res) => {
  res.status(201).json(await auth.register(parseBody(registerBody, req.body)));
});

authRouter.post('/auth/login', authLimiter, async (req, res) => {
  res.json(await auth.login(parseBody(loginBody, req.body)));
});

authRouter.get('/auth/me', requireAuth, async (req, res) => {
  res.json(await auth.me(currentUser(req).id));
});

/** Changes the display name. The email address cannot be changed here. */
authRouter.put('/users/me', requireAuth, async (req, res) => {
  const { name } = parseBody(profileBody, req.body);
  res.json(await auth.updateProfile(currentUser(req).id, name));
});

/** Changes the password. The current password must be given; answers 204 (no content) on success. */
authRouter.put('/users/me/password', requireAuth, async (req, res) => {
  const body = parseBody(passwordBody, req.body);
  await auth.changePassword(currentUser(req).id, body.currentPassword, body.newPassword);
  res.status(204).end();
});
