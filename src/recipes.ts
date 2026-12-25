import type { IngredientLine, Recipe } from "./catalogue.ts";

const fold = (text: string) => text.trim().toLowerCase();

/** The stated total, or the sum of prep and cooking when both are known. */
export function totalMinutes(recipe: Recipe): number | null {
  if (recipe.totalMinutes !== null) return recipe.totalMinutes;
  if (recipe.preparationMinutes === null || recipe.cookingMinutes === null) return null;
  return recipe.preparationMinutes + recipe.cookingMinutes;
}

export interface SearchFilters {
  query?: string;
  category?: string;
  maxTotalMinutes?: number;
  dietaryFlags?: string[];
  freeFromAllergens?: string[];
}

/**
 * Every filter needs positive evidence: a recipe with an unknown time or an
 * unassessed allergen is left out rather than assumed to fit.
 */
export function searchRecipes(recipes: Recipe[], filters: SearchFilters): Recipe[] {
  const words = fold(filters.query ?? "").split(/\s+/).filter(Boolean);
  return recipes.filter((recipe) => {
    const text = fold(
      [recipe.title, recipe.description, ...recipe.tags, ...recipe.ingredientLines.map((line) => line.item)].join(" "),
    );
    if (!words.every((word) => text.includes(word))) return false;
    if (filters.category && fold(recipe.category ?? "") !== fold(filters.category)) return false;
    if (filters.maxTotalMinutes !== undefined) {
      const total = totalMinutes(recipe);
      if (total === null || total > filters.maxTotalMinutes) return false;
    }
    const flags = recipe.dietaryFlags.map(fold);
    if (filters.dietaryFlags?.some((flag) => !flags.includes(fold(flag)))) return false;
    return (filters.freeFromAllergens ?? []).every((allergen) => {
      const matches = recipe.allergenAssessments.filter((entry) => fold(entry.allergen) === fold(allergen));
      return matches.length > 0 && matches.every((entry) => entry.status === "free");
    });
  });
}

const round = (value: number) => Number(value.toPrecision(3));

export interface ScaledIngredients {
  /** Portions the quantities below are for; null when the recipe states no yield. */
  portions: number | null;
  /** True when other portions were asked for but the recipe states no yield to scale from. */
  couldNotScale: boolean;
  ingredients: IngredientLine[];
}

export function scaleIngredients(recipe: Recipe, portions?: number): ScaledIngredients {
  const base = recipe.baseServings;
  if (portions === undefined || base === null) {
    return { portions: base, couldNotScale: portions !== undefined, ingredients: recipe.ingredientLines };
  }
  const factor = portions / base;
  return {
    portions,
    couldNotScale: false,
    ingredients: recipe.ingredientLines.map((line) =>
      line.scalable && line.quantity !== null ? { ...line, quantity: line.quantity * factor } : line,
    ),
  };
}

export const roundLine = <T extends { quantity: number | null }>(line: T): T => ({
  ...line,
  quantity: line.quantity === null ? null : round(line.quantity),
});

export interface ShoppingItem {
  item: string;
  quantity: number | null;
  unit: string | null;
  optional: boolean;
  recipes: string[];
}

/** Units that can be converted into each other, English and Icelandic. */
const units: Record<string, { base: string; factor: number }> = {
  "": { base: "count", factor: 1 },
  stk: { base: "count", factor: 1 },
  piece: { base: "count", factor: 1 },
  pieces: { base: "count", factor: 1 },
  pcs: { base: "count", factor: 1 },
  g: { base: "g", factor: 1 },
  gr: { base: "g", factor: 1 },
  kg: { base: "g", factor: 1000 },
  ml: { base: "ml", factor: 1 },
  dl: { base: "ml", factor: 100 },
  l: { base: "ml", factor: 1000 },
  tsp: { base: "ml", factor: 5 },
  tsk: { base: "ml", factor: 5 },
  tbsp: { base: "ml", factor: 15 },
  msk: { base: "ml", factor: 15 },
};
const unitKey = (unit: string | null) => fold(unit ?? "").replace(/\.$/, "");
const convert = (unit: string | null) => units[unitKey(unit)] ?? { base: `other:${unitKey(unit)}`, factor: 1 };

