import { z } from 'zod';

const blankToUndefined = (value: unknown) => (value === '' || value === null ? undefined : value);

/** Number that may arrive as a JSON number or as a query-string. */
export const optionalNumber = (schema: z.ZodNumber = z.number()) =>
  z.preprocess(blankToUndefined, z.coerce.number().pipe(schema).optional());

/** Boolean that may arrive as true/false or as "true"/"false". */
export const optionalBoolean = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return blankToUndefined(value);
}, z.boolean().optional());

export const restaurantId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^R\d{3}$/, 'restaurant_id must look like R001');

export const dishId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^D\d{4}$/, 'dish_id must look like D0001');

export const uuid = z.string().trim().uuid('id must be a valid UUID');
