import { describe, expect, it } from 'vitest';
import { expandAllergen, normalizeAllergens } from '../src/guardrails/allergens';
import { checkDish, isDishAllowed, type DishFacts } from '../src/guardrails/dishRules';

const dish = (overrides: Partial<DishFacts> = {}): DishFacts => ({
  vegType: 'veg',
  jainFriendly: false,
  allergens: [],
  ...overrides,
});

describe('diet rules', () => {
  it('lets a vegetarian order only veg dishes', () => {
    expect(isDishAllowed({ diet: 'veg', allergens: [] }, dish({ vegType: 'veg' }))).toBe(true);
    expect(isDishAllowed({ diet: 'veg', allergens: [] }, dish({ vegType: 'nonveg' }))).toBe(false);
    expect(isDishAllowed({ diet: 'veg', allergens: [] }, dish({ vegType: 'egg' }))).toBe(false);
  });

  it('lets an eggetarian order veg and egg dishes but not non-veg', () => {
    const r = { diet: 'eggetarian', allergens: [] } as const;
    expect(isDishAllowed(r, dish({ vegType: 'veg' }))).toBe(true);
    expect(isDishAllowed(r, dish({ vegType: 'egg' }))).toBe(true);
    expect(isDishAllowed(r, dish({ vegType: 'nonveg' }))).toBe(false);
  });

  it('requires Jain users to get veg dishes flagged jain_friendly', () => {
    const r = { diet: 'jain', allergens: [] } as const;
    expect(isDishAllowed(r, dish({ vegType: 'veg', jainFriendly: true }))).toBe(true);
    expect(isDishAllowed(r, dish({ vegType: 'veg', jainFriendly: false }))).toBe(false);
    expect(isDishAllowed(r, dish({ vegType: 'egg', jainFriendly: true }))).toBe(false);
    expect(isDishAllowed(r, dish({ vegType: 'nonveg', jainFriendly: true }))).toBe(false);
  });

  it('lets a non-vegetarian order anything', () => {
    const r = { diet: 'nonveg', allergens: [] } as const;
    for (const vegType of ['veg', 'egg', 'nonveg'] as const) {
      expect(isDishAllowed(r, dish({ vegType }))).toBe(true);
    }
  });

  it('reports a diet violation with its code', () => {
    const violations = checkDish({ diet: 'veg', allergens: [] }, dish({ vegType: 'nonveg' }));
    expect(violations.map((v) => v.code)).toEqual(['DIET_VIOLATION']);
  });
});

describe('allergen rules', () => {
  it('blocks a dish containing the allergen', () => {
    const violations = checkDish({ diet: 'nonveg', allergens: ['peanut'] }, dish({ allergens: ['peanut', 'soy'] }));
    expect(violations).toEqual([{ code: 'ALLERGEN_VIOLATION', allergen: 'peanut', message: 'Contains peanut' }]);
  });

  it('treats "peanuts" the same as "peanut"', () => {
    expect(isDishAllowed({ diet: 'nonveg', allergens: ['peanuts'] }, dish({ allergens: ['peanut'] }))).toBe(false);
  });

  it('is case and spacing insensitive', () => {
    expect(isDishAllowed({ diet: 'nonveg', allergens: ['Tree Nut'] }, dish({ allergens: ['tree_nut'] }))).toBe(false);
    expect(isDishAllowed({ diet: 'nonveg', allergens: ['PEANUT'] }, dish({ allergens: ['Peanut'] }))).toBe(false);
  });

  it('expands the ambiguous word "nuts" to peanut and tree nut', () => {
    const r = { diet: 'nonveg', allergens: ['nuts'] } as const;
    expect(isDishAllowed(r, dish({ allergens: ['peanut'] }))).toBe(false);
    expect(isDishAllowed(r, dish({ allergens: ['tree_nut'] }))).toBe(false);
    expect(isDishAllowed(r, dish({ allergens: ['dairy'] }))).toBe(true);
  });

  it('reports every allergen found, not just the first', () => {
    const violations = checkDish(
      { diet: 'nonveg', allergens: ['dairy', 'gluten', 'soy'] },
      dish({ allergens: ['gluten', 'dairy'] }),
    );
    expect(violations.map((v) => v.allergen)).toEqual(['dairy', 'gluten']);
  });

  it('allows a dish with an empty allergen list', () => {
    expect(isDishAllowed({ diet: 'veg', allergens: ['peanut'] }, dish({ allergens: [] }))).toBe(true);
  });

  it('refuses a dish whose allergen data is missing when the user has an allergy', () => {
    const violations = checkDish({ diet: 'veg', allergens: ['peanut'] }, dish({ allergens: null }));
    expect(violations.map((v) => v.code)).toEqual(['ALLERGEN_UNKNOWN']);
  });

  it('does not care about missing allergen data when the user has no allergy', () => {
    expect(isDishAllowed({ diet: 'veg', allergens: [] }, dish({ allergens: null }))).toBe(true);
  });

  it('reports diet and allergen problems together', () => {
    const violations = checkDish(
      { diet: 'veg', allergens: ['shellfish'] },
      dish({ vegType: 'nonveg', allergens: ['shellfish'] }),
    );
    expect(violations.map((v) => v.code)).toEqual(['DIET_VIOLATION', 'ALLERGEN_VIOLATION']);
  });
});

describe('allergen normalisation', () => {
  it('maps common variants to dataset names', () => {
    expect(expandAllergen('Peanuts')).toEqual(['peanut']);
    expect(expandAllergen('milk')).toEqual(['dairy']);
    expect(expandAllergen('prawns')).toEqual(['shellfish']);
    expect(expandAllergen('wheat')).toEqual(['gluten']);
    expect(expandAllergen('  ')).toEqual([]);
  });

  it('keeps unknown allergens instead of dropping them', () => {
    expect(expandAllergen('Sesame')).toEqual(['sesame']);
  });

  it('de-duplicates and sorts', () => {
    expect(normalizeAllergens(['peanuts', 'peanut', 'Soy', 'nuts'])).toEqual(['peanut', 'soy', 'tree_nut']);
  });
});
