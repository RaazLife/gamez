import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid draft reference." }, 400);

  const { data: draft, error: draftError } = await developer.database
    .from("developer_game_drafts")
    .select("id,build_object_path")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .maybeSingle();
  if (draftError) return developerJson({ error: "Could not load this saved draft." }, 503);
  if (!draft) return developerJson({ error: "This draft is not available in your developer account." }, 404);

  const path = typeof draft.build_object_path === "string" ? draft.build_object_path : "";
  if (path) {
    const { error: storageError } = await developer.database.storage.from(getSubmissionBucket()).remove([path]);
    if (storageError) return developerJson({ error: "The draft build could not be removed. Please retry." }, 503);
  }

  const { data: deletedDraft, error: deleteError } = await developer.database
    .from("developer_game_drafts")
    .delete()
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .select("id")
    .maybeSingle();
  if (deleteError) return developerJson({ error: "Could not delete this saved draft." }, 503);
  if (!deletedDraft) return developerJson({ error: "This draft changed while it was being deleted. Refresh and retry." }, 409);

  if (path) {
    const { error: ticketError } = await developer.database
      .from("game_submission_upload_tickets")
      .delete()
      .eq("object_path", path)
      .eq("developer_user_id", developer.user.id);
    if (ticketError) console.warn("[developer-draft] removed a draft but could not remove its expired upload ticket.");
  }

  return developerJson({ ok: true });
}
