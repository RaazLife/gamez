import { randomUUID } from "node:crypto";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { getGameArtworkReviewBucket } from "@/lib/supabase-admin";
import { scheduleDeveloperNotice } from "@/lib/email-notifications";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = new Set(["pending", "reviewing", "approved", "rejected", "takedown"]);
const editableStatuses = new Set(["pending", "reviewing", "approved", "rejected"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const requestedStatus = new URL(request.url).searchParams.get("status") || "pending";
  if (requestedStatus !== "all" && !statuses.has(requestedStatus)) {
    return adminJson({ error: "Choose a valid review status." }, 400);
  }

  let query = reviewer.database
    .from("game_submissions")
    .select("id,title,developer_name,developer_email,developer_url,genre,kicker,description,controls,cover_url,source_type,build_method,source_url,build_object_path,uploaded_file_name,status,reviewer_notes,reviewed_at,created_at,target_published_game_id,released_at,rollback_target_version_number,ads_policy_confirmed")
    .order("created_at", { ascending: false })
    .limit(100);

  if (requestedStatus !== "all") query = query.eq("status", requestedStatus);

  const { data, error } = await query;
  if (error) return adminJson({ error: "Could not load the review queue." }, 503);

  const { data: publishedGames, error: publishedGamesError } = await reviewer.database
    .from("published_games")
    .select("id,developer_user_id,source_submission_id,slug,title,is_published,license_status,archived_at,current_version_number,house_promotion_eligible,current_release_ads_policy_confirmed,updated_at")
    .not("source_submission_id", "is", null)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (publishedGamesError) return adminJson({ error: "Could not load publication status. Apply the latest publishing migration, then retry." }, 503);

  const publicGameById = new Map((publishedGames ?? []).map((game) => [game.id, {
    id: game.id,
    slug: game.slug,
    title: game.title,
    is_published: game.is_published,
    license_status: game.license_status,
    current_version_number: game.current_version_number,
    house_promotion_eligible: game.house_promotion_eligible,
  }]));
  const publishedBySubmission = new Map(
    (publishedGames ?? []).flatMap((game) => game.source_submission_id
      ? [[game.source_submission_id, publicGameById.get(game.id)!] as const]
      : []),
  );

  const { data: pendingArtwork, error: artworkError } = await reviewer.database
    .from("published_games")
    .select("id,slug,title,cover_url,pending_cover_object_path,pending_cover_requested_at,source_submission_id,is_published,license_status")
    .not("pending_cover_object_path", "is", null)
    .order("pending_cover_requested_at", { ascending: true })
    .limit(100);
  if (artworkError) return adminJson({ error: "Could not load pending artwork requests. Apply the developer artwork migration, then retry." }, 503);

  const { data: adInterestGames, error: adInterestError } = await reviewer.database
    .from("published_games")
    .select("id,slug,title,developer_ads_interest_updated_at,source_submission_id")
    .eq("developer_ads_interest", true)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .order("developer_ads_interest_updated_at", { ascending: false })
    .limit(100);
  if (adInterestError) return adminJson({ error: "Could not load developer monetization interest. Apply the developer artwork migration, then retry." }, 503);

  const sourceSubmissionIds = Array.from(new Set([
    ...(pendingArtwork ?? []).map((game) => game.source_submission_id),
    ...(adInterestGames ?? []).map((game) => game.source_submission_id),
  ].filter((id): id is string => typeof id === "string")));
  const { data: sourceSubmissions, error: sourceSubmissionError } = sourceSubmissionIds.length
    ? await reviewer.database.from("game_submissions").select("id,developer_name,developer_email").in("id", sourceSubmissionIds)
    : { data: [], error: null };
  if (sourceSubmissionError) return adminJson({ error: "Could not load developer contact details for artwork review." }, 503);
  const contactBySubmission = new Map((sourceSubmissions ?? []).map((submission) => [submission.id, submission]));

  const adInterests = (adInterestGames ?? []).map((game) => {
    const contact = typeof game.source_submission_id === "string"
      ? contactBySubmission.get(game.source_submission_id)
      : undefined;
    return {
      id: game.id,
      slug: game.slug,
      title: game.title,
      requestedAt: game.developer_ads_interest_updated_at,
      developerName: contact?.developer_name ?? null,
      developerEmail: contact?.developer_email ?? null,
    };
  });

  const { data: housePromotionSummary, error: housePromotionSummaryError } = await reviewer.database.rpc("get_admin_house_promotion_summary");
  if (housePromotionSummaryError) return adminJson({ error: "Could not load house-promotion reporting. Apply the latest promotion analytics migration, then retry." }, 503);

  const artworkRequests = await Promise.all((pendingArtwork ?? []).map(async (game) => {
    let previewUrl: string | null = null;
    if (typeof game.pending_cover_object_path === "string") {
      const { data: signedImage } = await reviewer.database.storage
        .from(getGameArtworkReviewBucket())
        .createSignedUrl(game.pending_cover_object_path, 10 * 60);
      previewUrl = signedImage?.signedUrl ?? null;
    }
    const contact = typeof game.source_submission_id === "string"
      ? contactBySubmission.get(game.source_submission_id)
      : undefined;
    return {
      id: game.id,
      slug: game.slug,
      title: game.title,
      currentCoverUrl: game.cover_url,
      previewUrl,
      canApprove: game.is_published === true && game.license_status === "signed",
      requestedAt: game.pending_cover_requested_at,
      developerName: contact?.developer_name ?? null,
      developerEmail: contact?.developer_email ?? null,
    };
  }));

  return adminJson({
    submissions: (data ?? []).map((submission) => ({
      ...submission,
      published_game: (submission.target_published_game_id
        ? publicGameById.get(submission.target_published_game_id)
        : publishedBySubmission.get(submission.id)) ?? null,
    })),
    games: (publishedGames ?? []).filter((game) => game.is_published || game.archived_at).map((game) => ({
      id: game.id,
      developer_user_id: game.developer_user_id,
      slug: game.slug,
      title: game.title,
      is_published: game.is_published,
      license_status: game.license_status,
      archived_at: game.archived_at,
      current_version_number: game.current_version_number,
      house_promotion_eligible: game.house_promotion_eligible,
      current_release_ads_policy_confirmed: game.current_release_ads_policy_confirmed,
    })),

    artworkRequests,
    adInterests,
    housePromotionSummary: housePromotionSummary ?? {
      impressions: 0,
      clicks: 0,
      impressions30d: 0,
      clicks30d: 0,
      promotedGames: 0,
    },
  });
}

export async function PATCH(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }

  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send a valid review update." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send a valid review update." }, 400);
  }

  const update = body as Record<string, unknown>;
  const id = typeof update.id === "string" ? update.id : "";
  const status = typeof update.status === "string" ? update.status : "";
  const notesValue = update.reviewerNotes;
  const reviewerNotes = typeof notesValue === "string" ? notesValue.trim() : "";
  if (!uuidPattern.test(id) || !editableStatuses.has(status) || (notesValue !== undefined && typeof notesValue !== "string") || reviewerNotes.length > 2000) {
    return adminJson({ error: "Check the review status and notes, then try again." }, 400);
  }

  const reviewChangedAt = new Date().toISOString();
  const { data, error } = await reviewer.database
    .from("game_submissions")
    .update({
      status,
      reviewer_notes: reviewerNotes || null,
      reviewed_at: status === "pending" || status === "reviewing" ? null : reviewChangedAt,
    })
    .eq("id", id)
    .select("id,title,status,reviewer_notes,reviewed_at,developer_email,target_published_game_id,released_at")
    .maybeSingle();

  if (error) return adminJson({ error: "Could not save the review update." }, 503);
  if (!data) return adminJson({ error: "This submission could not be found. Refresh the review queue and try again." }, 404);

  const statusDescription = status === "pending"
    ? "returned to pending review"
    : status === "reviewing"
      ? "marked as under review"
      : status === "approved"
        ? "approved"
        : "rejected";
  const isPublishedRecord = Boolean(data.target_published_game_id || data.released_at);
  scheduleDeveloperNotice({
    to: data.developer_email,
    eventKey: `game-submission:${data.id}:review:${status}:${reviewChangedAt}:${randomUUID()}`,
    subject: `Review status update for “${data.title}”`,
    heading: `Your game submission was ${statusDescription}`,
    message: `The PlayThox review team ${statusDescription} for “${data.title}”.${status === "approved" && !isPublishedRecord ? " Approval is not publication; public release still requires a separate written agreement, safe hosting review, and publishing approval." : ""}${isPublishedRecord ? " This changes the review status only; the game's existing publication or archive state remains unchanged." : ""}`,
    detail: data.reviewer_notes,
    actionLabel: "Open your developer dashboard",
    actionPath: "/developers/dashboard",
  });

  return adminJson({ submission: {
    id: data.id,
    title: data.title,
    status: data.status,
    reviewer_notes: data.reviewer_notes,
    reviewed_at: data.reviewed_at,
  } });
}
