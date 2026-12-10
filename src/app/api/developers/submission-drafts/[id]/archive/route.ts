import { developerJson, developerResponseHeaders, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { extractGameBuild, GameBuildArchiveError } from "@/lib/game-build-archive";
import { getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid draft reference." }, 400);

  const { data: draft, error: draftError } = await developer.database
    .from("developer_game_drafts")
    .select("build_object_path,uploaded_file_name")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .maybeSingle();
  if (draftError) return developerJson({ error: "Could not load the saved draft build." }, 503);
  if (!draft || typeof draft.build_object_path !== "string" || !incomingZipPattern.test(draft.build_object_path)) {
    return developerJson({ error: "This draft does not have an uploaded build to load." }, 404);
  }

  const { data: archive, error: archiveError } = await developer.database.storage
    .from(getSubmissionBucket())
    .download(draft.build_object_path);
  if (archiveError || !archive) return developerJson({ error: "The saved ZIP could not be loaded. Save the draft build again." }, 503);
  if (archive.size < 1 || archive.size > getMaximumZipBytes()) {
    return developerJson({ error: "The saved ZIP is empty or exceeds the configured upload limit." }, 400);
  }

  try {
    extractGameBuild(new Uint8Array(await archive.arrayBuffer()));
  } catch (error) {
    if (error instanceof GameBuildArchiveError) return developerJson({ error: error.message }, 400);
    return developerJson({ error: "The saved ZIP could not be validated for editing." }, 400);
  }

  const fileName = typeof draft.uploaded_file_name === "string"
    ? draft.uploaded_file_name.replace(/[^\w .()-]/g, "_").slice(0, 120)
    : "game-draft.zip";
  return new Response(archive, {
    headers: {
      ...developerResponseHeaders,
      "Content-Type": "application/zip",
      "Content-Length": String(archive.size),
      "Content-Disposition": `inline; filename="${fileName || "game-draft.zip"}"`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
