import { asc, eq } from 'drizzle-orm';
import { config } from '../config';
import { etaMinutes, haversineKm } from '../catalog/eta';
import { deliveryPointFor, type DeliveryUser } from '../catalog/geo';
import type { Executor } from '../db/executor';
import { cartItems, carts, dishes, restaurants, type ConfirmationSnapshot, type User } from '../db/schema';
import { checkDish } from '../guardrails/dishRules';
import { HIGH_VALUE_THRESHOLD, priceCart } from '../orders/pricing';

export interface Problem {
  code: string;
  message: string;
  dish_id?: string;
  allergen?: string;
}

export type Approval = 'over_budget' | 'high_value';

export type CartUser = Pick<User, 'id' | 'diet' | 'allergens' | 'budget'> & DeliveryUser;

export interface CartView {
  restaurant: { id: string; name: string; city: string; is_open: boolean; distance_km: number } | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    spice_level: number;
    allergens: string[];
    prep_minutes: number;
    available: boolean;
  }>;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  delivery_to: string;
  budget: number;
  required_approvals: Approval[];
  /** Anything that stops this cart from being previewed or ordered right now. */
  problems: Problem[];
}

export interface CartEvaluation {
  view: CartView;
  /** What a confirmation is bound to. Null for an empty cart. */
  snapshot: (ConfirmationSnapshot & { deliveryLat: number; deliveryLng: number; deliveryAddress: string; distanceKm: number; prepMinutes: number }) | null;
}

/**
 * Re-reads the cart from the database and re-applies every rule: restaurant
 * open, dish available, delivery range, diet and allergens. Called on view,
 * preview and place, so a change since the item was added is always caught.
 */
export async function evaluateCart(executor: Executor, user: CartUser, cartId: string): Promise<CartEvaluation> {
  const point = await deliveryPointFor(executor, user);
  const [cart] = await executor.select().from(carts).where(eq(carts.id, cartId));
  const rows = await executor
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.createdAt), asc(cartItems.dishId));

  const restaurantId = cart?.restaurantId ?? rows[0]?.dish.restaurantId;
  const [restaurant] = restaurantId
    ? await executor.select().from(restaurants).where(eq(restaurants.id, restaurantId))
    : [];

  if (!restaurant || rows.length === 0) {
    return {
      view: {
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
      },
      snapshot: null,
    };
  }

  const distance = haversineKm(point, restaurant);
  const problems: Problem[] = [];
  if (!restaurant.isOpen) {
    problems.push({ code: 'RESTAURANT_CLOSED', message: `${restaurant.name} is closed and cannot take orders` });
  }
  if (distance > config.maxDeliveryKm) {
    problems.push({
      code: 'OUT_OF_DELIVERY_RANGE',
      message: `${restaurant.name} is ${distance.toFixed(0)} km from ${point.label}, beyond the ${config.maxDeliveryKm} km delivery range`,
    });
  }
  for (const { dish } of rows) {
    if (!dish.isAvailable) {
      problems.push({ code: 'DISH_UNAVAILABLE', message: `${dish.name} is not available right now`, dish_id: dish.id });
    }
    for (const violation of checkDish(user, dish)) {
      problems.push({
        code: violation.code,
        message: `${dish.name}: ${violation.message}`,
        dish_id: dish.id,
        ...(violation.allergen ? { allergen: violation.allergen } : {}),
      });
    }
  }

  const pricing = priceCart(
    rows.map(({ item, dish }) => ({ unitPrice: dish.price, quantity: item.quantity })),
    distance,
  );
  const prepMinutes = Math.max(...rows.map(({ dish }) => dish.prepMinutes));
  const eta = etaMinutes(prepMinutes, distance);

  const required: Approval[] = [];
  if (pricing.total > user.budget) required.push('over_budget');
  if (pricing.total > HIGH_VALUE_THRESHOLD) required.push('high_value');

  const items = rows.map(({ item, dish }) => ({
    dish_id: dish.id,
    name: dish.name,
    quantity: item.quantity,
    unit_price: dish.price,
    line_total: dish.price * item.quantity,
    veg_type: dish.vegType,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    prep_minutes: dish.prepMinutes,
    available: dish.isAvailable && restaurant.isOpen,
  }));

  return {
    view: {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        is_open: restaurant.isOpen,
        distance_km: Number(distance.toFixed(2)),
      },
      items,
      subtotal: pricing.subtotal,
      delivery_fee: pricing.deliveryFee,
      platform_fee: pricing.platformFee,
      tax: pricing.tax,
      total: pricing.total,
      eta_minutes: eta,
      delivery_to: point.label,
      budget: user.budget,
      required_approvals: required,
      problems,
    },
    snapshot: {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      items: rows.map(({ item, dish }) => ({
        dishId: dish.id,
        name: dish.name,
        quantity: item.quantity,
        unitPrice: dish.price,
      })),
      ...pricing,
      etaMinutes: eta,
      deliveryLat: point.lat,
      deliveryLng: point.lng,
      deliveryAddress: point.label,
      distanceKm: distance,
      prepMinutes,
    },
  };
}
