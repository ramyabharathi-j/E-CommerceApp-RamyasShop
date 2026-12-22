import bcrypt from 'bcryptjs';

/** bcrypt cost factor (2^10 rounds). Higher is slower to compute, which makes guessing passwords harder. */
const COST = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export function checkPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Compared against when an email is unknown, so a failed sign-in takes the same time whether or
 * not the account exists (otherwise the response time would reveal registered emails).
 */
export const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', COST);
