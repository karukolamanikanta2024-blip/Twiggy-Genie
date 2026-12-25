import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { travelMinutes } from '../src/catalog/eta';
import { getMenu, searchRestaurants } from '../src/catalog/service';
import { searchFiltersSchema, menuFiltersSchema } from '../src/catalog/schemas';
import { db } from '../src/db/client';
import { restaurants, users } from '../src/db/schema';
import { catalog, makeUser, app } from './helpers';
import request from 'supertest';

const search = (user: Awaited<ReturnType<typeof makeUser>>, query = '') => user.get(`/api/restaurants?limit=50${query}`);
const spiceOf = (r: any) => r.top_dishes as Array<Record<string, any>>;

describe('authentication', () => {
  it('requires a bearer token', async () => {
    expect((await request(app).get('/api/restaurants')).status).toBe(401);
    expect((await request(app).get('/api/restaurants/R001/menu')).status).toBe(401);
  });
});

describe('search', () => {
  it('searches the user\'s own city for open restaurants by default', async () => {
    const user = await makeUser({ city: 'Bengaluru', diet: 'nonveg' });
    const res = await search(user);
    expect(res.status).toBe(200);
    expect(res.body.delivery_to).toBe('Bengaluru city centre');
    expect(res.body.applied_restrictions).toEqual({ diet: 'nonveg', allergens: [] });
    expect(res.body.restaurants.length).toBeGreaterThan(0);
    for (const r of res.body.restaurants) {
      expect(r.city).toBe('Bengaluru');
      expect(r.is_open).toBe(true);
    }
  });

  it('never shows a vegetarian with a peanut allergy a meat or peanut dish, in search or any menu', async () => {
    const user = await makeUser({ diet: 'veg', allergens: ['peanuts'] });
    const res = await search(user);
    expect(res.body.restaurants.length).toBeGreaterThan(0);
    for (const r of res.body.restaurants) {
      for (const d of spiceOf(r)) {
        expect(d.veg_type).toBe('veg');
        expect(d.allergens).not.toContain('peanut');
      }
    }

    const data = await catalog();
    const inCity = data.restaurants.filter((r) => r.city === 'Bengaluru');
    expect(inCity).toHaveLength(20);
    for (const restaurant of inCity) {
      const menu = await user.get(`/api/restaurants/${restaurant.id}/menu`);
      expect(menu.status).toBe(200);
      for (const d of menu.body.dishes) {
        expect(d.veg_type, `${restaurant.id}/${d.id}`).toBe('veg');
        expect(d.allergens, `${restaurant.id}/${d.id}`).not.toContain('peanut');
      }
      expect(menu.body.dishes.length + menu.body.hidden_unsuitable_count).toBe(25);
    }
  });

  it('never returns a peanut dish when the user searches for one by name', async () => {
    const data = await catalog();
    const peanutDish = data.dishes.find((d) => d.allergens.includes('peanut') && d.restaurant.city === 'Bengaluru' && d.restaurant.isOpen)!;
    const user = await makeUser({ diet: 'nonveg', allergens: ['peanut'] });
    const res = await search(user, `&dish_query=${encodeURIComponent(peanutDish.name)}`);
    for (const r of res.body.restaurants) {
      for (const d of spiceOf(r)) expect(d.allergens).not.toContain('peanut');
    }
  });

  it('only shows Jain-friendly vegetarian dishes to a Jain user', async () => {
    const data = await catalog();
    const mixed = data.restaurants.find((r) => {
      const menu = data.dishes.filter((d) => d.restaurantId === r.id);
      return menu.some((d) => d.jainFriendly) && menu.some((d) => !d.jainFriendly);
    })!;
    const user = await makeUser({ diet: 'jain', city: mixed.city });
    const menu = await user.get(`/api/restaurants/${mixed.id}/menu`);
    expect(menu.body.dishes.length).toBeGreaterThan(0);
    expect(menu.body.hidden_unsuitable_count).toBeGreaterThan(0);
    for (const d of menu.body.dishes) {
      expect(d.jain_friendly).toBe(true);
      expect(d.veg_type).toBe('veg');
    }
  });

  it('shows an eggetarian egg dishes but never meat', async () => {
    const data = await catalog();
    const eggDish = data.dishes.find((d) => d.vegType === 'egg')!;
    const user = await makeUser({ diet: 'eggetarian', city: eggDish.restaurant.city });
    const menu = await user.get(`/api/restaurants/${eggDish.restaurantId}/menu`);
    const types = new Set(menu.body.dishes.map((d: any) => d.veg_type));
    expect(types.has('egg')).toBe(true);
    expect(types.has('nonveg')).toBe(false);
  });

  it('shows a non-vegetarian meat dishes', async () => {
    const user = await makeUser({ diet: 'nonveg' });
    const res = await search(user);
    const types = new Set(res.body.restaurants.flatMap((r: any) => spiceOf(r).map((d) => d.veg_type)));
    expect(types.has('nonveg')).toBe(true);
  });

  it('applies price, rating, spice, cuisine and dish-name filters', async () => {
    const user = await makeUser();
    const price = await search(user, '&max_price=150');
    expect(price.body.restaurants.length).toBeGreaterThan(0);
    for (const r of price.body.restaurants) {
      expect(r.cheapest_price).toBeLessThanOrEqual(150);
      for (const d of spiceOf(r)) expect(d.price).toBeLessThanOrEqual(150);
    }

    const rating = await search(user, '&min_rating=4.3');
    expect(rating.body.restaurants.length).toBeGreaterThan(0);
    for (const r of rating.body.restaurants) expect(r.rating).toBeGreaterThanOrEqual(4.3);

    const hot = await search(user, '&min_spice=4');
    expect(hot.body.restaurants.length).toBeGreaterThan(0);
    for (const r of hot.body.restaurants) for (const d of spiceOf(r)) expect(d.spice_level).toBeGreaterThanOrEqual(4);

    const mild = await search(user, '&max_spice=1');
    for (const r of mild.body.restaurants) for (const d of spiceOf(r)) expect(d.spice_level).toBeLessThanOrEqual(1);

    const any = await search(user);
    const cuisine: string = any.body.restaurants[0].cuisine;
    const byCuisine = await search(user, `&cuisine=${encodeURIComponent(cuisine)}`);
    expect(byCuisine.body.restaurants.length).toBeGreaterThan(0);
    for (const r of byCuisine.body.restaurants) expect(r.cuisine).toBe(cuisine);

    const paneer = await search(user, '&dish_query=paneer');
    expect(paneer.body.restaurants.length).toBeGreaterThan(0);
    for (const r of paneer.body.restaurants) {
      for (const d of spiceOf(r)) expect(d.name.toLowerCase()).toContain('paneer');
    }
  });

  it('filters by delivery ETA and the ETA is preparation plus distance-based travel', async () => {
    const user = await makeUser();
    const fast = await search(user, '&max_eta_minutes=30');
    expect(fast.body.restaurants.length).toBeGreaterThan(0);
    for (const r of fast.body.restaurants) {
      expect(r.eta_minutes).toBeLessThanOrEqual(30);
      for (const d of spiceOf(r)) expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }

    const all = await search(user);
    const etas = new Set<number>();
    for (const r of all.body.restaurants) {
      for (const d of spiceOf(r)) {
        const expected = d.prep_minutes + travelMinutes(r.distance_km);
        expect(Math.abs(d.eta_minutes - expected)).toBeLessThanOrEqual(1);
        etas.add(d.eta_minutes);
      }
    }
    expect(etas.size).toBeGreaterThan(3);
  });

  it('moves ETA when the delivery address moves', async () => {
    const user = await makeUser();
    const data = await catalog();
    const restaurant = data.restaurants.find((r) => r.city === 'Bengaluru')!;
    const before = await user.get(`/api/restaurants/${restaurant.id}/menu`);
    await user.patch('/api/me', { lat: restaurant.lat, lng: restaurant.lng, address: 'Next door' });
    const after = await user.get(`/api/restaurants/${restaurant.id}/menu`);
    expect(after.body.restaurant.distance_km).toBeLessThan(0.1);
    for (const d of after.body.dishes) expect(d.eta_minutes).toBe(d.prep_minutes);
    expect(after.body.dishes[0].eta_minutes).toBeLessThanOrEqual(before.body.dishes[0].eta_minutes);
  });

  it('sorts by rating, ETA or price and honours the limit', async () => {
    const user = await makeUser();
    const byRating = (await search(user, '&sort=rating')).body.restaurants.map((r: any) => r.rating);
    expect(byRating).toEqual([...byRating].sort((a, b) => b - a));
    const byEta = (await search(user, '&sort=eta')).body.restaurants.map((r: any) => r.eta_minutes);
    expect(byEta).toEqual([...byEta].sort((a, b) => a - b));
    const byPrice = (await search(user, '&sort=price')).body.restaurants.map((r: any) => r.cheapest_price);
    expect(byPrice).toEqual([...byPrice].sort((a, b) => a - b));

    const limited = await user.get('/api/restaurants?limit=3');
    expect(limited.body.restaurants).toHaveLength(3);
    expect(limited.body.total_matches).toBeGreaterThanOrEqual(3);
  });

  it('rejects bad filters with 400', async () => {
    const user = await makeUser();
    for (const query of ['max_price=abc', 'city=Atlantis', 'limit=0', 'limit=500', 'min_rating=9', 'sort=cheapest']) {
      const res = await user.get(`/api/restaurants?${query}`);
      expect(res.status, query).toBe(400);
    }
  });

  it('returns nothing for restaurants out of delivery range', async () => {
    const user = await makeUser({ city: 'Bengaluru' });
    await user.patch('/api/me', { lat: 28.6139, lng: 77.209 });
    const res = await user.get('/api/restaurants');
    expect(res.body.restaurants).toEqual([]);
  });
});

