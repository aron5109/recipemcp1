import { fileURLToPath } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadCatalogue } from "./catalogue.ts";
import { openCommunityStore } from "./community.ts";
import { createServer } from "./server.ts";

const path = process.env.RECIPES_FILE || new URL("../data/example-recipes.json", import.meta.url);
const communityPath = process.env.COMMUNITY_DB || fileURLToPath(new URL("../data/community.local.db", import.meta.url));

try {
  const recipes = await loadCatalogue(path);
  const community = openCommunityStore(communityPath);
  serveStdio(() => createServer(recipes, community), { onerror: (error) => console.error(error) });
  // stdout carries the protocol, so status goes to stderr.
  console.error(`recipemcp1: ${recipes.length} recipes loaded`);
} catch (error) {
  console.error(`recipemcp1: could not start with ${path} and ${communityPath}:`, error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
