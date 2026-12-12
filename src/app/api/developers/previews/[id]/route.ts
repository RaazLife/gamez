import { developerJson, requireDeveloperAccount } from "@/lib/developer-auth";
import { getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);

  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid preview reference." }, 400);

  const database = developer.database;
  const { data: preview, error: previewError } = await database
    .from("game_preview_shares")
    .select("id,object_path,revoked_at")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .maybeSingle();

  if (previewError) return developerJson({ error: "Could not verify preview ownership." }, 503);
  if (!preview) return developerJson({ error: "This preview link was not found." }, 404);

  let revokedAt = typeof preview.revoked_at === "string" ? preview.revoked_at : null;
  if (!revokedAt) {
    const now = new Date().toISOString();
    const { data: revokedPreview, error: revokeError } = await database
      .from("game_preview_shares")
      .update({ revoked_at: now })
      .eq("id", id)
      .eq("developer_user_id", developer.user.id)
      .is("revoked_at", null)
      .select("revoked_at")
      .maybeSingle();

    if (revokeError) return developerJson({ error: "Could not revoke this preview link." }, 503);
    revokedAt = typeof revokedPreview?.revoked_at === "string" ? revokedPreview.revoked_at : null;

    if (!revokedAt) {
      const { data: currentPreview, error: currentError } = await database
        .from("game_preview_shares")
        .select("revoked_at")
        .eq("id", id)
        .eq("developer_user_id", developer.user.id)
        .maybeSingle();
      if (currentError) return developerJson({ error: "Could not confirm preview revocation." }, 503);
      if (!currentPreview) return developerJson({ error: "This preview link was not found." }, 404);
      revokedAt = typeof currentPreview.revoked_at === "string" ? currentPreview.revoked_at : null;
      if (!revokedAt) return developerJson({ error: "This preview link could not be revoked. Please retry." }, 409);
    }
  }

  // The private database flag blocks new page and archive requests immediately;
  // removing the ZIP is best-effort cleanup and does not affect revocation success.
  await database.storage.from(getSubmissionBucket()).remove([preview.object_path]);
  return developerJson({ ok: true, revokedAt });
}
