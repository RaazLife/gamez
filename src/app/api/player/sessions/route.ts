import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { normalizePlayerState } from "@/lib/player-progress";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const gameSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: playerResponseHeaders });
}

function safeCounter(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(2_147_483_647, Math.max(0, Math.floor(value)))
    : 0;
}

function validGameSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 120 && gameSlugPattern.test(value);
}

export async function GET(request: Request) {
  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  const gameSlug = new URL(request.url).searchParams.get("gameSlug");
  if (!validGameSlug(gameSlug)) return json({ error: "Choose a valid game save." }, 400);

  const { data, error } = await player.database
    .from("player_game_sessions")
    .select("game_slug,state,score,played_seconds,updated_at")
    .eq("user_id", player.user.id)
    .eq("game_slug", gameSlug)
    .maybeSingle();
  if (error) return json({ error: "Could not load this player save." }, 503);
  return json({ session: data ?? null });
}

export async function PUT(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid game save." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid game save." }, 400);
  }

  const values = body as Record<string, unknown>;
  if (!validGameSlug(values.gameSlug)) return json({ error: "Choose a valid game save." }, 400);

  let state: Record<string, unknown>;
  try {
    state = normalizePlayerState(values.state);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "This game state could not be saved." }, 400);
  }

  const row = {
    user_id: player.user.id,
    game_slug: values.gameSlug,
    state,
    score: safeCounter(values.score),
    played_seconds: safeCounter(values.playedSeconds),
    updated_at: new Date().toISOString(),
  };
  const { error } = await player.database
    .from("player_game_sessions")
    .upsert(row, { onConflict: "user_id,game_slug" });
  if (error) return json({ error: "Could not save this player checkpoint." }, 503);
  return json({ ok: true });
}

export async function DELETE(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  const gameSlug = new URL(request.url).searchParams.get("gameSlug");
  if (!validGameSlug(gameSlug)) return json({ error: "Choose a valid game save." }, 400);

  const { error } = await player.database
    .from("player_game_sessions")
    .delete()
    .eq("user_id", player.user.id)
    .eq("game_slug", gameSlug);
  if (error) return json({ error: "Could not delete this player checkpoint." }, 503);
  return json({ ok: true });
}
