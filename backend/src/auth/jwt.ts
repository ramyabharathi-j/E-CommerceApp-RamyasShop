import { jwtVerify, SignJWT } from 'jose';
import { config } from '../config.js';
import { ROLES, type Role } from '../db/schema.js';

/** The signed-in user, rebuilt from the token on every request (no database lookup needed). */
export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
}

const key = new TextEncoder().encode(config.JWT_SECRET);
/** HMAC-SHA256: the same secret signs and verifies. */
const ALG = 'HS256';
/** Value of the "iss" claim; tokens from any other issuer are rejected. */
const ISSUER = 'ramyasshop';

/**
 * Creates a token. The user id goes in "sub"; email, name and role are stored in the token too,
 * so the server does not need a database query to know who is calling.
 */
export async function signToken(user: AuthUser): Promise<string> {
  return new SignJWT({ email: user.email, name: user.name, role: user.role })
    .setProtectedHeader({ alg: ALG })
    .setSubject(String(user.id))
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${config.JWT_EXPIRES_IN}s`)
    .sign(key);
}

/** The user in a valid token, or null when the token is invalid, expired or forged. */
export async function verifyToken(token: string): Promise<AuthUser | null> {
  try {
    // jose checks the signature, the algorithm, the issuer and the expiry time.
    const { payload } = await jwtVerify(token, key, { algorithms: [ALG], issuer: ISSUER });
    const id = Number(payload.sub);
    const role = payload['role'];
    // Even with a valid signature, reject a malformed id or an unknown role.
    if (!Number.isInteger(id) || typeof role !== 'string' || !(ROLES as readonly string[]).includes(role)) {
      return null;
    }
    return { id, email: String(payload['email']), name: String(payload['name']), role: role as Role };
  } catch {
    return null;
  }
}
