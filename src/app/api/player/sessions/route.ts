import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import {
  DEFAULT_PLAYER_SAVE_SLOT,
  isPlayerSaveSlot,
  MAX_PLAYER_SAVE_SLOTS,
  normalizePlayerState,
} from "@/lib/player-progress";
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

function getSaveCoordinates(request: Request) {
  const search = new URL(request.url).searchParams;
  const gameSlug = search.get("gameSlug");
  const slot = search.get("slot") ?? DEFAULT_PLAYER_SAVE_SLOT;
  return validGameSlug(gameSlug) && isPlayerSaveSlot(slot) ? { gameSlug, slot } : null;
}

export async function GET(request: Request) {
  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  const coordinates = getSaveCoordinates(request);
  if (!coordinates) return json({ error: "Choose a valid game save and slot." }, 400);

  const { data, error } = await player.database
    .from("player_game_sessions")
    .select("game_slug,slot_key,state,state_version,score,played_seconds,updated_at")
    .eq("user_id", player.user.id)
    .eq("game_slug", coordinates.gameSlug)
    .eq("slot_key", coordinates.slot)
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
  const slot = values.slot === undefined ? DEFAULT_PLAYER_SAVE_SLOT : values.slot;
  const stateVersion = values.stateVersion === undefined ? 1 : values.stateVersion;
  if (!validGameSlug(values.gameSlug) || !isPlayerSaveSlot(slot)) {
    return json({ error: "Choose a valid game save and slot." }, 400);
  }
  if (typeof stateVersion !== "number" || !Number.isSafeInteger(stateVersion) || stateVersion < 1 || stateVersion > 2_147_483_647) {
    return json({ error: "Use a positive supported save state version." }, 400);
  }

  let state: Record<string, unknown>;
  try {
    state = normalizePlayerState(values.state);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "This game state could not be saved." }, 400);
  }

  const { data: existingSlots, error: slotCheckError } = await player.database
    .from("player_game_sessions")
    .select("slot_key")
    .eq("user_id", player.user.id)
    .eq("game_slug", values.gameSlug)
    .limit(MAX_PLAYER_SAVE_SLOTS + 1);
  if (slotCheckError) return json({ error: "Could not verify this game's save slots." }, 503);
  if (!(existingSlots ?? []).some((item) => item.slot_key === slot)
    && (existingSlots?.length ?? 0) >= MAX_PLAYER_SAVE_SLOTS) {
    return json({ error: `A game can have at most ${MAX_PLAYER_SAVE_SLOTS} named save slots.` }, 409);
  }

  const row = {
    user_id: player.user.id,
    game_slug: values.gameSlug,
    slot_key: slot,
    state,
    state_version: stateVersion,
    score: safeCounter(values.score),
    played_seconds: safeCounter(values.playedSeconds),
    updated_at: new Date().toISOString(),
  };
  const { error } = await player.database
    .from("player_game_sessions")
    .upsert(row, { onConflict: "user_id,game_slug,slot_key" });
  if (error) {
    if (error.code === "23514" && error.message.includes("PLAYER_SAVE_SLOT_LIMIT")) {
      return json({ error: `A game can have at most ${MAX_PLAYER_SAVE_SLOTS} named save slots.` }, 409);
    }
    return json({ error: "Could not save this player checkpoint." }, 503);
  }
  return json({ ok: true, slot, stateVersion: row.state_version });
}

export async function DELETE(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  const coordinates = getSaveCoordinates(request);
  if (!coordinates) return json({ error: "Choose a valid game save and slot." }, 400);

  const { error } = await player.database
    .from("player_game_sessions")
    .delete()
    .eq("user_id", player.user.id)
    .eq("game_slug", coordinates.gameSlug)
    .eq("slot_key", coordinates.slot);
  if (error) return json({ error: "Could not delete this player checkpoint." }, 503);
  return json({ ok: true });
}
