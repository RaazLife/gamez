import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { extractGameBuild, GameBuildArchiveError } from "@/lib/game-build-archive";
import { getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_READY_PREVIEWS = 5;
const PREVIEW_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid preview reference." }, 400);

  const database = developer.database;
  const now = new Date().toISOString();
  const { data: preview, error: previewError } = await database
    .from("game_preview_shares")
    .select("id,object_path")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("status", "pending_upload")
    .is("revoked_at", null)
    .gt("expires_at", now)
    .maybeSingle();
  if (previewError) return developerJson({ error: "Could not verify this preview upload." }, 503);
  if (!preview) return developerJson({ error: "This preview upload expired. Create a new preview link." }, 404);

  const bucket = getSubmissionBucket();
  const { data: archive, error: downloadError } = await database.storage.from(bucket).download(preview.object_path);
  if (downloadError || !archive) return developerJson({ error: "The ZIP upload has not finished. Please retry." }, 400);
  if (archive.size < 1 || archive.size > getMaximumZipBytes()) {
    await database.storage.from(bucket).remove([preview.object_path]);
    await database.from("game_preview_shares").delete().eq("id", preview.id).eq("developer_user_id", developer.user.id);
    return developerJson({ error: "The uploaded ZIP is empty or exceeds the 50 MB limit." }, 400);
  }

  try {
    extractGameBuild(new Uint8Array(await archive.arrayBuffer()));
  } catch (error) {
    await database.storage.from(bucket).remove([preview.object_path]);
    await database.from("game_preview_shares").delete().eq("id", preview.id).eq("developer_user_id", developer.user.id);
    const message = error instanceof GameBuildArchiveError
      ? error.message
      : "The ZIP could not be safely validated for a shareable preview.";
    return developerJson({ error: message }, 400);
  }

  const readyAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + PREVIEW_LIFETIME_MS).toISOString();
  const { data: readyPreview, error: updateError } = await database
    .from("game_preview_shares")
    .update({ status: "ready", ready_at: readyAt, expires_at: expiresAt })
    .eq("id", preview.id)
    .eq("developer_user_id", developer.user.id)
    .eq("status", "pending_upload")
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (updateError || !readyPreview) {
    await database.storage.from(bucket).remove([preview.object_path]);
    return developerJson({ error: "The preview link changed while it was being prepared. Create a new one." }, updateError ? 503 : 409);
  }

  const { data: activePreviews, error: activeError } = await database
    .from("game_preview_shares")
    .select("id,object_path")
    .eq("developer_user_id", developer.user.id)
    .eq("status", "ready")
    .is("revoked_at", null)
    .gt("expires_at", readyAt)
    .order("ready_at", { ascending: false })
    .limit(100);
  if (!activeError && activePreviews && activePreviews.length > MAX_READY_PREVIEWS) {
    const oldPreviews = activePreviews.slice(MAX_READY_PREVIEWS);
    await database.storage.from(bucket).remove(oldPreviews.map((item) => item.object_path));
    await database.from("game_preview_shares").delete().in("id", oldPreviews.map((item) => item.id));
  }

  return developerJson({ ok: true, expiresAt });
}
