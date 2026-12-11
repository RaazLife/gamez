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
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id,developer_user_id,is_published,license_status,source_type")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .maybeSingle();
  if (gameError) return developerJson({ error: "Could not verify ownership of this published game." }, 503);
  if (!game) return developerJson({ error: "Choose a live game from your approved developer account." }, 404);

  const { data: version, error: versionError } = await developer.database
    .from("published_game_versions")
    .select("submission_id,source_type,version_number")
    .eq("game_id", game.id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (versionError) return developerJson({ error: "Could not load the latest released build record." }, 503);
  if (!version || version.source_type !== game.source_type) {
    return developerJson({ error: "The latest release history does not match this game's live build." }, 409);
  }
  if (version.source_type !== "uploaded") {
    return developerJson({ error: "The current live version is hosted externally and has no PlayThox ZIP source to edit." }, 409);
  }

  const { data: submission, error: submissionError } = await developer.database
    .from("game_submissions")
    .select("build_object_path,uploaded_file_name,source_type,developer_user_id")
    .eq("id", version.submission_id)
    .maybeSingle();
  if (submissionError) return developerJson({ error: "Could not load the latest uploaded source record." }, 503);
  if (!submission || submission.source_type !== "uploaded" || submission.developer_user_id !== developer.user.id || !submission.build_object_path) {
    return developerJson({ error: "The latest release does not have an editable uploaded ZIP attached." }, 404);
  }
  if (!incomingZipPattern.test(submission.build_object_path)) {
    return developerJson({ error: "The stored source archive path is invalid." }, 400);
  }

  const bucket = getSubmissionBucket();
  const { data: archive, error: archiveError } = await developer.database.storage
    .from(bucket)
    .download(submission.build_object_path);
  if (archiveError || !archive) return developerJson({ error: "The private source ZIP could not be loaded." }, 503);
  if (archive.size < 1 || archive.size > getMaximumZipBytes()) {
    return developerJson({ error: "The saved source ZIP is empty or exceeds the configured upload limit." }, 400);
  }

  try {
    extractGameBuild(new Uint8Array(await archive.arrayBuffer()));
  } catch (error) {
    if (error instanceof GameBuildArchiveError) return developerJson({ error: error.message }, 400);
    return developerJson({ error: "The saved source ZIP could not be validated for editing." }, 400);
  }

  const filename = typeof submission.uploaded_file_name === "string"
    ? submission.uploaded_file_name.replace(/[^\w .()-]/g, "_").slice(0, 120)
    : "latest-game-build.zip";
  return new Response(archive, {
    headers: {
      ...developerResponseHeaders,
      "Content-Type": "application/zip",
      "Content-Length": String(archive.size),
      "Content-Disposition": `inline; filename="${filename || "latest-game-build.zip"}"`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
