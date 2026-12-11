"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ArrowRight, Clock3, Gamepad2, LoaderCircle, LogOut, RefreshCw, Save, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { AccountAuthActivity } from "@/components/account-auth-activity";
import { BrandWatermark } from "@/components/brand-watermark";
import { usePlayerAuth } from "@/components/player-auth";
import type { AccountAuthActivitySummary, AccountProfileDetails } from "@/lib/account-profile-types";
import { deletePlayerGameSession } from "@/lib/player-progress";

type Account = {
  id: string;
  role: "player";
  email: string | null;
  emailConfirmedAt: string | null;
  displayName: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
};

type AccountGame = {
  gameSlug: string;
  title: string;
  coverUrl: string | null;
  available: boolean;
};

type PlayedGame = AccountGame & {
  playCount: number;
  firstPlayedAt: string;
  lastPlayedAt: string;
};

type SavedProgress = AccountGame & {
  score: number;
  playedSeconds: number;
  updatedAt: string;
};

type AccountResponse = {
  error?: string;
  account?: Account;
  profile?: AccountProfileDetails;
  authActivity?: AccountAuthActivitySummary;
  stats?: { gamesPlayed: number; playSessions: number; savedGames: number };
  playedGames?: PlayedGame[];
  savedProgress?: SavedProgress[];
};

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatDuration(seconds: number) {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (safeSeconds < 60) return `${safeSeconds} sec saved`;
  const minutes = Math.floor(safeSeconds / 60);
  return `${minutes} min saved`;
}

function coverImageStyle(value: string | null): CSSProperties | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return undefined;
    return { backgroundImage: `url(${JSON.stringify(url.href)})` };
  } catch {
    return undefined;
  }
}

