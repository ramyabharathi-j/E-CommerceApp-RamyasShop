import type { MessageKey } from '../i18n/messages.js';

/**
 * An error the client should see. `key` points into i18n/messages.ts and is translated into the
 * caller's language by the error handler; `args` fill the `{0}`, `{1}` placeholders.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly key: MessageKey,
    readonly args: readonly unknown[] = [],
  ) {
    super(key);
    this.name = 'ApiError';
  }

  static badRequest = (key: MessageKey, ...args: unknown[]) => new ApiError(400, key, args);
  static unauthorized = (key: MessageKey = 'error.signIn', ...args: unknown[]) => new ApiError(401, key, args);
  static forbidden = (key: MessageKey = 'error.forbidden', ...args: unknown[]) => new ApiError(403, key, args);
  static notFound = (key: MessageKey = 'error.notFound', ...args: unknown[]) => new ApiError(404, key, args);
  static conflict = (key: MessageKey = 'error.conflict', ...args: unknown[]) => new ApiError(409, key, args);
}

/** One invalid field in a request body: shown as "<label> <problem>", e.g. "Phone must be a valid phone number". */
export interface FieldProblem {
  field: string;
  key: MessageKey;
  args: unknown[];
}

/** A request body that failed validation; the error handler turns it into a 400 with every problem listed. */
export class ValidationError extends Error {
  constructor(readonly problems: FieldProblem[]) {
    super('Validation failed');
    this.name = 'ValidationError';
  }
}
