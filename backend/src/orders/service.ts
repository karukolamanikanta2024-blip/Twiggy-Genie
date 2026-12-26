import { and, desc, eq, gt, isNull, notInArray } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import type { Executor } from '../db/executor';
import {
  cartItems,
  confirmations,
  orderItems,
  orders,
  restaurants,
  type Order,
} from '../db/schema';
import { evaluateCart, type CartUser } from '../cart/evaluate';
import { lockCart, invalidateConfirmations, touchCart } from '../cart/service';
import { AppError } from '../http/errors';
import { hashSnapshot, newConfirmationId } from './confirmation';
import { HIGH_VALUE_THRESHOLD } from './pricing';
import {
  PROGRESSION,
  canCancel,
  canTransition,
  isTerminal,
  stageStartMinutes,
  statusAt,
  type ProgressStatus,
} from './lifecycle';
import type { PlaceOrderInput } from './schemas';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const problemSummary = (problems: Array<{ message: string }>) => problems.map((p) => p.message).join('; ');

export async function previewOrder(user: CartUser, now = new Date()) {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, user.id);
    const { view, snapshot } = await evaluateCart(tx, user, cart.id);
    if (!snapshot) {
      throw new AppError(409, 'EMPTY_CART', 'Your cart is empty. Add dishes before previewing an order.');
    }
    if (view.problems.length > 0) {
      throw new AppError(422, 'CART_INVALID', problemSummary(view.problems), view.problems);
    }

    // A new preview replaces any earlier one for this cart.
    await invalidateConfirmations(tx, cart.id, now);
    const id = newConfirmationId();
    const expiresAt = new Date(now.getTime() + config.confirmationTtlSeconds * 1000);
    await tx.insert(confirmations).values({
      id,
      userId: user.id,
      cartId: cart.id,
      cartHash: hashSnapshot(snapshot),
      snapshot,
      total: snapshot.total,
      expiresAt,
      createdAt: now,
    });

    return {
      confirmation_id: id,
      expires_at: expiresAt.toISOString(),
      expires_in_seconds: config.confirmationTtlSeconds,
      restaurant: view.restaurant,
      items: view.items.map(({ dish_id, name, quantity, unit_price, line_total }) => ({
        dish_id,
        name,
        quantity,
        unit_price,
        line_total,
      })),
      subtotal: view.subtotal,
      delivery_fee: view.delivery_fee,
      platform_fee: view.platform_fee,
      tax: view.tax,
      total: view.total,
      eta_minutes: view.eta_minutes,
      delivery_to: view.delivery_to,
      budget: view.budget,
      required_approvals: view.required_approvals,
      message:
        'Show this full summary to the user and ask them to confirm. Call place_order only after the user explicitly says yes. ' +
        (view.required_approvals.length > 0
          ? `This order needs the user's separate explicit approval for: ${view.required_approvals.join(', ')}.`
          : ''),
    };
  });
}

async function explainRejectedConfirmation(
  executor: Executor,
  userId: string,
  confirmationId: string,
  now: Date,
): Promise<AppError> {
  const [found] = await executor.select().from(confirmations).where(eq(confirmations.id, confirmationId));
  // Someone else's confirmation looks exactly like one that does not exist.
  if (!found || found.userId !== userId) {
    return new AppError(404, 'CONFIRMATION_NOT_FOUND', 'Unknown confirmation id. Call preview_order to get one.');
  }
  if (found.usedAt) {
    return new AppError(409, 'CONFIRMATION_ALREADY_USED', 'This confirmation was already used to place an order.');
  }
  if (found.invalidatedAt) {
    return new AppError(
      409,
      'CONFIRMATION_INVALIDATED',
      'The cart changed or a newer preview was made. Call preview_order again and get the user to confirm it.',
    );
  }
  if (found.expiresAt <= now) {
    return new AppError(410, 'CONFIRMATION_EXPIRED', 'This confirmation expired. Call preview_order again.');
  }
  return new AppError(409, 'CONFIRMATION_INVALID', 'This confirmation cannot be used.');
}

/** Lets the simulator stop querying, so a serverless database can sleep while no order is in flight. */
export const simulation = { hasWork: true };

