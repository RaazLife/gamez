import { NextResponse } from "next/server";
import { getPublishedGamesResult } from "@/lib/catalog";
import { getDeveloperApiKeyType, hashDeveloperApiKey, isDeveloperApiOriginAllowed, readDeveloperApiKey, shapePublicCatalogGame } from "@/lib/developer-api-keys";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { siteUrl } from "@/lib/games";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestsPerMinute = 120;
const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Origin",
};

function json(body: unknown, status = 200, origin?: string | null, extraHeaders?: HeadersInit) {
  const headers = new Headers(responseHeaders);
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Expose-Headers", "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset");
  }
  new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  return NextResponse.json(body, { status, headers });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, X-PlayThox-Key",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  });
}

export async function GET(request: Request) {
  const token = readDeveloperApiKey(request.headers);
  const keyHash = token ? hashDeveloperApiKey(token) : null;
  const keyType = token ? getDeveloperApiKeyType(token) : null;
  if (!token || !keyHash || !keyType) return json({ error: "A valid PlayThox API key is required." }, 401);

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "The partner catalog API is not configured." }, 503);

  const { data: key, error: keyError } = await database
    .from("developer_api_keys")
    .select("id,integration_id,key_type")
    .eq("key_hash", keyHash)
    .is("revoked_at", null)
    .maybeSingle();
  if (keyError) return json({ error: "Could not verify this API key." }, 503);
  if (!key || key.key_type !== keyType) return json({ error: "A valid PlayThox API key is required." }, 401);

  const { data: integration, error: integrationError } = await database
    .from("developer_api_integrations")
    .select("id,owner_user_id,allowed_origins,status")
    .eq("id", key.integration_id)
    .eq("status", "active")
    .maybeSingle();
  if (integrationError) return json({ error: "Could not verify this integration." }, 503);
  if (!integration) return json({ error: "A valid PlayThox API key is required." }, 401);

  const { data: profile, error: profileError } = await database
    .from("developer_profiles")
    .select("status,email_confirmed_at")
    .eq("user_id", integration.owner_user_id)
    .maybeSingle();
  if (profileError) return json({ error: "Could not verify developer access." }, 503);
  if (!profile || profile.status !== "approved" || !profile.email_confirmed_at) {
    return json({ error: "This integration is no longer authorized." }, 403);
  }

  const requestOrigin = request.headers.get("origin");
  let corsOrigin: string | null = null;
  if (keyType === "publishable") {
    if (!isDeveloperApiOriginAllowed(requestOrigin, integration.allowed_origins ?? [])) {
      return json({ error: "This website origin is not authorized for the publishable key." }, 403);
    }
    corsOrigin = requestOrigin;
  } else if (keyType === "secret" && requestOrigin) {
    return json({ error: "Server-secret keys cannot be used from a browser or mobile client. Call this API from your backend." }, 403);
  }

  const { data: rateCount, error: rateError } = await database.rpc("consume_developer_api_rate_limit", {
    p_integration_id: integration.id,
    p_max_requests: requestsPerMinute,
  });
  if (rateError || typeof rateCount !== "number" || !Number.isInteger(rateCount)) {
    return json({ error: "The partner API rate limiter is unavailable." }, 503, corsOrigin);
  }

  const resetSeconds = Math.max(1, 60 - new Date().getUTCSeconds());
  const limitHeaders = {
    "X-RateLimit-Limit": String(requestsPerMinute),
    "X-RateLimit-Remaining": String(Math.max(0, requestsPerMinute - rateCount)),
    "X-RateLimit-Reset": String(Math.ceil(Date.now() / 1000) + resetSeconds),
  };
  if (rateCount > requestsPerMinute) {
    return json({ error: "This integration has reached its per-minute catalog limit." }, 429, corsOrigin, {
      ...limitHeaders,
      "Retry-After": String(resetSeconds),
    });
  }

  await database
    .from("developer_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", key.id)
    .is("revoked_at", null);

  const catalog = await getPublishedGamesResult();
  if (!catalog.ok) return json({ error: "The published game catalog is temporarily unavailable." }, 503, corsOrigin, limitHeaders);

  let canonicalOrigin: string;
  try {
    canonicalOrigin = new URL(siteUrl).origin;
  } catch {
    return json({ error: "The public PlayThox URL is not configured." }, 503, corsOrigin, limitHeaders);
  }

  return json({
    data: catalog.games.map((game) => shapePublicCatalogGame(game, canonicalOrigin)),
    meta: {
      apiVersion: "1",
      count: catalog.games.length,
      generatedAt: new Date().toISOString(),
    },
  }, 200, corsOrigin, limitHeaders);
}
