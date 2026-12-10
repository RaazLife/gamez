import { adminJson, adminResponseHeaders, requireAdmin } from "@/lib/admin-auth";
import { extractGameBuild, GameBuildArchiveError } from "@/lib/game-build-archive";
import { getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f-]{36}\.zip$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid submission reference." }, 400);

  const { data: submission, error } = await reviewer.database
    .from("game_submissions")
    .select("source_type,build_object_path,uploaded_file_name")
    .eq("id", id)
    .maybeSingle();
  if (error) return adminJson({ error: "Could not load this submission." }, 503);
  if (!submission || submission.source_type !== "uploaded" || !submission.build_object_path) {
    return adminJson({ error: "No uploaded ZIP is attached to this submission." }, 404);
  }
  if (!incomingZipPattern.test(submission.build_object_path)) {
    return adminJson({ error: "The stored build path is invalid." }, 400);
  }

  const { data: archive, error: downloadError } = await reviewer.database.storage
    .from(getSubmissionBucket())
    .download(submission.build_object_path);
  if (downloadError || !archive) return adminJson({ error: "The private build could not be loaded for preview." }, 503);
  if (archive.size < 1 || archive.size > getMaximumZipBytes()) {
    return adminJson({ error: "The build archive is empty or exceeds the allowed upload size." }, 400);
  }

  try {
    extractGameBuild(new Uint8Array(await archive.arrayBuffer()));
  } catch (cause) {
    if (cause instanceof GameBuildArchiveError) return adminJson({ error: cause.message }, 400);
    return adminJson({ error: "This ZIP could not be validated for preview." }, 400);
  }

  const filename = typeof submission.uploaded_file_name === "string"
    ? submission.uploaded_file_name.replace(/[^\w .()-]/g, "_").slice(0, 120)
    : "game-build.zip";
  return new Response(archive, {
    headers: {
      ...adminResponseHeaders,
      "Content-Type": "application/zip",
      "Content-Length": String(archive.size),
      "Content-Disposition": `inline; filename="${filename || "game-build.zip"}"`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
