export const gameMultiplayerLimits = Object.freeze({
  defaultMaxPlayers: 4,
  minPlayers: 2,
  maxPlayers: 8,
  maxDisplayNameLength: 24,
  maxMessageBytes: 4096,
  maxMessageTypeLength: 48,
  messagesPerSecond: 20,
  heartbeatIntervalMs: 30_000,
  requestTimeoutMs: 15_000,
});

export const gameMultiplayerInviteCodePattern = /^[A-HJ-NP-Z2-9]{8}$/;
export const gameMultiplayerMessageTypePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/;

export type GameMultiplayerPlayer = {
  playerId: string;
  displayName: string;
};

export type GameMultiplayerRoomSummary = {
  code: string;
  playerId: string;
  displayName: string;
  maxPlayers: number;
  players: GameMultiplayerPlayer[];
};

export function normalizeGameMultiplayerDisplayName(value: unknown) {
  if (typeof value !== "string") return "Player";
  const normalized = value.normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return Array.from(normalized).slice(0, gameMultiplayerLimits.maxDisplayNameLength).join("") || "Player";
}

export function isGameMultiplayerInviteCode(value: unknown): value is string {
  return typeof value === "string" && gameMultiplayerInviteCodePattern.test(value);
}

export function isGameMultiplayerMessageType(value: unknown): value is string {
  return typeof value === "string" && gameMultiplayerMessageTypePattern.test(value);
}

export function isGameMultiplayerPayload(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" && new TextEncoder().encode(serialized).byteLength <= gameMultiplayerLimits.maxMessageBytes;
  } catch {
    return false;
  }
}

export function normalizeGameMultiplayerMaxPlayers(value: unknown) {
  if (value === undefined || value === null) return gameMultiplayerLimits.defaultMaxPlayers;
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < gameMultiplayerLimits.minPlayers || value > gameMultiplayerLimits.maxPlayers) return null;
  return value;
}
