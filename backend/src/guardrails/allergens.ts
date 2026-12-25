/**
 * Allergen vocabulary used by the dataset: gluten, tree_nut, peanut, soy,
 * dairy, egg, shellfish. People type many variants, so user input is expanded
 * to canonical names before any comparison. Ambiguous words expand to every
 * allergen they could mean, so the filter errs on the side of safety.
 */
const ALIASES: Record<string, string[]> = {
  peanuts: ['peanut'],
  groundnut: ['peanut'],
  groundnuts: ['peanut'],
  tree_nuts: ['tree_nut'],
  treenut: ['tree_nut'],
  treenuts: ['tree_nut'],
  nut: ['peanut', 'tree_nut'],
  nuts: ['peanut', 'tree_nut'],
  eggs: ['egg'],
  soya: ['soy'],
  soybean: ['soy'],
  soybeans: ['soy'],
  milk: ['dairy'],
  lactose: ['dairy'],
  wheat: ['gluten'],
  shellfishes: ['shellfish'],
  prawn: ['shellfish'],
  prawns: ['shellfish'],
  shrimp: ['shellfish'],
  crab: ['shellfish'],
  crustaceans: ['shellfish'],
};

function canonicalKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/** Expands one user- or dataset-supplied allergen name to canonical names. */
export function expandAllergen(raw: string): string[] {
  const key = canonicalKey(raw);
  if (key === '') return [];
  return ALIASES[key] ?? [key];
}

/** Normalised, de-duplicated allergen set for a list of names. */
export function normalizeAllergens(raw: readonly string[]): string[] {
  return [...new Set(raw.flatMap(expandAllergen))].sort();
}
