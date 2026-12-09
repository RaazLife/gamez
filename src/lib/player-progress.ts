import type { SupabaseClient } from "@supabase/supabase-js";

export const PLAYER_PROGRESS_TABLE = "player_game_sessions";
export const MAX_PLAYER_STATE_BYTES = 48 * 1024;

export type PlayerGameSession = {
  gameSlug: string;
  state: Record<string, unknown>;
  score: number;
  playedSeconds: number;
  updatedAt: string;
};

export function normalizePlayerState(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("A save must be a JSON object.");
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error("This game state cannot be saved.");
  }

  if (new TextEncoder().encode(serialized).length > MAX_PLAYER_STATE_BYTES) {
    throw new Error("This save is too large to store.");
  }

  const parsed: unknown = JSON.parse(serialized);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("A save must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function toNonNegativeInteger(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(2_147_483_647, Math.max(0, Math.floor(value)))
    : 0;
}

export function parsePlayerGameSession(row: Record<string, unknown>): PlayerGameSession | null {
  if (
    typeof row.game_slug !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.game_slug) ||
    !row.state ||
    typeof row.state !== "object" ||
    Array.isArray(row.state) ||
    typeof row.updated_at !== "string" ||
    !Number.isFinite(Date.parse(row.updated_at))
  ) return null;

  try {
    return {
      gameSlug: row.game_slug,
      state: normalizePlayerState(row.state),
      score: toNonNegativeInteger(row.score),
      playedSeconds: toNonNegativeInteger(row.played_seconds),
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

export async function loadPlayerGameSession(
  client: SupabaseClient,
  userId: string,
  gameSlug: string,
): Promise<PlayerGameSession | null> {
  const { data, error } = await client
    .from(PLAYER_PROGRESS_TABLE)
    .select("game_slug,state,score,played_seconds,updated_at")
    .eq("user_id", userId)
    .eq("game_slug", gameSlug)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ? parsePlayerGameSession(data) : null;
}

export async function savePlayerGameSession(
  client: SupabaseClient,
  userId: string,
  gameSlug: string,
  session: Pick<PlayerGameSession, "state" | "score" | "playedSeconds">,
) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(gameSlug) || gameSlug.length > 120) {
    throw new Error("This game cannot be saved.");
  }

  const row = {
    user_id: userId,
    game_slug: gameSlug,
    state: normalizePlayerState(session.state),
    score: toNonNegativeInteger(session.score),
    played_seconds: toNonNegativeInteger(session.playedSeconds),
    updated_at: new Date().toISOString(),
  };
  const { error } = await client
    .from(PLAYER_PROGRESS_TABLE)
    .upsert(row, { onConflict: "user_id,game_slug" });

  if (error) throw new Error(error.message);
}

export async function deletePlayerGameSession(
  client: SupabaseClient,
  userId: string,
  gameSlug: string,
) {
  const { error } = await client
    .from(PLAYER_PROGRESS_TABLE)
    .delete()
    .eq("user_id", userId)
    .eq("game_slug", gameSlug);

  if (error) throw new Error(error.message);
}
