import { NextResponse } from "next/server";
import { requirePlayerAccount } from "@/lib/player-auth-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

function jsonError(message: string, status: number) {
  return json({ error: message }, status);
}

type GameLookup =
  | { ok: true; database: NonNullable<ReturnType<typeof getSupabaseAdmin>>; game: { id: string } }
  | { ok: false; error: string; status: 404 | 503 };

type PlayerEngagement = { rating: number | null; reaction: "like" | "dislike" | null; feedback: string | null };

async function getPublishedGame(slug: string): Promise<GameLookup> {
  const database = getSupabaseAdmin();
  if (!database) return { ok: false, error: "The player feedback service is not configured yet.", status: 503 };
  const { data: game, error } = await database
    .from("published_games")
    .select("id")
    .eq("slug", slug)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (error) return { ok: false, error: "Could not load game engagement.", status: 503 };
  if (!game) return { ok: false, error: "This game is not available for feedback.", status: 404 };
  return { ok: true, database, game: { id: game.id } };
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!slugPattern.test(slug)) return jsonError("Invalid game reference.", 400);
  const lookup = await getPublishedGame(slug);
  if (!lookup.ok) return jsonError(lookup.error, lookup.status);

  const { data: summary, error: summaryError } = await lookup.database.rpc("get_public_game_engagement", { p_game_id: lookup.game.id });
  if (summaryError) return jsonError("Could not load player engagement. Apply the latest PlayThox migration and retry.", 503);

  let myEngagement: PlayerEngagement | null = null;
  const player = await requirePlayerAccount();
  if (player.ok) {
    const { data, error } = await lookup.database
      .from("game_engagements")
      .select("rating,reaction,feedback")
      .eq("game_id", lookup.game.id)
      .eq("user_id", player.user.id)
      .maybeSingle();
    if (error) return jsonError("Could not load your saved game feedback.", 503);
    if (data) myEngagement = data as PlayerEngagement;
  }

  return json({ gameId: lookup.game.id, summary: summary ?? null, myEngagement });
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  if (!requestHasSameOrigin(request)) return jsonError("Request origin could not be verified.", 403);
  const player = await requirePlayerAccount();
  if (!player.ok) return jsonError(player.error, player.status);

  const { slug } = await context.params;
  if (!slugPattern.test(slug)) return jsonError("Invalid game reference.", 400);
  const lookup = await getPublishedGame(slug);
  if (!lookup.ok) return jsonError(lookup.error, lookup.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Send a valid rating, reaction, or written feedback.", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a valid rating, reaction, or written feedback.", 400);
  }

  const values = body as Record<string, unknown>;
  const rating = values.rating;
  const reaction = values.reaction;
  const feedbackValue = values.feedback;
  if (rating !== null && (!Number.isInteger(rating) || (rating as number) < 1 || (rating as number) > 5)) {
    return jsonError("Choose a star rating from one to five.", 400);
  }
  if (reaction !== null && reaction !== "like" && reaction !== "dislike") {
    return jsonError("Choose a like or dislike reaction.", 400);
  }
  if (feedbackValue !== null && typeof feedbackValue !== "string") return jsonError("Written feedback must be plain text.", 400);
  const feedback = typeof feedbackValue === "string" ? feedbackValue.trim() : null;
  if (feedback && (feedback.length < 3 || feedback.length > 1000)) {
    return jsonError("Written feedback must be between 3 and 1,000 characters.", 400);
  }

  if (rating === null && reaction === null && !feedback) {
    const { error } = await lookup.database
      .from("game_engagements")
      .delete()
      .eq("game_id", lookup.game.id)
      .eq("user_id", player.user.id);
    if (error) return jsonError("Could not remove your feedback.", 503);
    return json({ ok: true, removed: true });
  }

  const now = new Date().toISOString();
  const { data, error } = await lookup.database
    .from("game_engagements")
    .upsert({
      game_id: lookup.game.id,
      user_id: player.user.id,
      rating: rating as number | null,
      reaction: reaction as "like" | "dislike" | null,
      feedback: feedback || null,
      updated_at: now,
    }, { onConflict: "game_id,user_id" })
    .select("rating,reaction,feedback")
    .single();
  if (error || !data) return jsonError("Could not save your game feedback. Apply the latest PlayThox migration and retry.", 503);
  return json({ ok: true, myEngagement: data });
}
