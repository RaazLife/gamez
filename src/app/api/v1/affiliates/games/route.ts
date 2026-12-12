import { NextResponse } from "next/server";
import { getAffiliateEligibleGames } from "@/lib/affiliate-games";
import { hashAffiliateApiKey, readAffiliateApiKey } from "@/lib/affiliate-api-keys";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { siteUrl } from "@/lib/games";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestsPerMinute = 120;
const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Authorization, X-PlayThox-Affiliate-Key, Origin",
};

function json(body: unknown, status = 200, extraHeaders?: HeadersInit) {
  const headers = new Headers(responseHeaders);
  new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  return NextResponse.json(body, { status, headers });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { Allow: "GET, OPTIONS" } });
}

export async function GET(request: Request) {
  if (request.headers.get("origin")) {
    return json({ error: "Affiliate API keys are server-only. Call this endpoint from your backend." }, 403);
  }

  const token = readAffiliateApiKey(request.headers);
  const keyHash = token ? hashAffiliateApiKey(token) : null;
  if (!token || !keyHash) return json({ error: "A valid PlayThox affiliate API key is required." }, 401);

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "The affiliate API is not configured." }, 503);

  const { data: key, error: keyError } = await database
    .from("affiliate_api_keys")
    .select("id,affiliate_user_id")
    .eq("key_hash", keyHash)
    .is("revoked_at", null)
    .maybeSingle();
  if (keyError) return json({ error: "Could not verify this affiliate API key." }, 503);
  if (!key || typeof key.affiliate_user_id !== "string") {
    return json({ error: "A valid PlayThox affiliate API key is required." }, 401);
  }

  const [roleResult, profileResult] = await Promise.all([
    database.from("account_roles").select("role").eq("user_id", key.affiliate_user_id).maybeSingle(),
    database.from("affiliate_profiles").select("status").eq("user_id", key.affiliate_user_id).maybeSingle(),
  ]);
  if (roleResult.error || profileResult.error) return json({ error: "Could not verify affiliate access." }, 503);
  if (roleResult.data?.role !== "affiliate" || profileResult.data?.status !== "active") {
    return json({ error: "This affiliate integration is no longer authorized." }, 403);
  }

  const { data: rateCount, error: rateError } = await database.rpc("consume_affiliate_api_rate_limit", {
    p_affiliate_user_id: key.affiliate_user_id,
    p_max_requests: requestsPerMinute,
  });
  if (rateError?.code === "P0002") {
    return json({ error: "This affiliate account is no longer active." }, 403);
  }
  if (rateError || typeof rateCount !== "number" || !Number.isInteger(rateCount)) {
    return json({ error: "The affiliate API rate limiter is unavailable." }, 503);
  }

  const resetSeconds = Math.max(1, 60 - new Date().getUTCSeconds());
  const limitHeaders = {
    "X-RateLimit-Limit": String(requestsPerMinute),
    "X-RateLimit-Remaining": String(Math.max(0, requestsPerMinute - rateCount)),
    "X-RateLimit-Reset": String(Math.ceil(Date.now() / 1000) + resetSeconds),
  };
  if (rateCount > requestsPerMinute) {
    return json({ error: "This affiliate key has reached its per-minute API limit." }, 429, {
      ...limitHeaders,
      "Retry-After": String(resetSeconds),
    });
  }

  await database
    .from("affiliate_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", key.id)
    .is("revoked_at", null);

  const result = await getAffiliateEligibleGames(database);
  if (!result.ok) return json({ error: "The eligible game catalog is temporarily unavailable." }, 503, limitHeaders);

  let canonicalOrigin: string;
  try {
    canonicalOrigin = new URL(siteUrl).origin;
  } catch {
    return json({ error: "The public PlayThox URL is not configured." }, 503, limitHeaders);
  }

  return json({
    data: result.games,
    meta: {
      apiVersion: "1",
      count: result.games.length,
      generatedAt: new Date().toISOString(),
      playthoxOrigin: canonicalOrigin,
    },
  }, 200, limitHeaders);
}
