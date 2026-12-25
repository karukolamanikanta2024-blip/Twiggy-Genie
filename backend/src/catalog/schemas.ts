import { z } from 'zod';
import { optionalBoolean, optionalNumber } from '../http/params';
import { citySchema } from '../profile/profile';

const text = z.string().trim().min(1).max(100);

export const searchFiltersSchema = z.object({
  city: citySchema.optional(),
  cuisine: text.optional(),
  /** Matches restaurant name or cuisine. */
  query: text.optional(),
  /** Matches dish names, e.g. "paneer biryani". */
  dish_query: text.optional(),
  max_price: optionalNumber(z.number().positive()),
  min_rating: optionalNumber(z.number().min(0).max(5)),
  max_eta_minutes: optionalNumber(z.number().positive()),
  min_spice: optionalNumber(z.number().int().min(0).max(5)),
  max_spice: optionalNumber(z.number().int().min(0).max(5)),
  /** Extra narrowing on top of the profile's diet; it can never loosen it. */
  veg_only: optionalBoolean.default(false),
  veg_type: z.enum(['veg', 'egg', 'nonveg']).optional(),
  open_only: optionalBoolean.default(true),
  sort: z.enum(['rating', 'eta', 'price']).default('rating'),
  limit: optionalNumber(z.number().int().min(1).max(50)).default(10),
});
export type SearchFilters = z.infer<typeof searchFiltersSchema>;

export const menuFiltersSchema = z.object({
  query: text.optional(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']).optional(),
  max_price: optionalNumber(z.number().positive()),
  min_spice: optionalNumber(z.number().int().min(0).max(5)),
  max_spice: optionalNumber(z.number().int().min(0).max(5)),
  /** Also list dishes this user's diet or allergens rule out, marked as unsuitable. */
  include_unsuitable: optionalBoolean.default(false),
});
export type MenuFilters = z.infer<typeof menuFiltersSchema>;