export function PlayerAccountPage() {
  const { client, user, authReady, openAuthDialog, signOut } = usePlayerAuth();
  const [data, setData] = useState<AccountResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState("");
  const [busySlug, setBusySlug] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [profileDraft, setProfileDraft] = useState<AccountProfileDetails>({ fullName: "", country: null, phone: null });
  const [profileSaving, setProfileSaving] = useState(false);
  const userId = user?.id ?? "";

  const loadAccount = useCallback(async (requestedUserId: string) => {
    if (!requestedUserId) return;
    setLoading(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/player/account", { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as AccountResponse;
      if (!response.ok) throw new Error(body.error || "Could not load your player account.");
      if (body.account?.id !== requestedUserId || body.account.role !== "player") {
        throw new Error("This player account response could not be verified. Please sign in again.");
      }
      setData(body);
      setProfileDraft({
        fullName: body.profile?.fullName ?? body.account?.displayName ?? "",
        country: body.profile?.country ?? null,
        phone: body.profile?.phone ?? null,
      });
      setLoadedUserId(requestedUserId);
    } catch (error) {
      setData(null);
      setLoadedUserId(requestedUserId);
      setErrorMessage(error instanceof Error ? error.message : "Could not load your player account.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !userId || !user?.email_confirmed_at) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadAccount(userId);
    });
    return () => { active = false; };
  }, [authReady, loadAccount, user?.email_confirmed_at, userId]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || profileSaving) return;
    setProfileSaving(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/account/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(profileDraft),
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as { error?: string; profile?: AccountProfileDetails };
      if (!response.ok) throw new Error(body.error || "Could not save your player name.");
      if (!body.profile) throw new Error("Your name was saved, but the updated profile could not be confirmed.");
      setProfileDraft(body.profile);
      setData((current) => current ? {
        ...current,
        profile: body.profile,
        account: current.account ? { ...current.account, displayName: body.profile?.fullName ?? null } : current.account,
      } : current);
      setStatusMessage("Your player name was updated.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save your player name.");
    } finally {
      setProfileSaving(false);
    }
  }

  async function clearProgress(progress: SavedProgress) {
    if (!user || busySlug) return;
    if (!window.confirm(`Clear the saved checkpoint for “${progress.title}”? This will not affect the local guest save on another device.`)) return;
    setBusySlug(progress.gameSlug);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await deletePlayerGameSession(progress.gameSlug);
      setStatusMessage(`Saved progress for “${progress.title}” was cleared.`);
      await loadAccount(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not clear this saved progress.");
    } finally {
      setBusySlug("");
    }
  }

  async function handleSignOut() {
    setStatusMessage("");
    const succeeded = await signOut();
    if (!succeeded) setErrorMessage("Could not sign out. Please try again.");
  }

  if (!authReady) {
    return <section className="player-self-account-state" role="status"><LoaderCircle className="account-spinner" size={18} aria-hidden="true" /> Checking your player account…</section>;
  }

  if (!client) {
    return <section className="player-self-account-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Player accounts are not configured.</strong><p>Account details and cloud saves are temporarily unavailable.</p></div></section>;
  }

  if (!user) {
    return (
      <section className="player-self-account-state player-self-account-signin">
        <span className="account-panel-icon"><UserRound size={19} aria-hidden="true" /></span>
        <div><span className="article-index">PLAYER ACCOUNT</span><h2>Sign in to see your account.</h2><p>Use your player account to view games played and saved progress. Developer and admin data stay in their separate account areas.</p><button className="button button-primary" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create a player account <ArrowRight size={15} aria-hidden="true" /></button></div>
      </section>
    );
  }

  if (!user.email_confirmed_at) {
    return <section className="player-self-account-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Confirm your player account email.</strong><p>Follow the confirmation link from Supabase Auth, then sign in again to see saved account data.</p></div></section>;
  }

  const hasLoadedAccount = loadedUserId === user.id && data?.account?.id === user.id;
  const account = hasLoadedAccount ? data?.account : null;
  const stats = hasLoadedAccount ? data?.stats : null;
  const playedGames = hasLoadedAccount ? data?.playedGames ?? [] : [];
  const savedProgress = hasLoadedAccount ? data?.savedProgress ?? [] : [];
  const accountName = (profileDraft.fullName?.trim() || account?.displayName?.trim() || "").split(/\s+/)[0];
  const greetingName = accountName || "player";
  const avatarInitial = accountName ? accountName.charAt(0).toUpperCase() : "G";

  return (
    <section className="player-self-account" aria-label="Your player account">
      <div className="player-self-account-heading">
        <div className="player-self-account-welcome">
          <span className="player-self-account-avatar" aria-hidden="true">{avatarInitial}</span>
          <div>
            <span className="player-self-account-eyebrow"><span className="player-self-account-online" /> PLAYER DASHBOARD · PRIVATE TO YOU</span>
            <h2>Welcome back, {greetingName}.</h2>
            <p>Pick up your progress or find a new game to play.</p>
          </div>
        </div>
        <div className="player-self-account-actions">
          <button className="button button-quiet" type="button" onClick={() => void loadAccount(user.id)} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
          <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button>
        </div>
      </div>

      {errorMessage && <p className="player-self-account-message player-self-account-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="player-self-account-message player-self-account-success" role="status">{statusMessage}</p>}

      <section className="player-self-profile" aria-labelledby="player-self-profile-title">
        <div className="account-section-heading"><span className="account-panel-icon"><UserRound size={17} aria-hidden="true" /></span><div><span className="article-index">ACCOUNT DETAILS</span><h3 id="player-self-profile-title">Your information</h3></div></div>
        <div className="player-self-profile-grid">
          <div><span>Account type</span><strong>Player</strong></div>
          <div><span>Email address</span><strong>{account?.email ?? user.email ?? "Email unavailable"}</strong></div>
          <div><span>Email verification</span><strong>{account?.emailConfirmedAt ? "Confirmed" : "Not confirmed"}</strong></div>
          <div><span>Joined PlayThox</span><strong>{formatDate(account?.createdAt ?? user.created_at ?? null)}</strong></div>
          <div><span>Last sign-in</span><strong>{formatDate(account?.lastSignInAt ?? user.last_sign_in_at ?? null)}</strong></div>
        </div>
        <form className="account-personal-form" onSubmit={(event) => void saveProfile(event)}>
          <label className="form-field"><span>Full name</span><input type="text" required minLength={2} maxLength={100} autoComplete="name" value={hasLoadedAccount ? profileDraft.fullName ?? "" : ""} onChange={(event) => { const fullName = event.currentTarget.value; setProfileDraft((current) => ({ ...current, fullName })); }} placeholder="Your full name" disabled={profileSaving || !hasLoadedAccount} /></label>
          <button className="button button-primary" type="submit" disabled={profileSaving || !hasLoadedAccount}>{profileSaving ? <LoaderCircle className="account-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}{profileSaving ? "Saving…" : "Save name"}</button>
        </form>
      </section>

      <AccountAuthActivity activity={hasLoadedAccount ? data?.authActivity : null} />

      <section className="player-self-stats" aria-label="Player activity summary">
        <article><span><Gamepad2 size={15} aria-hidden="true" /> GAMES PLAYED</span><strong>{stats?.gamesPlayed ?? "—"}</strong><small>Different games you have started</small></article>
        <article><span><Clock3 size={15} aria-hidden="true" /> PLAY SESSIONS</span><strong>{stats?.playSessions ?? "—"}</strong><small>Recorded starts, including replays</small></article>
        <article><span><Save size={15} aria-hidden="true" /> SAVED CHECKPOINTS</span><strong>{stats?.savedGames ?? "—"}</strong><small>Cloud progress ready to continue</small></article>
      </section>

      <section className="player-self-lists">
        <div className="player-self-list-card">
          <div className="account-section-heading"><span className="account-panel-icon"><Gamepad2 size={17} aria-hidden="true" /></span><div><span className="article-index">RECENT ACTIVITY</span><h3>Games you&apos;ve played</h3></div></div>
          {loading && playedGames.length === 0 ? (
            <div className="player-self-empty" role="status"><LoaderCircle className="account-spinner" size={15} aria-hidden="true" /> Loading your games…</div>
          ) : !hasLoadedAccount ? (
            <div className="player-self-empty"><span>Your activity could not be loaded. Use Refresh to try again.</span></div>
          ) : playedGames.length === 0 ? (
            <div className="player-self-empty"><span>No game starts recorded yet. Start a game while signed in to see it here.</span></div>
          ) : (
            <ul className="player-self-game-list">
              {playedGames.map((game) => (
                <li key={game.gameSlug}>
                  <div className="player-self-game-main">
                    <span className="player-self-game-art" style={coverImageStyle(game.coverUrl)} aria-hidden="true">{!game.coverUrl?.startsWith("https://") && <Gamepad2 size={15} />}<BrandWatermark variant="micro" /></span>
                    <span className="player-self-game-copy"><strong>{game.title}</strong><span>{game.playCount} {game.playCount === 1 ? "play" : "plays"} · last played {formatDate(game.lastPlayedAt)}</span></span>
                  </div>
                  {game.available ? <Link href={`/games/${game.gameSlug}`}>Open game <ArrowRight size={13} aria-hidden="true" /></Link> : <span className="player-self-unavailable">Not currently listed</span>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="player-self-list-card">
          <div className="account-section-heading"><span className="account-panel-icon"><Save size={17} aria-hidden="true" /></span><div><span className="article-index">CLOUD PROGRESS</span><h3>Saved checkpoints</h3></div></div>
          {loading && savedProgress.length === 0 ? (
            <div className="player-self-empty" role="status"><LoaderCircle className="account-spinner" size={15} aria-hidden="true" /> Loading your saves…</div>
          ) : !hasLoadedAccount ? (
            <div className="player-self-empty"><span>Your saved progress could not be loaded. Use Refresh to try again.</span></div>
          ) : savedProgress.length === 0 ? (
            <div className="player-self-empty"><span>Supported games save checkpoints as you play. Your next cloud save will appear here.</span></div>
          ) : (
            <ul className="player-self-game-list player-self-save-list">
              {savedProgress.map((progress) => (
                <li key={progress.gameSlug}>
                  <div className="player-self-game-main">
                    <span className="player-self-game-art" style={coverImageStyle(progress.coverUrl)} aria-hidden="true">{!progress.coverUrl?.startsWith("https://") && <Gamepad2 size={15} />}<BrandWatermark variant="micro" /></span>
                    <span className="player-self-game-copy"><strong>{progress.title}</strong><span>Score {progress.score} · {formatDuration(progress.playedSeconds)} · saved {formatDate(progress.updatedAt)}</span></span>
                  </div>
                  <div className="player-self-save-actions">
                    {progress.available ? <Link href={`/games/${progress.gameSlug}`}>Continue <ArrowRight size={13} aria-hidden="true" /></Link> : <span className="player-self-unavailable">Not currently listed</span>}
                    <button type="button" onClick={() => void clearProgress(progress)} disabled={Boolean(busySlug)} aria-label={`Clear saved progress for ${progress.title}`} title="Clear saved progress">
                      {busySlug === progress.gameSlug ? <LoaderCircle className="account-spinner" size={14} aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="player-self-account-note"><ShieldCheck size={15} aria-hidden="true" /><p>Guest saves stay in the browser where you played. Only cloud saves attached to this player account appear here.</p></div>
    </section>
  );
}
