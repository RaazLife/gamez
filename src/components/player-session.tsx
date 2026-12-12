"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { Cloud, LogOut, Play, Save, Trash2, UserRound } from "lucide-react";
import { usePlayerAuth } from "@/components/player-auth";
import type { PlayerAuthContextValue } from "@/components/player-auth";
import {
  DEFAULT_PLAYER_SAVE_SLOT,
  deleteLocalPlayerGameSession,
  deletePlayerGameSession,
  isPlayerSaveSlot,
  loadPlayerGameSession,
  normalizePlayerState,
  normalizePlayerStateVersion,
  savePlayerGameSession,
} from "@/lib/player-progress";
import type { PlayerGameSession } from "@/lib/player-progress";
import type { GameMode } from "@/lib/games";

type StatusMessage = { tone: "error" | "info" | "success"; text: string };
export type PlayerSaveResult = { ok: true; storage: "cloud" | "device" } | { ok: false; reason: "invalid" | "unavailable" };

type PlayerSessionValue = {
  client: PlayerAuthContextValue["client"];
  user: PlayerAuthContextValue["user"];
  authReady: boolean;
  gameSlug: string;
  gameMode: GameMode | null;
  supportsProgress: boolean;
  playerFeaturesEnabled: boolean;
  sessionLoaded: boolean;
  savedSession: PlayerGameSession | null;
  saveLocation: "device" | "account" | null;
  canResume: boolean;
  saveLocked: boolean;
  resumeVersion: number;
  isSaving: boolean;
  statusMessage: StatusMessage | null;
  setStatusMessage: (message: StatusMessage | null) => void;
  saveSession: (state: unknown, score?: number, playedSeconds?: number, slot?: string, stateVersion?: number) => Promise<PlayerSaveResult | null>;
  loadSaveSlot: (slot: string) => Promise<PlayerGameSession | null>;
  recordGamePlay: () => void;
  claimCurrentGame: () => void;
  clearSession: () => Promise<void>;
  requestResume: () => void;
};

type PlayerSessionProviderProps = {
  gameSlug: string;
  gameMode: GameMode | null;
  supportsProgress: boolean;
  playerFeaturesEnabled?: boolean;
  children: ReactNode;
};

const PlayerSessionContext = createContext<PlayerSessionValue | null>(null);
const guestSessionKey = (slug: string, slot = DEFAULT_PLAYER_SAVE_SLOT) =>
  slot === DEFAULT_PLAYER_SAVE_SLOT ? `gamez:guest-session:${slug}` : `gamez:guest-session:${slug}:${slot}`;

function safeCounter(value: number) {
  return Number.isFinite(value) ? Math.min(2_147_483_647, Math.max(0, Math.floor(value))) : 0;
}

function readGuestSession(gameSlug: string, slot = DEFAULT_PLAYER_SAVE_SLOT): PlayerGameSession | null {
  if (!isPlayerSaveSlot(slot)) return null;
  try {
    const raw = window.localStorage.getItem(guestSessionKey(gameSlug, slot));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (
      row.gameSlug !== gameSlug ||
      !row.state ||
      typeof row.state !== "object" ||
      Array.isArray(row.state) ||
      typeof row.updatedAt !== "string" ||
      !Number.isFinite(Date.parse(row.updatedAt))
    ) return null;

    return {
      gameSlug,
      slot,
      state: normalizePlayerState(row.state),
      stateVersion: normalizePlayerStateVersion(row.stateVersion),
      score: typeof row.score === "number" && Number.isFinite(row.score) ? Math.max(0, Math.floor(row.score)) : 0,
      playedSeconds: typeof row.playedSeconds === "number" && Number.isFinite(row.playedSeconds) ? Math.max(0, Math.floor(row.playedSeconds)) : 0,
      updatedAt: row.updatedAt,
    };
  } catch {
    return null;
  }
}

function preferNewerSave(cloudSession: PlayerGameSession | null, deviceSession: PlayerGameSession | null) {
  if (!cloudSession) return deviceSession;
  if (!deviceSession) return cloudSession;
  return Date.parse(deviceSession.updatedAt) > Date.parse(cloudSession.updatedAt)
    ? deviceSession
    : cloudSession;
}

