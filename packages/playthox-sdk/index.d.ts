export type JsonObject = Record<string, unknown>;
export type SaveSlot = string;
export type StorageLocation = "cloud" | "device";

export interface PlayThoxRestore {
  state: JsonObject | null;
  updatedAt: string | null;
  gameSlug: string | null;
  slot: SaveSlot;
  stateVersion: number;
  /** The version the save had before SDK migrations ran, or null if no migration was needed. */
  migratedFrom: number | null;
}

export interface SaveProgress {
  score?: number;
  playedSeconds?: number;
  /** Lowercase letters, numbers, underscores, or hyphens; defaults to "default". */
  slot?: SaveSlot;
  /** Positive integer. Defaults to the connect option's stateVersion (or 1). */
  stateVersion?: number;
}

export type SaveResult =
  | { status: "saved"; storage: StorageLocation; slot: SaveSlot; updatedAt: string | null }
  | { status: "queued"; reason?: string; slot: SaveSlot }
  | { status: "unavailable"; reason?: string; retryAfterMs?: number };

export interface SaveFlushResult {
  status: "flushed" | "queued";
  pending: number;
}

export type StateMigration = (state: JsonObject) => JsonObject | Promise<JsonObject>;

export interface ConnectOptions {
  /** Exact PlayThox site origin, such as https://gamez-psi.vercel.app. */
  playthoxOrigin?: string;
  /** @deprecated Use playthoxOrigin. */
  gamezOrigin?: string;
  onRestore?: (restore: PlayThoxRestore) => unknown | Promise<unknown>;
  onError?: (error: unknown) => void;
  autoReady?: boolean;
  /** Current state schema version written by this game. */
  stateVersion?: number;
  /** Sequential migrations keyed by the version they upgrade, e.g. migrations[1] maps v1 to v2. */
  migrations?: Record<number, StateMigration>;
}

export interface SessionSlot {
  slot: SaveSlot;
  state: JsonObject;
  stateVersion: number;
  migratedFrom: number | null;
  score: number;
  playedSeconds: number;
  updatedAt: string | null;
}

export type SessionLoadResult =
  | { status: "loaded"; session: SessionSlot }
  | { status: "not-found"; slot: SaveSlot }
  | { status: "unavailable"; reason?: string };

export interface AchievementResult {
  status: "unlocked" | "already-unlocked" | "local" | "unavailable";
}

export interface AggregateEventResult {
  status: "recorded" | "limit-reached" | "rate-limited" | "unavailable";
}

export interface MultiplayerPlayer {
  playerId: string;
  displayName: string;
}

export interface MultiplayerRoom {
  code: string;
  playerId: string;
  displayName: string;
  maxPlayers: number;
  players: MultiplayerPlayer[];
}

export type MultiplayerRequestResult =
  | { status: "ready"; room: MultiplayerRoom }
  | { status: "sent" }
  | { status: "left" }
  | { status: "unavailable"; reason?: string };

export type MultiplayerConnectionStatus = "connected" | "reconnecting" | "disconnected";
export type MultiplayerLifecycleStatus = "visible" | "hidden";

export interface MultiplayerMessage {
  playerId: string;
  type: string;
  payload: JsonObject;
  /** Monotonic per sender for the current room; null for messages from older bridges. */
  sequence: number | null;
  /** True when one or more sequence values were not observed since the last message. */
  sequenceGap: boolean;
}

export interface MultiplayerResyncNotice {
  playerId: string;
  expectedSequence: number;
  receivedSequence: number;
}

export interface MultiplayerApi {
  createRoom(options?: { displayName?: string; maxPlayers?: number }): Promise<MultiplayerRequestResult>;
  joinRoom(options: { code: string; displayName?: string }): Promise<MultiplayerRequestResult>;
  leaveRoom(): Promise<MultiplayerRequestResult>;
  send(type: string, payload: JsonObject): Promise<MultiplayerRequestResult>;
  onMessage(callback: (message: MultiplayerMessage) => void): () => void;
  onPlayersChanged(callback: (players: MultiplayerPlayer[]) => void): () => void;
  onConnectionChanged(callback: (status: MultiplayerConnectionStatus) => void): () => void;
  onLifecycle(callback: (status: MultiplayerLifecycleStatus) => void): () => void;
  onResyncRequired(callback: (notice: MultiplayerResyncNotice) => void): () => void;
  readonly connectionStatus: MultiplayerConnectionStatus;
  readonly currentRoom: MultiplayerRoom | null;
}

export interface PlayThoxSession {
  readonly version: 1;
  readonly isEmbedded: boolean;
  readonly isRestored: boolean;
  ready(): boolean;
  requestRestore(): boolean;
  save(state: JsonObject, progress?: SaveProgress): boolean;
  /** Resolves after the parent confirms cloud/device persistence, or queued after retry attempts. */
  saveAsync(state: JsonObject, progress?: SaveProgress): Promise<SaveResult>;
  /** Waits for outstanding save acknowledgements up to timeoutMs (default 10 seconds). */
  flush(options?: { timeoutMs?: number }): Promise<SaveFlushResult>;
  sessions: {
    load(options?: { slot?: SaveSlot }): Promise<SessionLoadResult>;
    readonly maxSlots: number;
  };
  achievements: {
    /** Stores only a private achievement identifier and unlock timestamp; no public profile data is shared. */
    unlock(achievementId: string): Promise<AchievementResult>;
  };
  analytics: {
    /** Records one aggregate event name without player IDs or custom properties. */
    track(eventName: string): Promise<AggregateEventResult>;
  };
  ads: {
    requestBreak(options?: { placement?: "level-end" | "pause" | "user-requested" }): Promise<{ status: "shown" | "unavailable" }>;
  };
  multiplayer: MultiplayerApi;
  destroy(): void;
}

export interface PlayThoxSDKGlobal {
  readonly version: 1;
  readonly maxStateBytes: number;
  connect(options?: ConnectOptions): PlayThoxSession;
}

declare global {
  interface Window {
    PlayThoxSDK?: PlayThoxSDKGlobal;
    /** @deprecated Use PlayThoxSDK. */
    GamezSDK?: PlayThoxSDKGlobal;
  }
}

export declare const PlayThoxSDK: PlayThoxSDKGlobal;
/** @deprecated Use PlayThoxSDK. */
export declare const GamezSDK: PlayThoxSDKGlobal;
export declare const connect: PlayThoxSDKGlobal["connect"];
export default PlayThoxSDK;

/** @deprecated Use PlayThoxRestore. */
export type GamezRestore = PlayThoxRestore;
/** @deprecated Use PlayThoxSession. */
export type GamezSession = PlayThoxSession;
/** @deprecated Use PlayThoxSDKGlobal. */
export type GamezSDKGlobal = PlayThoxSDKGlobal;
