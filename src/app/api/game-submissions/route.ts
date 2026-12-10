import { NextResponse } from "next/server";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import { requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { isCompleteDeveloperProfile } from "@/lib/developer-profile";
import { getSubmissionBucket, submissionsAreEnabled } from "@/lib/supabase-admin";
import { requestHasSameOrigin, verifyTurnstileToken } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const allowedGenres = new Set(["Arcade", "Puzzle", "Racing", "Casual", "Action", "Adventure", "Sports", "Other"]);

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

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return jsonError("Please send a valid submission.", 400);
  }

  if (typeof body.website === "string" && body.website.trim()) {
    return jsonError("Please check the form and try again.", 400);
  }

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

  if (!title || !developerName || description.length < 20 || !allowedGenres.has(genre)) {
    return jsonError("Please complete the required game details.", 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(developerEmail) || developerEmail !== developer.user.email.trim().toLowerCase()) {
    return jsonError("Use the same verified email as your approved Gamez developer account.", 400);
  }
  if (!rightsConfirmed) {
    return jsonError("Please confirm that you have the right to submit this game.", 400);
  }
  if (sourceType !== "hosted" && sourceType !== "uploaded") {
    return jsonError("Choose a hosted URL or an HTML5 ZIP build.", 400);
  }
  const validBuildMethod = sourceType === "hosted"
    ? buildMethod === "hosted_url"
    : buildMethod === "code_editor" || buildMethod === "zip_upload";
  if (!validBuildMethod) return jsonError("Choose a valid game creation method.", 400);

  const developerUrl = developerUrlInput ? safeHttpsUrl(developerUrlInput) : null;
  if (developerUrlInput && !developerUrl) return jsonError("The developer website must be a public HTTPS URL.", 400);
  const coverUrl = coverUrlInput ? safeHttpsUrl(coverUrlInput) : null;
  if (coverUrlInput && !coverUrl) return jsonError("Artwork must use a public HTTPS URL.", 400);

  const parentOrigin = new URL(siteUrl).origin;
  let sourceUrl: string | null = null;
  let ticketId: string | null = null;
  let uploadedFileName: string | null = null;

  if (sourceType === "hosted") {
    sourceUrl = safeGameLaunchUrl(sourceUrlInput, parentOrigin);
    if (!sourceUrl) return jsonError("Use a public HTTPS game URL on a different origin from Gamez.", 400);
    if (!(await verifyTurnstileToken(turnstileToken))) {
      return jsonError("Please complete the verification challenge and try again.", 400);
    }
  } else {
    if (!/^incoming\/[0-9a-f-]{36}\.zip$/i.test(buildObjectPath)) {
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

  return NextResponse.json({ id: submission.id, status: "pending" }, { status: 201 });
}
