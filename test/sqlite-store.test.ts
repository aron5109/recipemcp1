import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openSqliteStore } from "../src/sqlite-store.ts";

test("recipes saved by the first version keep their ids and can be deleted", async () => {
  const directory = await mkdtemp(join(tmpdir(), "recipemcp1-"));
  try {
    const path = join(directory, "community.db");
    const id = "community-00000000-0000-4000-8000-000000000001";
    const old = new DatabaseSync(path);
    old.exec("CREATE TABLE community_recipes (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, recipe TEXT NOT NULL) STRICT");
    old.prepare("INSERT INTO community_recipes VALUES (?, ?, ?)").run(id, "2026-12-25", JSON.stringify({ id, title: "Old" }));
    old.close();

    openSqliteStore(path);
    const store = openSqliteStore(path);
    assert.deepEqual((await store.list()).map((recipe) => recipe.id), [id]);
    assert.equal(await store.remove(id), true);
  } finally {
    await rm(directory, { recursive: true });
  }
});
