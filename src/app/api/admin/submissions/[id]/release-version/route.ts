import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { isPublicGameBuildBucket, removeStaticGameObjects, uploadStaticGameBuild } from "@/lib/game-build-deploy";
import { scanAndSanitizeGameArchive } from "@/lib/game-ad-policy";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { getGameBuildBucket, getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";
import { scheduleDeveloperNotice } from "@/lib/email-notifications";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f-]{36}\.zip$/i;
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://gamez-psi.vercel.app";

function validSignedDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value && value <= new Date().toISOString().slice(0, 10);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return adminJson({ error: "Request origin could not be verified." }, 403);
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid version submission reference." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send a complete version release record." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send a complete version release record." }, 400);
  }
  const values = body as Record<string, unknown>;
  const agreementReference = typeof values.agreementReference === "string" ? values.agreementReference.trim() : "";
  const signedAt = values.agreementSignedAt;
  const hostingNotes = typeof values.hostingNotes === "string" ? values.hostingNotes.trim() : "";
  if (agreementReference.length < 3 || agreementReference.length > 120 || /^https?:\/\//i.test(agreementReference)) {
    return adminJson({ error: "Enter an internal agreement record ID or name, not a public document link." }, 400);
  }
  if (!validSignedDate(signedAt)) return adminJson({ error: "Enter a valid agreement signing date that is not in the future." }, 400);
  if (hostingNotes.length < 20 || hostingNotes.length > 1000) {
    return adminJson({ error: "Record at least 20 characters of hosting and safety review notes." }, 400);
  }
  if (values.agreementConfirmed !== true || values.hostingConfirmed !== true) {
    return adminJson({ error: "Confirm the signed agreement and separately verified hosting before releasing this version." }, 400);
  }

  let siteOrigin: string;
  let requestOrigin: string;
  try {
    siteOrigin = new URL(siteUrl).origin;
    requestOrigin = new URL(request.url).origin;
  } catch {
    return adminJson({ error: "The PlayThox site URL is not configured safely." }, 503);
  }

  const { data: submission, error: submissionError } = await reviewer.database
    .from("game_submissions")
    .select("id,title,developer_email,developer_user_id,target_published_game_id,status,released_at,source_type,source_url,build_object_path,uploaded_file_name")
    .eq("id", id)
    .maybeSingle();
  if (submissionError) return adminJson({ error: "Could not verify this version submission." }, 503);
  if (!submission || !submission.target_published_game_id) return adminJson({ error: "This is not a game version update." }, 404);
  if (submission.status !== "approved" || submission.released_at) {
    return adminJson({ error: "Only an approved, unreleased version update can be released." }, 409);
  }

  const { data: game, error: gameError } = await reviewer.database
    .from("published_games")
    .select("id,slug,title,developer_user_id,is_published,license_status,archived_at,current_version_number")
    .eq("id", submission.target_published_game_id)
    .maybeSingle();
  if (gameError) return adminJson({ error: "Could not verify the existing project before releasing this version." }, 503);
  if (!game || !game.is_published || game.license_status !== "signed" || game.archived_at || game.developer_user_id !== submission.developer_user_id) {
    return adminJson({ error: "The current project is not live under its signed release, or this version no longer belongs to it." }, 409);
  }

  const hostingVerifiedBy = reviewer.user.email?.trim() ?? "";
  if (hostingVerifiedBy.length < 3 || hostingVerifiedBy.length > 254) {
    return adminJson({ error: "The reviewer account needs a verified email before a release can be recorded." }, 403);
  }

  let launchUrl = "";
  let removedAdScripts = 0;
  let uploadedBuild: { bucket: string; objectPaths: string[] } | null = null;
  if (submission.source_type === "hosted") {
    launchUrl = safeGameLaunchUrl(submission.source_url ?? "", siteOrigin) ?? "";
    if (!launchUrl || isGamezOrigin(launchUrl, [siteOrigin, requestOrigin])) {
      return adminJson({ error: "The approved hosted URL must be HTTPS and served from a host separate from PlayThox." }, 400);
    }
  } else if (submission.source_type === "uploaded") {
    if (!submission.build_object_path || !incomingZipPattern.test(submission.build_object_path)) {
      return adminJson({ error: "The approved version does not have a valid private ZIP build." }, 409);
    }
    const buildBucket = getGameBuildBucket();
    if (!(await isPublicGameBuildBucket(reviewer.database, buildBucket))) {
      return adminJson({ error: "The separate public static game host is not configured safely." }, 503);
    }

    const { data: zipBlob, error: downloadError } = await reviewer.database.storage
      .from(getSubmissionBucket())
      .download(submission.build_object_path);
    if (downloadError || !zipBlob) return adminJson({ error: "The private ZIP could not be retrieved for safe deployment." }, 503);
    if (zipBlob.size < 1 || zipBlob.size > getMaximumZipBytes()) {
      return adminJson({ error: "The uploaded ZIP is empty or exceeds the configured upload limit." }, 400);
    }

    let scannedArchive: Awaited<ReturnType<typeof scanAndSanitizeGameArchive>>;
    try {
      scannedArchive = await scanAndSanitizeGameArchive(new Uint8Array(await zipBlob.arrayBuffer()));
    } catch {
      return adminJson({ error: "The ZIP could not be validated. Download it and replace it with a clean HTML5 archive." }, 400);
    }
    if (scannedArchive.findings.length > 0) {
      const detectedPaths = [...new Set(scannedArchive.findings.map((finding) => finding.path).filter((path): path is string => Boolean(path)))];
      return adminJson({ error: `Potential ad code remains in ${detectedPaths.join(", ")}. Remove the bundled, inline, or dynamic integration before releasing this version.` }, 409);
    }
    removedAdScripts = scannedArchive.removedScripts.length;
    if (removedAdScripts > 0) {
      const { error: sanitizeError } = await reviewer.database.storage.from(getSubmissionBucket()).upload(
        submission.build_object_path,
        Buffer.from(scannedArchive.archiveBytes),
        { contentType: "application/zip", upsert: true },
      );
      if (sanitizeError) return adminJson({ error: "A recognized ad script was found, but its sanitized ZIP could not be saved safely. Retry after checking storage." }, 503);
    }

    try {
      const releasePrefix = `releases/${randomUUID()}`;
      const deployed = await uploadStaticGameBuild(reviewer.database, buildBucket, releasePrefix, scannedArchive.files);
      const safeLaunchUrl = safeGameLaunchUrl(deployed.launchUrl, siteOrigin);
      if (!safeLaunchUrl || isGamezOrigin(safeLaunchUrl, [siteOrigin, requestOrigin])) {
        await removeStaticGameObjects(reviewer.database, deployed.bucket, deployed.objectPaths);
        return adminJson({ error: "The configured static game host is not a safe HTTPS origin separate from PlayThox." }, 503);
      }
      launchUrl = safeLaunchUrl;
      uploadedBuild = { bucket: deployed.bucket, objectPaths: deployed.objectPaths };
    } catch {
      return adminJson({ error: "The validated version could not be deployed. The live build is unchanged; retry after checking static game hosting." }, 503);
    }
  } else {
    return adminJson({ error: "This version uses an unsupported game source." }, 409);
  }

  const { data: publishedGame, error: publishError } = await reviewer.database.rpc("publish_published_game_version", {
    p_game_id: game.id,
    p_submission_id: submission.id,
    p_launch_url: launchUrl,
    p_agreement_reference: agreementReference,
    p_agreement_signed_at: signedAt,
    p_hosting_verified_by: hostingVerifiedBy,
    p_hosting_notes: hostingNotes,
  });

  if (publishError || !publishedGame) {
    if (uploadedBuild) await removeStaticGameObjects(reviewer.database, uploadedBuild.bucket, uploadedBuild.objectPaths);
    if (publishError?.code === "23505" || publishError?.code === "23514") {
      return adminJson({ error: "This version could not be released because the game or review status changed. Refresh the queue and try again." }, 409);
    }
    return adminJson({ error: "Could not record this release. Apply the latest PlayThox migration and retry." }, 503);
  }

  revalidateTag("published-games", { expire: 0 });
  scheduleDeveloperNotice({
    to: submission.developer_email,
    eventKey: `game-version:${submission.id}:published`,
    subject: `The new version of “${game.title}” is live on PlayThox`,
    heading: "Your game update is now live",
    message: `The approved update to “${game.title}” has been released. The new version is live on PlayThox, and the previous release remains recorded in version history.`,
    actionLabel: "Open your developer dashboard",
    actionPath: "/developers/dashboard",
  });
  return adminJson({ publishedGame, removedAdScripts });
}
