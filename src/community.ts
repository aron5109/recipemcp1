import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import * as z from "zod";
import { parseCatalogue, type Recipe } from "./catalogue.ts";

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
      z.object({
        quantity: z.number().positive().max(1_000_000).nullable().describe("null when there is no amount"),
        unit: text(20).nullable().describe("For example g, ml, tbsp; null for whole pieces"),
        item: text(120).describe("Ingredient name only; put preparation in note"),
        note: text(200).nullable().default(null),
        scalable: z.boolean().default(true).describe("false for amounts that stay the same for any number of portions"),
        optional: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(60),
  method: z.array(text(1000)).min(1).max(40).describe("Steps in order"),
});

export type Submission = z.infer<typeof submission>;

export interface CommunityStore {
  list(): Recipe[];
  add(recipe: Submission): Recipe;
}

export function openCommunityStore(path: string): CommunityStore {
  const db = new DatabaseSync(path);
  // Several clients may each run their own server process on the same file.
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(`CREATE TABLE IF NOT EXISTS community_recipes (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, recipe TEXT NOT NULL
  ) STRICT`);
  const select = db.prepare("SELECT recipe FROM community_recipes ORDER BY created_at DESC, rowid DESC");
  const insert = db.prepare("INSERT INTO community_recipes (id, created_at, recipe) VALUES (?, ?, ?)");

  return {
    list: () => parseCatalogue(select.all().map((row) => JSON.parse(String(row.recipe)))),
    add({ author, method, ...rest }) {
      const id = `community-${randomUUID()}`;
      const [recipe] = parseCatalogue([
        { ...rest, id, sourceName: author ?? null, method: method.map((step, index) => ({ step: index + 1, text: step })) },
      ]);
      insert.run(id, new Date().toISOString(), JSON.stringify(recipe));
      return recipe;
    },
  };
}