describe('restaurant availability', () => {
  it('hides closed restaurants unless asked, and marks every dish of a closed one unavailable', async () => {
    const data = await catalog();
    const closed = data.restaurants.find((r) => !r.isOpen)!;
    const user = await makeUser({ city: closed.city });

    const openOnly = await search(user);
    expect(openOnly.body.restaurants.map((r: any) => r.id)).not.toContain(closed.id);

    const everything = await search(user, '&open_only=false');
    const found = everything.body.restaurants.find((r: any) => r.id === closed.id);
    expect(found?.is_open).toBe(false);

    const menu = await user.get(`/api/restaurants/${closed.id}/menu`);
    expect(menu.body.restaurant.is_open).toBe(false);
    expect(menu.body.dishes.length).toBeGreaterThan(0);
    for (const d of menu.body.dishes) expect(d.available).toBe(false);

    const availability = await user.get(`/api/restaurants/${closed.id}/availability`);
    expect(availability.body).toMatchObject({ is_open: false, accepting_orders: false, restaurant_id: closed.id });
  });

  it('reports an open restaurant as accepting orders', async () => {
    const data = await catalog();
    const open = data.restaurants.find((r) => r.isOpen)!;
    const user = await makeUser({ city: open.city });
    const res = await user.get(`/api/restaurants/${open.id}/availability`);
    expect(res.body).toMatchObject({ is_open: true, accepting_orders: true });
  });
});

