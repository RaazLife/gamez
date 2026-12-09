import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = new Set(["pending", "reviewing", "approved", "rejected", "takedown"]);
const editableStatuses = new Set(["reviewing", "approved", "rejected"]);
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
    .select("id,title,developer_name,developer_email,developer_url,genre,kicker,description,controls,cover_url,source_type,source_url,build_object_path,uploaded_file_name,status,reviewer_notes,reviewed_at,created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (requestedStatus !== "all") query = query.eq("status", requestedStatus);

  const { data, error } = await query;
  if (error) return adminJson({ error: "Could not load the review queue." }, 503);

  const { data: publishedGames, error: publishedGamesError } = await reviewer.database
    .from("published_games")
    .select("source_submission_id,slug,is_published,license_status")
    .not("source_submission_id", "is", null);
  if (publishedGamesError) return adminJson({ error: "Could not load publication status. Apply the latest publishing migration, then retry." }, 503);

  const publishedBySubmission = new Map(
    (publishedGames ?? []).flatMap((game) => game.source_submission_id
      ? [[game.source_submission_id, { slug: game.slug, is_published: game.is_published, license_status: game.license_status }] as const]
      : []),
  );
  return adminJson({
    submissions: (data ?? []).map((submission) => ({
      ...submission,
      published_game: publishedBySubmission.get(submission.id) ?? null,
    })),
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

  const { data, error } = await reviewer.database
    .from("game_submissions")
    .update({
      status,
      reviewer_notes: reviewerNotes || null,
      reviewed_at: status === "reviewing" ? null : new Date().toISOString(),
    })
    .eq("id", id)
    .in("status", ["pending", "reviewing"])
    .select("id,title,status,reviewer_notes,reviewed_at")
    .maybeSingle();

  if (error) return adminJson({ error: "Could not save the review update." }, 503);
  if (!data) {
    return adminJson({ error: "This submission is no longer pending review. Refresh the queue and try again." }, 409);
  }

  return adminJson({ submission: data });
}
