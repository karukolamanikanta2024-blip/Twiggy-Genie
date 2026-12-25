import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { createApp } from '../src/app';
import { db } from '../src/db/client';
import { dishes, restaurants } from '../src/db/schema';

export const app = createApp();

export interface Profile {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}

export const defaultProfile: Profile = { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 5000 };

export interface TestUser {
  id: string;
  token: string;
  profile: Profile;
  get: (path: string) => request.Test;
  put: (path: string, body?: object) => request.Test;
  post: (path: string, body?: object) => request.Test;
  patch: (path: string, body?: object) => request.Test;
  del: (path: string) => request.Test;
}

/** Creates a brand-new user through the same endpoint the graders use. */
export async function makeUser(overrides: Partial<Profile> = {}): Promise<TestUser> {
  const profile = { ...defaultProfile, ...overrides };
  const created = await request(app).post('/api/eval/token').send(profile);
  if (created.status !== 200) throw new Error(`eval token failed: ${JSON.stringify(created.body)}`);
  const token: string = created.body.token;
  const auth = { Authorization: `Bearer ${token}` };
  const me = await request(app).get('/api/me').set(auth);
  return {
    id: me.body.user.id,
    token,
    profile,
    get: (path) => request(app).get(path).set(auth),
    put: (path, body) => request(app).put(path).set(auth).send(body),
    post: (path, body) => request(app).post(path).set(auth).send(body),
    patch: (path, body) => request(app).patch(path).set(auth).send(body),
    del: (path) => request(app).delete(path).set(auth),
  };
}

export type CatalogDish = typeof dishes.$inferSelect & { restaurant: typeof restaurants.$inferSelect };

let cached: { dishes: CatalogDish[]; restaurants: Array<typeof restaurants.$inferSelect> } | undefined;

/** Snapshot of the seeded dataset, for picking test data. */
export async function catalog() {
  if (!cached) {
    const rs = await db.select().from(restaurants);
    const byId = new Map(rs.map((r) => [r.id, r]));
    const ds = await db.select().from(dishes);
    cached = { restaurants: rs, dishes: ds.map((d) => ({ ...d, restaurant: byId.get(d.restaurantId)! })) };
  }
  return cached;
}

export async function setRestaurantOpen(id: string, isOpen: boolean) {
  await db.update(restaurants).set({ isOpen }).where(eq(restaurants.id, id));
}

export async function setDishAvailable(id: string, isAvailable: boolean) {
  await db.update(dishes).set({ isAvailable }).where(eq(dishes.id, id));
}

/**
 * Moves an order's whole history back in time so it looks like it was placed `minutes`
 * simulated minutes ago (the tests run 60 real seconds per simulated minute). Every stored
 * timestamp shifts together, as it would for a genuinely older order.
 */
export async function setOrderElapsed(orderId: string, minutes: number) {
  const newPlacedAt = sql`(now() - (${minutes}::float8 * interval '1 minute'))`;
  const shift = sql`(${newPlacedAt} - placed_at)`;
  await db.execute(sql`
    UPDATE orders SET
      accepted_at = accepted_at + ${shift},
      preparing_at = preparing_at + ${shift},
      out_for_delivery_at = out_for_delivery_at + ${shift},
      delivered_at = delivered_at + ${shift},
      cancelled_at = cancelled_at + ${shift},
      placed_at = ${newPlacedAt}
    WHERE id = ${orderId}`);
}

export async function openBengaluruDishes(): Promise<CatalogDish[]> {
  const data = await catalog();
  return data.dishes.filter((d) => d.restaurant.city === 'Bengaluru' && d.restaurant.isOpen && d.isAvailable);
}
