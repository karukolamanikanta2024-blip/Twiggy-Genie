import { z } from 'zod';

export const placeOrderSchema = z.object({
  confirmation_id: z.string().trim().min(1, 'confirmation_id is required').max(100),
  /** Must be true when the total is above the user's budget. */
  approve_over_budget: z.boolean().default(false),
  /** Must be true when the total is above ₹2,000. */
  approve_high_value: z.boolean().default(false),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
