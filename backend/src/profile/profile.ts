import { z } from 'zod';
import { CITIES, type City } from '../config';
import { normalizeAllergens } from '../guardrails/allergens';
import type { Diet } from '../guardrails/dishRules';

const DIET_ALIASES: Record<string, Diet> = {
  veg: 'veg',
  vegetarian: 'veg',
  eggetarian: 'eggetarian',
  egg: 'eggetarian',
  jain: 'jain',
  nonveg: 'nonveg',
  non_veg: 'nonveg',
  non_vegetarian: 'nonveg',
  nonvegetarian: 'nonveg',
};

const CITY_ALIASES: Record<string, City> = {
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  delhi: 'Delhi',
  new_delhi: 'Delhi',
  hyderabad: 'Hyderabad',
  chennai: 'Chennai',
  madras: 'Chennai',
  pune: 'Pune',
};

function key(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export const dietSchema = z
  .string()
  .transform((value, ctx) => {
    const diet = DIET_ALIASES[key(value)];
    if (!diet) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'diet must be one of: veg, eggetarian, jain, nonveg',
      });
      return z.NEVER;
    }
    return diet;
  });

export const citySchema = z
  .string()
  .transform((value, ctx) => {
    const city = CITY_ALIASES[key(value)];
    if (!city) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `city must be one of: ${CITIES.join(', ')}`,
      });
      return z.NEVER;
    }
    return city;
  });

export const allergensSchema = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
  .transform(normalizeAllergens);

export const budgetSchema = z.number().int().min(1).max(100_000);

export const DEFAULT_BUDGET = 500;

export const profileSchema = z.object({
  diet: dietSchema,
  allergens: allergensSchema.default([]),
  city: citySchema,
  budget: budgetSchema.default(DEFAULT_BUDGET),
  address: z.string().trim().min(1).max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export type ProfileInput = z.infer<typeof profileSchema>;

/** Partial update: every field optional, same validation. */
export const profileUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    diet: dietSchema,
    allergens: allergensSchema,
    city: citySchema,
    budget: budgetSchema,
    address: z.string().trim().min(1).max(300),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update' });
