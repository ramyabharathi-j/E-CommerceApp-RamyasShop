// Saved delivery addresses of a customer. Each customer has at most one default address.
import { and, count, desc, eq } from 'drizzle-orm';
import { db, type Tx } from '../db/client.js';
import { addresses } from '../db/schema.js';
import { toAddressDto, type AddressDto } from '../domain/dto.js';
import { ApiError } from '../http/errors.js';
import { requireUser } from './auth.service.js';

export interface AddressInput {
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  defaultAddress: boolean;
}

/** Default address first, then the newest. */
const ordered = (tx: Tx | typeof db, userId: number) =>
  tx
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.id));

export async function listAddresses(userId: number): Promise<AddressDto[]> {
  return (await ordered(db, userId)).map(toAddressDto);
}

/** Loads an address, but only if it belongs to this user. Otherwise it looks like it does not exist (404). */
async function owned(tx: Tx, userId: number, id: number) {
  const a = await tx.query.addresses.findFirst({ where: and(eq(addresses.id, id), eq(addresses.userId, userId)) });
  if (!a) throw ApiError.notFound('address.notFound');
  return a;
}

const clearDefault = (tx: Tx, userId: number) =>
  tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));

/** Drops the request field defaultAddress; the database column is isDefault and is handled separately. */
function fields({ defaultAddress: _ignored, ...rest }: AddressInput) {
  return rest;
}

/** A customer's first address always becomes the default one. */
export async function createAddress(userId: number, input: AddressInput): Promise<AddressDto> {
  await requireUser(userId);
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ n: count() }).from(addresses).where(eq(addresses.userId, userId));
    const makeDefault = input.defaultAddress || (existing?.n ?? 0) === 0;
    if (makeDefault) await clearDefault(tx, userId);
    const [a] = await tx
      .insert(addresses)
      .values({ userId, ...fields(input), isDefault: makeDefault })
      .returning();
    return toAddressDto(a!);
  });
}

/** Unticking "default" does not remove the default: another address has to be made the default instead. */
export async function updateAddress(userId: number, id: number, input: AddressInput): Promise<AddressDto> {
  return db.transaction(async (tx) => {
    const current = await owned(tx, userId, id);
    const makeDefault = input.defaultAddress && !current.isDefault;
    if (makeDefault) await clearDefault(tx, userId);
    const [a] = await tx
      .update(addresses)
      .set({ ...fields(input), ...(makeDefault ? { isDefault: true } : {}) })
      .where(eq(addresses.id, id))
      .returning();
    return toAddressDto(a!);
  });
}

export async function makeDefaultAddress(userId: number, id: number): Promise<AddressDto> {
  return db.transaction(async (tx) => {
    await owned(tx, userId, id);
    await clearDefault(tx, userId);
    const [a] = await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, id)).returning();
    return toAddressDto(a!);
  });
}

/** Deleting the default address makes the newest remaining one the default. */
export async function deleteAddress(userId: number, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const a = await owned(tx, userId, id);
    await tx.delete(addresses).where(eq(addresses.id, id));
    if (a.isDefault) {
      // ordered() puts the newest address first, so the first row left is the one to promote.
      const [next] = await ordered(tx, userId).limit(1);
      if (next) await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, next.id));
    }
  });
}
