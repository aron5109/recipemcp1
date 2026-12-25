import * as z from "zod";
import { parseCatalogue, type Recipe } from "./catalogue.ts";
import { communityId, fromStored, storedId, toStored, type CommunityStore } from "./community.ts";

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

/** Supabase returns at most this many rows per request by default. */
const pageSize = 1000;
const dailyLimit = z.object({ message: z.literal("daily_submission_limit") });
const idRows = z.array(z.object({ id: z.string() }));

/** Calls the database as the signed-in user, so row level security decides what is allowed. */
async function request(config: SupabaseConfig, token: string, path: string, init: RequestInit = {}) {
  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.ok) return response.json() as Promise<unknown>;
  const body: unknown = await response.json().catch(() => null);
  if (dailyLimit.safeParse(body).success) {
    throw new Error("The daily limit for submitted recipes has been reached. Try again tomorrow.");
  }
  console.error("Supabase request failed", response.status, body);
  throw new Error("The recipe database is not available right now.");
}

async function readAll(config: SupabaseConfig, token: string, path: string): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (;;) {
    const page = z.array(z.unknown()).parse(await request(config, token, `${path}&limit=${pageSize}&offset=${rows.length}`));
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export async function readCatalogue(config: SupabaseConfig, token: string): Promise<Recipe[]> {
  const rows = await readAll(config, token, "catalogue_recipes?select=recipe&order=id");
  return parseCatalogue(rows.map((row) => z.object({ recipe: z.unknown() }).parse(row).recipe));
}

export function supabaseStore(config: SupabaseConfig, token: string): CommunityStore {
  return {
    async list() {
      const rows = await readAll(config, token, "community_recipes?select=id,recipe&order=created_at.desc,id");
      return rows.flatMap((row) => {
        const { id, recipe } = z.object({ id: z.string(), recipe: z.unknown() }).parse(row);
        return fromStored(id, recipe);
      });
    },
    async add(submission) {
      const body = JSON.stringify({ recipe: toStored(submission) });
      const [row] = idRows.parse(await request(config, token, "community_recipes?select=id", { method: "POST", body }));
      return communityId(row.id);
    },
    async remove(recipeId) {
      const id = storedId(recipeId);
      if (id === null) return false;
      const path = `community_recipes?id=eq.${id}&select=id`;
      return idRows.parse(await request(config, token, path, { method: "DELETE" })).length > 0;
    },
  };
}
