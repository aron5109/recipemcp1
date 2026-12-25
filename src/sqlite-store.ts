import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { communityId, fromStored, storedId, toStored, type CommunityStore } from "./community.ts";

/** Community recipes in a local file, for running the server on one computer. */
export function openSqliteStore(path: string): CommunityStore {
  const db = new DatabaseSync(path);
  // Several clients may each run their own server process on the same file.
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(`CREATE TABLE IF NOT EXISTS community_recipes (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, recipe TEXT NOT NULL
  ) STRICT`);
  // The first version saved the public id, prefix included.
  db.prepare("UPDATE community_recipes SET id = substr(id, ?) WHERE id LIKE ?").run(
    communityId("").length + 1,
    `${communityId("")}%`,
  );
  const select = db.prepare("SELECT id, recipe FROM community_recipes ORDER BY created_at DESC, rowid DESC");
  const insert = db.prepare("INSERT INTO community_recipes (id, created_at, recipe) VALUES (?, ?, ?)");
  const remove = db.prepare("DELETE FROM community_recipes WHERE id = ?");

  return {
    list: async () => select.all().flatMap((row) => fromStored(String(row.id), JSON.parse(String(row.recipe)))),
    async add(submission) {
      const id = randomUUID();
      insert.run(id, new Date().toISOString(), JSON.stringify(toStored(submission)));
      return communityId(id);
    },
    async remove(recipeId) {
      const id = storedId(recipeId);
      return id !== null && remove.run(id).changes > 0;
    },
  };
}
