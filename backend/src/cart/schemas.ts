import { z } from 'zod';
import { dishId } from '../http/params';

export const MAX_QUANTITY_PER_ITEM = 20;

export const setItemSchema = z
  .object({
    dish_id: dishId,
    quantity: z.number().int().min(0).max(MAX_QUANTITY_PER_ITEM).default(1),
    /** "add" adds to what is already there; "set" makes the quantity exact (0 removes the dish). */
    mode: z.enum(['add', 'set']).default('add'),
    /** Start a new cart if the current one holds another restaurant's food. */
    replace_cart: z.boolean().default(false),
  })
  .refine((value) => !(value.mode === 'add' && value.quantity === 0), {
    message: 'quantity must be at least 1 when adding; use mode "set" with 0 to remove a dish',
    path: ['quantity'],
  });
export type SetItemInput = z.infer<typeof setItemSchema>;
