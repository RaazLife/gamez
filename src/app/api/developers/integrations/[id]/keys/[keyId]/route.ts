import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(request: Request, context: { params: Promise<{ id: string; keyId: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id, keyId } = await context.params;
  if (!idPattern.test(id) || !idPattern.test(keyId)) return developerJson({ error: "Integration key not found." }, 404);

  const { data, error } = await developer.database
    .from("developer_api_integrations")
    .select("id")
    .eq("id", id)
    .eq("owner_user_id", developer.user.id)
    .maybeSingle();
  if (error) return developerJson({ error: "Could not verify integration ownership. Please retry." }, 503);
  if (!data) return developerJson({ error: "Integration key not found." }, 404);

  const revokedAt = new Date().toISOString();
  const { data: key, error: revokeError } = await developer.database
    .from("developer_api_keys")
    .update({ revoked_at: revokedAt })
    .eq("id", keyId)
    .eq("integration_id", id)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (revokeError) return developerJson({ error: "Could not revoke this key. Please retry." }, 503);
  if (!key) return developerJson({ error: "Integration key not found or already revoked." }, 404);

  return developerJson({ ok: true, revokedAt });
}
