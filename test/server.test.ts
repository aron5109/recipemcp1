import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const directory = await mkdtemp(join(tmpdir(), "recipemcp1-"));
const connect = async () => {
  const client = new Client({ name: "test", version: "1.0.0" });
  const env = { COMMUNITY_DB: join(directory, "community.db") };
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["src/index.ts"], env, stderr: "ignore" }));
  return client;
};
let client: Client;

before(async () => {
  client = await connect();
});
after(async () => {
  await client.close();
  await rm(directory, { recursive: true });
});

async function call(name: string, args: Record<string, unknown>, on = client) {
  const result = await on.callTool({ name, arguments: args });
  const [content] = result.content;
  assert.equal(content.type, "text");
  return { isError: result.isError ?? false, data: JSON.parse((content as { text: string }).text) };
}

test("only submitting and deleting write", async () => {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  assert.deepEqual(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name).sort(), [
    "delete_community_recipe",
    "submit_community_recipe",
  ]);
});

test("search, read scaled, then shop", async () => {
  const found = await call("search_recipes", { query: "lentil" });
  assert.equal(found.data.totalMatches, 1);
  const id = found.data.recipes[0].id;

  const recipe = await call("get_recipe", { id, portions: 2 });
  assert.equal(recipe.data.ingredients[0].quantity, 150);

  const list = await call("create_shopping_list", { recipes: [{ id }, { id: "example-carrot-salad", portions: 4 }] });
  assert.equal(list.data.items.find((i: { item: string }) => i.item === "carrots").quantity, 8);
});

test("an unknown id is a tool error", async () => {
  assert.equal((await call("get_recipe", { id: "nope" })).isError, true);
});

test("the pantry comparison scales the recipe first", async () => {
  const { data } = await call("compare_with_pantry", {
    recipes: [{ id: "example-lentil-soup", portions: 8 }],
    pantry: [{ ingredient: "red lentils", quantity: 1, unit: "kg" }, { ingredient: "carrots", quantity: 1, unit: null }],
  });
  assert.deepEqual(data.have.map((i: { item: string }) => i.item), ["red lentils"]);
  assert.equal(data.missing.find((i: { item: string }) => i.item === "carrots").missingQuantity, 3);
});

test("a submitted recipe is found by another client and claims no allergen facts", async () => {
  const { data } = await call("submit_community_recipe", {
    title: "Pönnukökur", author: "Test", baseServings: 4,
    ingredientLines: [{ quantity: 2, unit: null, item: "egg" }],
    method: ["Hræra.", "Steikja."],
  });
  const other = await connect();
  try {
    const found = await call("search_recipes", { query: "pönnukökur", collection: "community" }, other);
    assert.deepEqual(found.data.recipes.map((r: { id: string }) => r.id), [data.id]);
    const filtered = await call("search_recipes", { query: "pönnukökur", freeFromAllergens: ["eggs"] }, other);
    assert.equal(filtered.data.totalMatches, 0);
    const recipe = await call("get_recipe", { id: data.id, portions: 2 }, other);
    assert.equal(recipe.data.collection, "community");
    assert.equal(recipe.data.ingredients[0].quantity, 1);
    assert.equal(recipe.data.method[1].text, "Steikja.");
    assert.equal((await call("delete_community_recipe", { id: data.id })).isError, false);
    assert.equal((await call("get_recipe", { id: data.id }, other)).isError, true);
  } finally {
    await other.close();
  }
});
