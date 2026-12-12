import { createAffiliateApiKey, normalizeAffiliateApiKeyName } from "@/lib/affiliate-api-keys";
import { affiliateJson, requireAffiliateAccount } from "@/lib/affiliate-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const keyFields = "id,name,key_prefix,created_at,last_used_at,revoked_at";
const keyHistoryLimit = 50;

export async function GET() {
  const affiliate = await requireAffiliateAccount();
  if (!affiliate.ok) return affiliateJson({ error: affiliate.error }, affiliate.status);

  const { data, error } = await affiliate.database
    .from("affiliate_api_keys")
    .select(keyFields)
    .eq("affiliate_user_id", affiliate.user.id)
    .order("created_at", { ascending: false })
    .limit(keyHistoryLimit);
  if (error) return affiliateJson({ error: "Affiliate API keys are unavailable. Apply the latest PlayThox migration and retry." }, 503);

  return affiliateJson({
    keys: (data ?? []).map((key) => ({
      id: key.id,
      name: key.name,
      prefix: key.key_prefix,
      createdAt: key.created_at,
      lastUsedAt: key.last_used_at,
      revokedAt: key.revoked_at,
    })),
    limits: { activeKeys: 5, requestsPerMinute: 120 },
  });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return affiliateJson({ error: "Request origin could not be verified." }, 403);

  const affiliate = await requireAffiliateAccount();
  if (!affiliate.ok) return affiliateJson({ error: affiliate.error }, affiliate.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return affiliateJson({ error: "Send a valid API key name." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return affiliateJson({ error: "Send a valid API key name." }, 400);
  }

  const name = normalizeAffiliateApiKeyName((body as Record<string, unknown>).name);
  if (!name) return affiliateJson({ error: "API key names must be between 2 and 60 characters." }, 400);

  const generatedKey = createAffiliateApiKey();
  const { data, error } = await affiliate.database.rpc("create_affiliate_api_key", {
    p_affiliate_user_id: affiliate.user.id,
    p_name: name,
    p_key_hash: generatedKey.keyHash,
    p_key_prefix: generatedKey.keyPrefix,
  });
  if (error) {
    if (error.code === "P0001") return affiliateJson({ error: "You can have up to 5 active API keys. Revoke one before creating another." }, 409);
    if (error.code === "P0002") return affiliateJson({ error: "This affiliate account is not active." }, 403);
    if (error.code === "22023") return affiliateJson({ error: "This API key request is invalid." }, 400);
    return affiliateJson({ error: "Could not securely issue this API key. Apply the latest PlayThox migration and retry." }, 503);
  }

  const savedKey = Array.isArray(data) ? data[0] as Record<string, unknown> | undefined : undefined;
  if (!savedKey || typeof savedKey.id !== "string") {
    return affiliateJson({ error: "The API key could not be confirmed. Refresh your dashboard before retrying." }, 503);
  }

  return affiliateJson({
    key: {
      id: savedKey.id,
      name: savedKey.name,
      prefix: savedKey.key_prefix,
      createdAt: savedKey.created_at,
      token: generatedKey.token,
    },
    notice: "Copy this key now. Its full value is stored only as a one-way hash and will not be shown again.",
  }, 201);
}
