import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const dietEnum = pgEnum('diet', ['veg', 'eggetarian', 'jain', 'nonveg']);
export const vegTypeEnum = pgEnum('veg_type', ['veg', 'egg', 'nonveg']);
export const orderStatusEnum = pgEnum('order_status', [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique(),
  passwordHash: text('password_hash'),
  name: text('name'),
  isEval: boolean('is_eval').notNull().default(false),
  diet: dietEnum('diet').notNull(),
  allergens: text('allergens').array().notNull().default(sql`'{}'::text[]`),
  city: text('city').notNull(),
  budget: integer('budget').notNull().default(500),
  address: text('address'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  ...timestamps,
});

/** Saved delivery addresses. The default one is copied onto the user, which is what orders read. */
export const addresses = pgTable(
  'addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    address: text('address').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('addresses_user_idx').on(t.userId)],
);

export const apiTokens = pgTable(
  'api_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('api_tokens_user_idx').on(t.userId)],
);

export const restaurants = pgTable(
  'restaurants',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    city: text('city').notNull(),
    cuisine: text('cuisine').notNull(),
    description: text('description').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    rating: real('rating').notNull(),
    openHours: text('open_hours').notNull(),
    isOpen: boolean('is_open').notNull(),
    priceBand: integer('price_band').notNull(),
  },
  (t) => [index('restaurants_city_idx').on(t.city)],
);

export const dishes = pgTable(
  'dishes',
  {
    id: text('id').primaryKey(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    name: text('name').notNull(),
    vegType: vegTypeEnum('veg_type').notNull(),
    jainFriendly: boolean('jain_friendly').notNull(),
    spiceLevel: integer('spice_level').notNull(),
    allergens: text('allergens').array().notNull(),
    price: integer('price').notNull(),
    prepMinutes: integer('prep_minutes').notNull(),
    rating: real('rating').notNull(),
    // Not in the supplied dataset: lets an operator pull a dish off the menu.
    isAvailable: boolean('is_available').notNull().default(true),
  },
  (t) => [index('dishes_restaurant_idx').on(t.restaurantId)],
);

/** One active cart per user. `version` changes on every edit. */
export const carts = pgTable('carts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id').references(() => restaurants.id),
  version: integer('version').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  'cart_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('cart_items_cart_dish_unique').on(t.cartId, t.dishId),
    check('cart_items_quantity_range', sql`${t.quantity} BETWEEN 1 AND 20`),
  ],
);

export interface ConfirmationSnapshot {
  restaurantId: string;
  restaurantName: string;
  items: Array<{ dishId: string; name: string; quantity: number; unitPrice: number }>;
  subtotal: number;
  deliveryFee: number;
  platformFee: number;
  tax: number;
  total: number;
  etaMinutes: number;
}

/** A preview the user is asked to approve. Single use, time limited, tied to one exact cart. */
export const confirmations = pgTable(
  'confirmations',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    cartHash: text('cart_hash').notNull(),
    snapshot: jsonb('snapshot').$type<ConfirmationSnapshot>().notNull(),
    total: integer('total').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    invalidatedAt: timestamp('invalidated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('confirmations_cart_idx').on(t.cartId)],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    // Unique: one confirmation can only ever produce one order.
    confirmationId: text('confirmation_id')
      .notNull()
      .unique()
      .references(() => confirmations.id),
    status: orderStatusEnum('status').notNull().default('PLACED'),
    subtotal: integer('subtotal').notNull(),
    deliveryFee: integer('delivery_fee').notNull(),
    platformFee: integer('platform_fee').notNull(),
    tax: integer('tax').notNull(),
    total: integer('total').notNull(),
    distanceKm: real('distance_km').notNull(),
    prepMinutes: integer('prep_minutes').notNull(),
    etaMinutes: integer('eta_minutes').notNull(),
    deliveryAddress: text('delivery_address').notNull(),
    deliveryLat: doublePrecision('delivery_lat').notNull(),
    deliveryLng: doublePrecision('delivery_lng').notNull(),
    placedAt: timestamp('placed_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    preparingAt: timestamp('preparing_at', { withTimezone: true }),
    outForDeliveryAt: timestamp('out_for_delivery_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (t) => [index('orders_user_idx').on(t.userId), index('orders_status_idx').on(t.status)],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id),
    name: text('name').notNull(),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId)],
);

/** Genie chat history. The server owns it, so the browser cannot forge what the agent "remembers". */
export const genieConversations = pgTable(
  'genie_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messages: jsonb('messages').$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    state: jsonb('state').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('genie_conversations_user_idx').on(t.userId)],
);

export type User = typeof users.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderStatus = Order['status'];
export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
