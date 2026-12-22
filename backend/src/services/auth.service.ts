import { eq, sql } from 'drizzle-orm';
import { signToken } from '../auth/jwt.js';
import { checkPassword, DUMMY_HASH, hashPassword } from '../auth/password.js';
import { db, type Tx } from '../db/client.js';
import { users, type UserRow } from '../db/schema.js';
import { toUserDto, type UserDto } from '../domain/dto.js';
import { ApiError } from '../http/errors.js';

export interface AuthResponse {
  token: string;
  user: UserDto;
}

async function session(user: UserRow): Promise<AuthResponse> {
  const token = await signToken({ id: user.id, email: user.email, name: user.name, role: user.role });
  return { token, user: toUserDto(user) };
}

/** Finds a user by email, ignoring upper and lower case (emails are stored in lower case). */
function findByEmail(email: string) {
  return db.query.users.findFirst({ where: eq(sql`lower(${users.email})`, email.trim().toLowerCase()) });
}

/** The user behind a token; a token for a deleted user counts as expired. */
export async function requireUser(userId: number, tx: Tx | typeof db = db): Promise<UserRow> {
  const user = await tx.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw ApiError.unauthorized('auth.sessionExpired');
  return user;
}

/** Creates a customer account. Emails are kept in lower case; the password is stored only as a hash. */
export async function register(input: { name: string; email: string; password: string }): Promise<AuthResponse> {
  const email = input.email.trim().toLowerCase();
  if (await findByEmail(email)) throw ApiError.conflict('auth.emailTaken');
  const [user] = await db
    .insert(users)
    .values({ name: input.name, email, passwordHash: await hashPassword(input.password), role: 'USER' })
    .returning();
  return session(user!);
}

/** Checks email and password and signs the user in. Both a wrong email and a wrong password give the same error. */
export async function login(input: { email: string; password: string }): Promise<AuthResponse> {
  const user = await findByEmail(input.email);
  // Always run bcrypt, so the response time does not reveal whether the email exists.
  const ok = await checkPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw ApiError.unauthorized('auth.badCredentials');
  return session(user);
}

export async function me(userId: number): Promise<UserDto> {
  return toUserDto(await requireUser(userId));
}

export async function updateProfile(userId: number, name: string): Promise<UserDto> {
  await requireUser(userId);
  const [user] = await db.update(users).set({ name }).where(eq(users.id, userId)).returning();
  return toUserDto(user!);
}

/** Changes the password after checking the current one. Existing tokens are not revoked. */
export async function changePassword(userId: number, currentPassword: string, newPassword: string): Promise<void> {
  const user = await requireUser(userId);
  if (!(await checkPassword(currentPassword, user.passwordHash))) throw ApiError.badRequest('auth.wrongPassword');
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(newPassword) })
    .where(eq(users.id, userId));
}