export async function placeOrder(user: CartUser, input: PlaceOrderInput, now = new Date()) {
  const order = await createOrder(user, input, now);
  simulation.hasWork = true;
  return order;
}

async function createOrder(user: CartUser, input: PlaceOrderInput, now: Date) {
  return db.transaction(async (tx) => {
    // Everything below rolls back on any error, so a rejected attempt never burns the confirmation.
    const cart = await lockCart(tx, user.id);

    const [claimed] = await tx
      .update(confirmations)
      .set({ usedAt: now })
      .where(
        and(
          eq(confirmations.id, input.confirmation_id),
          eq(confirmations.userId, user.id),
          eq(confirmations.cartId, cart.id),
          isNull(confirmations.usedAt),
          isNull(confirmations.invalidatedAt),
          gt(confirmations.expiresAt, now),
        ),
      )
      .returning();
    if (!claimed) throw await explainRejectedConfirmation(tx, user.id, input.confirmation_id, now);

    const { view, snapshot } = await evaluateCart(tx, user, cart.id);
    if (!snapshot) {
      throw new AppError(409, 'CART_CHANGED', 'The cart is now empty. Preview a new order.');
    }
    if (view.problems.length > 0) {
      throw new AppError(422, 'CART_INVALID', problemSummary(view.problems), view.problems);
    }
    if (hashSnapshot(snapshot) !== claimed.cartHash) {
      throw new AppError(409, 'CART_CHANGED', 'The cart no longer matches what was previewed. Preview again.');
    }

    const approvals = { over_budget: input.approve_over_budget, high_value: input.approve_high_value };
    const missing = view.required_approvals.filter((approval) => !approvals[approval]);
    if (missing.length > 0) {
      throw new AppError(
        409,
        'APPROVAL_REQUIRED',
        missing.includes('high_value')
          ? `This order is above ₹${HIGH_VALUE_THRESHOLD}. Ask the user for explicit approval, then retry with approve_high_value: true.`
          : `This order (₹${view.total}) is above the user's budget of ₹${view.budget}. Ask the user for explicit approval, then retry with approve_over_budget: true.`,
        { required_approvals: view.required_approvals, missing },
      );
    }

    const [order] = await tx
      .insert(orders)
      .values({
        userId: user.id,
        restaurantId: snapshot.restaurantId,
        confirmationId: claimed.id,
        subtotal: snapshot.subtotal,
        deliveryFee: snapshot.deliveryFee,
        platformFee: snapshot.platformFee,
        tax: snapshot.tax,
        total: snapshot.total,
        distanceKm: snapshot.distanceKm,
        prepMinutes: snapshot.prepMinutes,
        etaMinutes: snapshot.etaMinutes,
        deliveryAddress: snapshot.deliveryAddress,
        deliveryLat: snapshot.deliveryLat,
        deliveryLng: snapshot.deliveryLng,
        placedAt: now,
      })
      .returning();
    if (!order) throw new Error('Order insert returned no row');

    await tx.insert(orderItems).values(
      snapshot.items.map((item) => ({
        orderId: order.id,
        dishId: item.dishId,
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      })),
    );
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart, null, now);

    return toOrderDto(tx, order, now);
  });
}

const STATUS_COLUMN = {
  ACCEPTED: 'acceptedAt',
  PREPARING: 'preparingAt',
  OUT_FOR_DELIVERY: 'outForDeliveryAt',
  DELIVERED: 'deliveredAt',
} as const;

/** Moves an order forward along valid transitions to where the clock says it should be. */
export async function advanceOrder(executor: Executor, order: Order, now: Date): Promise<Order> {
  if (isTerminal(order.status)) return order;
  const target = statusAt(order, now, config.simSecondsPerMinute);
  const from = PROGRESSION.indexOf(order.status as ProgressStatus);
  const to = PROGRESSION.indexOf(target);
  if (to <= from) return order;

  const starts = stageStartMinutes(order.prepMinutes, order.etaMinutes);
  const patch: Partial<Record<(typeof STATUS_COLUMN)[keyof typeof STATUS_COLUMN], Date>> = {};
  for (let i = from + 1; i <= to; i++) {
    const previous = PROGRESSION[i - 1]!;
    const next = PROGRESSION[i]! as keyof typeof STATUS_COLUMN;
    if (!canTransition(previous, next)) throw new Error(`Invalid transition ${previous} -> ${next}`);
    patch[STATUS_COLUMN[next]] = new Date(
      order.placedAt.getTime() + starts[next] * config.simSecondsPerMinute * 1000,
    );
  }
  const [updated] = await executor
    .update(orders)
    .set({ ...patch, status: target })
    .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
    .returning();
  return updated ?? order;
}

