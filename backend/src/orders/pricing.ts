export const PRICING = {
  baseDeliveryFee: 25,
  perKmFee: 4,
  platformFee: 5,
  taxRate: 0.05,
} as const;

/** Orders above this total need the user's separate, explicit approval. */
export const HIGH_VALUE_THRESHOLD = 2000;

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export interface Pricing {
  subtotal: number;
  deliveryFee: number;
  platformFee: number;
  tax: number;
  total: number;
}

/** All amounts are whole rupees. Fees and tax are always part of the total. */
export function priceCart(lines: readonly PricedLine[], distanceKm: number): Pricing {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const deliveryFee = PRICING.baseDeliveryFee + Math.round(PRICING.perKmFee * distanceKm);
  const tax = Math.round(subtotal * PRICING.taxRate);
  return {
    subtotal,
    deliveryFee,
    platformFee: PRICING.platformFee,
    tax,
    total: subtotal + deliveryFee + PRICING.platformFee + tax,
  };
}
