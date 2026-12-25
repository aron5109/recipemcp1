import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCatalogue } from "../src/catalogue.ts";
import { comparePantry, scaleIngredients, searchRecipes, shoppingList, totalMinutes } from "../src/recipes.ts";

const [stew, bread, mystery] = parseCatalogue([
  {
    id: "stew", title: "Bean stew", category: "dinner", preparationMinutes: 10, cookingMinutes: 30, baseServings: 4,
    dietaryFlags: ["gluten-free"],
    allergenAssessments: [{ allergen: "gluten", status: "free" }, { allergen: "celery", status: "unknown" }],
    ingredientLines: [
      { quantity: 1, unit: "kg", item: "Beans" },
      { quantity: 1, unit: "tsp", item: "salt", scalable: false },
    ],
  },
  {
    id: "bread", title: "Bread", totalMinutes: 90, baseServings: 1,
    allergenAssessments: [{ allergen: "gluten", status: "contains" }],
    ingredientLines: [
      { quantity: 250, unit: "g", item: "beans" },
      { quantity: null, unit: null, item: "salt" },
    ],
  },
  { id: "mystery", title: "Mystery", preparationMinutes: 5, ingredientLines: [{ quantity: 2, unit: null, item: "eggs" }] },
]);
const all = [stew, bread, mystery];
const ids = (filters: Parameters<typeof searchRecipes>[1]) => searchRecipes(all, filters).map((r) => r.id);

test("search matches every word across title and ingredients", () => {
  assert.deepEqual(ids({ query: "BEANS" }), ["stew", "bread"]);
  assert.deepEqual(ids({ query: "stew salt" }), ["stew"]);
  assert.deepEqual(ids({}), ["stew", "bread", "mystery"]);
});

test("a partly known time is unknown and never matches a time limit", () => {
  assert.equal(totalMinutes(mystery), null);
  assert.deepEqual(ids({ maxTotalMinutes: 40 }), ["stew"]);
});

test("unknown and unassessed allergens are not treated as free", () => {
  assert.deepEqual(ids({ freeFromAllergens: ["Gluten"] }), ["stew"]);
  assert.deepEqual(ids({ freeFromAllergens: ["celery"] }), []);
});

test("scaling skips fixed lines and reports when it is impossible", () => {
  assert.deepEqual(scaleIngredients(stew, 2).ingredients.map((l) => l.quantity), [0.5, 1]);
  assert.equal(scaleIngredients(mystery, 6).couldNotScale, true);
  assert.equal(scaleIngredients(mystery, 6).ingredients[0].quantity, 2);
});

test("shopping list adds matching units and keeps the rest apart", () => {
  const list = shoppingList(all.map((r) => ({ title: r.title, ingredients: r.ingredientLines })));
  const beans = list.filter((i) => i.item.toLowerCase() === "beans");
  assert.deepEqual(beans, [{ item: "Beans", quantity: 1250, unit: "g", optional: false, recipes: ["Bean stew", "Bread"] }]);
  assert.equal(list.filter((i) => i.item === "salt").length, 2);
});

test("duplicate ids are rejected", () => {
  assert.throws(() => parseCatalogue([{ id: "a", title: "A" }, { id: "a", title: "B" }]), /Duplicate/);
});

test("pantry comparison: have, short, missing and not comparable", () => {
  const needed = shoppingList([
    {
      title: "Cake",
      ingredients: parseCatalogue([
        {
          id: "cake", title: "Cake",
          ingredientLines: [
            { quantity: 500, unit: "g", item: "flour" },
            { quantity: 4, unit: null, item: "eggs" },
            { quantity: 2, unit: "tbsp", item: "oil" },
            { quantity: 1, unit: "can", item: "coconut milk" },
            { quantity: null, unit: null, item: "salt" },
          ],
        },
      ])[0].ingredientLines,
    },
  ]);
  const result = comparePantry(needed, [
    { ingredient: "Flour", quantity: 1, unit: "kg" },
    { ingredient: "eggs", quantity: 2, unit: "stk." },
    { ingredient: "coconut milk", quantity: 400, unit: "ml" },
    { ingredient: "salt", quantity: 1, unit: "kg" },
    { ingredient: "kartöflur", quantity: 1, unit: "kg" },
  ]);
  assert.deepEqual(result.have.map((i) => i.item), ["flour"]);
  assert.deepEqual(result.missing.map((i) => [i.item, i.missingQuantity]), [["eggs", 2], ["oil", 2]]);
  assert.deepEqual(result.check.map((i) => i.item), ["coconut milk", "salt"]);
  assert.deepEqual(result.unmatchedPantryItems, ["kartöflur"]);
});

test("one pantry amount is not counted twice for lines in different units", () => {
  const line = (quantity: number, unit: string) => ({ item: "oil", quantity, unit, optional: false, recipes: [] });
  const result = comparePantry([line(30, "ml"), line(2, "tbsp")], [{ ingredient: "oil", quantity: 45, unit: "ml" }]);
  assert.equal(result.have.length, 1);
  assert.equal(result.missing[0].missingQuantity, 1);
});
