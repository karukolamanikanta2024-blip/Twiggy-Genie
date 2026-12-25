import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client';
import { addresses, users } from '../db/schema';
import { AppError } from '../http/errors';

const MAX_ADDRESSES = 10;

export const addressSchema = z.object({
  label: z.string().trim().min(1).max(40),
  address: z.string().trim().min(1).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const owned = (userId: string, id: string) => and(eq(addresses.id, id), eq(addresses.userId, userId));

export function listAddresses(userId: string) {
  return db.select().from(addresses).where(eq(addresses.userId, userId)).orderBy(asc(addresses.createdAt));
}

export async function createAddress(userId: string, input: z.infer<typeof addressSchema>) {
  const existing = await listAddresses(userId);
  if (existing.length >= MAX_ADDRESSES) {
    throw new AppError(409, 'TOO_MANY_ADDRESSES', `You can save up to ${MAX_ADDRESSES} addresses.`);
  }
  const [created] = await db.insert(addresses).values({ ...input, userId }).returning();
  return created;
}

export async function useAddress(userId: string, id: string) {
  const [found] = await db.select().from(addresses).where(owned(userId, id));
  if (!found) return null;
  const [user] = await db
    .update(users)
    .set({ address: found.address, lat: found.lat, lng: found.lng, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  return user ?? null;
}

export async function deleteAddress(userId: string, id: string) {
  const removed = await db.delete(addresses).where(owned(userId, id)).returning();
  return removed.length > 0;
}
