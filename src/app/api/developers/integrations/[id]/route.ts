import { normalizeDeveloperApiOrigins, normalizeDeveloperIntegrationName } from "@/lib/developer-api-keys";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!idPattern.test(id)) return developerJson({ error: "Integration not found." }, 404);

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

  const { data, error } = await developer.database
    .from("developer_api_integrations")
    .update({ name, allowed_origins: normalizedOrigins.origins, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("owner_user_id", developer.user.id)
    .eq("status", "active")
    .select("id,name,allowed_origins,status,created_at,updated_at")
    .maybeSingle();
  if (error) return developerJson({ error: "Could not update this integration. Please retry." }, 503);
  if (!data) return developerJson({ error: "Integration not found or already revoked." }, 404);

  return developerJson({
    integration: {
      id: data.id,
      name: data.name,
      allowedOrigins: data.allowed_origins,
      status: data.status,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    },
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!idPattern.test(id)) return developerJson({ error: "Integration not found." }, 404);

  const revokedAt = new Date().toISOString();
  const { data, error } = await developer.database
    .from("developer_api_integrations")
    .update({ status: "revoked", updated_at: revokedAt })
    .eq("id", id)
    .eq("owner_user_id", developer.user.id)
    .eq("status", "active")
    .select("id")
    .maybeSingle();
  if (error) return developerJson({ error: "Could not revoke this integration. Please retry." }, 503);
  if (!data) return developerJson({ error: "Integration not found or already revoked." }, 404);

  const { error: keyError } = await developer.database
    .from("developer_api_keys")
    .update({ revoked_at: revokedAt })
    .eq("integration_id", id)
    .is("revoked_at", null);
  if (keyError) return developerJson({ error: "The integration is disabled, but key cleanup needs support attention." }, 503);

  return developerJson({ ok: true, revokedAt });
}
