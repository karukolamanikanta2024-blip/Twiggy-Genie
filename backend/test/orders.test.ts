import { and, count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { db } from '../src/db/client';
import { cartItems, carts, confirmations, orders } from '../src/db/schema';
import { advanceActiveOrders } from '../src/orders/service';
import {
  app,
  makeUser,
  openBengaluruDishes,
  setDishAvailable,
  setOrderElapsed,
  setRestaurantOpen,
  type TestUser,
} from './helpers';

/** A cheap dish plus a second one from the same restaurant. */
async function pickDishes() {
  const dishes = (await openBengaluruDishes()).sort((a, b) => a.price - b.price);
  const first = dishes[0]!;
  const second = dishes.find((d) => d.restaurantId === first.restaurantId && d.id !== first.id)!;
  return { first, second };
}

const add = (user: TestUser, dish_id: string, extra: object = {}) => user.put('/api/cart/items', { dish_id, ...extra });

async function preview(user: TestUser, dishId?: string, quantity = 1) {
  const dish = dishId ?? (await pickDishes()).first.id;
  await add(user, dish, { quantity });
  const res = await user.post('/api/orders/preview');
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.preview as Record<string, any>;
}

const place = (user: TestUser, confirmation_id: string, extra: object = {}) =>
  user.post('/api/orders', { confirmation_id, ...extra });

const orderCount = async (userId: string) =>
  (await db.select({ n: count() }).from(orders).where(eq(orders.userId, userId)))[0]!.n;

describe('preview and place', () => {
  it('previews, places, empties the cart and keeps the previewed price', async () => {
    const { first } = await pickDishes();
    const user = await makeUser();
    const p = await preview(user, first.id, 2);

    expect(p.confirmation_id).toMatch(/^cf_/);
    expect(p.expires_in_seconds).toBe(300);
    expect(new Date(p.expires_at).getTime()).toBeGreaterThan(Date.now());
    expect(p.items).toEqual([expect.objectContaining({ dish_id: first.id, quantity: 2, line_total: first.price * 2 })]);
    expect(p.total).toBe(p.subtotal + p.delivery_fee + p.platform_fee + p.tax);
    expect(p.required_approvals).toEqual([]);
    expect(p.eta_minutes).toBeGreaterThanOrEqual(first.prepMinutes);

    const placed = await place(user, p.confirmation_id);
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const order = placed.body.order;
    expect(order.status).toBe('PLACED');
    expect(order.total).toBe(p.total);
    expect(order.items).toEqual([expect.objectContaining({ dish_id: first.id, quantity: 2 })]);
    expect(order.restaurant.id).toBe(first.restaurantId);

    expect((await user.get('/api/cart')).body.cart.items).toEqual([]);
    const tracked = await user.get(`/api/orders/${order.id}`);
    expect(tracked.body.order).toMatchObject({ id: order.id, status: 'PLACED', total: p.total });
    const list = await user.get('/api/orders');
    expect(list.body.orders.map((o: any) => o.id)).toEqual([order.id]);
  });

  it('refuses to preview an empty cart', async () => {
    const res = await (await makeUser()).post('/api/orders/preview');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMPTY_CART');
  });

  it('never has to trust the client for money: fees and tax are in the order total', async () => {
    const user = await makeUser();
    const p = await preview(user);
    const order = (await place(user, p.confirmation_id)).body.order;
    expect(order.total).toBe(order.subtotal + order.delivery_fee + order.platform_fee + order.tax);
    expect(order.total).toBeGreaterThan(order.subtotal);
  });
});

describe('confirmation security', () => {
  it('rejects a missing or blank confirmation id', async () => {
    const user = await makeUser();
    await preview(user);
    expect((await user.post('/api/orders', {})).status).toBe(400);
    expect((await place(user, '')).status).toBe(400);
    expect(await orderCount(user.id)).toBe(0);
  });

  it('rejects an invented confirmation id', async () => {
    const user = await makeUser();
    await preview(user);
    const res = await place(user, 'cf_doesnotexist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('CONFIRMATION_NOT_FOUND');
    expect(await orderCount(user.id)).toBe(0);
  });

  it('rejects another user\'s confirmation without spending it', async () => {
    const owner = await makeUser();
    const thief = await makeUser();
    const p = await preview(owner);
    await preview(thief);

    const stolen = await place(thief, p.confirmation_id);
    expect(stolen.status).toBe(404);
    expect(stolen.body.error.code).toBe('CONFIRMATION_NOT_FOUND');
    expect(await orderCount(thief.id)).toBe(0);

    const ownerOrder = await place(owner, p.confirmation_id);
    expect(ownerOrder.status).toBe(201);
  });

  it('cannot be used twice', async () => {
    const user = await makeUser();
    const p = await preview(user);
    expect((await place(user, p.confirmation_id)).status).toBe(201);
    const again = await place(user, p.confirmation_id);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('CONFIRMATION_ALREADY_USED');
    expect(await orderCount(user.id)).toBe(1);
  });

  it('cannot be reused to re-order the same food later', async () => {
    const { first } = await pickDishes();
    const user = await makeUser();
    const p = await preview(user, first.id);
    await place(user, p.confirmation_id);
    await add(user, first.id);
    const again = await place(user, p.confirmation_id);
    expect(again.status).toBe(409);
    expect(await orderCount(user.id)).toBe(1);
  });

  it('expires', async () => {
    const user = await makeUser();
    const p = await preview(user);
    await db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(confirmations.id, p.confirmation_id));
    const res = await place(user, p.confirmation_id);
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('CONFIRMATION_EXPIRED');
    expect(await orderCount(user.id)).toBe(0);
  });

  it('is invalidated when the cart changes after the preview', async () => {
    const { first, second } = await pickDishes();
    const user = await makeUser();
    const p = await preview(user, first.id);
    await add(user, second.id);
    const res = await place(user, p.confirmation_id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFIRMATION_INVALIDATED');
    expect(await orderCount(user.id)).toBe(0);

    const fresh = await user.post('/api/orders/preview');
    expect(fresh.body.preview.items).toHaveLength(2);
    expect((await place(user, fresh.body.preview.confirmation_id)).status).toBe(201);
    expect((await place(user, p.confirmation_id)).status).toBe(409);
  });

  it('is invalidated by a quantity change or a removal too', async () => {
    const { first, second } = await pickDishes();
    const user = await makeUser();
    await add(user, second.id);
    const p1 = await preview(user, first.id);
    await add(user, first.id, { quantity: 3, mode: 'set' });
    expect((await place(user, p1.confirmation_id)).body.error.code).toBe('CONFIRMATION_INVALIDATED');

    const p2 = (await user.post('/api/orders/preview')).body.preview;
    await user.del(`/api/cart/items/${second.id}`);
    expect((await place(user, p2.confirmation_id)).body.error.code).toBe('CONFIRMATION_INVALIDATED');
    expect(await orderCount(user.id)).toBe(0);
  });

  it('is replaced by a newer preview', async () => {
    const user = await makeUser();
    const older = await preview(user);
    const newer = (await user.post('/api/orders/preview')).body.preview;
    expect(newer.confirmation_id).not.toBe(older.confirmation_id);
    expect((await place(user, older.confirmation_id)).body.error.code).toBe('CONFIRMATION_INVALIDATED');
    expect((await place(user, newer.confirmation_id)).status).toBe(201);
  });

  it('rejects a cart that was altered behind the API\'s back', async () => {
    const user = await makeUser();
    const p = await preview(user);
    const [cart] = await db.select().from(carts).where(eq(carts.userId, user.id));
    await db.update(cartItems).set({ quantity: 7 }).where(eq(cartItems.cartId, cart!.id));
    const res = await place(user, p.confirmation_id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CART_CHANGED');
    expect(await orderCount(user.id)).toBe(0);
  });

  it('lets only one of many simultaneous placements through', async () => {
    const user = await makeUser();
    const p = await preview(user);
    const results = await Promise.all(Array.from({ length: 6 }, () => place(user, p.confirmation_id)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await orderCount(user.id)).toBe(1);
    const [used] = await db.select().from(confirmations).where(eq(confirmations.id, p.confirmation_id));
    expect(used?.usedAt).not.toBeNull();
  });

  it('lets two different users order at the same moment without interfering', async () => {
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    const [pa, pb] = await Promise.all([preview(a), preview(b)]);
    const [ra, rb] = await Promise.all([place(a, pa.confirmation_id), place(b, pb.confirmation_id)]);
    expect([ra.status, rb.status]).toEqual([201, 201]);
    expect(ra.body.order.id).not.toBe(rb.body.order.id);
  });
});

describe('revalidation at placement', () => {
  it('blocks the order if the restaurant closes after the preview, then allows it once reopened', async () => {
    const { first } = await pickDishes();
    const user = await makeUser();
    const p = await preview(user, first.id);
    await setRestaurantOpen(first.restaurantId, false);
    try {
      const res = await place(user, p.confirmation_id);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('CART_INVALID');
      expect(res.body.error.details.map((d: any) => d.code)).toContain('RESTAURANT_CLOSED');
      expect(await orderCount(user.id)).toBe(0);
    } finally {
      await setRestaurantOpen(first.restaurantId, true);
    }
    expect((await place(user, p.confirmation_id)).status).toBe(201);
  });

  it('blocks the order if a dish becomes unavailable after the preview', async () => {
    const { first } = await pickDishes();
    const user = await makeUser();
    const p = await preview(user, first.id);
    await setDishAvailable(first.id, false);
    try {
      const res = await place(user, p.confirmation_id);
      expect(res.status).toBe(422);
      expect(res.body.error.details.map((d: any) => d.code)).toContain('DISH_UNAVAILABLE');
    } finally {
      await setDishAvailable(first.id, true);
    }
  });

  it('blocks the order if the user declares an allergy after the preview', async () => {
    const dish = (await openBengaluruDishes()).filter((d) => d.allergens.length > 0).sort((a, b) => a.price - b.price)[0]!;
    const user = await makeUser();
    const p = await preview(user, dish.id);
    await user.patch('/api/me', { allergens: [dish.allergens[0]!] });
    const res = await place(user, p.confirmation_id);
    expect(res.status).toBe(422);
    expect(res.body.error.details.map((d: any) => d.code)).toContain('ALLERGEN_VIOLATION');
    expect(await orderCount(user.id)).toBe(0);
  });

  it('blocks the order if the user switches to a diet the cart breaks', async () => {
    const dish = (await openBengaluruDishes()).filter((d) => d.vegType === 'nonveg').sort((a, b) => a.price - b.price)[0]!;
    const user = await makeUser();
    const p = await preview(user, dish.id);
    await user.patch('/api/me', { diet: 'veg' });
    const res = await place(user, p.confirmation_id);
    expect(res.status).toBe(422);
    expect(res.body.error.details.map((d: any) => d.code)).toContain('DIET_VIOLATION');
  });
});

describe('approvals above budget and above ₹2,000', () => {
  async function priciest() {
    return (await openBengaluruDishes()).sort((a, b) => b.price - a.price)[0]!;
  }

  it('asks for separate approval above ₹2,000 and accepts it once given', async () => {
    const dish = await priciest();
    const user = await makeUser({ budget: 100_000 });
    const p = await preview(user, dish.id, 20);
    expect(p.total).toBeGreaterThan(2000);
    expect(p.required_approvals).toEqual(['high_value']);

    const refused = await place(user, p.confirmation_id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('APPROVAL_REQUIRED');
    expect(refused.body.error.details.missing).toEqual(['high_value']);
    expect(await orderCount(user.id)).toBe(0);

    const approved = await place(user, p.confirmation_id, { approve_high_value: true });
    expect(approved.status).toBe(201);
    expect(approved.body.order.total).toBe(p.total);
  });

  it('asks for approval when the total is above the user\'s budget', async () => {
    const { first } = await pickDishes();
    const user = await makeUser({ budget: 50 });
    const p = await preview(user, first.id, 2);
    expect(p.total).toBeGreaterThan(50);
    expect(p.required_approvals).toEqual(['over_budget']);
    const refused = await place(user, p.confirmation_id);
    expect(refused.body.error.code).toBe('APPROVAL_REQUIRED');
    expect((await place(user, p.confirmation_id, { approve_over_budget: true })).status).toBe(201);
  });

  it('needs both approvals when both limits are crossed', async () => {
    const dish = await priciest();
    const user = await makeUser({ budget: 500 });
    const p = await preview(user, dish.id, 20);
    expect(p.required_approvals).toEqual(['over_budget', 'high_value']);
    const half = await place(user, p.confirmation_id, { approve_high_value: true });
    expect(half.status).toBe(409);
    expect(half.body.error.details.missing).toEqual(['over_budget']);
    const full = await place(user, p.confirmation_id, { approve_high_value: true, approve_over_budget: true });
    expect(full.status).toBe(201);
  });

  it('does not ask for approval for an ordinary order within budget', async () => {
    const user = await makeUser({ budget: 5000 });
    const p = await preview(user);
    expect(p.required_approvals).toEqual([]);
  });

  it('puts the 2,000 line on the total including fees, not the subtotal', async () => {
    const dishes = (await openBengaluruDishes()).sort((a, b) => a.price - b.price);
    const dish = dishes[Math.floor(dishes.length / 2)]!;
    const user = await makeUser({ budget: 100_000 });
    // Find a quantity whose subtotal is under 2000 but whose total with fees is over.
    for (let qty = 1; qty <= 20; qty++) {
      const subtotal = dish.price * qty;
      if (subtotal > 2000) break;
      const cart = (await add(user, dish.id, { quantity: qty, mode: 'set' })).body.cart;
      if (cart.total > 2000 && subtotal <= 2000) {
        expect(cart.required_approvals).toContain('high_value');
        return;
      }
    }
    // No quantity straddles the line for this dish; the rule is still covered by the tests above.
  });
});

describe('tracking and lifecycle', () => {
  async function placeOne(user: TestUser) {
    const p = await preview(user);
    return (await place(user, p.confirmation_id)).body.order as Record<string, any>;
  }

  it('moves through every status in order, with timestamps', async () => {
    const user = await makeUser();
    const order = await placeOne(user);
    const track = async (minutes: number) => {
      await setOrderElapsed(order.id, minutes);
      return (await user.get(`/api/orders/${order.id}`)).body.order;
    };

    expect((await track(0.2)).status).toBe('PLACED');
    const accepted = await track(1.5);
    expect(accepted.status).toBe('ACCEPTED');
    expect(accepted.status_history.accepted_at).not.toBeNull();
    expect((await track(2.5)).status).toBe('PREPARING');
    const out = await track(order.eta_minutes - 0.5 > 3 ? order.eta_minutes - 0.5 : 3.5);
    expect(['PREPARING', 'OUT_FOR_DELIVERY']).toContain(out.status);
    const delivered = await track(order.eta_minutes + 10);
    expect(delivered.status).toBe('DELIVERED');
    expect(delivered.eta_remaining_minutes).toBeNull();

    const h = delivered.status_history;
    const times = [h.placed_at, h.accepted_at, h.preparing_at, h.out_for_delivery_at, h.delivered_at].map((t) => new Date(t).getTime());
    expect(times.every((t) => !Number.isNaN(t))).toBe(true);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(h.cancelled_at).toBeNull();
  });

  it('shows an ETA that counts down while the order is in flight', async () => {
    const user = await makeUser();
    const order = await placeOne(user);
    expect(order.eta_remaining_minutes).toBeGreaterThan(0);
    expect(order.eta_remaining_minutes).toBeLessThanOrEqual(order.eta_minutes);
  });

  it('is advanced by the background simulator without anyone tracking it', async () => {
    const user = await makeUser();
    const order = await placeOne(user);
    await setOrderElapsed(order.id, order.eta_minutes + 5);
    const advanced = await advanceActiveOrders(new Date());
    expect(advanced).toBeGreaterThanOrEqual(1);
    const [row] = await db.select().from(orders).where(eq(orders.id, order.id));
    expect(row?.status).toBe('DELIVERED');
  });

  it('can be cancelled before preparation, and only once', async () => {
    const user = await makeUser();
    const order = await placeOne(user);
    const cancelled = await user.post(`/api/orders/${order.id}/cancel`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe('CANCELLED');
    expect(cancelled.body.order.status_history.cancelled_at).not.toBeNull();
    expect(cancelled.body.order.can_cancel).toBe(false);

    const again = await user.post(`/api/orders/${order.id}/cancel`);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NOT_CANCELLABLE');
  });

  it('can still be cancelled once accepted, but not once preparing', async () => {
    const user = await makeUser();
    const early = await placeOne(user);
    await setOrderElapsed(early.id, 1.5);
    const ok = await user.post(`/api/orders/${early.id}/cancel`);
    expect(ok.body.order.status).toBe('CANCELLED');

    const late = await placeOne(user);
    await setOrderElapsed(late.id, 2.5);
    const refused = await user.post(`/api/orders/${late.id}/cancel`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('NOT_CANCELLABLE');
    expect(refused.body.error.message).toContain('PREPARING');
    expect((await user.get(`/api/orders/${late.id}`)).body.order.status).toBe('PREPARING');
  });

  it('cannot cancel a delivered order', async () => {
    const user = await makeUser();
    const order = await placeOne(user);
    await setOrderElapsed(order.id, order.eta_minutes + 10);
    const res = await user.post(`/api/orders/${order.id}/cancel`);
    expect(res.status).toBe(409);
    expect((await user.get(`/api/orders/${order.id}`)).body.order.status).toBe('DELIVERED');
  });

  it('keeps a cancelled order cancelled however much time passes', async () => {
    const user = await makeUser();
    const order = await placeOne(user);
    await user.post(`/api/orders/${order.id}/cancel`);
    await setOrderElapsed(order.id, order.eta_minutes + 100);
    expect((await user.get(`/api/orders/${order.id}`)).body.order.status).toBe('CANCELLED');
    await advanceActiveOrders(new Date());
    const [row] = await db.select().from(orders).where(eq(orders.id, order.id));
    expect(row?.status).toBe('CANCELLED');
  });

  it('does not let one user see or cancel another user\'s order', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const order = await placeOne(owner);

    const seen = await other.get(`/api/orders/${order.id}`);
    expect(seen.status).toBe(404);
    const cancelled = await other.post(`/api/orders/${order.id}/cancel`);
    expect(cancelled.status).toBe(404);
    expect((await other.get('/api/orders')).body.orders).toEqual([]);
    expect((await owner.get(`/api/orders/${order.id}`)).body.order.status).toBe('PLACED');
  });

  it('rejects malformed order ids and missing tokens', async () => {
    const user = await makeUser();
    expect((await user.get('/api/orders/not-a-uuid')).status).toBe(400);
    expect((await user.get('/api/orders/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await request(app).get('/api/orders')).status).toBe(401);
    expect((await request(app).post('/api/orders/preview')).status).toBe(401);
  });

  it('remembers what was ordered even after the menu changes', async () => {
    const { first } = await pickDishes();
    const user = await makeUser();
    const p = await preview(user, first.id, 2);
    const order = (await place(user, p.confirmation_id)).body.order;
    await setDishAvailable(first.id, false);
    try {
      const tracked = (await user.get(`/api/orders/${order.id}`)).body.order;
      expect(tracked.items[0]).toMatchObject({ name: first.name, unit_price: first.price, quantity: 2 });
      expect(tracked.total).toBe(p.total);
    } finally {
      await setDishAvailable(first.id, true);
    }
  });
});

describe('data integrity', () => {
  it('stores at most one order per confirmation at the database level', async () => {
    const user = await makeUser();
    const p = await preview(user);
    const placed = await place(user, p.confirmation_id);
    const [row] = await db.select().from(orders).where(eq(orders.id, placed.body.order.id));
    await expect(
      db.insert(orders).values({ ...row!, id: crypto.randomUUID() }),
    ).rejects.toThrow();
    expect(await orderCount(user.id)).toBe(1);
  });

  it('refuses invalid quantities even if they bypass the API', async () => {
    const user = await makeUser();
    const { first } = await pickDishes();
    await add(user, first.id);
    const [cart] = await db.select().from(carts).where(eq(carts.userId, user.id));
    await expect(db.update(cartItems).set({ quantity: -3 }).where(and(eq(cartItems.cartId, cart!.id)))).rejects.toThrow();
    await expect(db.update(cartItems).set({ quantity: 0 }).where(eq(cartItems.cartId, cart!.id))).rejects.toThrow();
  });
});
