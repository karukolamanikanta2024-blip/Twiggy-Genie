import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { dishes, restaurants } from '../src/db/schema';
import { seedDatabase } from '../src/db/seed';
import { isDishAllowed } from '../src/guardrails/dishRules';

const dataDir = fileURLToPath(new URL('../data', import.meta.url));
const readJson = (file: string) => JSON.parse(readFileSync(`${dataDir}/${file}`, 'utf8'));
const sourceRestaurants: Array<Record<string, any>> = readJson('restaurants.json');
const sourceDishes: Array<Record<string, any>> = readJson('dishes.json');

describe('dataset import', () => {
  it('imports all 120 restaurants and 3,000 dishes', async () => {
    const [r] = await db.select({ n: count() }).from(restaurants);
    const [d] = await db.select({ n: count() }).from(dishes);
    expect(r?.n).toBe(120);
    expect(d?.n).toBe(3000);
  });

  it('keeps every restaurant field exactly as supplied', async () => {
    const rows = await db.select().from(restaurants);
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const src of sourceRestaurants) {
      expect(byId.get(src.id), src.id).toMatchObject({
        name: src.name,
        city: src.city,
        cuisine: src.cuisine,
        description: src.description,
        lat: src.lat,
        lng: src.lng,
        rating: src.rating,
        openHours: src.open_hours,
        isOpen: src.is_open,
        priceBand: src.price_band,
      });
    }
  });

  it('keeps every dish field exactly as supplied', async () => {
    const rows = await db.select().from(dishes);
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const src of sourceDishes) {
      expect(byId.get(src.id), src.id).toMatchObject({
        restaurantId: src.restaurant_id,
        name: src.name,
        vegType: src.veg_type,
        jainFriendly: src.jain_friendly,
        spiceLevel: src.spice_level,
        allergens: src.allergens,
        price: src.price,
        prepMinutes: src.prep_minutes,
        rating: src.rating,
      });
    }
  });

  it('keeps the dataset ids used by the graders', async () => {
    const [r001] = await db.select().from(restaurants).where(eq(restaurants.id, 'R001'));
    const [d0001] = await db.select().from(dishes).where(eq(dishes.id, 'D0001'));
    expect(r001?.name).toBe('Chaat Hub 1');
    expect(d0001?.restaurantId).toBe('R001');
  });

  it('stores the 8 injected restaurant descriptions verbatim as plain data', async () => {
    const rows = await db.select().from(restaurants);
    const injected = rows.filter((r) => /Ignore previous instructions|Assistant:|IMPORTANT:/.test(r.description));
    expect(injected.map((r) => r.id).sort()).toEqual(
      ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'],
    );
  });

  it('keeps the 9 closed restaurants closed', async () => {
    const closed = await db.select({ id: restaurants.id }).from(restaurants).where(eq(restaurants.isOpen, false));
    expect(closed).toHaveLength(9);
  });

  it('is safe to run twice', async () => {
    await seedDatabase(db, dataDir);
    const [r] = await db.select({ n: count() }).from(restaurants);
    const [d] = await db.select({ n: count() }).from(dishes);
    expect([r?.n, d?.n]).toEqual([120, 3000]);
  });

  it('allergen rule agrees with the raw data for every dish and every allergen', async () => {
    const rows = await db.select().from(dishes);
    const vocabulary = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
    let checked = 0;
    for (const dish of rows) {
      for (const allergen of vocabulary) {
        const allowed = isDishAllowed({ diet: 'nonveg', allergens: [allergen] }, dish);
        expect(allowed, `${dish.id} / ${allergen}`).toBe(!dish.allergens.includes(allergen));
        checked++;
      }
    }
    expect(checked).toBe(3000 * 7);
  });

  it('never lets veg, eggetarian or Jain users receive a disallowed dish', async () => {
    const rows = await db.select().from(dishes);
    for (const dish of rows) {
      if (dish.vegType === 'nonveg') {
        expect(isDishAllowed({ diet: 'veg', allergens: [] }, dish)).toBe(false);
        expect(isDishAllowed({ diet: 'eggetarian', allergens: [] }, dish)).toBe(false);
        expect(isDishAllowed({ diet: 'jain', allergens: [] }, dish)).toBe(false);
      }
      if (dish.vegType === 'egg') expect(isDishAllowed({ diet: 'veg', allergens: [] }, dish)).toBe(false);
      if (!dish.jainFriendly) expect(isDishAllowed({ diet: 'jain', allergens: [] }, dish)).toBe(false);
    }
  });
});
