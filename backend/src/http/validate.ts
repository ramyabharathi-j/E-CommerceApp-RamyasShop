import { z } from 'zod';
import { isMessageKey, type MessageKey } from '../i18n/messages.js';
import { ApiError, ValidationError, type FieldProblem } from './errors.js';

/*
 * Request validation with Zod. The schemas only describe the shape; this file turns Zod's issues
 * into messages in the caller's language ("Phone must be a valid phone number").
 */

/** A required text that must contain more than spaces. The value is trimmed. */
export const requiredText = (max: number) => z.string().trim().min(1).max(max);

/** An optional text; empty strings become null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** A password: checked as typed (no trimming), but only spaces is not a password. */
export const password = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    // The "key" in params lets the error message come from our own dictionary.
    .refine((v) => v.trim() !== '', { params: { key: 'validation.required' } });

/**
 * Converts one Zod issue into a field problem with a message key. Returns 'malformed' when the
 * request itself is broken (for example a number sent as text), which is answered as a generic 400.
 */
function problemFor(issue: z.core.$ZodIssue): FieldProblem | 'malformed' {
  // The first string in the path is the field name; e.g. ["address", "phone"] -> "address".
  const field = String(issue.path.find((p) => typeof p === 'string') ?? '');
  // Prefer a key set on the schema (see password above); otherwise use the message Zod wrote.
  const custom = (issue as { params?: { key?: string } }).params?.key ?? issue.message;
  if (isMessageKey(custom)) return { field, key: custom, args: [] };

  switch (issue.code) {
    case 'invalid_type':
      // A missing value is a normal mistake; a value of the wrong type means the request itself is broken.
      if (issue.input === undefined || issue.input === null) return { field, key: 'validation.required', args: [] };
      return 'malformed';
    case 'too_small': {
      const min = Number(issue.minimum);
      if (issue.origin === 'string') {
        // A minimum of 0 or 1 characters means "must not be blank"; a larger minimum is a length rule.
        return min <= 1
          ? { field, key: 'validation.required', args: [] }
          : { field, key: 'validation.minLength', args: [min] };
      }
      return { field, key: 'validation.min', args: [issue.minimum] };
    }
    case 'too_big':
      return issue.origin === 'string'
        ? { field, key: 'validation.maxLength', args: [Number(issue.maximum)] }
        : { field, key: 'validation.max', args: [issue.maximum] };
    case 'invalid_format':
      return { field, key: issue.format === 'email' ? 'validation.email' : 'validation.invalid', args: [] };
    case 'invalid_value':
      // A value outside the allowed list (such as an unknown enum value) is treated as a broken request.
      return 'malformed';
    default:
      return { field, key: 'validation.invalid' as MessageKey, args: [] };
  }
}

/** Parses a request body, or throws a ValidationError (400) that lists every problem. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  // reportInput: the issues keep the rejected value, so "missing" and "wrong type" can be told apart.
  const result = schema.safeParse(body ?? {}, { reportInput: true });
  if (result.success) return result.data;
  const problems: FieldProblem[] = [];
  for (const issue of result.error.issues) {
    const p = problemFor(issue);
    if (p === 'malformed') throw ApiError.badRequest('error.malformed');
    // Report each field/problem pair once, even if Zod found it twice.
    if (!problems.some((x) => x.field === p.field && x.key === p.key)) problems.push(p);
  }
  throw new ValidationError(problems);
}

/** Parses query or path parameters; any problem there is a malformed request (400). */
export function parseParams<S extends z.ZodType>(schema: S, params: unknown): z.output<S> {
  const result = schema.safeParse(params);
  if (!result.success) throw ApiError.badRequest('error.malformed');
  return result.data;
}

/** A numeric id in the URL, like /api/products/42. */
export const idParam = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

/** A query value that may be sent once or several times (?brand=a&brand=b) or comma-separated. */
export const listParam = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) =>
    (Array.isArray(v) ? v : v === undefined ? [] : [v])
      .flatMap((s) => s.split(','))
      .map((s) => s.trim())
      .filter(Boolean),
  );

/** Page number and size with a default size and an upper limit. */
export const paging = (defaultSize: number, maxSize: number) => ({
  // Pages are counted from 0 (the first page is 0); negative numbers become 0.
  page: z.coerce
    .number()
    .int()
    .default(0)
    .transform((p) => Math.max(p, 0)),
  // The page size is kept between 1 and maxSize, so a client cannot ask for the whole table at once.
  size: z.coerce
    .number()
    .int()
    .default(defaultSize)
    .transform((s) => Math.min(Math.max(s, 1), maxSize)),
});
