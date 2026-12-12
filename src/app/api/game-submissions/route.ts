import { NextResponse } from "next/server";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import { requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { isCompleteDeveloperProfile } from "@/lib/developer-profile";
import { getSubmissionBucket, submissionsAreEnabled } from "@/lib/supabase-admin";
import { scheduleAdminNotice, scheduleDeveloperNotice } from "@/lib/email-notifications";
import { requestHasSameOrigin, verifyTurnstileToken } from "@/lib/turnstile-server";
import { MAX_BUILDER_ZIP_BYTES } from "@/lib/game-builder";
import { scanAndSanitizeGameArchive } from "@/lib/game-ad-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const allowedGenres = new Set(["Arcade", "Puzzle", "Racing", "Casual", "Action", "Adventure", "Sports", "Other"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, maxLength) : "";
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return jsonError("Request origin could not be verified.", 403);
  if (!submissionsAreEnabled()) return jsonError("Game submissions are not open yet.", 503);

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return jsonError(developer.error, developer.status);
  const supabase = developer.database;
  const { data: profile, error: profileError } = await supabase
    .from("developer_profiles")
    .select("contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status")
    .eq("user_id", developer.user.id)
    .maybeSingle();
  if (profileError) return jsonError("Could not load the approved developer account details. Please retry.", 503);
  if (!profile || profile.status !== "approved" || !profile.email_confirmed_at || !isCompleteDeveloperProfile(profile, developer.user.email)) {
    return jsonError("Your approved developer profile changed. Refresh your account and try again.", 403);
  }
  if (!process.env.TURNSTILE_SECRET_KEY) {
    return jsonError("The secure submission service is not configured yet.", 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Please send a valid submission.", 400);
  }
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return jsonError("Please send a valid submission.", 400);
  }
  const body = rawBody as Record<string, unknown>;

  if (typeof body.website === "string" && body.website.trim()) {
    return jsonError("Please check the form and try again.", 400);
  }

  const draftId = typeof body.draftId === "string" ? body.draftId.trim() : "";
  if (draftId && !uuidPattern.test(draftId)) return jsonError("The saved draft reference is invalid. Refresh your draft list and retry.", 400);

  const title = cleanText(body.title, 80);
  const developerName = cleanText(profile.display_name, 100);
  const developerEmail = cleanText(profile.contact_email, 254).toLowerCase();
  const developerUrlInput = cleanText(profile.website_url, 2048);
  const genre = cleanText(body.genre, 40);
  const kicker = cleanText(body.kicker, 110);
  const description = cleanText(body.description, 240);
  const controls = cleanText(body.controls, 120);
  const coverUrlInput = cleanText(body.coverUrl, 2048);
  const sourceType = body.sourceType;
  const buildMethod = body.buildMethod;
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  const sourceUrlInput = cleanText(body.sourceUrl, 2048);
  const buildObjectPath = cleanText(body.buildObjectPath, 160);
  const rightsConfirmed = body.rightsConfirmed === true;
  const adsPolicyConfirmed = body.adsPolicyConfirmed === true;

  if (!title || !developerName || description.length < 20 || !allowedGenres.has(genre)) {
    return jsonError("Please complete the required game details.", 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(developerEmail) || developerEmail !== developer.user.email.trim().toLowerCase()) {
    return jsonError("Use the same verified email as your approved PlayThox developer account.", 400);
  }
  if (!rightsConfirmed) {
    return jsonError("Please confirm that you have the right to submit this game.", 400);
  }
  if (!adsPolicyConfirmed) {
    return jsonError("Confirm that third-party ad code has been removed and that PlayThox house promotions may appear in or around the player.", 400);
  }
  if (sourceType !== "hosted" && sourceType !== "uploaded") {
    return jsonError("Choose a hosted URL or an HTML5 ZIP build.", 400);
  }
  const validBuildMethod = sourceType === "hosted"
    ? buildMethod === "hosted_url"
    : buildMethod === "code_editor" || buildMethod === "zip_upload";
  if (!validBuildMethod) return jsonError("Choose a valid game creation method.", 400);

  let savedDraft: { id: string; build_object_path: string | null } | null = null;
  if (draftId) {
    const { data: draft, error: draftError } = await supabase
      .from("developer_game_drafts")
      .select("id,kind,target_published_game_id,build_object_path")
      .eq("id", draftId)
      .eq("developer_user_id", developer.user.id)
      .maybeSingle();
    if (draftError) return jsonError("Could not verify the saved draft. Please retry.", 503);
    if (!draft || draft.kind !== "submission" || draft.target_published_game_id) {
      return jsonError("This saved draft is not available for a new-game submission.", 404);
    }
    savedDraft = { id: draft.id, build_object_path: draft.build_object_path };
  }

  const developerUrl = developerUrlInput ? safeHttpsUrl(developerUrlInput) : null;
  if (developerUrlInput && !developerUrl) return jsonError("The developer website must be a public HTTPS URL.", 400);
  const coverUrl = coverUrlInput ? safeHttpsUrl(coverUrlInput) : null;
  if (coverUrlInput && !coverUrl) return jsonError("Artwork must use a public HTTPS URL.", 400);

  const parentOrigin = new URL(siteUrl).origin;
  let sourceUrl: string | null = null;
  let ticketId: string | null = null;
  let uploadedFileName: string | null = null;
  let removedAdScriptsCount = 0;

  if (sourceType === "hosted") {
    sourceUrl = safeGameLaunchUrl(sourceUrlInput, parentOrigin);
    if (!sourceUrl) return jsonError("Use a public HTTPS game URL on a different origin from PlayThox.", 400);
    if (!(await verifyTurnstileToken(turnstileToken))) {
      return jsonError("Please complete the verification challenge and try again.", 400);
    }
  } else {
    if (!incomingZipPattern.test(buildObjectPath)) {
      return jsonError("The uploaded build could not be verified. Please upload it again.", 400);
    }

    const { data: ticket, error: ticketError } = await supabase
      .from("game_submission_upload_tickets")
      .select("id, original_file_name, expires_at, used_at, developer_user_id")
      .eq("object_path", buildObjectPath)
      .eq("developer_user_id", developer.user.id)
      .maybeSingle();
    if (ticketError || !ticket || ticket.used_at || Date.parse(ticket.expires_at) <= Date.now()) {
      return jsonError("The upload link expired. Please select the ZIP build and try again.", 400);
    }

    const [folder, fileName] = buildObjectPath.split("/");
    const bucket = getSubmissionBucket();
    const { data: objects, error: listError } = await supabase.storage.from(bucket).list(folder, { search: fileName });
    if (listError || !objects?.some((object) => object.name === fileName)) {
      return jsonError("The ZIP build has not finished uploading. Please try again.", 400);
    }

    const { data: uploadedArchive, error: downloadError } = await supabase.storage.from(bucket).download(buildObjectPath);
    if (downloadError || !uploadedArchive || uploadedArchive.size < 1 || uploadedArchive.size > MAX_BUILDER_ZIP_BYTES) {
      return jsonError("The uploaded ZIP could not be downloaded or exceeds the private build limit. Please upload it again.", 400);
    }

    let scannedArchive: Awaited<ReturnType<typeof scanAndSanitizeGameArchive>>;
    try {
      scannedArchive = await scanAndSanitizeGameArchive(new Uint8Array(await uploadedArchive.arrayBuffer()));
    } catch {
      return jsonError("The uploaded ZIP could not be validated. Check that it contains a safe root index.html and try again.", 400);
    }
    removedAdScriptsCount = scannedArchive.removedScripts.length;
    if (scannedArchive.findings.length > 0) {
      const detectedPaths = [...new Set(scannedArchive.findings.map((finding) => finding.path).filter((path): path is string => Boolean(path)))];
      await supabase.storage.from(bucket).remove([buildObjectPath]);
      await supabase
        .from("game_submission_upload_tickets")
        .delete()
        .eq("id", ticket.id)
        .eq("developer_user_id", developer.user.id);
      return jsonError(
        `Potential ad code remains in ${detectedPaths.join(", ")}. Recognized standalone provider script tags were removed automatically; remove the remaining bundled, inline, or dynamic integration and upload a fresh ZIP.`,
        422,
      );
    }
    if (removedAdScriptsCount > 0) {
      const { error: sanitizeError } = await supabase.storage.from(bucket).upload(buildObjectPath, Buffer.from(scannedArchive.archiveBytes), {
        contentType: "application/zip",
        upsert: true,
      });
      if (sanitizeError) return jsonError("A recognized ad script was found, but the sanitized ZIP could not be saved safely. Please upload the build again.", 503);
    }

    const now = new Date().toISOString();
    const { data: claimedTicket, error: claimError } = await supabase
      .from("game_submission_upload_tickets")
      .update({ used_at: now })
      .eq("id", ticket.id)
      .eq("developer_user_id", developer.user.id)
      .is("used_at", null)
      .gt("expires_at", now)
      .select("id")
      .maybeSingle();
    if (claimError || !claimedTicket) return jsonError("This upload was already submitted or has expired.", 409);

    ticketId = ticket.id;
    uploadedFileName = ticket.original_file_name;
  }

  const { data: submission, error: insertError } = await supabase
    .from("game_submissions")
    .insert({
      developer_user_id: developer.user.id,
      title,
      developer_name: developerName,
      developer_email: developerEmail,
      developer_url: developerUrl,
      genre,
      kicker: kicker || `A new game from ${developerName}.`,
      description,
      controls: controls || "Use the controls shown in the game.",
      cover_url: coverUrl,
      source_type: sourceType,
      build_method: buildMethod,
      source_url: sourceUrl,
      build_object_path: sourceType === "uploaded" ? buildObjectPath : null,
      uploaded_file_name: uploadedFileName,
      rights_confirmed: true,
      ads_policy_confirmed: adsPolicyConfirmed,
      status: "pending",
    })
    .select("id")
    .single();

  if (insertError || !submission) {
    if (ticketId) {
      await supabase
        .from("game_submission_upload_tickets")
        .update({ used_at: null })
        .eq("id", ticketId);
    }
    return jsonError("We couldn’t save the submission. Please try again later.", 503);
  }

  if (savedDraft) {
    const savedBuildPath = savedDraft.build_object_path;
    if (savedBuildPath && savedBuildPath !== (sourceType === "uploaded" ? buildObjectPath : "")) {
      await supabase.storage.from(getSubmissionBucket()).remove([savedBuildPath]);
      await supabase.from("game_submission_upload_tickets").delete().eq("object_path", savedBuildPath).eq("developer_user_id", developer.user.id);
    }
    const { error: removeDraftError } = await supabase
      .from("developer_game_drafts")
      .delete()
      .eq("id", savedDraft.id)
      .eq("developer_user_id", developer.user.id);
    if (removeDraftError) console.warn("[developer-draft] submission succeeded but the consumed draft could not be removed.");
  }

  scheduleDeveloperNotice({
    to: developerEmail,
    eventKey: `game-submission:${submission.id}:received`,
    subject: "Your PlayThox submission is in review",
    heading: "Your game is in the review queue",
    message: `We received “${title}” and will review its build, listing details, and rights information. Approval is not publication; a separate written agreement and publishing review are still required.`,
    actionLabel: "View your developer dashboard",
    actionPath: "/developers/dashboard",
  });
  scheduleAdminNotice({
    eventKey: `game-submission:${submission.id}:admin-received`,
    subject: `New game submission: “${title}”`,
    heading: "A new game submission is waiting for review",
    message: `${developerName} submitted “${title}” for review. Review the submitted build, listing details, and rights information before making a decision.`,
    actionLabel: "Open the admin review queue",
    actionPath: "/admin",
  });

  return NextResponse.json({ id: submission.id, status: "pending", removedAdScripts: removedAdScriptsCount }, { status: 201 });
}
