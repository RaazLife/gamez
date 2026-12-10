import { NextResponse } from "next/server";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { siteUrl } from "@/lib/games";
import { getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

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

  const buildObjectPath = typeof values.buildObjectPath === "string" ? values.buildObjectPath.trim() : "";
  const sourceUrlInput = typeof values.sourceUrl === "string" ? values.sourceUrl.trim() : "";
  const sourceType = buildObjectPath ? "uploaded" : "hosted";
  let sourceUrl: string | null = null;
  let ticketId: string | null = null;
  let uploadedFileName: string | null = null;
  let siteOrigin: string;
  let requestOrigin: string;
  try {
    siteOrigin = new URL(siteUrl).origin;
    requestOrigin = new URL(request.url).origin;
  } catch {
    return developerJson({ error: "The Gamez site URL is not configured safely." }, 503);
  }

  if (sourceType === "hosted") {
    if (!sourceUrlInput) return developerJson({ error: "Enter the new public HTTPS game URL." }, 400);
    sourceUrl = safeGameLaunchUrl(sourceUrlInput, siteOrigin);
    if (!sourceUrl || isGamezOrigin(sourceUrl, [siteOrigin, requestOrigin])) {
      return developerJson({ error: "Use a public HTTPS game URL on a separate host, not the Gamez site origin." }, 400);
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
    return developerJson({ error: "Could not save this version update. Apply the latest Gamez migration and retry." }, 503);
  }

  return NextResponse.json({ id: submission.id, status: "pending" }, {
    status: 201,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      Vary: "Cookie",
    },
  });
}