export function PlayerSessionProvider({ gameSlug, gameMode, supportsProgress, playerFeaturesEnabled = true, children }: PlayerSessionProviderProps) {
  const accountAuth = usePlayerAuth();
  const client = playerFeaturesEnabled ? accountAuth.client : null;
  const user = playerFeaturesEnabled ? accountAuth.user : null;
  const authReady = playerFeaturesEnabled ? accountAuth.authReady : true;
  const [storedSession, setStoredSession] = useState<PlayerGameSession | null>(null);
  const [storedLocation, setStoredLocation] = useState<"device" | "account" | null>(null);
  const [loadedIdentity, setLoadedIdentity] = useState("");
  const [loadErrorIdentity, setLoadErrorIdentity] = useState("");
  const [saveLocked, setSaveLocked] = useState(false);
  const saveLockedRef = useRef(false);
  const [resumeVersion, setResumeVersion] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const userId = user?.id ?? null;
  const identity = `${gameSlug}:${userId ?? "guest"}`;
  const sessionLoaded = !playerFeaturesEnabled || (authReady && loadedIdentity === identity);
  const savedSession = playerFeaturesEnabled && sessionLoaded ? storedSession : null;
  const saveLocation = playerFeaturesEnabled && sessionLoaded ? storedLocation : null;
  const canResume = Boolean(
    supportsProgress && savedSession && (gameMode === null || savedSession.state.gamezMode === gameMode),
  );

  useEffect(() => {
    if (!playerFeaturesEnabled || !authReady) return;
    let active = true;

    async function loadSession() {
      let nextSession: PlayerGameSession | null = null;
      let nextLocation: "device" | "account" | null = null;
      let cloudUnavailable = false;
      try {
        if (client && userId) {
          const deviceSession = readGuestSession(gameSlug);
          try {
            const cloudSession = await loadPlayerGameSession(gameSlug);
            nextSession = preferNewerSave(cloudSession, deviceSession);
            if (nextSession) nextLocation = nextSession === deviceSession && deviceSession !== null ? "device" : "account";
          } catch {
            cloudUnavailable = true;
            nextSession = deviceSession;
            if (nextSession) nextLocation = "device";
          }
        } else {
          nextSession = readGuestSession(gameSlug);
          if (nextSession) nextLocation = "device";
        }
      } finally {
        if (!active) return;
        setStoredSession(nextSession);
        setStoredLocation(nextLocation);
        saveLockedRef.current = Boolean(nextSession);
        setSaveLocked(Boolean(nextSession));
        setLoadErrorIdentity(cloudUnavailable ? identity : "");
        setLoadedIdentity(identity);
      }
    }

    void loadSession();
    return () => { active = false; };
  }, [authReady, client, gameSlug, identity, playerFeaturesEnabled, userId]);

  const claimCurrentGame = useCallback(() => {
    saveLockedRef.current = false;
    setSaveLocked(false);
  }, []);

  const recordGamePlay = useCallback(() => {
    if (!playerFeaturesEnabled || !authReady || !userId || !user?.email_confirmed_at) return;
    void fetch("/api/player/plays", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gameSlug }),
      cache: "no-store",
    }).catch(() => undefined);
  }, [authReady, gameSlug, playerFeaturesEnabled, user?.email_confirmed_at, userId]);

  const loadSaveSlot = useCallback(async (slot: string) => {
    if (!supportsProgress || !sessionLoaded || !isPlayerSaveSlot(slot)) return null;
    const deviceSession = readGuestSession(gameSlug, slot);
    if (client && userId) {
      try {
        const cloudSession = await loadPlayerGameSession(gameSlug, slot);
        return preferNewerSave(cloudSession, deviceSession);
      } catch {
        // A device copy remains usable when cloud sync is offline.
      }
    }
    return deviceSession;
  }, [client, gameSlug, sessionLoaded, supportsProgress, userId]);

  const saveSession = useCallback(async (
    state: unknown,
    score = 0,
    playedSeconds = 0,
    slot = DEFAULT_PLAYER_SAVE_SLOT,
    stateVersion = 1,
  ): Promise<PlayerSaveResult | null> => {
    if (!supportsProgress || !sessionLoaded || saveLockedRef.current) return null;
    if (!isPlayerSaveSlot(slot)) return { ok: false, reason: "invalid" };
    setIsSaving(true);
    try {
      const nextSession: PlayerGameSession = {
        gameSlug,
        slot,
        state: normalizePlayerState(state),
        stateVersion: normalizePlayerStateVersion(stateVersion),
        score: safeCounter(score),
        playedSeconds: safeCounter(playedSeconds),
        updatedAt: new Date().toISOString(),
      };
      let stagedOnDevice = false;
      try {
        window.localStorage.setItem(guestSessionKey(gameSlug, slot), JSON.stringify(nextSession));
        stagedOnDevice = true;
      } catch {
        // Cloud sync can still succeed if this browser blocks local storage.
      }

      let storage: "cloud" | "device" | null = null;
      if (client && userId) {
        try {
          await savePlayerGameSession(gameSlug, nextSession);
          storage = "cloud";
        } catch {
          if (stagedOnDevice) storage = "device";
        }
        if (storage === "cloud" && stagedOnDevice) {
          try { window.localStorage.removeItem(guestSessionKey(gameSlug, slot)); } catch { /* The confirmed cloud copy remains authoritative. */ }
        }
      } else if (stagedOnDevice) {
        storage = "device";
      }

      if (!storage) {
        setStatusMessage({ tone: "error", text: userId ? "Could not save this checkpoint to cloud or this device." : "This browser could not store a local save." });
        return { ok: false, reason: "unavailable" };
      }

      if (slot === DEFAULT_PLAYER_SAVE_SLOT) {
        setStoredSession(nextSession);
        setStoredLocation(storage === "device" ? "device" : "account");
        setLoadedIdentity(identity);
        setLoadErrorIdentity(storage === "device" && userId ? identity : "");
      }
      if (storage === "device" && userId) {
        setStatusMessage({ tone: "info", text: "Cloud sync is unavailable. This checkpoint was saved on this device and will retry at the next save." });
      }
      return { ok: true, storage };
    } catch {
      setStatusMessage({ tone: "error", text: "This checkpoint could not be saved. You can keep playing." });
      return { ok: false, reason: "invalid" };
    } finally {
      setIsSaving(false);
    }
  }, [client, gameSlug, identity, sessionLoaded, supportsProgress, userId]);

  const clearSession = useCallback(async () => {
    if (!savedSession) return;
    setStatusMessage(null);
    try {
      if (client && userId) {
        await deletePlayerGameSession(gameSlug, savedSession.slot);
      }
      deleteLocalPlayerGameSession(gameSlug, savedSession.slot);
      setStoredSession(null);
      setStoredLocation(null);
      setLoadedIdentity(identity);
      saveLockedRef.current = false;
      setSaveLocked(false);
      setStatusMessage({ tone: "success", text: "Saved progress cleared." });
    } catch {
      setStatusMessage({ tone: "error", text: "Could not clear this save. Please try again." });
    }
  }, [client, gameSlug, identity, savedSession, userId]);

  const requestResume = useCallback(() => {
    if (!canResume || !savedSession) return;
    recordGamePlay();
    claimCurrentGame();
    if (userId && saveLocation === "device") {
      void saveSession(savedSession.state, savedSession.score, savedSession.playedSeconds, savedSession.slot, savedSession.stateVersion);
    }
    setResumeVersion((version) => version + 1);
  }, [canResume, claimCurrentGame, recordGamePlay, saveLocation, saveSession, savedSession, userId]);

  const value = useMemo<PlayerSessionValue>(() => ({
    client,
    user,
    authReady,
    gameSlug,
    gameMode,
    supportsProgress,
    playerFeaturesEnabled,
    sessionLoaded,
    savedSession,
    saveLocation,
    canResume,
    saveLocked,
    resumeVersion,
    isSaving,
    statusMessage: loadErrorIdentity === identity
      ? { tone: "info", text: "Cloud saves are not ready yet. You can still play as a guest." }
      : statusMessage,
    setStatusMessage,
    saveSession,
    loadSaveSlot,
    recordGamePlay,
    claimCurrentGame,
    clearSession,
    requestResume,
  }), [
    authReady,
    canResume,
    claimCurrentGame,
    clearSession,
    client,
    gameMode,
    gameSlug,
    identity,
    isSaving,
    loadErrorIdentity,
    loadSaveSlot,
    requestResume,
    resumeVersion,
    saveLocked,
    saveSession,
    recordGamePlay,
    saveLocation,
    savedSession,
    sessionLoaded,
    statusMessage,
    supportsProgress,
    playerFeaturesEnabled,
    user,
  ]);

  return <PlayerSessionContext.Provider value={value}>{children}</PlayerSessionContext.Provider>;
}

