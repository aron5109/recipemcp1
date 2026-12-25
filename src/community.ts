import * as z from "zod";
import { ingredientLine, recipe, type Recipe } from "./catalogue.ts";

const text = (max: number) => z.string().trim().min(1).max(max);
const minutes = z.number().int().min(0).max(10_000);

/** What a cook may send in. Allergen and dietary claims are left out because nobody has checked them. */
export const submission = z.object({
  title: text(120),
  description: text(500).optional(),
  author: text(60).optional().describe("Public display name. Never include an email address or other private details"),
  category: text(40).optional(),
  tags: z.array(text(40)).max(10).optional(),
  preparationMinutes: minutes.optional(),
  cookingMinutes: minutes.optional(),
  totalMinutes: minutes.optional(),
  baseServings: z.number().int().min(1).max(100).describe("Portions the quantities are written for"),
  ingredientLines: z
    .array(
      ingredientLine.extend({
        quantity: z.number().positive().max(1_000_000).nullable().describe("null when there is no amount"),
        unit: text(20).nullable().describe("For example g, ml, tbsp; null for whole pieces"),
        item: text(120).describe("Ingredient name only; put preparation in note"),
        note: text(200).nullable().default(null),
        scalable: z.boolean().default(true).describe("false for amounts that stay the same for any number of portions"),
      }),
    )
    .min(1)
    .max(60),
  method: z.array(text(1000)).min(1).max(40).describe("Steps in order"),
});

export type Submission = z.infer<typeof submission>;

const stored = recipe.omit({ id: true, sourceUrl: true, dietaryFlags: true, allergenAssessments: true });

/** The part of a submission that is saved; the store adds the id. */
export function toStored({ author, method, ...rest }: Submission): z.infer<typeof stored> {
  return stored.parse({
    ...rest,
    sourceName: author ?? null,
    method: method.map((step, index) => ({ step: index + 1, text: step })),
  });
}

const prefix = "community-";

/**
 * Reads a saved row. A signed-in user can write to the database without going
 * through this server, so a malformed row is skipped and any allergen or
 * dietary claim in it is dropped.
 */
export function fromStored(id: string, value: unknown): Recipe[] {
  const result = stored.safeParse(value);
  return result.success ? [recipe.parse({ ...result.data, id: prefix + id })] : [];
}

/** The database id inside a recipe id, or null when it is not a community recipe. */
export function storedId(recipeId: string): string | null {
  const id = recipeId.startsWith(prefix) ? recipeId.slice(prefix.length) : "";
  return z.uuid().safeParse(id).success ? id : null;
}

export interface CommunityStore {
  list(): Promise<Recipe[]>;
  /** Returns the id of the saved recipe. */
  add(recipe: Submission): Promise<string>;
  /** Removes one of the user's own recipes. False when there is none with that id. */
  remove(recipeId: string): Promise<boolean>;
}

export const communityId = (id: string) => prefix + id;
