import { z } from 'zod';

const restrictions = () => z.object({ diet: z.string(), allergens: z.array(z.string()) });

export const dishOut = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  price: z.number(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  available: z.boolean(),
  suitable: z.boolean().optional(),
  unsuitable_reasons: z.array(z.string()).optional(),
});

const restaurantCore = () => ({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  price_band: z.number(),
  is_open: z.boolean(),
  open_hours: z.string(),
  distance_km: z.number(),
});

export const searchOutput = {
  delivery_to: z.string(),
  applied_restrictions: restrictions(),
  total_matches: z.number(),
  restaurants: z.array(
    z.object({
      ...restaurantCore(),
      eta_minutes: z.number(),
      matching_dishes: z.number(),
      cheapest_price: z.number(),
      top_dishes: z.array(dishOut),
    }),
  ),
};

export const menuOutput = {
  restaurant: z.object({ ...restaurantCore(), deliverable: z.boolean() }),
  applied_restrictions: restrictions(),
  hidden_unsuitable_count: z.number(),
  dishes: z.array(dishOut),
};

const approval = () => z.enum(['over_budget', 'high_value']);
const money = () => ({
  subtotal: z.number(),
  delivery_fee: z.number(),
  platform_fee: z.number(),
  tax: z.number(),
  total: z.number(),
});

export const cartOutput = {
  restaurant: z
    .object({ id: z.string(), name: z.string(), city: z.string(), is_open: z.boolean(), distance_km: z.number() })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
      veg_type: z.string(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      prep_minutes: z.number(),
      available: z.boolean(),
    }),
  ),
  ...money(),
  eta_minutes: z.number().nullable(),
  delivery_to: z.string(),
  budget: z.number(),
  required_approvals: z.array(approval()),
  problems: z.array(
    z.object({ code: z.string(), message: z.string(), dish_id: z.string().optional(), allergen: z.string().optional() }),
  ),
};

const lineItems = () =>
  z.array(
  z.object({
    dish_id: z.string(),
    name: z.string(),
    quantity: z.number(),
    unit_price: z.number(),
    line_total: z.number(),
  }),
  );

export const previewOutput = {
  confirmation_id: z.string(),
  expires_at: z.string(),
  expires_in_seconds: z.number(),
  restaurant: z.object({ id: z.string(), name: z.string() }).passthrough().nullable(),
  items: lineItems(),
  ...money(),
  eta_minutes: z.number().nullable(),
  delivery_to: z.string(),
  budget: z.number(),
  required_approvals: z.array(approval()),
  message: z.string(),
};

const nullableTime = () => z.string().nullable();

export const orderOutput = {
  id: z.string(),
  order_id: z.string(),
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
  can_cancel: z.boolean(),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: lineItems(),
  ...money(),
  eta_minutes: z.number(),
  eta_remaining_minutes: z.number().nullable(),
  delivery_address: z.string(),
  status_history: z.object({
    placed_at: nullableTime(),
    accepted_at: nullableTime(),
    preparing_at: nullableTime(),
    out_for_delivery_at: nullableTime(),
    delivered_at: nullableTime(),
    cancelled_at: nullableTime(),
  }),
};
