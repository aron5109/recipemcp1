// Prepares the sign-in page: public settings and the Supabase browser library.
import { copyFile, mkdir, writeFile } from "node:fs/promises";

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) throw new Error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY");
if (SUPABASE_PUBLISHABLE_KEY.startsWith("sb_secret_")) throw new Error("SUPABASE_PUBLISHABLE_KEY holds a secret key");

const root = new URL("../", import.meta.url);
const target = new URL("public/generated/", root);
await mkdir(target, { recursive: true });
await copyFile(new URL("node_modules/@supabase/supabase-js/dist/umd/supabase.js", root), new URL("supabase.js", target));
const config = { url: new URL(SUPABASE_URL).origin, key: SUPABASE_PUBLISHABLE_KEY };
await writeFile(new URL("config.js", target), `window.recipeConfig = ${JSON.stringify(config)};\n`);
