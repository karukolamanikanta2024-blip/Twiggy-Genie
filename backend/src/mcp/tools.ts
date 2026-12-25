import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { setCartItem, getCartView } from '../cart/service';
import { setItemSchema } from '../cart/schemas';
import { menuFiltersSchema, searchFiltersSchema } from '../catalog/schemas';
import { findRestaurant, getMenu, searchRestaurants } from '../catalog/service';
import { db } from '../db/client';
import { dishes, type User } from '../db/schema';
import { eq } from 'drizzle-orm';
import { AppError, parseInput } from '../http/errors';
import { restaurantId, uuid } from '../http/params';
import { placeOrderSchema } from '../orders/schemas';
import { cancelOrder, latestOrderId, placeOrder, previewOrder, trackOrder } from '../orders/service';
import { cartOutput, menuOutput, orderOutput, previewOutput, searchOutput } from './outputs';

type Data = Record<string, unknown>;

function success(data: Data): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

function failure(error: unknown): CallToolResult {
  if (error instanceof AppError) {
    const body = { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] };
  }
  console.error('MCP tool failed', error);
  const body = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } };
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] };
}

async function run(work: () => Promise<Data>): Promise<CallToolResult> {
  try {
    return success(await work());
  } catch (error) {
    return failure(error);
  }
}

// Factories, not shared instances: a reused schema object is emitted as a $ref,
// which function-calling clients (Gemini among them) do not reliably resolve.
const number = () => z.coerce.number();
const integer = () => z.coerce.number().int();
const flag = () => z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

const SPICE_RANGES = {
  mild: { max_spice: 1 },
  medium: { min_spice: 2, max_spice: 3 },
  spicy: { min_spice: 3 },
  hot: { min_spice: 3 },
} as const;

/**
 * The eight Twiggy tools. Every tool acts as the authenticated user the server
 * was created for; no tool takes a user id, so one user can never name another.
 */
