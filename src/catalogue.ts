import { readFile } from "node:fs/promises";
import * as z from "zod";

export const ingredientLine = z.object({
  quantity: z.number().positive().nullable(),
  unit: z.string().nullable(),
  item: z.string().min(1),
  note: z.string().nullable().default(null),
  /** False for lines such as "salt to taste" that must not be multiplied. */
  scalable: z.boolean().default(true),
  optional: z.boolean().default(false),
});

export const recipe = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullable().default(null),
  sourceName: z.string().nullable().default(null),
  sourceUrl: z.url({ protocol: /^https?$/ }).nullable().default(null),
  category: z.string().nullable().default(null),
  tags: z.array(z.string()).default([]),
  dietaryFlags: z.array(z.string()).default([]),
  preparationMinutes: z.number().nonnegative().nullable().default(null),
  cookingMinutes: z.number().nonnegative().nullable().default(null),
  totalMinutes: z.number().nonnegative().nullable().default(null),
  /** Portions the quantities are written for; null when unknown. */
  baseServings: z.number().positive().nullable().default(null),
  ingredientLines: z.array(ingredientLine).default([]),
  allergenAssessments: z
    .array(
      z.object({
        allergen: z.string(),
        status: z.enum(["contains", "may-contain", "free", "unknown"]),
        basis: z.string().default(""),
      }),
    )
    .default([]),
  method: z.array(z.object({ step: z.number(), text: z.string() })).default([]),
});

export type IngredientLine = z.infer<typeof ingredientLine>;
export type Recipe = z.infer<typeof recipe>;

export function parseCatalogue(data: unknown): Recipe[] {
  const recipes = z.array(recipe).parse(data);
  const seen = new Set<string>();
  for (const { id } of recipes) {
    if (seen.has(id)) throw new Error(`Duplicate recipe id: ${id}`);
    seen.add(id);
  }
  return recipes;
}

export async function loadCatalogue(path: string | URL): Promise<Recipe[]> {
  return parseCatalogue(JSON.parse(await readFile(path, "utf8")));
}