async function lockOrder(tx: Tx, userId: string, orderId: string): Promise<Order> {
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .for('update');
  // An order that belongs to someone else is reported as not found.
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', `No order with id ${orderId}`);
  return order;
}

export async function trackOrder(user: { id: string }, orderId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const order = await advanceOrder(tx, await lockOrder(tx, user.id, orderId), now);
    return toOrderDto(tx, order, now);
  });
}

export async function cancelOrder(user: { id: string }, orderId: string, now = new Date()) {
  // Saved first, so that refusing the cancel below does not roll the status advance back.
  await trackOrder(user, orderId, now);
  return db.transaction(async (tx) => {
    const order = await advanceOrder(tx, await lockOrder(tx, user.id, orderId), now);
    if (order.status === 'CANCELLED') {
      throw new AppError(409, 'NOT_CANCELLABLE', 'This order is already cancelled.');
    }
    if (!canCancel(order.status)) {
      throw new AppError(
        409,
        'NOT_CANCELLABLE',
        `This order is ${order.status} and can no longer be cancelled. Orders can be cancelled until the restaurant starts preparing them.`,
      );
    }
    const [cancelled] = await tx
      .update(orders)
      .set({ status: 'CANCELLED', cancelledAt: now })
      .where(eq(orders.id, order.id))
      .returning();
    return toOrderDto(tx, cancelled ?? order, now);
  });
}

export async function latestOrderId(user: { id: string }): Promise<string | null> {
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(1);
  return row?.id ?? null;
}

export async function listOrders(user: { id: string }, now = new Date()) {
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(50);
  const result = [];
  for (const { id } of rows) result.push(await trackOrder(user, id, now));
  return result;
}

/** Background pass of the simulator: advances every order that is still in flight. */
export async function advanceActiveOrders(now = new Date()): Promise<number> {
  const active = await db
    .select({ id: orders.id, userId: orders.userId })
    .from(orders)
    .where(notInArray(orders.status, ['DELIVERED', 'CANCELLED']));
  if (active.length > 0) simulation.hasWork = true;
  let advanced = 0;
  for (const { id, userId } of active) {
    const before = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id));
    const after = await trackOrder({ id: userId }, id, now);
    if (before[0]?.status !== after.status) advanced++;
  }
  return advanced;
}

async function toOrderDto(executor: Executor, order: Order, now: Date) {
  const items = await executor.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const [restaurant] = await executor
    .select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, order.restaurantId));
  const iso = (date: Date | null) => (date ? date.toISOString() : null);

  const elapsedSimMinutes = (now.getTime() - order.placedAt.getTime()) / 1000 / config.simSecondsPerMinute;
  const active = !isTerminal(order.status);
  return {
    id: order.id,
    order_id: order.id,
    status: order.status,
    can_cancel: canCancel(order.status),
    restaurant: restaurant ?? { id: order.restaurantId, name: order.restaurantId },
    items: items.map((item) => ({
      dish_id: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      line_total: item.unitPrice * item.quantity,
    })),
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    platform_fee: order.platformFee,
    tax: order.tax,
    total: order.total,
    eta_minutes: order.etaMinutes,
    eta_remaining_minutes: active ? Math.max(0, Math.ceil(order.etaMinutes - elapsedSimMinutes)) : null,
    delivery_address: order.deliveryAddress,
    status_history: {
      placed_at: iso(order.placedAt),
      accepted_at: iso(order.acceptedAt),
      preparing_at: iso(order.preparingAt),
      out_for_delivery_at: iso(order.outForDeliveryAt),
      delivered_at: iso(order.deliveredAt),
      cancelled_at: iso(order.cancelledAt),
    },
  };
}
