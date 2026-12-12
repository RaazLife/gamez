import { NextResponse } from "next/server";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { siteUrl } from "@/lib/games";
import { scheduleAdminNotice, scheduleDeveloperNotice } from "@/lib/email-notifications";
import { getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";
import { MAX_BUILDER_ZIP_BYTES } from "@/lib/game-builder";
import { scanAndSanitizeGameArchive } from "@/lib/game-ad-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id,slug,title,genre,kicker,description,controls,developer_name,developer_url,cover_url,developer_user_id,source_submission_id,is_published,license_status")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .maybeSingle();
  if (gameError) return developerJson({ error: "Could not verify this project's ownership and release status." }, 503);
  if (!game) return developerJson({ error: "Only a live, signed game in your verified account can receive a version update." }, 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Send a valid version update." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Send a valid version update." }, 400);
  }
  const values = body as Record<string, unknown>;
  if (values.rightsConfirmed !== true) {
    return developerJson({ error: "Confirm that you have authority to submit this version for review." }, 400);
  }
  if (values.adsPolicyConfirmed !== true) {
    return developerJson({ error: "Confirm that third-party ad code has been removed and that PlayThox house promotions may appear in or around the player." }, 400);
  }
  const draftId = typeof values.draftId === "string" ? values.draftId.trim() : "";
  if (draftId && !uuidPattern.test(draftId)) return developerJson({ error: "The saved version draft reference is invalid." }, 400);

  let savedDraft: { id: string; build_object_path: string | null } | null = null;
  if (draftId) {
    const { data: draft, error: draftError } = await developer.database
      .from("developer_game_drafts")
      .select("id,kind,target_published_game_id,build_object_path")
      .eq("id", draftId)
      .eq("developer_user_id", developer.user.id)
      .maybeSingle();
    if (draftError) return developerJson({ error: "Could not verify the saved version draft. Please retry." }, 503);
    if (!draft || draft.kind !== "version_update" || draft.target_published_game_id !== game.id) {
      return developerJson({ error: "This saved draft is not available for the selected game." }, 404);
    }
    savedDraft = { id: draft.id, build_object_path: draft.build_object_path };
  }

  const buildObjectPath = typeof values.buildObjectPath === "string" ? values.buildObjectPath.trim() : "";
  const sourceUrlInput = typeof values.sourceUrl === "string" ? values.sourceUrl.trim() : "";
  const sourceType = buildObjectPath ? "uploaded" : "hosted";
  let sourceUrl: string | null = null;
  let ticketId: string | null = null;
  let uploadedFileName: string | null = null;
  let removedAdScriptsCount = 0;
  let siteOrigin: string;
  let requestOrigin: string;
  try {
    siteOrigin = new URL(siteUrl).origin;
    requestOrigin = new URL(request.url).origin;
  } catch {
    return developerJson({ error: "The PlayThox site URL is not configured safely." }, 503);
  }

  if (sourceType === "hosted") {
    if (!sourceUrlInput) return developerJson({ error: "Enter the new public HTTPS game URL." }, 400);
    sourceUrl = safeGameLaunchUrl(sourceUrlInput, siteOrigin);
    if (!sourceUrl || isGamezOrigin(sourceUrl, [siteOrigin, requestOrigin])) {
      return developerJson({ error: "Use a public HTTPS game URL on a separate host, not the PlayThox site origin." }, 400);
    }
  } else {
    if (!incomingZipPattern.test(buildObjectPath)) return developerJson({ error: "The uploaded ZIP could not be verified. Upload it again." }, 400);

    const { data: ticket, error: ticketError } = await developer.database
      .from("game_submission_upload_tickets")
      .select("id,original_file_name,expires_at,used_at,developer_user_id")
      .eq("object_path", buildObjectPath)
      .eq("developer_user_id", developer.user.id)
      .maybeSingle();
    if (ticketError || !ticket || ticket.used_at || Date.parse(ticket.expires_at) <= Date.now()) {
      return developerJson({ error: "The private upload link expired or was already used. Upload the ZIP again." }, 400);
    }

    const [folder, fileName] = buildObjectPath.split("/");
    const { data: objects, error: listError } = await developer.database.storage
      .from(getSubmissionBucket())
      .list(folder, { search: fileName });
    if (listError || !objects?.some((object) => object.name === fileName)) {
      return developerJson({ error: "The ZIP upload has not finished. Please retry." }, 400);
    }

    const submissionBucket = getSubmissionBucket();
    const { data: uploadedArchive, error: downloadError } = await developer.database.storage
      .from(submissionBucket)
      .download(buildObjectPath);
    if (downloadError || !uploadedArchive || uploadedArchive.size < 1 || uploadedArchive.size > MAX_BUILDER_ZIP_BYTES) {
      return developerJson({ error: "The uploaded ZIP could not be downloaded or exceeds the private build limit. Upload it again." }, 400);
    }

    let scannedArchive: Awaited<ReturnType<typeof scanAndSanitizeGameArchive>>;
    try {
      scannedArchive = await scanAndSanitizeGameArchive(new Uint8Array(await uploadedArchive.arrayBuffer()));
    } catch {
      return developerJson({ error: "The uploaded ZIP could not be validated. Check that it contains a safe root index.html and retry." }, 400);
    }
    removedAdScriptsCount = scannedArchive.removedScripts.length;
    if (scannedArchive.findings.length > 0) {
      const detectedPaths = [...new Set(scannedArchive.findings.map((finding) => finding.path).filter((path): path is string => Boolean(path)))];
      await developer.database.storage.from(submissionBucket).remove([buildObjectPath]);
      await developer.database
        .from("game_submission_upload_tickets")
        .delete()
        .eq("id", ticket.id)
        .eq("developer_user_id", developer.user.id);
      return developerJson({
        error: `Potential ad code remains in ${detectedPaths.join(", ")}. Recognized standalone provider script tags were removed automatically; remove the remaining bundled, inline, or dynamic integration and upload a fresh ZIP.`,
      }, 422);
    }
    if (removedAdScriptsCount > 0) {
      const { error: sanitizeError } = await developer.database.storage.from(submissionBucket).upload(buildObjectPath, Buffer.from(scannedArchive.archiveBytes), {
        contentType: "application/zip",
        upsert: true,
      });
      if (sanitizeError) return developerJson({ error: "A recognized ad script was found, but the sanitized ZIP could not be saved safely. Please upload the build again." }, 503);
    }

    const now = new Date().toISOString();
    const { data: claimedTicket, error: claimError } = await developer.database
      .from("game_submission_upload_tickets")
      .update({ used_at: now })
      .eq("id", ticket.id)
      .eq("developer_user_id", developer.user.id)
      .is("used_at", null)
      .gt("expires_at", now)
      .select("id")
      .maybeSingle();
    if (claimError || !claimedTicket) return developerJson({ error: "This upload was already submitted or has expired." }, 409);
    ticketId = ticket.id;
    uploadedFileName = ticket.original_file_name;
  }

  const { data: submission, error: insertError } = await developer.database
    .from("game_submissions")
    .insert({
      developer_user_id: developer.user.id,
      target_published_game_id: game.id,
      title: game.title,
      developer_name: game.developer_name,
      developer_email: developer.user.email,
      developer_url: game.developer_url,
      genre: game.genre,
      kicker: game.kicker,
      description: game.description,
      controls: game.controls,
      cover_url: game.cover_url,
      source_type: sourceType,
      build_method: sourceType === "uploaded" ? "zip_upload" : "hosted_url",
      source_url: sourceUrl,
      build_object_path: sourceType === "uploaded" ? buildObjectPath : null,
      uploaded_file_name: uploadedFileName,
      rights_confirmed: true,
      ads_policy_confirmed: values.adsPolicyConfirmed === true,
      status: "pending",
    })
    .select("id")
    .single();

  if (insertError || !submission) {
    if (ticketId) {
      await developer.database
        .from("game_submission_upload_tickets")
        .update({ used_at: null })
        .eq("id", ticketId)
        .eq("developer_user_id", developer.user.id);
    }
    if (insertError?.code === "23505") {
      return developerJson({ error: "An unreleased version update is already open for this game." }, 409);
    }
    return developerJson({ error: "Could not save this version update. Apply the latest PlayThox migration and retry." }, 503);
  }

  if (savedDraft) {
    const savedBuildPath = savedDraft.build_object_path;
    if (savedBuildPath && savedBuildPath !== (sourceType === "uploaded" ? buildObjectPath : "")) {
      await developer.database.storage.from(getSubmissionBucket()).remove([savedBuildPath]);
      await developer.database.from("game_submission_upload_tickets").delete().eq("object_path", savedBuildPath).eq("developer_user_id", developer.user.id);
    }
    const { error: removeDraftError } = await developer.database
      .from("developer_game_drafts")
      .delete()
      .eq("id", savedDraft.id)
      .eq("developer_user_id", developer.user.id);
    if (removeDraftError) console.warn("[developer-draft] version submission succeeded but the consumed draft could not be removed.");
  }

  scheduleDeveloperNotice({
    to: developer.user.email,
    eventKey: `game-version-submission:${submission.id}:received`,
    subject: `Your ${game.title} update is in review`,
    heading: "Your version update is in the review queue",
    message: `We received the update to “${game.title}”. The current live version remains unchanged while the new build is reviewed; approval and release are separate steps.`,
    actionLabel: "View your developer dashboard",
    actionPath: "/developers/dashboard",
  });
  scheduleAdminNotice({
    eventKey: `game-version-submission:${submission.id}:admin-received`,
    subject: `Version update review requested: “${game.title}”`,
    heading: "A published game update is waiting for review",
    message: `${game.title} has a new version update from its developer. The current live build will remain active until the request is reviewed and separately released.`,
    actionLabel: "Open the admin review queue",
    actionPath: "/admin",
  });

  return NextResponse.json({ id: submission.id, status: "pending", removedAdScripts: removedAdScriptsCount }, {
    status: 201,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      Vary: "Cookie",
    },
  });
}
