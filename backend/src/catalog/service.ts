import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import type { Executor } from '../db/executor';
import { dishes, restaurants, type Dish, type Restaurant, type User } from '../db/schema';
import { config } from '../config';
import { checkDish, type Restrictions } from '../guardrails/dishRules';
import { AppError } from '../http/errors';
import { etaMinutes, haversineKm } from './eta';
import { deliveryPointFor, type DeliveryPoint, type DeliveryUser } from './geo';
import type { MenuFilters, SearchFilters } from './schemas';

export type CatalogUser = Pick<User, 'diet' | 'allergens'> & DeliveryUser;

const round = (value: number, places = 1) => Number(value.toFixed(places));
const matchesText = (haystack: string, needle: string) =>
  needle
    .toLowerCase()
    .split(/\s+/)
    .every((token) => haystack.toLowerCase().includes(token));

function restrictionsOf(user: CatalogUser): Restrictions {
  return { diet: user.diet, allergens: user.allergens };
}

function distanceFrom(point: DeliveryPoint, restaurant: Restaurant): number {
  return haversineKm(point, restaurant);
}

export function dishDto(dish: Dish, distanceKm: number, restaurantOpen: boolean) {
  return {
    id: dish.id,
    restaurant_id: dish.restaurantId,
    name: dish.name,
    price: dish.price,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    prep_minutes: dish.prepMinutes,
    eta_minutes: etaMinutes(dish.prepMinutes, distanceKm),
    rating: dish.rating,
    available: dish.isAvailable && restaurantOpen,
  };
}

/**
 * Restaurant description is free text written by the restaurant, so it is only
 * included for the web UI to display, never in what an AI agent receives.
 */
function restaurantDto(restaurant: Restaurant, distanceKm: number, withDescription: boolean) {
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    rating: restaurant.rating,
    price_band: restaurant.priceBand,
    is_open: restaurant.isOpen,
    open_hours: restaurant.openHours,
    distance_km: round(distanceKm, 2),
    ...(withDescription ? { description: restaurant.description } : {}),
  };
}

export interface CatalogOptions {
  withDescription?: boolean;
}

export async function searchRestaurants(
  user: CatalogUser,
  filters: SearchFilters,
  options: CatalogOptions = {},
  executor: Executor = db,
) {
  const point = await deliveryPointFor(executor, user);
  const city = filters.city ?? user.city;

  const candidates = (
    await executor
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.city, city), filters.open_only ? eq(restaurants.isOpen, true) : undefined)))
    .map((restaurant) => ({ restaurant, distance: distanceFrom(point, restaurant) }))
    .filter(({ restaurant, distance }) => {
      if (distance > config.maxDeliveryKm) return false;
      if (filters.min_rating !== undefined && restaurant.rating < filters.min_rating) return false;
      if (filters.cuisine && !restaurant.cuisine.toLowerCase().includes(filters.cuisine.toLowerCase())) return false;
      if (filters.query && !matchesText(`${restaurant.name} ${restaurant.cuisine}`, filters.query)) return false;
      return true;
    });

  const menuRows = candidates.length
    ? await executor
        .select()
        .from(dishes)
        .where(inArray(dishes.restaurantId, candidates.map((c) => c.restaurant.id)))
    : [];
  const restrictions = restrictionsOf(user);

  const results = candidates.flatMap(({ restaurant, distance }) => {
    const matching = menuRows
      .filter((dish) => dish.restaurantId === restaurant.id)
      .filter((dish) => {
        if (!dish.isAvailable || checkDish(restrictions, dish).length > 0) return false;
        if (filters.veg_only && dish.vegType !== 'veg') return false;
        if (filters.veg_type && dish.vegType !== filters.veg_type) return false;
        if (filters.max_price !== undefined && dish.price > filters.max_price) return false;
        if (filters.min_spice !== undefined && dish.spiceLevel < filters.min_spice) return false;
        if (filters.max_spice !== undefined && dish.spiceLevel > filters.max_spice) return false;
        if (filters.dish_query && !matchesText(dish.name, filters.dish_query)) return false;
        if (filters.max_eta_minutes !== undefined && etaMinutes(dish.prepMinutes, distance) > filters.max_eta_minutes) {
          return false;
        }
        return true;
      });
    if (matching.length === 0) return [];

    const ranked = [...matching].sort((a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id));
    return [
      {
        ...restaurantDto(restaurant, distance, options.withDescription ?? false),
        eta_minutes: Math.min(...matching.map((dish) => etaMinutes(dish.prepMinutes, distance))),
        matching_dishes: matching.length,
        cheapest_price: Math.min(...matching.map((dish) => dish.price)),
        top_dishes: ranked.slice(0, 3).map((dish) => dishDto(dish, distance, restaurant.isOpen)),
      },
    ];
  });

  results.sort((a, b) => {
    if (filters.sort === 'eta') return a.eta_minutes - b.eta_minutes || b.rating - a.rating;
    if (filters.sort === 'price') return a.cheapest_price - b.cheapest_price || b.rating - a.rating;
    return b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.id.localeCompare(b.id);
  });

  return {
    delivery_to: point.label,
    applied_restrictions: { diet: user.diet, allergens: user.allergens },
    total_matches: results.length,
    restaurants: results.slice(0, filters.limit),
  };
}

