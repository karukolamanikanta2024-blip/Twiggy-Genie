import { createHash, randomBytes } from 'node:crypto';
import type { ConfirmationSnapshot } from '../db/schema';

export function newConfirmationId(): string {
  return `cf_${randomBytes(18).toString('base64url')}`;
}

/**
 * Fingerprint of everything the user approved: restaurant, each dish with its
 * quantity and price, every fee, and the total. If any of it changes between
 * preview and placement, the fingerprint no longer matches.
 */
export function hashSnapshot(snapshot: ConfirmationSnapshot): string {
  const canonical = JSON.stringify({
    restaurantId: snapshot.restaurantId,
    items: [...snapshot.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map(({ dishId, quantity, unitPrice }) => ({ dishId, quantity, unitPrice })),
    subtotal: snapshot.subtotal,
    deliveryFee: snapshot.deliveryFee,
    platformFee: snapshot.platformFee,
    tax: snapshot.tax,
    total: snapshot.total,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
