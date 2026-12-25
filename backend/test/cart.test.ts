import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { catalog, makeUser, openBengaluruDishes, setDishAvailable, app } from './helpers';

const add = (user: Awaited<ReturnType<typeof makeUser>>, dish_id: string, extra: object = {}) =>
  user.put('/api/cart/items', { dish_id, ...extra });

describe('cart', () => {
  it('requires authentication', async () => {
    expect((await request(app).get('/api/cart')).status).toBe(401);
    expect((await request(app).put('/api/cart/items').send({ dish_id: 'D0001' })).status).toBe(401);
  });

  it('starts empty', async () => {
    const user = await makeUser();
    const res = await user.get('/api/cart');
    expect(res.body.cart).toMatchObject({ items: [], total: 0, restaurant: null, problems: [] });
  });

  it('adds a dish and prices it on the server with every fee', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    const res = await add(user, dish.id, { quantity: 2 });
    expect(res.status).toBe(200);
    const cart = res.body.cart;
    expect(cart.restaurant.id).toBe(dish.restaurantId);
    expect(cart.items).toEqual([expect.objectContaining({ dish_id: dish.id, quantity: 2, unit_price: dish.price, line_total: dish.price * 2 })]);
    expect(cart.subtotal).toBe(dish.price * 2);
    expect(cart.delivery_fee).toBeGreaterThan(25);
    expect(cart.platform_fee).toBe(5);
    expect(cart.tax).toBe(Math.round(cart.subtotal * 0.05));
    expect(cart.total).toBe(cart.subtotal + cart.delivery_fee + cart.platform_fee + cart.tax);
    expect(cart.eta_minutes).toBeGreaterThanOrEqual(dish.prepMinutes);
  });

  it('ignores any price the client sends', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    const res = await add(user, dish.id, { quantity: 1, price: 1, unit_price: 1, total: 1 });
    expect(res.body.cart.items[0].unit_price).toBe(dish.price);
  });

  it('accepts lower-case ids and adds to existing quantity', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    await add(user, dish.id.toLowerCase(), { quantity: 1 });
    const res = await add(user, dish.id, { quantity: 2 });
    expect(res.body.cart.items[0].quantity).toBe(3);
  });

  it('can set an exact quantity and remove with zero', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    await add(user, dish.id, { quantity: 4 });
    const set = await add(user, dish.id, { quantity: 2, mode: 'set' });
    expect(set.body.cart.items[0].quantity).toBe(2);
    const removed = await add(user, dish.id, { quantity: 0, mode: 'set' });
    expect(removed.body.cart).toMatchObject({ items: [], restaurant: null, total: 0 });
  });

  it('removes with DELETE and clears the cart', async () => {
    const dishes = await openBengaluruDishes();
    const a = dishes[0]!;
    const b = dishes.find((d) => d.restaurantId === a.restaurantId && d.id !== a.id)!;
    const user = await makeUser();
    await add(user, a.id);
    await add(user, b.id);
    const one = await user.del(`/api/cart/items/${a.id}`);
    expect(one.body.cart.items.map((i: any) => i.dish_id)).toEqual([b.id]);
    const none = await user.del('/api/cart');
    expect(none.body.cart.items).toEqual([]);
  });

  it('lists items in the order they were added', async () => {
    const dishes = await openBengaluruDishes();
    const a = dishes[0]!;
    const same = dishes.filter((d) => d.restaurantId === a.restaurantId && d.id !== a.id);
    const user = await makeUser();
    await add(user, same[1]!.id);
    await add(user, a.id);
    await add(user, same[0]!.id);
    const res = await user.get('/api/cart');
    expect(res.body.cart.items.map((i: any) => i.dish_id)).toEqual([same[1]!.id, a.id, same[0]!.id]);
  });

  it('keeps carts private to each user', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const a = await makeUser();
    const b = await makeUser();
    await add(a, dish.id, { quantity: 3 });
    expect((await b.get('/api/cart')).body.cart.items).toEqual([]);
    expect((await a.get('/api/cart')).body.cart.items).toHaveLength(1);
  });

  it('allows one restaurant per cart unless the user starts a new one', async () => {
    const dishes = await openBengaluruDishes();
    const first = dishes[0]!;
    const other = dishes.find((d) => d.restaurantId !== first.restaurantId)!;
    const user = await makeUser();
    await add(user, first.id);
    const clash = await add(user, other.id);
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('DIFFERENT_RESTAURANT');
    expect((await user.get('/api/cart')).body.cart.restaurant.id).toBe(first.restaurantId);

    const replaced = await add(user, other.id, { replace_cart: true });
    expect(replaced.status).toBe(200);
    expect(replaced.body.cart.restaurant.id).toBe(other.restaurantId);
    expect(replaced.body.cart.items).toHaveLength(1);
  });

  it.each([
    ['zero when adding', { quantity: 0 }],
    ['negative quantity', { quantity: -1 }],
    ['quantity above the limit', { quantity: 21 }],
    ['fractional quantity', { quantity: 1.5 }],
    ['text quantity', { quantity: '2' }],
    ['unknown mode', { quantity: 1, mode: 'multiply' }],
  ])('rejects %s with 400', async (_label, extra) => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    const res = await add(user, dish.id, extra);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect((await user.get('/api/cart')).body.cart.items).toEqual([]);
  });

  it('caps the accumulated quantity of one dish', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    await add(user, dish.id, { quantity: 15 });
    const res = await add(user, dish.id, { quantity: 10 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('QUANTITY_LIMIT');
    expect((await user.get('/api/cart')).body.cart.items[0].quantity).toBe(15);
  });

  it('validates dish ids', async () => {
    const user = await makeUser();
    expect((await add(user, 'D12')).status).toBe(400);
    expect((await user.put('/api/cart/items', { quantity: 1 })).status).toBe(400);
    const missing = await add(user, 'D9999');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('DISH_NOT_FOUND');
  });

  it('does not lose updates when the same dish is added concurrently', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser();
    const results = await Promise.all(Array.from({ length: 10 }, () => add(user, dish.id, { quantity: 1 })));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await user.get('/api/cart')).body.cart.items[0].quantity).toBe(10);
  });
});

