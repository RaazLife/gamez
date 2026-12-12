"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ArrowRight, Award, Clock3, Flame, Gamepad2, LoaderCircle, RefreshCw, Save, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { AccountAuthActivity } from "@/components/account-auth-activity";
import { BrandWatermark } from "@/components/brand-watermark";
import { usePlayerAuth } from "@/components/player-auth";
import { ACCOUNT_GENDER_OPTIONS } from "@/lib/account-profile-types";
import type { AccountAuthActivitySummary, PlayerProfileDetails } from "@/lib/account-profile-types";
import type { PlayerStreakSummary } from "@/lib/player-streaks";
import { DEFAULT_PLAYER_PROFILE, createDefaultPlayerUsername, type PlayerAvatarId, type PlayerCoverId } from "@/lib/player-profile";
import { deleteLocalPlayerGameSession, deletePlayerGameSession } from "@/lib/player-progress";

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
  slot: string;
  stateVersion: number;
  score: number;
  playedSeconds: number;
  updatedAt: string;
};

type PlayerAchievement = AccountGame & {
  id: string;
  unlockedAt: string;
};

type AccountResponse = {
  error?: string;
  account?: Account;
  profile?: PlayerProfileDetails;
  authActivity?: AccountAuthActivitySummary;
  streak?: PlayerStreakSummary;
  stats?: { gamesPlayed: number; playSessions: number; savedGames: number; achievementsEarned: number };
  playedGames?: PlayedGame[];
  savedProgress?: SavedProgress[];
  achievements?: PlayerAchievement[];
};

const avatarOptions: { id: PlayerAvatarId; label: string; symbol: string }[] = [
  { id: "spark", label: "Spark", symbol: "⚡" },
  { id: "fox", label: "Fox", symbol: "🦊" },
  { id: "owl", label: "Owl", symbol: "🦉" },
  { id: "bot", label: "Bot", symbol: "🤖" },
  { id: "cat", label: "Cat", symbol: "🐱" },
  { id: "trophy", label: "Champion", symbol: "🏆" },
  { id: "rocket", label: "Rocket", symbol: "🚀" },
  { id: "gamepad", label: "Arcade", symbol: "🎮" },
];

