// Replaces the hosted catalogue with a local JSON file. Uses the secret key, so run it on your own computer only.
import { loadCatalogue } from "../src/catalogue.ts";

const { RECIPES_FILE, SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
if (!RECIPES_FILE || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error("Set RECIPES_FILE, SUPABASE_URL and SUPABASE_SECRET_KEY");
}

async function request(method: string, query: string, body?: unknown) {
  const response = await fetch(new URL(`/rest/v1/catalogue_recipes${query}`, SUPABASE_URL), {
    method,
    headers: {
      apikey: SUPABASE_SECRET_KEY!,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} failed: ${response.status} ${await response.text()}`);
}

const recipes = await loadCatalogue(RECIPES_FILE);
if (recipes.length === 0) throw new Error("The file has no recipes; the hosted catalogue was not changed");
await request("POST", "", recipes.map((recipe) => ({ id: recipe.id, recipe })));
const ids = recipes.map(({ id }) => `"${id.replace(/["\\]/g, "\\$&")}"`).join(",");
await request("DELETE", `?id=not.in.(${encodeURIComponent(ids)})`);
console.log(`${recipes.length} recipes in the hosted catalogue`);