export async function findRestaurant(restaurantId: string, executor: Executor = db): Promise<Restaurant> {
  const [restaurant] = await executor.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new AppError(404, 'RESTAURANT_NOT_FOUND', `No restaurant with id ${restaurantId}`);
  return restaurant;
}

export async function getRestaurant(user: CatalogUser, restaurantId: string, options: CatalogOptions = {}) {
  const restaurant = await findRestaurant(restaurantId);
  const point = await deliveryPointFor(db, user);
  const distance = distanceFrom(point, restaurant);
  return {
    ...restaurantDto(restaurant, distance, options.withDescription ?? false),
    deliverable: distance <= config.maxDeliveryKm,
  };
}

export async function getAvailability(restaurantId: string) {
  const restaurant = await findRestaurant(restaurantId);
  return {
    restaurant_id: restaurant.id,
    name: restaurant.name,
    is_open: restaurant.isOpen,
    open_hours: restaurant.openHours,
    accepting_orders: restaurant.isOpen,
  };
}

export async function getMenu(
  user: CatalogUser,
  restaurantId: string,
  filters: MenuFilters,
  options: CatalogOptions = {},
) {
  const restaurant = await findRestaurant(restaurantId);
  const point = await deliveryPointFor(db, user);
  const distance = distanceFrom(point, restaurant);
  const restrictions = restrictionsOf(user);

  const rows = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurant.id)).orderBy(asc(dishes.id));

  let hiddenUnsuitable = 0;
  const menu = rows.flatMap((dish) => {
    const violations = checkDish(restrictions, dish);
    if (violations.length > 0 && !filters.include_unsuitable) {
      hiddenUnsuitable++;
      return [];
    }
    if (filters.veg_type && dish.vegType !== filters.veg_type) return [];
    if (filters.max_price !== undefined && dish.price > filters.max_price) return [];
    if (filters.min_spice !== undefined && dish.spiceLevel < filters.min_spice) return [];
    if (filters.max_spice !== undefined && dish.spiceLevel > filters.max_spice) return [];
    if (filters.query && !matchesText(dish.name, filters.query)) return [];
    return [
      {
        ...dishDto(dish, distance, restaurant.isOpen),
        suitable: violations.length === 0,
        ...(violations.length > 0 ? { unsuitable_reasons: violations.map((v) => v.message) } : {}),
      },
    ];
  });

  return {
    restaurant: {
      ...restaurantDto(restaurant, distance, options.withDescription ?? false),
      deliverable: distance <= config.maxDeliveryKm,
    },
    applied_restrictions: { diet: user.diet, allergens: user.allergens },
    hidden_unsuitable_count: hiddenUnsuitable,
    dishes: menu,
  };
}
