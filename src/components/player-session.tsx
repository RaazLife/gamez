"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { Cloud, LogOut, Play, Save, Trash2, UserRound } from "lucide-react";
import { getPlayerSupabaseClient } from "@/lib/supabase-browser";
import {
  deletePlayerGameSession,
  loadPlayerGameSession,
  normalizePlayerState,
  savePlayerGameSession,
} from "@/lib/player-progress";
import type { PlayerGameSession } from "@/lib/player-progress";
import type { GameMode } from "@/lib/games";

type StatusMessage = { tone: "error" | "info" | "success"; text: string };

type PlayerSessionValue = {
  client: ReturnType<typeof getPlayerSupabaseClient>;
  user: User | null;
  authReady: boolean;
  gameSlug: string;
  gameMode: GameMode | null;
  supportsProgress: boolean;
  sessionLoaded: boolean;
  savedSession: PlayerGameSession | null;
  saveLocation: "device" | "account" | null;
  canResume: boolean;
  saveLocked: boolean;
  resumeVersion: number;
  isSaving: boolean;
  statusMessage: StatusMessage | null;
  setStatusMessage: (message: StatusMessage | null) => void;
  saveSession: (state: unknown, score?: number, playedSeconds?: number) => Promise<boolean>;
  claimCurrentGame: () => void;
  clearSession: () => Promise<void>;
  requestResume: () => void;
};

type PlayerSessionProviderProps = {
  gameSlug: string;
  gameMode: GameMode | null;
  supportsProgress: boolean;
  children: ReactNode;
};

const PlayerSessionContext = createContext<PlayerSessionValue | null>(null);
const guestSessionKey = (slug: string) => `gamez:guest-session:${slug}`;

function safeCounter(value: number) {
  return Number.isFinite(value) ? Math.min(2_147_483_647, Math.max(0, Math.floor(value))) : 0;
}

function readGuestSession(gameSlug: string): PlayerGameSession | null {
  try {
    const raw = window.localStorage.getItem(guestSessionKey(gameSlug));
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
      state: normalizePlayerState(row.state),
      score: typeof row.score === "number" && Number.isFinite(row.score) ? Math.max(0, Math.floor(row.score)) : 0,
      playedSeconds: typeof row.playedSeconds === "number" && Number.isFinite(row.playedSeconds) ? Math.max(0, Math.floor(row.playedSeconds)) : 0,
      updatedAt: row.updatedAt,
    };
  } catch {
    return null;
  }
}

