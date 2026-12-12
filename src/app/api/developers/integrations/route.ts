import { createDeveloperApiKey, normalizeDeveloperApiOrigins, normalizeDeveloperIntegrationName } from "@/lib/developer-api-keys";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const integrationLimit = 10;
const integrationFields = "id,name,allowed_origins,status,created_at,updated_at";
const keyFields = "id,integration_id,key_type,key_prefix,created_at,last_used_at,revoked_at";

export async function GET() {
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { data: integrations, error: integrationError } = await developer.database
    .from("developer_api_integrations")
    .select(integrationFields)
    .eq("owner_user_id", developer.user.id)
    .order("created_at", { ascending: false })
    .limit(integrationLimit);
  if (integrationError) return developerJson({ error: "API integrations are not ready. Apply the latest PlayThox migration and retry." }, 503);

  const integrationIds = (integrations ?? []).map((integration) => integration.id);
  let keys: Array<Record<string, unknown>> = [];
  if (integrationIds.length > 0) {
    const { data, error } = await developer.database
      .from("developer_api_keys")
      .select(keyFields)
      .in("integration_id", integrationIds)
      .order("created_at", { ascending: false });
    if (error) return developerJson({ error: "API key records are not ready. Apply the latest PlayThox migration and retry." }, 503);
    keys = (data ?? []) as Array<Record<string, unknown>>;
  }

  return developerJson({
    integrations: (integrations ?? []).map((integration) => ({
      id: integration.id,
      name: integration.name,
      allowedOrigins: integration.allowed_origins,
      status: integration.status,
      createdAt: integration.created_at,
      updatedAt: integration.updated_at,
      keys: keys.filter((key) => key.integration_id === integration.id).map((key) => ({
        id: key.id,
        type: key.key_type,
        prefix: key.key_prefix,
        createdAt: key.created_at,
        lastUsedAt: key.last_used_at,
        revokedAt: key.revoked_at,
      })),
    })),
    limits: { integrations: integrationLimit, originsPerIntegration: 10, requestsPerMinute: 120 },
  });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Send a valid integration name and website origins." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Send a valid integration name and website origins." }, 400);
  }

  const values = body as Record<string, unknown>;
  const name = normalizeDeveloperIntegrationName(values.name);
  if (!name) return developerJson({ error: "Integration names must be between 2 and 80 characters." }, 400);
  const normalizedOrigins = normalizeDeveloperApiOrigins(values.allowedOrigins);
  if (!normalizedOrigins.ok) return developerJson({ error: normalizedOrigins.error }, 400);

  const { count, error: countError } = await developer.database
    .from("developer_api_integrations")
    .select("id", { count: "exact", head: true })
    .eq("owner_user_id", developer.user.id)
    .eq("status", "active");
  if (countError) return developerJson({ error: "Could not check your integration limit. Please retry." }, 503);
  if ((count ?? 0) >= integrationLimit) return developerJson({ error: `You can create up to ${integrationLimit} active integrations.` }, 409);

  const { data: integration, error: createError } = await developer.database
    .from("developer_api_integrations")
    .insert({
      owner_user_id: developer.user.id,
      name,
      allowed_origins: normalizedOrigins.origins,
    })
    .select(integrationFields)
    .single();
  if (createError || !integration) return developerJson({ error: "Could not create this integration. Apply the latest PlayThox migration and retry." }, 503);

  const generatedKeys = [createDeveloperApiKey("publishable"), createDeveloperApiKey("secret")];
  const { data: savedKeys, error: keyError } = await developer.database
    .from("developer_api_keys")
    .insert(generatedKeys.map((key) => ({
      integration_id: integration.id,
      key_type: key.keyType,
      key_hash: key.keyHash,
      key_prefix: key.keyPrefix,
    })))
    .select("id,integration_id,key_type,key_prefix,created_at");

  if (keyError || !savedKeys || savedKeys.length !== generatedKeys.length) {
    await developer.database.from("developer_api_integrations").delete().eq("id", integration.id).eq("owner_user_id", developer.user.id);
    return developerJson({ error: "Could not securely issue integration keys. Please retry." }, 503);
  }

  const tokenByType = new Map(generatedKeys.map((key) => [key.keyType, key.token]));
  return developerJson({
    integration: {
      id: integration.id,
      name: integration.name,
      allowedOrigins: integration.allowed_origins,
      status: integration.status,
      createdAt: integration.created_at,
      updatedAt: integration.updated_at,
      keys: savedKeys.map((key) => ({
        id: key.id,
        type: key.key_type,
        prefix: key.key_prefix,
        createdAt: key.created_at,
        token: tokenByType.get(key.key_type),
      })),
    },
    notice: "Copy both keys now. Full keys are shown only once; rotate a lost or exposed key to replace it.",
  }, 201);
}
