import { randomUUID } from "node:crypto";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { scheduleAdminNotice, scheduleDeveloperNotice } from "@/lib/email-notifications";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import { getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";
import { scanAndSanitizeGameArchive } from "@/lib/game-ad-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;

type RouteContext = { params: Promise<{ id: string }> };

type RollbackBody = { versionNumber?: unknown; rightsConfirmed?: unknown; adsPolicyConfirmed?: unknown };

export async function POST(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  let body: RollbackBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return developerJson({ error: "Choose a previous released version to submit for review." }, 400);
    }
    body = parsed as RollbackBody;
  } catch {
    return developerJson({ error: "Choose a previous released version to submit for review." }, 400);
  }

  const versionNumber = body.versionNumber;
  if (!Number.isSafeInteger(versionNumber) || typeof versionNumber !== "number" || versionNumber < 1) {
    return developerJson({ error: "Choose a valid version from this game's release history." }, 400);
  }
  if (body.rightsConfirmed !== true) {
    return developerJson({ error: "Confirm that you have authority to request restoring this previously released build." }, 400);
  }
  if (body.adsPolicyConfirmed !== true) {
    return developerJson({ error: "Confirm that the restored release contains no third-party ad code and that PlayThox house promotions may appear in or around the player." }, 400);
  }

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id,slug,title,genre,kicker,description,controls,developer_name,developer_url,cover_url,developer_user_id,is_published,license_status,archived_at,current_version_number")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (gameError) return developerJson({ error: "Could not verify the live project's ownership and release status." }, 503);
  if (!game) return developerJson({ error: "Choose a live, signed game from your developer account." }, 404);
  if (versionNumber >= game.current_version_number) {
    return developerJson({ error: "Choose a version older than the one currently live." }, 400);
  }

  const { data: version, error: versionError } = await developer.database
    .from("published_game_versions")
    .select("id,submission_id,version_number,source_type,launch_url")
    .eq("game_id", game.id)
    .eq("version_number", versionNumber)
    .maybeSingle();
  if (versionError) return developerJson({ error: "Could not load the selected release history." }, 503);
  if (!version) return developerJson({ error: "That version is not in this game's saved release history." }, 404);

  const { data: originalSubmission, error: originalError } = await developer.database
    .from("game_submissions")
    .select("id,developer_user_id,source_type,build_object_path,uploaded_file_name")
    .eq("id", version.submission_id)
    .maybeSingle();
  if (originalError) return developerJson({ error: "Could not load the private source record for this release." }, 503);
  if (
    !originalSubmission ||
    originalSubmission.developer_user_id !== developer.user.id ||
    originalSubmission.source_type !== version.source_type
  ) {
    return developerJson({ error: "The selected release does not have a source record available to your verified account." }, 409);
  }

  const { data: openRequest, error: openRequestError } = await developer.database
    .from("game_submissions")
    .select("id")
    .eq("target_published_game_id", game.id)
    .is("released_at", null)
    .in("status", ["pending", "reviewing", "approved"])
    .limit(1)
    .maybeSingle();
  if (openRequestError) return developerJson({ error: "Could not check for an existing version review request." }, 503);
  if (openRequest) {
    return developerJson({ error: "A version update or rollback is already waiting for review or release for this game." }, 409);
  }

  let siteOrigin: string;
  let requestOrigin: string;
  try {
    siteOrigin = new URL(siteUrl).origin;
    requestOrigin = new URL(request.url).origin;
  } catch {
    return developerJson({ error: "The PlayThox site URL is not configured safely." }, 503);
  }

  let sourceUrl: string | null = null;
  let buildObjectPath: string | null = null;
  let uploadedFileName: string | null = null;
  const submissionBucket = getSubmissionBucket();
  let removedAdScripts = 0;

  if (version.source_type === "hosted") {
    sourceUrl = safeGameLaunchUrl(version.launch_url, siteOrigin);
    if (!sourceUrl || isGamezOrigin(sourceUrl, [siteOrigin, requestOrigin])) {
      return developerJson({ error: "The selected hosted release is no longer a valid public HTTPS URL." }, 409);
    }
  } else if (version.source_type === "uploaded") {
    if (!originalSubmission.build_object_path || !incomingZipPattern.test(originalSubmission.build_object_path)) {
      return developerJson({ error: "The selected release does not have a valid private ZIP source archive." }, 409);
    }

    const { data: archive, error: archiveError } = await developer.database.storage
      .from(submissionBucket)
      .download(originalSubmission.build_object_path);
    if (archiveError || !archive) return developerJson({ error: "The selected version's private source ZIP is unavailable." }, 503);
    const maximumBytes = getMaximumZipBytes();
    if (archive.size < 1 || archive.size > maximumBytes) {
      return developerJson({ error: "The selected source ZIP is empty or exceeds the current upload limit." }, 409);
    }

    let scannedArchive: Awaited<ReturnType<typeof scanAndSanitizeGameArchive>>;
    try {
      scannedArchive = await scanAndSanitizeGameArchive(new Uint8Array(await archive.arrayBuffer()));
    } catch {
      return developerJson({ error: "The saved version's source archive could not be validated for release review." }, 409);
    }
    if (scannedArchive.findings.length > 0) {
      const detectedPaths = [...new Set(scannedArchive.findings.map((finding) => finding.path).filter((path): path is string => Boolean(path)))];
      return developerJson({
        error: `Potential ad code remains in ${detectedPaths.join(", ")}. Recognized standalone provider script tags were removed automatically, but this older release cannot be rolled back until bundled, inline, or dynamic ad code is removed.`,
      }, 409);
    }
    removedAdScripts = scannedArchive.removedScripts.length;

    buildObjectPath = `incoming/${randomUUID()}.zip`;
    uploadedFileName = typeof originalSubmission.uploaded_file_name === "string" && originalSubmission.uploaded_file_name.trim()
      ? `rollback-v${version.version_number}-${originalSubmission.uploaded_file_name.trim().replace(/[^\w .()-]/g, "_").slice(0, 96)}`.slice(0, 120)
      : `rollback-version-${version.version_number}.zip`;
    const { error: copyError } = await developer.database.storage
      .from(submissionBucket)
      .upload(buildObjectPath, Buffer.from(scannedArchive.archiveBytes), { contentType: "application/zip", upsert: false });
    if (copyError) return developerJson({ error: "The previous version could not be copied into a private review submission." }, 503);
  } else {
    return developerJson({ error: "The selected version uses an unsupported source type." }, 409);
  }

  const { data: submission, error: insertError } = await developer.database
    .from("game_submissions")
    .insert({
      developer_user_id: developer.user.id,
      target_published_game_id: game.id,
      rollback_target_version_number: version.version_number,
      title: game.title,
      developer_name: game.developer_name,
      developer_email: developer.user.email,
      developer_url: game.developer_url,
      genre: game.genre,
      kicker: game.kicker,
      description: game.description,
      controls: game.controls,
      cover_url: game.cover_url,
      source_type: version.source_type,
      build_method: version.source_type === "uploaded" ? "zip_upload" : "hosted_url",
      source_url: sourceUrl,
      build_object_path: buildObjectPath,
      uploaded_file_name: uploadedFileName,
      rights_confirmed: true,
      ads_policy_confirmed: body.adsPolicyConfirmed === true,
      status: "pending",
    })
    .select("id")
    .single();

  if (insertError || !submission) {
    if (buildObjectPath) await developer.database.storage.from(submissionBucket).remove([buildObjectPath]);
    if (insertError?.code === "23505") {
      return developerJson({ error: "A version update or rollback was submitted at the same time. Refresh the dashboard and try again." }, 409);
    }
    return developerJson({ error: "Could not submit the rollback for review. Apply the latest PlayThox migration and retry." }, 503);
  }

  const eventId = randomUUID();
  scheduleDeveloperNotice({
    to: developer.user.email,
    eventKey: `game-rollback:${submission.id}:requested:${eventId}`,
    subject: `Your request to restore version ${version.version_number} of “${game.title}” is in review`,
    heading: "Your previous version is waiting for review",
    message: `We received your request to restore version ${version.version_number} of “${game.title}”. The current live version remains unchanged until the review team approves the request and separately releases it as a new version.`,
    actionLabel: "View your developer dashboard",
    actionPath: "/developers/dashboard",
  });
  scheduleAdminNotice({
    eventKey: `game-rollback:${submission.id}:admin-review:${eventId}`,
    subject: `Rollback review requested: “${game.title}” to version ${version.version_number}`,
    heading: "A developer requested a version rollback",
    message: `${game.developer_name} requested that “${game.title}” be restored to its previously released version ${version.version_number}. Review the private build or hosted release; the current live version will remain unchanged until the request is approved and separately released.`,
    actionLabel: "Open the admin review queue",
    actionPath: "/admin",
  });

  return developerJson({ id: submission.id, status: "pending", rollbackTargetVersionNumber: version.version_number, removedAdScripts }, 201);
}