const coverOptions: { id: PlayerCoverId; label: string; mood: string }[] = [
  { id: "aurora", label: "Aurora", mood: "Soft green glow" },
  { id: "sunset", label: "Sunset", mood: "Warm horizon" },
  { id: "summit", label: "Summit", mood: "Alpine morning" },
  { id: "arcade", label: "Arcade", mood: "Neon night" },
  { id: "forest", label: "Forest", mood: "Quiet outdoors" },
  { id: "moonlit", label: "Moonlit", mood: "After-hours blue" },
];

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
  const { client, user, authReady, openAuthDialog } = usePlayerAuth();
  const [data, setData] = useState<AccountResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState("");
  const [busySlug, setBusySlug] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [profileDraft, setProfileDraft] = useState<PlayerProfileDetails>({ ...DEFAULT_PLAYER_PROFILE });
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
        ...DEFAULT_PLAYER_PROFILE,
        fullName: body.profile?.fullName ?? body.account?.displayName ?? null,
        country: body.profile?.country ?? null,
        phone: body.profile?.phone ?? null,
        gender: body.profile?.gender ?? null,
        username: body.profile?.username || createDefaultPlayerUsername(requestedUserId),
        avatarId: body.profile?.avatarId ?? DEFAULT_PLAYER_PROFILE.avatarId,
        coverId: body.profile?.coverId ?? DEFAULT_PLAYER_PROFILE.coverId,
        showOnLeaderboard: body.profile?.showOnLeaderboard ?? false,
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
      const body = await response.json().catch(() => ({})) as { error?: string; profile?: PlayerProfileDetails };
      if (!response.ok) throw new Error(body.error || "Could not save your player profile.");
      if (!body.profile) throw new Error("Your profile was saved, but the updated details could not be confirmed.");
      setProfileDraft(body.profile);
      setData((current) => current ? {
        ...current,
        profile: body.profile,
        account: current.account ? { ...current.account, displayName: body.profile?.fullName ?? null } : current.account,
      } : current);
      setStatusMessage("Your player profile was updated.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save your player name.");
    } finally {
      setProfileSaving(false);
    }
  }

  async function clearProgress(progress: SavedProgress) {
    const progressKey = `${progress.gameSlug}:${progress.slot}`;
    if (!user || busySlug) return;
    if (!window.confirm(`Clear the “${progress.slot}” checkpoint for “${progress.title}”? This will not affect a local guest save on another device.`)) return;
    setBusySlug(progressKey);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await deletePlayerGameSession(progress.gameSlug, progress.slot);
      deleteLocalPlayerGameSession(progress.gameSlug, progress.slot);
      setStatusMessage(`Saved progress for “${progress.title}” was cleared.`);
      await loadAccount(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not clear this saved progress.");
    } finally {
      setBusySlug("");
    }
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
  const streak = hasLoadedAccount ? data?.streak : null;
  const playedGames = hasLoadedAccount ? data?.playedGames ?? [] : [];
  const savedProgress = hasLoadedAccount ? data?.savedProgress ?? [] : [];
  const achievements = hasLoadedAccount ? data?.achievements ?? [] : [];
  const accountName = (profileDraft.fullName?.trim() || account?.displayName?.trim() || "").split(/\s+/)[0];
  const greetingName = accountName || `@${profileDraft.username || "player"}`;
  const selectedAvatar = avatarOptions.find((avatar) => avatar.id === profileDraft.avatarId) ?? avatarOptions[0];
  const selectedCover = coverOptions.find((cover) => cover.id === profileDraft.coverId) ?? coverOptions[0];

  return (
    <section className="player-self-account" aria-label="Your player account">
      <header className={`player-profile-banner player-cover-${profileDraft.coverId}`} aria-busy={loading}>
        <div className="player-profile-banner-identity">
          <span className={`player-profile-avatar player-avatar-${selectedAvatar.id}`} aria-hidden="true">{selectedAvatar.symbol}</span>
          <div className="player-profile-banner-copy">
            <span className="player-self-account-eyebrow"><span className="player-self-account-online" /> YOUR PLAYER PROFILE</span>
            <h2>Welcome back, {greetingName}.</h2>
            <p><strong>@{profileDraft.username || createDefaultPlayerUsername(user.id)}</strong><span> · </span>Pick up where you left off.</p>
          </div>
        </div>
        <div className="player-self-account-actions">
          <button className="button button-quiet" type="button" onClick={() => void loadAccount(user.id)} disabled={loading} aria-label="Refresh player account">
            {loading ? <LoaderCircle className="account-spinner" size={14} aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <span className="player-profile-cover-label">{selectedCover.label} cover</span>
      </header>

      {errorMessage && <p className="player-self-account-message player-self-account-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="player-self-account-message player-self-account-success" role="status">{statusMessage}</p>}

      <section className="player-self-profile" id="player-profile-editor" aria-labelledby="player-self-profile-title">
        <div className="account-section-heading"><span className="account-panel-icon"><UserRound size={17} aria-hidden="true" /></span><div><span className="article-index">YOUR PLAYER ID</span><h3 id="player-self-profile-title">Personalize your profile</h3></div></div>
        <p className="player-profile-editor-note">Choose a handle, avatar, and cover for your account. Your email and sign-in details remain private. Any gender selection is private and is never shown publicly.</p>
        <form className="player-profile-form" onSubmit={(event) => void saveProfile(event)}>
          <div className="player-profile-form-grid">
            <label className="form-field"><span>Username <i>*</i></span><div className="player-username-input"><span aria-hidden="true">@</span><input type="text" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" autoComplete="username" value={hasLoadedAccount ? profileDraft.username : ""} onChange={(event) => { const username = event.currentTarget.value.toLowerCase().replace(/^@+/, ""); setProfileDraft((current) => ({ ...current, username })); }} placeholder="your_handle" disabled={profileSaving || !hasLoadedAccount} /></div><small>3–20 letters, numbers, or underscores. Usernames are unique.</small></label>
            <label className="form-field"><span>Full name <small>Optional</small></span><input type="text" maxLength={100} autoComplete="name" value={hasLoadedAccount ? profileDraft.fullName ?? "" : ""} onChange={(event) => { const fullName = event.currentTarget.value; setProfileDraft((current) => ({ ...current, fullName })); }} placeholder="Your full name" disabled={profileSaving || !hasLoadedAccount} /></label>
            <label className="form-field"><span>Country <small>Optional</small></span><input type="text" maxLength={100} autoComplete="country-name" value={hasLoadedAccount ? profileDraft.country ?? "" : ""} onChange={(event) => { const country = event.currentTarget.value; setProfileDraft((current) => ({ ...current, country })); }} placeholder="e.g. India" disabled={profileSaving || !hasLoadedAccount} /></label>
            <label className="form-field"><span>Phone number <small>Optional</small></span><input type="tel" maxLength={32} autoComplete="tel" value={hasLoadedAccount ? profileDraft.phone ?? "" : ""} onChange={(event) => { const phone = event.currentTarget.value; setProfileDraft((current) => ({ ...current, phone })); }} placeholder="+91 98765 43210" disabled={profileSaving || !hasLoadedAccount} /><small>Use an international prefix and 7–15 digits.</small></label>
            <label className="form-field"><span>Gender <small>Optional</small></span><select value={hasLoadedAccount ? profileDraft.gender ?? "" : ""} onChange={(event) => { const gender = event.currentTarget.value; setProfileDraft((current) => ({ ...current, gender: gender ? gender as PlayerProfileDetails["gender"] : null })); }} disabled={profileSaving || !hasLoadedAccount}><option value="">Not specified</option>{ACCOUNT_GENDER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><small>Private to your account; never shown on profiles or leaderboards.</small></label>
          </div>

          <fieldset className="player-avatar-picker" disabled={profileSaving || !hasLoadedAccount}>
            <legend>Choose your avatar</legend>
            <div className="player-avatar-options">
              {avatarOptions.map((avatar) => <button className={`player-avatar-option${profileDraft.avatarId === avatar.id ? " is-selected" : ""}`} type="button" key={avatar.id} aria-pressed={profileDraft.avatarId === avatar.id} onClick={() => setProfileDraft((current) => ({ ...current, avatarId: avatar.id }))}><span className={`player-avatar-option-art player-avatar-${avatar.id}`} aria-hidden="true">{avatar.symbol}</span><span>{avatar.label}</span></button>)}
            </div>
          </fieldset>

          <fieldset className="player-cover-picker" disabled={profileSaving || !hasLoadedAccount}>
            <legend>Choose a profile cover</legend>
            <div className="player-cover-options">
              {coverOptions.map((cover) => <button className={`player-cover-option player-cover-${cover.id}${profileDraft.coverId === cover.id ? " is-selected" : ""}`} type="button" key={cover.id} aria-pressed={profileDraft.coverId === cover.id} onClick={() => setProfileDraft((current) => ({ ...current, coverId: cover.id }))}><span className="player-cover-option-copy"><strong>{cover.label}</strong><small>{cover.mood}</small></span></button>)}
            </div>
          </fieldset>

          <label className="player-leaderboard-setting" htmlFor="player-leaderboard-opt-in">
            <input
              id="player-leaderboard-opt-in"
              type="checkbox"
              checked={profileDraft.showOnLeaderboard}
              onChange={(event) => {
                const showOnLeaderboard = event.currentTarget.checked;
                setProfileDraft((current) => ({ ...current, showOnLeaderboard }));
              }}
              disabled={profileSaving || !hasLoadedAccount}
              aria-describedby="player-leaderboard-privacy-note"
            />
            <span className="player-leaderboard-setting-copy">
              <strong>Show me on the public leaderboard</strong>
              <small id="player-leaderboard-privacy-note">If enabled, only your @username, chosen avatar, and active-day total are shown. Your name, email, country, phone, and gender stay private. You can opt out whenever you like.</small>
            </span>
          </label>

          <div className="player-profile-form-footer"><p><ShieldCheck size={14} aria-hidden="true" /> Only the presets provided by PlayThox can be selected. Your profile preferences are saved to your player account.</p><button className="button button-primary" type="submit" disabled={profileSaving || !hasLoadedAccount}>{profileSaving ? <LoaderCircle className="account-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}{profileSaving ? "Saving…" : "Save profile"}</button></div>
        </form>
      </section>

      <section className="player-self-profile player-account-overview" id="player-account-overview" aria-labelledby="player-account-overview-title">
        <div className="account-section-heading"><span className="account-panel-icon"><ShieldCheck size={17} aria-hidden="true" /></span><div><span className="article-index">ACCOUNT OVERVIEW</span><h3 id="player-account-overview-title">Account details</h3></div></div>
        <div className="player-self-profile-grid">
          <div><span>Account type</span><strong>Player</strong></div>
          <div><span>Email address</span><strong>{account?.email ?? user.email ?? "Email unavailable"}</strong></div>
          <div><span>Email verification</span><strong>{account?.emailConfirmedAt ? "Confirmed" : "Not confirmed"}</strong></div>
          <div><span>Joined PlayThox</span><strong>{formatDate(account?.createdAt ?? user.created_at ?? null)}</strong></div>
          <div><span>Last sign-in</span><strong>{formatDate(account?.lastSignInAt ?? user.last_sign_in_at ?? null)}</strong></div>
        </div>
      </section>

      <div id="player-account-security" className="player-account-security"><AccountAuthActivity activity={hasLoadedAccount ? data?.authActivity : null} /></div>

      <section className="player-self-stats" aria-label="Player activity summary">
        <article><span><Gamepad2 size={15} aria-hidden="true" /> GAMES PLAYED</span><strong>{stats?.gamesPlayed ?? "—"}</strong><small>Different games you have started</small></article>
        <article><span><Clock3 size={15} aria-hidden="true" /> PLAY SESSIONS</span><strong>{stats?.playSessions ?? "—"}</strong><small>Recorded starts, including replays</small></article>
        <article><span><Save size={15} aria-hidden="true" /> SAVED CHECKPOINTS</span><strong>{stats?.savedGames ?? "—"}</strong><small>Cloud slots ready to continue</small></article>
        <article><span><Award size={15} aria-hidden="true" /> ACHIEVEMENTS</span><strong>{stats?.achievementsEarned ?? "—"}</strong><small>Private to your player account</small></article>
        <article><span><Flame size={15} aria-hidden="true" /> CURRENT STREAK</span><strong>{streak?.currentStreak ?? "—"}</strong><small><Link href="/streaks">See your play streak <ArrowRight size={12} aria-hidden="true" /></Link></small></article>
      </section>

      <section className="player-self-lists" id="player-game-activity">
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

        <div className="player-self-list-card" id="player-saved-progress">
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
                <li key={`${progress.gameSlug}:${progress.slot}`}>
                  <div className="player-self-game-main">
                    <span className="player-self-game-art" style={coverImageStyle(progress.coverUrl)} aria-hidden="true">{!progress.coverUrl?.startsWith("https://") && <Gamepad2 size={15} />}<BrandWatermark variant="micro" /></span>
                    <span className="player-self-game-copy"><strong>{progress.title} · {progress.slot}</strong><span>Score {progress.score} · {formatDuration(progress.playedSeconds)} · saved {formatDate(progress.updatedAt)} · state v{progress.stateVersion}</span></span>
                  </div>
                  <div className="player-self-save-actions">
                    {progress.available ? <Link href={`/games/${progress.gameSlug}`}>Continue <ArrowRight size={13} aria-hidden="true" /></Link> : <span className="player-self-unavailable">Not currently listed</span>}
                    <button type="button" onClick={() => void clearProgress(progress)} disabled={Boolean(busySlug)} aria-label={`Clear saved progress for ${progress.title}`} title="Clear saved progress">
                      {busySlug === `${progress.gameSlug}:${progress.slot}` ? <LoaderCircle className="account-spinner" size={14} aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="player-self-list-card" id="player-achievements">
          <div className="account-section-heading"><span className="account-panel-icon"><Award size={17} aria-hidden="true" /></span><div><span className="article-index">PRIVATE COLLECTION</span><h3>Game achievements</h3></div></div>
          {loading && achievements.length === 0 ? (
            <div className="player-self-empty" role="status"><LoaderCircle className="account-spinner" size={15} aria-hidden="true" /> Loading your achievements…</div>
          ) : !hasLoadedAccount ? (
            <div className="player-self-empty"><span>Your achievements could not be loaded. Use Refresh to try again.</span></div>
          ) : achievements.length === 0 ? (
            <div className="player-self-empty"><span>Achievements you unlock in supported games are private to your player account.</span></div>
          ) : (
            <ul className="player-self-game-list">
              {achievements.map((achievement) => (
                <li key={`${achievement.gameSlug}:${achievement.id}`}>
                  <div className="player-self-game-main">
                    <span className="player-self-game-art" style={coverImageStyle(achievement.coverUrl)} aria-hidden="true">{!achievement.coverUrl?.startsWith("https://") && <Award size={15} />}<BrandWatermark variant="micro" /></span>
                    <span className="player-self-game-copy"><strong>{achievement.title}</strong><span>{achievement.id.replace(/[._-]+/g, " ")} · unlocked {formatDate(achievement.unlockedAt)}</span></span>
                  </div>
                  {achievement.available ? <Link href={`/games/${achievement.gameSlug}`}>Open game <ArrowRight size={13} aria-hidden="true" /></Link> : <span className="player-self-unavailable">Not currently listed</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="player-self-empty">Achievement IDs and timestamps stay private and never appear on public profiles or leaderboards.</p>
        </div>
      </section>

      <div className="player-self-account-note"><ShieldCheck size={15} aria-hidden="true" /><p>Guest saves stay in the browser where you played. Only cloud saves and private achievements attached to this player account appear here.</p></div>
    </section>
  );
}
