import {
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { Recipe } from "./catalogue.ts";
import { createServer } from "./server.ts";
import { readCatalogue, supabaseStore, type SupabaseConfig } from "./supabase-store.ts";

const catalogueLifetime = 5 * 60_000;

/** The hosted server: Supabase signs users in, and every tool call runs as the signed-in user. */
export function createHosted(config: SupabaseConfig & { publicUrl: string }) {
  const issuer = `${config.url}/auth/v1`;
  const resource = new URL("/mcp", config.publicUrl);
  const keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

  async function verifyAccessToken(token: string): Promise<AuthInfo> {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: "authenticated",
        algorithms: ["ES256", "RS256"],
        requiredClaims: ["exp", "sub"],
      });
      return { token, clientId: String(payload.client_id ?? ""), scopes: [], expiresAt: payload.exp };
    } catch (error) {
      // A key server that cannot be reached is an outage, not a bad token.
      if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token");
      }
      throw error;
    }
  }

  const authenticate = requireBearerAuth({
    verifier: { verifyAccessToken },
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
  });

  // The catalogue is the same for every user, so one copy is shared for a few minutes.
  let cached: { recipes: Recipe[]; expires: number } | undefined;
  async function catalogue(token: string): Promise<Recipe[]> {
    if (!cached || cached.expires < Date.now()) {
      cached = { recipes: await readCatalogue(config, token), expires: Date.now() + catalogueLifetime };
    }
    return cached.recipes;
  }

  const handler = createMcpHandler(
    async ({ authInfo }) => {
      if (!authInfo) throw new Error("Request reached the MCP handler without authentication");
      return createServer(await catalogue(authInfo.token), supabaseStore(config, authInfo.token));
    },
    { onerror: (error) => console.error(error) },
  );

  return {
    async mcp(request: Request): Promise<Response> {
      const auth = await authenticate(request);
      return auth instanceof Response ? auth : handler.fetch(request, { authInfo: auth });
    },
    /** Tells MCP clients where users sign in (RFC 9728). */
    metadata: () =>
      Response.json(
        { resource: resource.href, authorization_servers: [issuer], bearer_methods_supported: ["header"] },
        { headers: { "Access-Control-Allow-Origin": "*" } },
      ),
  };
}

export function hostedFromEnvironment() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PUBLIC_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  const publicUrl = PUBLIC_URL || (VERCEL_PROJECT_PRODUCTION_URL && `https://${VERCEL_PROJECT_PRODUCTION_URL}`);
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !publicUrl) {
    throw new Error("Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and, outside Vercel, PUBLIC_URL");
  }
  return createHosted({ url: new URL(SUPABASE_URL).origin, publishableKey: SUPABASE_PUBLISHABLE_KEY, publicUrl });
}