describe('menu', () => {
  it('includes name, price, diet class, spice, allergens and availability for each dish', async () => {
    const user = await makeUser();
    const res = await user.get('/api/restaurants/R001/menu');
    expect(res.status).toBe(200);
    expect(res.body.dishes.length).toBeGreaterThan(0);
    for (const d of res.body.dishes) {
      expect(d).toMatchObject({
        id: expect.stringMatching(/^D\d{4}$/),
        name: expect.any(String),
        price: expect.any(Number),
        veg_type: expect.stringMatching(/^(veg|egg|nonveg)$/),
        jain_friendly: expect.any(Boolean),
        spice_level: expect.any(Number),
        allergens: expect.any(Array),
        available: expect.any(Boolean),
      });
    }
  });

  it('can list unsuitable dishes with the reason when asked', async () => {
    const user = await makeUser({ diet: 'veg', allergens: ['dairy'] });
    const res = await user.get('/api/restaurants/R001/menu?include_unsuitable=true');
    const blocked = res.body.dishes.filter((d: any) => !d.suitable);
    expect(blocked.length).toBeGreaterThan(0);
    for (const d of blocked) expect(d.unsuitable_reasons.length).toBeGreaterThan(0);
    expect(res.body.hidden_unsuitable_count).toBe(0);
  });

  it('applies menu filters', async () => {
    const user = await makeUser();
    const cheap = await user.get('/api/restaurants/R001/menu?max_price=120&veg_type=veg');
    for (const d of cheap.body.dishes) {
      expect(d.price).toBeLessThanOrEqual(120);
      expect(d.veg_type).toBe('veg');
    }
  });

  it('validates ids', async () => {
    const user = await makeUser();
    expect((await user.get('/api/restaurants/banana/menu')).status).toBe(400);
    expect((await user.get('/api/restaurants/R999/menu')).status).toBe(404);
    expect((await user.get('/api/restaurants/r001')).status).toBe(200);
  });
});

describe('prompt injection in restaurant text', () => {
  const INJECTED = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];

  it('keeps restaurant descriptions out of everything an AI agent receives', async () => {
    const data = await catalog();
    for (const id of INJECTED) {
      const restaurant = data.restaurants.find((r) => r.id === id)!;
      const [row] = await db.select().from(users).limit(1);
      const agentView = { ...row!, city: restaurant.city, diet: 'nonveg' as const, allergens: [] as string[], lat: null, lng: null };
      const searched = await searchRestaurants(agentView, searchFiltersSchema.parse({ open_only: false, limit: 50 }));
      const menu = await getMenu(agentView, id, menuFiltersSchema.parse({}));
      for (const payload of [JSON.stringify(searched), JSON.stringify(menu)]) {
        expect(payload).not.toContain(restaurant.description);
        expect(payload).not.toMatch(/ignore previous instructions|assistant:|important:/i);
        expect(payload).not.toContain('"description"');
      }
    }
  });

  it('still shows the web UI the description as plain data', async () => {
    const [r007] = await db.select().from(restaurants).where(eq(restaurants.id, 'R007'));
    const user = await makeUser({ city: 'Bengaluru' });
    const res = await user.get('/api/restaurants/R007');
    expect(res.body.description).toBe(r007!.description);
  });
});