export function registerTwiggyTools(server: McpServer, user: User): void {
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search restaurants',
      description:
        "Find open restaurants for the user. The user's diet and allergens are always applied automatically: " +
        'dishes that break them are never returned. Filter by cuisine, dish name, price per dish, rating, spice and delivery time. ' +
        'Each result lists its best matching dishes with prices and delivery ETA.',
      inputSchema: {
        city: z.string().optional().describe("City to search. Defaults to the user's city."),
        cuisine: z.string().optional().describe('Cuisine, e.g. "North Indian".'),
        query: z.string().optional().describe('Words from a restaurant name or cuisine.'),
        dish_query: z.string().optional().describe('Words from a dish name, e.g. "paneer biryani".'),
        max_price: number().positive().optional().describe('Highest price of a single dish, in rupees.'),
        min_rating: number().min(0).max(5).optional().describe('Lowest restaurant rating (0-5).'),
        max_eta_minutes: number().positive().optional().describe('Longest acceptable delivery time in minutes.'),
        min_spice: integer().min(0).max(5).optional().describe('Lowest spice level (0-5).'),
        max_spice: integer().min(0).max(5).optional().describe('Highest spice level (0-5).'),
        spice: z
          .enum(['mild', 'medium', 'spicy', 'hot'])
          .optional()
          .describe('Shortcut for a spice range: mild (0-1), medium (2-3), spicy or hot (3-5).'),
        veg_only: flag().optional().describe('Only vegetarian dishes, e.g. when a non-veg user asks for veg food.'),
        veg_type: z.enum(['veg', 'egg', 'nonveg']).optional().describe('Only dishes of this type. The profile diet still applies.'),
        open_only: flag().optional().describe('Only restaurants taking orders now. Default true.'),
        sort: z.enum(['rating', 'eta', 'price']).optional().describe('Default rating.'),
        limit: integer().min(1).max(50).optional().describe('Maximum restaurants to return. Default 10.'),
      },
      outputSchema: searchOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ spice, ...rest }) =>
      run(async () => {
        const range = spice ? SPICE_RANGES[spice] : {};
        const filters = parseInput(searchFiltersSchema, { ...range, ...rest });
        return searchRestaurants(user, filters);
      }),
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get a restaurant menu',
      description:
        "A restaurant's dishes with price, veg/egg/non-veg, Jain-friendliness, spice level, allergens, " +
        "preparation and delivery time, and availability. Dishes the user's diet or allergens rule out are left out " +
        '(hidden_unsuitable_count says how many). Only dishes with available=true can be ordered.',
      inputSchema: {
        restaurant_id: z.string().describe('Restaurant id such as R001.'),
        query: z.string().optional().describe('Words from a dish name.'),
        veg_type: z.enum(['veg', 'egg', 'nonveg']).optional(),
        max_price: number().positive().optional(),
        min_spice: integer().min(0).max(5).optional(),
        max_spice: integer().min(0).max(5).optional(),
        include_unsuitable: flag().optional().describe('Also list dishes this user cannot order, marked suitable=false with the reason.'),
      },
      outputSchema: menuOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ restaurant_id, ...rest }) =>
      run(async () => {
        const id = parseInput(restaurantId, restaurant_id);
        return getMenu(user, id, parseInput(menuFiltersSchema, rest));
      }),
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add to cart or change a quantity',
      description:
        "Put a dish in the user's cart. mode \"add\" (default) adds quantity to what is already there; mode \"set\" makes the quantity exact " +
        'and 0 removes the dish ("make it two" = set 2, "remove it" = set 0). A cart holds one restaurant; use replace_cart only if the user agreed to start over. ' +
        'The server refuses dishes that break the diet or allergens, closed restaurants, unavailable dishes and quantities over 20. ' +
        'Any change makes earlier order previews invalid.',
      inputSchema: {
        dish_id: z.string().describe('Dish id such as D0001, from get_menu or search_restaurants.'),
        quantity: integer().min(0).max(20).optional().describe('Default 1.'),
        mode: z.enum(['add', 'set']).optional().describe('Default "add".'),
        restaurant_id: z.string().optional().describe('Optional. If given it must be the dish\'s restaurant.'),
        replace_cart: flag().optional().describe("Discard the current cart if it holds another restaurant's food."),
      },
      outputSchema: cartOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ restaurant_id, ...rest }) =>
      run(async () => {
        const input = parseInput(setItemSchema, rest);
        if (restaurant_id) {
          const claimed = parseInput(restaurantId, restaurant_id);
          const [dish] = await db.select({ restaurantId: dishes.restaurantId }).from(dishes).where(eq(dishes.id, input.dish_id));
          if (dish && dish.restaurantId !== claimed) {
            await findRestaurant(claimed);
            throw new AppError(400, 'DISH_RESTAURANT_MISMATCH', `${input.dish_id} is not on the menu of ${claimed}`);
          }
        }
        return { ...(await setCartItem(user, input)) };
      }),
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View the cart',
      description:
        "The user's current cart: items, quantities, subtotal, delivery, platform fee, tax, total and delivery ETA. " +
        'problems lists anything that would stop it being ordered right now; required_approvals lists approvals the user must give.',
      inputSchema: {},
      outputSchema: cartOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run(async () => ({ ...(await getCartView(user)) })),
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview the order',
      description:
        'Re-checks the whole cart and returns the final summary plus a confirmation_id valid for a few minutes. ' +
        'Show the user every line, the fees, the total, the restaurant and the delivery time, and ask them to confirm. ' +
        'Does not place anything. Any cart change makes the confirmation_id invalid; preview again.',
      inputSchema: {},
      outputSchema: previewOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    () => run(async () => ({ ...(await previewOrder(user)) })),
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place the order',
      description:
        'Places the order for a confirmation_id from preview_order. Call this ONLY after the user has explicitly said yes to that exact preview. ' +
        'Fails for a missing, unknown, expired, already used or outdated confirmation_id. ' +
        'If it answers APPROVAL_REQUIRED the total is above the user\'s budget or above ₹2000: tell the user, and only if they explicitly agree retry with approve_over_budget or approve_high_value set to true.',
      inputSchema: {
        confirmation_id: z.string().describe('The confirmation_id returned by preview_order.'),
        approve_over_budget: flag().optional().describe("Only after the user explicitly agreed to go over their budget."),
        approve_high_value: flag().optional().describe('Only after the user explicitly approved an order above ₹2000.'),
      },
      outputSchema: orderOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => ({ ...(await placeOrder(user, parseInput(placeOrderSchema, args))) })),
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track an order',
      description:
        'Current status of an order (PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED or CANCELLED), time left and status times. ' +
        "Without order_id it returns the user's most recent order.",
      inputSchema: { order_id: z.string().optional().describe('Order id from place_order.') },
      outputSchema: orderOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ order_id }) =>
      run(async () => {
        const id = order_id ? parseInput(uuid, order_id) : await latestOrderId(user);
        if (!id) throw new AppError(404, 'ORDER_NOT_FOUND', 'The user has not placed any orders yet.');
        return { ...(await trackOrder(user, id)) };
      }),
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel an order',
      description:
        'Cancels one of the user\'s orders. Only possible before the restaurant starts preparing it (status PLACED or ACCEPTED). ' +
        'Confirm with the user which order they mean before cancelling.',
      inputSchema: { order_id: z.string().describe('Order id from place_order.') },
      outputSchema: orderOutput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ order_id }) => run(async () => ({ ...(await cancelOrder(user, parseInput(uuid, order_id))) })),
  );
}
