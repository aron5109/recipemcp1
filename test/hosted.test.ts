import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createHosted } from "../src/hosted.ts";

/*
 * The real migration runs in an embedded Postgres, so the access rules are the
 * real ones. Only the Supabase REST layer and token issuer are stood in for.
 */
const anna = "00000000-0000-4000-8000-000000000001";
const bjarni = "00000000-0000-4000-8000-000000000002";
const db = new PGlite();
const { publicKey, privateKey } = await generateKeyPair("ES256");

async function asUser<T>(user: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.user', $1, true)", [user]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
}

const supabase = createHttpServer(async (req, res) => {
  const send = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const url = new URL(req.url!, "http://supabase");
  if (url.pathname === "/auth/v1/.well-known/jwks.json") {
    return send(200, { keys: [{ ...(await exportJWK(publicKey)), alg: "ES256", kid: "test" }] });
  }
  const claims = JSON.parse(Buffer.from(req.headers.authorization!.split(".")[1], "base64url").toString());
  const table = url.pathname.split("/").at(-1);
  const page = [url.searchParams.get("limit"), url.searchParams.get("offset")];
  try {
    if (req.method === "POST") {
      const { recipe } = JSON.parse(await text(req));
      return send(201, await asUser(claims.sub, "insert into community_recipes (recipe) values ($1) returning id", [recipe]));
    }
    if (req.method === "DELETE") {
      const id = url.searchParams.get("id")!.replace("eq.", "");
      return send(200, await asUser(claims.sub, "delete from community_recipes where id = $1 returning id", [id]));
    }
    const sql = table === "catalogue_recipes"
      ? "select recipe from catalogue_recipes order by id limit $1 offset $2"
      : "select id, recipe from community_recipes order by created_at desc, id limit $1 offset $2";
    send(200, await asUser(claims.sub, sql, page));
  } catch (error) {
    send(400, { message: (error as Error).message });
  }
});

let origin: string;
let hosted: ReturnType<typeof createHosted>;

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    insert into auth.users values ('${anna}'), ('${bjarni}');
  `);
  await db.exec(await readFile("supabase/migrations/202612250001_recipes.sql", "utf8"));
  for (const recipe of JSON.parse(await readFile("data/example-recipes.json", "utf8"))) {
    await db.query("insert into catalogue_recipes values ($1, $2)", [recipe.id, recipe]);
  }
  await new Promise<void>((resolve) => supabase.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  hosted = createHosted({ url: origin, publishableKey: "sb_publishable_test", publicUrl: "https://recipes.example" });
});
after(async () => {
  supabase.closeAllConnections();
  supabase.close();
  await db.close();
});

const token = (user: string, { audience = "authenticated", expires = "1h" } = {}) =>
  new SignJWT({ client_id: "test-client" })
    .setProtectedHeader({ alg: "ES256", kid: "test" })
    .setSubject(user).setIssuer(`${origin}/auth/v1`).setAudience(audience).setIssuedAt().setExpirationTime(expires)
    .sign(privateKey);

async function connect(user: string) {
  const bearer = await token(user);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://recipes.example/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
      fetch: async (input, init) => {
        const request = new Request(input, init);
        return new URL(request.url).pathname === "/mcp" ? hosted.mcp(request) : new Response(null, { status: 404 });
      },
    }),
  );
  return async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const message = (result.content[0] as { text: string }).text;
    return { isError: result.isError ?? false, message, data: result.isError ? null : JSON.parse(message) };
  };
}

const pancakes = {
  title: "Pönnukökur", baseServings: 4, method: ["Hræra.", "Steikja."],
  ingredientLines: [{ quantity: 2, unit: null, item: "egg" }],
};

test("without a valid token the client is pointed to the sign-in server", async () => {
  const post = (headers: Record<string, string>) => hosted.mcp(new Request("https://recipes.example/mcp", { method: "POST", headers }));
  const response = await post({});
  assert.equal(response.status, 401);
  const url = "https://recipes.example/.well-known/oauth-protected-resource/mcp";
  assert.ok(response.headers.get("www-authenticate")?.includes(url));
  assert.deepEqual((await hosted.metadata().json()).authorization_servers, [`${origin}/auth/v1`]);

  for (const bad of [await token(anna, { audience: "other" }), await token(anna, { expires: "-1h" }), "nonsense"]) {
    assert.equal((await post({ Authorization: `Bearer ${bad}` })).status, 401);
  }
});

test("a recipe is shared with others, and only its sender can delete it", async () => {
  const [annaCalls, bjarniCalls] = [await connect(anna), await connect(bjarni)];
  assert.equal((await annaCalls("search_recipes", { collection: "catalogue" })).data.totalMatches, 2);

  const { id } = (await annaCalls("submit_community_recipe", pancakes)).data;
  const found = await bjarniCalls("search_recipes", { query: "pönnukökur" });
  assert.deepEqual(found.data.recipes.map((r: { id: string }) => r.id), [id]);

  assert.equal((await bjarniCalls("delete_community_recipe", { id })).isError, true);
  assert.equal((await annaCalls("delete_community_recipe", { id })).isError, false);
  assert.equal((await bjarniCalls("get_recipe", { id })).isError, true);
});

test("rows written around the server cannot break it or claim to be allergen free", async () => {
  const insert = "insert into community_recipes (recipe) values ($1)";
  await asUser(bjarni, insert, [{ broken: true }]);
  await asUser(bjarni, insert, [{ title: "Sneaky", allergenAssessments: [{ allergen: "nuts", status: "free" }] }]);
  const call = await connect(anna);
  assert.equal((await call("search_recipes", { query: "sneaky" })).data.totalMatches, 1);
  assert.equal((await call("search_recipes", { query: "sneaky", freeFromAllergens: ["nuts"] })).data.totalMatches, 0);
});

test("users cannot see senders, forge fields, edit rows or read hidden recipes", async () => {
  const denied = /permission denied/;
  await assert.rejects(asUser(anna, "select user_id from community_recipes"), denied);
  await assert.rejects(asUser(anna, "insert into community_recipes (recipe, user_id) values ('{}', $1)", [bjarni]), denied);
  await assert.rejects(asUser(anna, "update community_recipes set hidden = false"), denied);
  await assert.rejects(asUser(anna, "insert into catalogue_recipes values ('x', '{}')"), denied);
  await assert.rejects(db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    await tx.query("select id from community_recipes");
  }), denied);
  await db.exec("update community_recipes set hidden = true");
  assert.deepEqual(await asUser(anna, "select id from community_recipes"), []);
});

test("the daily limit is explained, and deleting recipes does not reset it", async () => {
  await db.exec("delete from community_submissions");
  const call = await connect(anna);
  for (let i = 0; i < 20; i++) {
    const { data } = await call("submit_community_recipe", pancakes);
    assert.equal((await call("delete_community_recipe", { id: data.id })).isError, false);
  }
  const refused = await call("submit_community_recipe", pancakes);
  assert.equal(refused.isError, true);
  assert.match(refused.message, /daily limit/);
  await assert.rejects(asUser(anna, "delete from community_submissions"), /permission denied/);

  await db.exec("update community_submissions set created_at = now() - interval '25 hours'");
  assert.equal((await call("submit_community_recipe", pancakes)).isError, false);
});