export function PlayerSessionProvider({ gameSlug, gameMode, supportsProgress, children }: PlayerSessionProviderProps) {
  const client = useMemo(() => getPlayerSupabaseClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!client);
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
  const sessionLoaded = authReady && loadedIdentity === identity;
  const savedSession = sessionLoaded ? storedSession : null;
  const saveLocation = sessionLoaded ? storedLocation : null;
  const canResume = Boolean(
    supportsProgress && savedSession && (gameMode === null || savedSession.state.gamezMode === gameMode),
  );

  useEffect(() => {
    if (!client) return;
    let active = true;
    let authEventReceived = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      if (!active) return;
      setUser(session?.user ?? null);
      setAuthReady(true);
    });

    void client.auth.getSession().then(({ data }) => {
      if (!active || authEventReceived) return;
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    }).catch(() => {
      if (active && !authEventReceived) setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;

    async function loadSession() {
      let nextSession: PlayerGameSession | null = null;
      let nextLocation: "device" | "account" | null = null;
      let cloudUnavailable = false;
      try {
        if (client && userId) {
          try {
            nextSession = await loadPlayerGameSession(client, userId, gameSlug);
            if (nextSession) {
              nextLocation = "account";
            } else {
              nextSession = readGuestSession(gameSlug);
              if (nextSession) nextLocation = "device";
            }
          } catch {
            cloudUnavailable = true;
            nextSession = readGuestSession(gameSlug);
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
  }, [authReady, client, gameSlug, identity, userId]);

  const claimCurrentGame = useCallback(() => {
    saveLockedRef.current = false;
    setSaveLocked(false);
  }, []);

  const saveSession = useCallback(async (state: unknown, score = 0, playedSeconds = 0) => {
    if (!supportsProgress || !sessionLoaded || saveLockedRef.current) return false;
    setIsSaving(true);
    try {
      const safeState = normalizePlayerState(state);
      const nextSession: PlayerGameSession = {
        gameSlug,
        state: safeState,
        score: safeCounter(score),
        playedSeconds: safeCounter(playedSeconds),
        updatedAt: new Date().toISOString(),
      };
      let savedToDevice = !userId;
      if (client && userId) {
        try {
          await savePlayerGameSession(client, userId, gameSlug, nextSession);
          savedToDevice = false;
        } catch {
          window.localStorage.setItem(guestSessionKey(gameSlug), JSON.stringify(nextSession));
          savedToDevice = true;
        }
      } else {
        window.localStorage.setItem(guestSessionKey(gameSlug), JSON.stringify(nextSession));
      }
      setStoredSession(nextSession);
      setStoredLocation(savedToDevice ? "device" : "account");
      setLoadedIdentity(identity);
      setLoadErrorIdentity(savedToDevice && userId ? identity : "");
      if (savedToDevice && userId) {
        setStatusMessage({ tone: "info", text: "Cloud sync is unavailable. This checkpoint was saved on this device." });
      }
      return true;
    } catch {
      setStatusMessage({ tone: "error", text: userId ? "Could not save this checkpoint. You can keep playing." : "This browser could not store a local save." });
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [client, gameSlug, identity, sessionLoaded, supportsProgress, userId]);

  const clearSession = useCallback(async () => {
    if (!savedSession) return;
    setStatusMessage(null);
    try {
      if (client && userId) {
        await deletePlayerGameSession(client, userId, gameSlug);
      }
      try { window.localStorage.removeItem(guestSessionKey(gameSlug)); } catch { /* Local cleanup is best-effort after the cloud delete. */ }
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
    claimCurrentGame();
    if (userId && saveLocation === "device") {
      void saveSession(savedSession.state, savedSession.score, savedSession.playedSeconds);
    }
    setResumeVersion((version) => version + 1);
  }, [canResume, claimCurrentGame, saveLocation, saveSession, savedSession, userId]);

  const value = useMemo<PlayerSessionValue>(() => ({
    client,
    user,
    authReady,
    gameSlug,
    gameMode,
    supportsProgress,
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
    requestResume,
    resumeVersion,
    saveLocked,
    saveSession,
    saveLocation,
    savedSession,
    sessionLoaded,
    statusMessage,
    supportsProgress,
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
    authReady,
    gameSlug,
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
  const [formMode, setFormMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formBusy, setFormBusy] = useState(false);

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (formMode === "signup" && password.length < 8) {
      setStatusMessage({ tone: "error", text: "Choose a password with at least 8 characters." });
      return;
    }
    if (password.length < 1 || password.length > 256) {
      setStatusMessage({ tone: "error", text: "Enter a valid password." });
      return;
    }

    setFormBusy(true);
    setStatusMessage(null);
    try {
      if (formMode === "signup") {
        const { data, error } = await client.auth.signUp({ email: normalizedEmail, password });
        if (error) throw error;
        setPassword("");
        setStatusMessage(data.session
          ? { tone: "success", text: "Your account is ready. You are signed in." }
          : { tone: "info", text: "Check your inbox for a confirmation link. If you already have an account, sign in instead." });
      } else {
        const { error } = await client.auth.signInWithPassword({ email: normalizedEmail, password });
        if (error) throw error;
        setPassword("");
        setStatusMessage({ tone: "success", text: "You are signed in. Your saved session is loading." });
      }
    } catch {
      setStatusMessage({ tone: "error", text: formMode === "signin" ? "Could not sign in with those details." : "Could not create an account. Check the email and try again." });
    } finally {
      setFormBusy(false);
    }
  }

  async function signOut() {
    if (!client) return;
    setStatusMessage(null);
    try {
      const { error } = await client.auth.signOut();
      if (error) setStatusMessage({ tone: "error", text: "Could not sign out. Please try again." });
      else setStatusMessage({ tone: "info", text: "Signed out. Guest progress stays on this device." });
    } catch {
      setStatusMessage({ tone: "error", text: "Could not sign out. Please try again." });
    }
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

      {!supportsProgress && <div className="player-account-limited"><Cloud size={16} aria-hidden="true" /><span>This uploaded game is isolated for safety and does not expose its game state to Gamez. Guest play is still available; the game may have its own save system. Your account can sync supported games.</span></div>}
      {user ? (
        <div className="player-account-signed-in">
          <div><span className="player-account-status"><span /> SIGNED IN</span><strong>{user.email ?? "Player account"}</strong></div>
          <button className="player-account-secondary" type="button" onClick={() => void signOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button>
        </div>
      ) : !client ? (
        <div className="player-account-limited"><Cloud size={16} aria-hidden="true" /><span>Cloud accounts are not configured yet. You can still play as a guest; local saves stay in this browser.</span></div>
      ) : (
        <form className="player-account-form" onSubmit={submitAccount}>
          <label>Email address<input type="email" name="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Password<input type="password" name="password" autoComplete={formMode === "signin" ? "current-password" : "new-password"} required minLength={formMode === "signup" ? 8 : 1} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <div className="player-account-actions">
            <button className="player-account-primary" type="submit" disabled={formBusy || !authReady}>{formBusy ? "Please wait…" : formMode === "signin" ? "Sign in" : "Create account"}</button>
            <button className="player-account-link" type="button" onClick={() => { setFormMode((mode) => mode === "signin" ? "signup" : "signin"); setStatusMessage(null); }}>
              {formMode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
            </button>
          </div>
        </form>
      )}

      {supportsProgress && (
        <div className="player-saved-session" aria-live="polite">
          <div className="player-saved-copy">
            <span className="player-saved-icon"><Save size={15} aria-hidden="true" /></span>
            <div>
              <strong>{!sessionLoaded ? "Checking for a saved session…" : savedSession ? "Your session is saved" : "No saved session yet"}</strong>
              <span>{savedSession ? `Last saved ${updatedLabel} · score ${savedSession.score} · ${saveLocation === "account" ? "account" : "this device"}` : "Your current game will save here as you play."}</span>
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
      <p className="player-account-footnote">Guest saves stay in this browser. Signed-in saves use your Gamez account and can be deleted here.</p>
    </section>
  );
}
