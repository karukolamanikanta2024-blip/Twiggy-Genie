import type { OrderStatus } from '../db/schema';

export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export const PROGRESSION = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export type ProgressStatus = (typeof PROGRESSION)[number];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(status: OrderStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** Cancellation is only possible before the kitchen starts cooking. */
export function canCancel(status: OrderStatus): boolean {
  return canTransition(status, 'CANCELLED');
}

/**
 * When each status begins, in simulated minutes after the order is placed.
 * The restaurant accepts after 1 minute, starts cooking at 2, the courier leaves
 * once the food is ready, and the order arrives at the promised ETA.
 */
export function stageStartMinutes(prepMinutes: number, etaMinutes: number): Record<ProgressStatus, number> {
  const outForDelivery = Math.max(2 + prepMinutes, 3);
  return {
    PLACED: 0,
    ACCEPTED: 1,
    PREPARING: 2,
    OUT_FOR_DELIVERY: outForDelivery,
    DELIVERED: Math.max(etaMinutes, outForDelivery + 1),
  };
}

/** The status an uncancelled order should be in at `now`. */
export function statusAt(
  order: { placedAt: Date; prepMinutes: number; etaMinutes: number },
  now: Date,
  secondsPerMinute: number,
): ProgressStatus {
  const elapsedMinutes = (now.getTime() - order.placedAt.getTime()) / 1000 / secondsPerMinute;
  const starts = stageStartMinutes(order.prepMinutes, order.etaMinutes);
  let current: ProgressStatus = 'PLACED';
  for (const status of PROGRESSION) {
    if (elapsedMinutes >= starts[status]) current = status;
  }
  return current;
}
