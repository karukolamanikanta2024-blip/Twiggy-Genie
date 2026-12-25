import { and, eq, isNull } from 'drizzle-orm';
import { findRestaurant } from '../catalog/service';
import { deliveryPointFor } from '../catalog/geo';
import { haversineKm } from '../catalog/eta';
import { config } from '../config';
import { db } from '../db/client';
import type { Executor } from '../db/executor';
import { cartItems, carts, confirmations, dishes } from '../db/schema';
import { checkDish } from '../guardrails/dishRules';
import { AppError } from '../http/errors';
import { evaluateCart, type CartUser, type CartView } from './evaluate';
import { MAX_QUANTITY_PER_ITEM, type SetItemInput } from './schemas';

type CartRow = typeof carts.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Gets (or creates) the user's cart and locks it, so concurrent edits and orders queue up. */
export async function lockCart(tx: Tx, userId: string): Promise<CartRow> {
  await tx.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for('update');
  if (!cart) throw new Error('Cart row missing after insert');
  return cart;
}

/** Any edit to the cart makes every unused preview for it worthless. */
export async function invalidateConfirmations(executor: Executor, cartId: string, now: Date): Promise<void> {
  await executor
    .update(confirmations)
    .set({ invalidatedAt: now })
    .where(and(eq(confirmations.cartId, cartId), isNull(confirmations.usedAt), isNull(confirmations.invalidatedAt)));
}

export async function touchCart(executor: Executor, cart: CartRow, restaurantId: string | null, now: Date) {
  await executor
    .update(carts)
    .set({ restaurantId, version: cart.version + 1, updatedAt: now })
    .where(eq(carts.id, cart.id));
  await invalidateConfirmations(executor, cart.id, now);
}

export async function getCartView(user: CartUser): Promise<CartView> {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, user.id));
  if (!cart) {
    const point = await deliveryPointFor(db, user);
    return {
      restaurant: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      platform_fee: 0,
      tax: 0,
      total: 0,
      eta_minutes: null,
      delivery_to: point.label,
      budget: user.budget,
      required_approvals: [],
      problems: [],
    };
  }
  return (await evaluateCart(db, user, cart.id)).view;
}

export async function setCartItem(user: CartUser, input: SetItemInput, now = new Date()): Promise<CartView> {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, user.id);

    const [dish] = await tx.select().from(dishes).where(eq(dishes.id, input.dish_id));
    if (!dish) throw new AppError(404, 'DISH_NOT_FOUND', `No dish with id ${input.dish_id}`);

    const [existing] = await tx
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
    const quantity = input.mode === 'add' ? (existing?.quantity ?? 0) + input.quantity : input.quantity;

    if (quantity === 0) {
      if (existing) await tx.delete(cartItems).where(eq(cartItems.id, existing.id));
      const remaining = await tx.select({ id: cartItems.id }).from(cartItems).where(eq(cartItems.cartId, cart.id));
      await touchCart(tx, cart, remaining.length > 0 ? cart.restaurantId : null, now);
      return (await evaluateCart(tx, user, cart.id)).view;
    }

    if (quantity > MAX_QUANTITY_PER_ITEM) {
      throw new AppError(400, 'QUANTITY_LIMIT', `At most ${MAX_QUANTITY_PER_ITEM} of one dish per order`);
    }
    await assertOrderable(tx, user, dish);

    const current = await tx.select({ id: cartItems.id }).from(cartItems).where(eq(cartItems.cartId, cart.id));
    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId && current.length > 0) {
      if (!input.replace_cart) {
        const other = await findRestaurant(cart.restaurantId, tx);
        throw new AppError(
          409,
          'DIFFERENT_RESTAURANT',
          `Your cart already has food from ${other.name}. A cart holds one restaurant; ask to start a new cart to switch.`,
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    }

    await tx
      .insert(cartItems)
      .values({ cartId: cart.id, dishId: dish.id, quantity })
      .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { quantity } });
    await touchCart(tx, cart, dish.restaurantId, now);
    return (await evaluateCart(tx, user, cart.id)).view;
  });
}

export async function clearCart(user: CartUser, now = new Date()): Promise<CartView> {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, user.id);
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart, null, now);
    return (await evaluateCart(tx, user, cart.id)).view;
  });
}

/** Everything that must be true before a dish may enter the cart. */
async function assertOrderable(tx: Tx, user: CartUser, dish: typeof dishes.$inferSelect): Promise<void> {
  const restaurant = await findRestaurant(dish.restaurantId, tx);
  if (!restaurant.isOpen) {
    throw new AppError(409, 'RESTAURANT_CLOSED', `${restaurant.name} is closed and cannot take orders`);
  }
  if (!dish.isAvailable) {
    throw new AppError(409, 'DISH_UNAVAILABLE', `${dish.name} is not available right now`);
  }
  const point = await deliveryPointFor(tx, user);
  const distance = haversineKm(point, restaurant);
  if (distance > config.maxDeliveryKm) {
    throw new AppError(
      409,
      'OUT_OF_DELIVERY_RANGE',
      `${restaurant.name} is ${distance.toFixed(0)} km from ${point.label}, beyond the ${config.maxDeliveryKm} km delivery range`,
    );
  }
  const violations = checkDish(user, dish);
  if (violations.length > 0) {
    throw new AppError(
      422,
      violations[0]!.code,
      `${dish.name} cannot be ordered: ${violations.map((v) => v.message).join('; ')}`,
      violations,
    );
  }
}