export function usePlayerSession() {
  const context = useContext(PlayerSessionContext);
  if (!context) throw new Error("usePlayerSession must be used inside PlayerSessionProvider.");
  return context;
}

export function PlayerAccountPanel() {
  const {
    client,
    user,
    gameSlug,
    gameMode,
    supportsProgress,
    sessionLoaded,
    savedSession,
    saveLocation,
    canResume,
    saveLocked,
    isSaving,
    statusMessage,
    setStatusMessage,
    clearSession,
    requestResume,
    claimCurrentGame,
  } = usePlayerSession();
  const { openAuthDialog, signOut } = usePlayerAuth();

  async function handleSignOut() {
    setStatusMessage(null);
    const succeeded = await signOut();
    setStatusMessage(succeeded
      ? { tone: "info", text: "Signed out. Guest progress stays on this device." }
      : { tone: "error", text: "Could not sign out. Please try again." });
  }

  const updatedLabel = savedSession
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(savedSession.updatedAt))
    : "";

  return (
    <section className="player-account-card" aria-labelledby="player-account-title">
      <div className="player-account-heading">
        <span className="player-account-icon"><UserRound size={18} aria-hidden="true" /></span>
        <div>
          <span className="article-index">OPTIONAL PLAYER ACCOUNT</span>
          <h2 id="player-account-title">Pick up where you left off.</h2>
          <p>Play as a guest, save on this device, or sign in to sync supported game sessions.</p>
        </div>
      </div>

      {gameMode === null && supportsProgress && <div className="player-account-limited"><Cloud size={16} aria-hidden="true" /><span>Partner games save only when their developer implements the PlayThox session bridge. Uploaded builds remain in an opaque-origin sandbox; the bridge shares game state only and never gives a game your account credentials.</span></div>}
      {!supportsProgress && <div className="player-account-limited"><Cloud size={16} aria-hidden="true" /><span>This game does not provide a PlayThox progress bridge. Guest play is still available, and the game may have its own save system.</span></div>}
      {user ? (
        <div className="player-account-signed-in">
          <div><span className="player-account-status"><span /> SIGNED IN</span><strong>{user.email ?? "Player account"}</strong><Link className="player-account-link" href="/account">Account details</Link></div>
          <button className="player-account-secondary" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button>
        </div>
      ) : !client ? (
        <div className="player-account-limited"><Cloud size={16} aria-hidden="true" /><span>Cloud accounts are not configured yet. You can still play as a guest; local saves stay in this browser.</span></div>
      ) : (
        <div className="player-account-signin">
          <span>Sign in or create an account to sync supported saves across devices.</span>
          <button className="player-account-primary" type="button" onClick={() => openAuthDialog("signin")}>
            <UserRound size={14} aria-hidden="true" /> Sign in or sign up
          </button>
        </div>
      )}

      {supportsProgress && (
        <div className="player-saved-session" aria-live="polite">
          <div className="player-saved-copy">
            <span className="player-saved-icon"><Save size={15} aria-hidden="true" /></span>
            <div>
              <strong>{!sessionLoaded ? "Checking for a saved session…" : savedSession ? "Your session is saved" : "No saved session yet"}</strong>
              <span>{savedSession
                ? `Last saved ${updatedLabel} · score ${savedSession.score} · ${saveLocation === "account" ? "account" : "this device"}`
                : gameMode === null
                  ? "This developer game must send checkpoints through the PlayThox save bridge before progress appears here."
                  : "Your current game will save here as you play."}</span>
            </div>
          </div>
          <div className="player-saved-actions">
            {savedSession && saveLocked && <button className="player-account-link" type="button" onClick={() => { claimCurrentGame(); setStatusMessage({ tone: "info", text: "The current game will replace this checkpoint at its next save." }); }}>Use this run instead</button>}
            {savedSession && canResume && <button className="player-account-primary" type="button" onClick={requestResume}><Play size={14} fill="currentColor" aria-hidden="true" /> Resume</button>}
            {savedSession && <button className="player-account-clear" type="button" onClick={() => void clearSession()} aria-label={`Clear saved progress for ${gameSlug}`} title="Clear saved progress"><Trash2 size={15} aria-hidden="true" /></button>}
            {isSaving && <span className="player-saving-indicator">Saving…</span>}
          </div>
        </div>
      )}

      {statusMessage && <p className={`player-account-message player-account-message-${statusMessage.tone}`} role={statusMessage.tone === "error" ? "alert" : "status"}>{statusMessage.text}</p>}
      <p className="player-account-footnote">Guest saves stay in this browser. Signed-in saves use your PlayThox account and can be deleted here.</p>
    </section>
  );
}
