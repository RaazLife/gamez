export const PLAYER_PROGRESS_TABLE = "player_game_sessions";
export const MAX_PLAYER_STATE_BYTES = 48 * 1024;
export const DEFAULT_PLAYER_SAVE_SLOT = "default";
export const MAX_PLAYER_SAVE_SLOTS = 16;

const guestSessionKey = (gameSlug: string, slot = DEFAULT_PLAYER_SAVE_SLOT) =>
  slot === DEFAULT_PLAYER_SAVE_SLOT ? `gamez:guest-session:${gameSlug}` : `gamez:guest-session:${gameSlug}:${slot}`;

export function deleteLocalPlayerGameSession(gameSlug: string, slot = DEFAULT_PLAYER_SAVE_SLOT) {
  if (typeof window === "undefined" || !isPlayerSaveSlot(slot)) return;
  try { window.localStorage.removeItem(guestSessionKey(gameSlug, slot)); } catch { /* Local cleanup is best-effort after cloud removal. */ }
}

export type PlayerGameSession = {
  gameSlug: string;
  slot: string;
  state: Record<string, unknown>;
  stateVersion: number;
  score: number;
  playedSeconds: number;
  updatedAt: string;
};

type PlayerSaveApiResponse = { error?: string; session?: Record<string, unknown> | null };

export function isPlayerSaveSlot(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(value);
}

export function normalizePlayerStateVersion(value: unknown, fallback = 1) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 2_147_483_647
    ? value
    : fallback;
}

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

  if (typeof serialized !== "string" || new TextEncoder().encode(serialized).length > MAX_PLAYER_STATE_BYTES) {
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

  const slot = row.slot_key === undefined ? DEFAULT_PLAYER_SAVE_SLOT : row.slot_key;
  if (!isPlayerSaveSlot(slot)) return null;

  try {
    return {
      gameSlug: row.game_slug,
      slot,
      state: normalizePlayerState(row.state),
      stateVersion: normalizePlayerStateVersion(row.state_version),
      score: toNonNegativeInteger(row.score),
      playedSeconds: toNonNegativeInteger(row.played_seconds),
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

async function readSaveResponse(response: Response): Promise<PlayerSaveApiResponse> {
  return await response.json().catch(() => ({})) as PlayerSaveApiResponse;
}

function validateGameSlug(gameSlug: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(gameSlug) || gameSlug.length > 120) {
    throw new Error("This game cannot be saved.");
  }
}

export async function loadPlayerGameSession(
  gameSlug: string,
  slot = DEFAULT_PLAYER_SAVE_SLOT,
): Promise<PlayerGameSession | null> {
  validateGameSlug(gameSlug);
  if (!isPlayerSaveSlot(slot)) throw new Error("Choose a valid save slot.");
  const response = await fetch(
    `/api/player/sessions?gameSlug=${encodeURIComponent(gameSlug)}&slot=${encodeURIComponent(slot)}`,
    { cache: "no-store" },
  );
  const body = await readSaveResponse(response);
  if (!response.ok) throw new Error(body.error || "Could not load this player save.");
  return body.session ? parsePlayerGameSession(body.session) : null;
}

export async function savePlayerGameSession(
  gameSlug: string,
  session: Pick<PlayerGameSession, "state" | "score" | "playedSeconds"> & Partial<Pick<PlayerGameSession, "slot" | "stateVersion">>,
) {
  validateGameSlug(gameSlug);
  const slot = session.slot ?? DEFAULT_PLAYER_SAVE_SLOT;
  if (!isPlayerSaveSlot(slot)) throw new Error("Choose a valid save slot.");

  const response = await fetch("/api/player/sessions", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      gameSlug,
      slot,
      state: normalizePlayerState(session.state),
      stateVersion: normalizePlayerStateVersion(session.stateVersion),
      score: toNonNegativeInteger(session.score),
      playedSeconds: toNonNegativeInteger(session.playedSeconds),
    }),
    cache: "no-store",
  });
  const body = await readSaveResponse(response);
  if (!response.ok) throw new Error(body.error || "Could not save this player checkpoint.");
}

export async function deletePlayerGameSession(
  gameSlug: string,
  slot = DEFAULT_PLAYER_SAVE_SLOT,
) {
  validateGameSlug(gameSlug);
  if (!isPlayerSaveSlot(slot)) throw new Error("Choose a valid save slot.");

  const response = await fetch(
    `/api/player/sessions?gameSlug=${encodeURIComponent(gameSlug)}&slot=${encodeURIComponent(slot)}`,
    { method: "DELETE", cache: "no-store" },
  );
  const body = await readSaveResponse(response);
  if (!response.ok) throw new Error(body.error || "Could not delete this player checkpoint.");
}