/**
 * Adds up lines that share an item and unit. Amounts that cannot be added
 * (another unit, or no quantity) stay on their own line.
 */
export function shoppingList(selection: { title: string; ingredients: IngredientLine[] }[]): ShoppingItem[] {
  const items = new Map<string, ShoppingItem>();
  for (const { title, ingredients } of selection) {
    for (const line of ingredients) {
      // Kilograms and litres are listed in grams and millilitres; spoons stay spoons.
      const large = ["kg", "l"].includes(unitKey(line.unit)) ? convert(line.unit) : null;
      const unit = large?.base ?? line.unit;
      const quantity = line.quantity === null ? null : line.quantity * (large?.factor ?? 1);
      const key = JSON.stringify([fold(line.item), unitKey(unit), quantity === null]);
      const existing = items.get(key);
      if (!existing) {
        items.set(key, { item: line.item, quantity, unit, optional: line.optional, recipes: [title] });
        continue;
      }
      if (quantity !== null) existing.quantity = (existing.quantity ?? 0) + quantity;
      existing.optional &&= line.optional;
      if (!existing.recipes.includes(title)) existing.recipes.push(title);
    }
  }
  return [...items.values()].sort((a, b) => a.item.localeCompare(b.item));
}

export interface PantryItem {
  ingredient: string;
  quantity: number | null;
  unit: string | null;
}

export interface PantryComparison {
  have: ShoppingItem[];
  missing: (ShoppingItem & { missingQuantity: number | null })[];
  /** In the pantry, but the amounts cannot be compared. */
  check: (ShoppingItem & { inPantry: Omit<PantryItem, "ingredient">[] })[];
  /** Pantry names that match no ingredient, so the caller can correct them. */
  unmatchedPantryItems: string[];
}

/** Compares what the recipes need with what the pantry holds. Each pantry amount is used only once. */
export function comparePantry(needed: ShoppingItem[], pantry: PantryItem[]): PantryComparison {
  const names = new Set(needed.map((item) => fold(item.item)));
  const stock = new Map<string, number>();
  const stockKey = (name: string, unit: string | null) => JSON.stringify([fold(name), convert(unit).base]);
  for (const { ingredient, quantity, unit } of pantry) {
    if (quantity === null) continue;
    const key = stockKey(ingredient, unit);
    stock.set(key, (stock.get(key) ?? 0) + quantity * convert(unit).factor);
  }

  const result: PantryComparison = {
    have: [],
    missing: [],
    check: [],
    unmatchedPantryItems: pantry.filter((p) => !names.has(fold(p.ingredient))).map((p) => p.ingredient),
  };
  for (const item of needed) {
    const inPantry = pantry.filter((p) => fold(p.ingredient) === fold(item.item));
    if (inPantry.length === 0) {
      result.missing.push({ ...item, missingQuantity: item.quantity });
      continue;
    }
    const comparable = inPantry.every((p) => p.quantity !== null && convert(p.unit).base === convert(item.unit).base);
    const key = stockKey(item.item, item.unit);
    const { factor } = convert(item.unit);
    const required = item.quantity === null ? null : item.quantity * factor;
    const available = stock.get(key) ?? 0;
    // Small tolerance, so scaling 0.1 three times does not leave a crumb missing.
    if (required !== null && available >= required * (1 - 1e-9)) {
      stock.set(key, Math.max(0, available - required));
      result.have.push(item);
    } else if (required === null || !comparable) {
      result.check.push({ ...item, inPantry: inPantry.map(({ quantity, unit }) => ({ quantity, unit })) });
    } else {
      stock.set(key, 0);
      result.missing.push({ ...item, missingQuantity: (required - available) / factor });
    }
  }
  return result;
}