describe('cart guardrails', () => {
  it('refuses a meat dish for a vegetarian', async () => {
    const dish = (await openBengaluruDishes()).find((d) => d.vegType === 'nonveg')!;
    const user = await makeUser({ diet: 'veg' });
    const res = await add(user, dish.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DIET_VIOLATION');
    expect((await user.get('/api/cart')).body.cart.items).toEqual([]);
  });

  it('refuses an egg dish for a vegetarian but accepts it for an eggetarian', async () => {
    const dish = (await openBengaluruDishes()).find((d) => d.vegType === 'egg')!;
    expect((await add(await makeUser({ diet: 'veg' }), dish.id)).status).toBe(422);
    expect((await add(await makeUser({ diet: 'eggetarian' }), dish.id)).status).toBe(200);
  });

  it('refuses a dish containing the user\'s allergen', async () => {
    const dish = (await openBengaluruDishes()).find((d) => d.allergens.includes('peanut'))!;
    const user = await makeUser({ diet: 'nonveg', allergens: ['peanuts'] });
    const res = await add(user, dish.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALLERGEN_VIOLATION');
    expect((await user.get('/api/cart')).body.cart.items).toEqual([]);
  });

  it('refuses a vegetarian dish that is not Jain-friendly for a Jain user', async () => {
    const dish = (await openBengaluruDishes()).find((d) => d.vegType === 'veg' && !d.jainFriendly)!;
    const res = await add(await makeUser({ diet: 'jain' }), dish.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DIET_VIOLATION');
  });

  it('refuses a dish that is not available', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    await setDishAvailable(dish.id, false);
    try {
      const res = await add(await makeUser(), dish.id);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('DISH_UNAVAILABLE');
    } finally {
      await setDishAvailable(dish.id, true);
    }
  });

  it('refuses a dish from a closed restaurant', async () => {
    const data = await catalog();
    const dish = data.dishes.find((d) => !d.restaurant.isOpen)!;
    const user = await makeUser({ city: dish.restaurant.city });
    const res = await add(user, dish.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RESTAURANT_CLOSED');
  });

  it('refuses a restaurant outside the delivery range', async () => {
    const dish = (await openBengaluruDishes())[0]!;
    const user = await makeUser({ city: 'Bengaluru' });
    await user.patch('/api/me', { lat: 28.6139, lng: 77.209, address: 'Connaught Place' });
    const res = await add(user, dish.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('OUT_OF_DELIVERY_RANGE');
  });

  it('flags a cart that stops being allowed after the profile changes, and blocks the preview', async () => {
    const dish = (await openBengaluruDishes()).find((d) => d.vegType === 'nonveg')!;
    const user = await makeUser({ diet: 'nonveg' });
    await add(user, dish.id);
    await user.patch('/api/me', { diet: 'veg' });
    const cart = (await user.get('/api/cart')).body.cart;
    expect(cart.problems.map((p: any) => p.code)).toContain('DIET_VIOLATION');
    const preview = await user.post('/api/orders/preview');
    expect(preview.status).toBe(422);
    expect(preview.body.error.code).toBe('CART_INVALID');
  });

  it('flags a cart when an allergy is added after the dish', async () => {
    const dish = (await openBengaluruDishes()).find((d) => d.allergens.includes('dairy'))!;
    const user = await makeUser();
    await add(user, dish.id);
    await user.patch('/api/me', { allergens: ['milk'] });
    const cart = (await user.get('/api/cart')).body.cart;
    expect(cart.problems).toEqual([expect.objectContaining({ code: 'ALLERGEN_VIOLATION', allergen: 'dairy', dish_id: dish.id })]);
  });
});
