import { normalizeAllergens } from './allergens';

export type Diet = 'veg' | 'eggetarian' | 'jain' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';

export interface Restrictions {
  diet: Diet;
  allergens: readonly string[];
}

export interface DishFacts {
  vegType: VegType;
  jainFriendly: boolean;
  /** `null` means the allergen information is missing, not that there is none. */
  allergens: readonly string[] | null;
}

export type ViolationCode = 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION' | 'ALLERGEN_UNKNOWN';

export interface Violation {
  code: ViolationCode;
  message: string;
  allergen?: string;
}

const DIET_LABEL: Record<Diet, string> = {
  veg: 'vegetarian',
  eggetarian: 'eggetarian',
  jain: 'Jain',
  nonveg: 'non-vegetarian',
};

function dietAllows(diet: Diet, dish: DishFacts): boolean {
  switch (diet) {
    case 'veg':
      return dish.vegType === 'veg';
    case 'eggetarian':
      return dish.vegType === 'veg' || dish.vegType === 'egg';
    case 'jain':
      return dish.vegType === 'veg' && dish.jainFriendly;
    case 'nonveg':
      return true;
  }
}

/**
 * Every reason this dish must not be sold to this user. An empty list means
 * the dish is allowed. This is the single place the rules live; search, menu,
 * cart, preview and place-order all call it.
 */
export function checkDish(restrictions: Restrictions, dish: DishFacts): Violation[] {
  const violations: Violation[] = [];

  if (!dietAllows(restrictions.diet, dish)) {
    violations.push({
      code: 'DIET_VIOLATION',
      message: `Not suitable for a ${DIET_LABEL[restrictions.diet]} diet`,
    });
  }

  const avoided = normalizeAllergens(restrictions.allergens);
  if (avoided.length === 0) return violations;

  if (dish.allergens === null) {
    violations.push({
      code: 'ALLERGEN_UNKNOWN',
      message: 'Allergen information is missing for this dish, so it cannot be treated as safe',
    });
    return violations;
  }

  const present = new Set(normalizeAllergens(dish.allergens));
  for (const allergen of avoided) {
    if (present.has(allergen)) {
      violations.push({ code: 'ALLERGEN_VIOLATION', allergen, message: `Contains ${allergen}` });
    }
  }
  return violations;
}

export function isDishAllowed(restrictions: Restrictions, dish: DishFacts): boolean {
  return checkDish(restrictions, dish).length === 0;
}
