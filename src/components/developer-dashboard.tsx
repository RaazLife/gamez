"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ChangeEvent } from "react";
import { Archive, ArrowRight, BadgeCheck, Clock3, Code2, ImagePlus, LoaderCircle, LogOut, Megaphone, MessageSquareText, RefreshCw, ShieldCheck, Star, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { DeveloperBuildEditor } from "@/components/developer-build-editor";
import { useDeveloperAuth } from "@/components/player-auth";

type PlayerFeedback = { text: string; updatedAt: string };
type GameEngagement = {
  ratingCount: number;
  averageRating: number;
  likes: number;
  dislikes: number;
  feedbackCount: number;
  feedback: PlayerFeedback[];
};
type GameVersion = { versionNumber: number; sourceType: "hosted" | "uploaded"; releasedAt: string; launchUrl: string | null };
type DeveloperGame = {
  id: string;
  slug: string;
  title: string;
  coverUrl: string | null;
  developerAdsInterest: boolean;
  sourceType: "hosted" | "uploaded";
  currentVersionNumber: number;
  hasPendingArtwork: boolean;
  pendingArtworkPreviewUrl: string | null;
  engagement: GameEngagement;
  versionHistory: GameVersion[];
};
type ArchivedDeveloperGame = {
  id: string;
  slug: string;
  title: string;
  coverUrl: string | null;
  archivedAt: string | null;
  currentVersionNumber: number;
  engagement: GameEngagement;
  versionHistory: GameVersion[];
};

type DeveloperSubmission = { id: string; title: string; status: string; created_at: string; target_published_game_id?: string | null; released_at?: string | null };
type ApiBody = {
  error?: string;
  games?: DeveloperGame[];
  archivedGames?: ArchivedDeveloperGame[];
  submissions?: DeveloperSubmission[];
  claimedGames?: number;
  claimedSubmissions?: number;
  path?: string;
  token?: string;
  bucket?: string;
  status?: string;
  profile?: DeveloperProfile | null;
};
type DeveloperProfileStatus = "not_applied" | "pending" | "approved" | "rejected";
type DeveloperProfile = {
  displayName: string;
  contactEmail: string;
  emailConfirmedAt: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
  status: DeveloperProfileStatus;
  reviewerNotes: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
};
type DeveloperProfileDraft = { displayName: string; socialUrl: string; websiteUrl: string; bio: string };

const allowedArtworkTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

async function readBody(response: Response): Promise<ApiBody> {
  return await response.json().catch(() => ({})) as ApiBody;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
}

export function DeveloperDashboard() {
  const { client, user, authReady, openAuthDialog, signOut } = useDeveloperAuth();
  const [games, setGames] = useState<DeveloperGame[]>([]);
  const [archivedGames, setArchivedGames] = useState<ArchivedDeveloperGame[]>([]);
  const [submissions, setSubmissions] = useState<DeveloperSubmission[]>([]);
  const [editorGameId, setEditorGameId] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [profileStatus, setProfileStatus] = useState<DeveloperProfileStatus | "loading" | "error">("loading");
  const [developerProfile, setDeveloperProfile] = useState<DeveloperProfile | null>(null);
  const [profileDraft, setProfileDraft] = useState<DeveloperProfileDraft>({ displayName: "", socialUrl: "", websiteUrl: "", bio: "" });
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileErrorMessage, setProfileErrorMessage] = useState("");
  const [profileStatusMessage, setProfileStatusMessage] = useState("");

  const loadDashboard = useCallback(async (userId: string) => {
    setLoading(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/developers/games", { cache: "no-store" });
      const body = await readBody(response);
      if (!response.ok) {
        setErrorMessage(body.error || "Could not load your developer account.");
        setGames([]);
        setArchivedGames([]);
        setSubmissions([]);
        setLoadedUserId(userId);
        return;
      }
      setGames(Array.isArray(body.games) ? body.games : []);
      setArchivedGames(Array.isArray(body.archivedGames) ? body.archivedGames : []);
      setSubmissions(Array.isArray(body.submissions) ? body.submissions : []);
      setLoadedUserId(userId);
    } catch {
      setGames([]);
      setArchivedGames([]);
      setSubmissions([]);
      setLoadedUserId(userId);
      setErrorMessage("Could not reach the developer service. Please retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDeveloperProfile = useCallback(async (userId: string) => {
    setProfileStatus("loading");
    setProfileErrorMessage("");
    setProfileStatusMessage("");
    try {
      const response = await fetch("/api/developers/profile", { cache: "no-store" });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not load your developer profile.");
      if (body.status !== "not_applied" && body.status !== "pending" && body.status !== "approved" && body.status !== "rejected") {
        throw new Error("Developer approval status is unavailable. Please retry.");
      }
      if (body.status === "approved" && !body.profile) {
        throw new Error("The approved developer profile is incomplete. Contact Gamez support.");
      }
      const status = body.status as DeveloperProfileStatus;
      const profile = body.profile ?? null;
      setProfileStatus(status);
      setDeveloperProfile(profile);
      setProfileDraft({
        displayName: profile?.displayName ?? "",
        socialUrl: profile?.socialUrl ?? "",
        websiteUrl: profile?.websiteUrl ?? "",
        bio: profile?.bio ?? "",
      });
      if (status === "approved") {
        await loadDashboard(userId);
      } else {
        setGames([]);
        setArchivedGames([]);
        setSubmissions([]);
        setLoadedUserId("");
      }
    } catch (error) {
      setProfileStatus("error");
      setProfileErrorMessage(error instanceof Error ? error.message : "Could not load your developer profile.");
      setGames([]);
      setArchivedGames([]);
      setSubmissions([]);
      setLoadedUserId("");
    }
  }, [loadDashboard]);

  useEffect(() => {
    if (!authReady || !user || !user.email_confirmed_at) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadDeveloperProfile(user.id);
    });
    return () => { active = false; };
  }, [authReady, loadDeveloperProfile, user]);

  async function submitDeveloperProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || profileBusy) return;
    setProfileBusy(true);
    setProfileErrorMessage("");
    setProfileStatusMessage("");
    try {
      const response = await fetch("/api/developers/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(profileDraft),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not submit your developer application.");
      if (body.status !== "pending" || !body.profile) throw new Error("The application was saved, but its review status could not be confirmed.");
      setProfileStatus("pending");
      setDeveloperProfile(body.profile);
      setProfileStatusMessage("Your complete profile has been sent to the Gamez admin team for review.");
    } catch (error) {
      setProfileErrorMessage(error instanceof Error ? error.message : "Could not submit your developer application.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function claimOlderGames() {
    if (!user || claimBusy) return;
    setClaimBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/developers/claim", { method: "POST", cache: "no-store" });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not claim older submissions.");
      const gameCount = body.claimedGames ?? 0;
      const submissionCount = body.claimedSubmissions ?? 0;
      setStatusMessage(gameCount || submissionCount
        ? `Linked ${gameCount} published game${gameCount === 1 ? "" : "s"} and ${submissionCount} submission${submissionCount === 1 ? "" : "s"} to this verified email.`
        : "No unclaimed submissions were found for this verified email.");
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not claim older submissions.");
    } finally {
      setClaimBusy(false);
    }
  }

  async function updateArtwork(game: DeveloperGame, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!client || !user) {
      setErrorMessage("Gamez accounts are not configured in this browser.");
      return;
    }
    if (!rightsConfirmed[game.id]) {
      setErrorMessage("Confirm that you own or have permission to use this image before uploading it.");
      return;
    }
    if (!allowedArtworkTypes.has(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      setErrorMessage("Choose a JPEG, PNG, or WebP image no larger than 5 MiB.");
      return;
    }

    setBusyId(game.id);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const ticketResponse = await fetch("/api/developers/artwork/upload-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gameId: game.id, contentType: file.type, fileSize: file.size }),
        cache: "no-store",
      });
      const ticket = await readBody(ticketResponse);
      if (!ticketResponse.ok || !ticket.path || !ticket.token || !ticket.bucket) {
        throw new Error(ticket.error || "A private image upload could not be prepared.");
      }

      const { error: uploadError } = await client.storage
        .from(ticket.bucket)
        .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type, upsert: false });
      if (uploadError) throw new Error("The image upload did not finish. Please try again.");

      const updateResponse = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ artworkPath: ticket.path, artworkRightsConfirmed: true }),
        cache: "no-store",
      });
      const updateBody = await readBody(updateResponse);
      if (!updateResponse.ok) throw new Error(updateBody.error || "Could not send the artwork for review.");
      setStatusMessage(`“${game.title}” artwork is waiting for review. The current thumbnail stays live until approval.`);
      setRightsConfirmed((current) => ({ ...current, [game.id]: false }));
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not update this artwork.");
    } finally {
      setBusyId("");
    }
  }

  async function updateAdsInterest(game: DeveloperGame) {
    if (!user || busyId) return;
    setBusyId(game.id);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ developerAdsInterest: !game.developerAdsInterest }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not save your monetization interest.");
      setStatusMessage(game.developerAdsInterest
        ? `Removed monetization interest for “${game.title}”.`
        : `Recorded your interest in Gamez-managed ad placements for “${game.title}”.`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save your monetization interest.");
    } finally {
      setBusyId("");
    }
  }

  async function archiveGame(game: DeveloperGame) {
    if (!user || busyId) return;
    const confirmed = window.confirm(
      `Archive “${game.title}” and remove it from the public Gamez lobby? Gamez will stop launching it, but the build, artwork, submission and review history, and all player checkpoints are retained. An admin can restore the listing and its saves later.`,
    );
    if (!confirmed) return;

    setBusyId(game.id);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}`, {
        method: "DELETE",
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not remove this project.");
      setEditorGameId("");
      setStatusMessage(`“${game.title}” is now archived. Its build, submission history, artwork, and player checkpoints are retained for restoration.`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not remove this project.");
    } finally {
      setBusyId("");
    }
  }

  async function handleSignOut() {
    const success = await signOut();
    if (success) {
      setGames([]);
      setArchivedGames([]);
      setSubmissions([]);
      setLoadedUserId("");
      setEditorGameId("");
      setDeveloperProfile(null);
      setProfileDraft({ displayName: "", socialUrl: "", websiteUrl: "", bio: "" });
      setProfileStatus("loading");
    }
    setStatusMessage(success ? "You are signed out. Guest play and local saves remain available." : "Could not sign out. Please retry.");
  }

  if (!authReady) {
    return <section className="developer-portal-state" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Checking your developer account…</section>;
  }
  if (!client) {
    return <section className="developer-portal-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Developer accounts are not configured.</strong><p>Account settings are not ready yet. You can still read the partner guide and keep playing as a guest.</p></div></section>;
  }
  if (!user) {
    return (
      <section className="developer-portal-state developer-portal-signin">
        <span className="developer-portal-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
        <div><span className="article-index">VERIFIED DEVELOPER ACCESS</span><h2>Sign in to your developer account.</h2><p>Use a separate, verified developer account for applications and game tools. Player and admin accounts cannot access this area.</p>
          <button className="button button-primary" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create a developer account <ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      </section>
    );
  }
  if (!user.email_confirmed_at) {
    return <section className="developer-portal-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Confirm your account email.</strong><p>Follow the Supabase Auth confirmation link, then sign in again to open the developer area.</p></div></section>;
  }
  if (profileStatus === "loading") {
    return <section className="developer-portal-state" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /><div><strong>Checking developer approval.</strong><p>Complete profiles are reviewed by a Gamez admin before any game can be submitted.</p></div></section>;
  }
  if (profileStatus === "error") {
    return (
      <section className="developer-portal-state developer-portal-signin" role="alert">
        <span className="developer-portal-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
        <div><span className="article-index">DEVELOPER PROFILE</span><h2>Developer access is unavailable.</h2><p>{profileErrorMessage}</p>
          <div className="developer-approval-actions"><button className="button button-primary" type="button" onClick={() => void loadDeveloperProfile(user.id)}>Retry</button><button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button></div>
        </div>
      </section>
    );
  }
  if (profileStatus !== "approved") {
    const isPending = profileStatus === "pending";
    return (
      <section className="developer-profile-panel" aria-label="Developer approval application">
        <div className="developer-profile-panel-header">
          <div><span className="article-index">{isPending ? "APPLICATION UNDER REVIEW" : profileStatus === "rejected" ? "PROFILE NEEDS CHANGES" : "INDEPENDENT DEVELOPER ACCESS"}</span><h2>{isPending ? "Your profile is with our team." : "Apply for developer access."}</h2><p>Use a confirmed developer account and a complete public profile. New game submissions and build uploads stay closed until an admin approves your developer account.</p></div>
          <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>
        </div>

        {isPending ? (
          <div className="developer-profile-review-state" role="status">
            <span className="developer-profile-review-icon"><Clock3 size={18} aria-hidden="true" /></span>
            <div><strong>Waiting for admin review</strong><p>We&apos;ll review the verified email, public profile, social link, and developer bio. You can check again here after review.</p>{developerProfile?.submittedAt && <small>Application sent {formatDate(developerProfile.submittedAt)}.</small>}</div>
          </div>
        ) : (
          <>
            {profileStatus === "rejected" && developerProfile?.reviewerNotes && <div className="developer-profile-feedback"><strong>Admin feedback</strong><p>{developerProfile.reviewerNotes}</p></div>}
            {profileStatusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{profileStatusMessage}</p>}
            <form className="developer-profile-form" onSubmit={(event) => void submitDeveloperProfile(event)}>
              <div className="developer-profile-form-grid">
                <label className="form-field"><span>Developer or studio name <i>*</i></span><input type="text" required minLength={2} maxLength={100} autoComplete="organization" value={profileDraft.displayName} onChange={(event) => { const displayName = event.currentTarget.value; setProfileDraft((current) => ({ ...current, displayName })); }} placeholder="Your name or studio" /></label>
                <label className="form-field"><span>Verified contact email <i>*</i></span><input type="email" value={user.email ?? ""} readOnly autoComplete="email" /><small>Use the confirmed email on this developer account.</small></label>
                <label className="form-field"><span>Public social or portfolio URL <i>*</i></span><input type="url" required maxLength={2048} value={profileDraft.socialUrl} onChange={(event) => { const socialUrl = event.currentTarget.value; setProfileDraft((current) => ({ ...current, socialUrl })); }} placeholder="https://instagram.com/yourstudio" /><small>Use a public HTTPS profile players and reviewers can verify.</small></label>
                <label className="form-field"><span>Developer website <small>Optional</small></span><input type="url" maxLength={2048} value={profileDraft.websiteUrl} onChange={(event) => { const websiteUrl = event.currentTarget.value; setProfileDraft((current) => ({ ...current, websiteUrl })); }} placeholder="https://yourstudio.com" /></label>
                <label className="form-field form-field-wide"><span>Developer bio <i>*</i></span><textarea required minLength={50} maxLength={1000} rows={5} value={profileDraft.bio} onChange={(event) => { const bio = event.currentTarget.value; setProfileDraft((current) => ({ ...current, bio })); }} placeholder="Tell us who you are, the games you make, and where we can see your work." /><small>50–1,000 characters. Share relevant experience, genres, and portfolio context.</small></label>
              </div>
              {profileErrorMessage && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{profileErrorMessage}</p>}
              <div className="developer-profile-form-actions"><p>Submitting an application does not publish a game. Game review and written publishing terms remain separate steps.</p><button className="button button-primary" type="submit" disabled={profileBusy}>{profileBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}{profileBusy ? "Sending for review…" : profileStatus === "rejected" ? "Update profile and reapply" : "Apply for developer approval"}</button></div>
            </form>
          </>
        )}

        {isPending && (
          <div className="developer-profile-pending-footer">
            {profileStatusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{profileStatusMessage}</p>}
            <button className="button button-quiet" type="button" onClick={() => void loadDeveloperProfile(user.id)} disabled={profileBusy}><RefreshCw size={14} aria-hidden="true" /> Check application status</button>
          </div>
        )}
      </section>
    );
  }

  const hasCurrentDashboard = loadedUserId === user.id;
  const visibleGames = hasCurrentDashboard ? games : [];
  const visibleArchivedGames = hasCurrentDashboard ? archivedGames : [];
  const visibleSubmissions = hasCurrentDashboard ? submissions : [];

  return (
    <section className="developer-dashboard" aria-label="Developer account">
      <div className="developer-dashboard-header">
        <div><span className="article-index">DEVELOPER-ONLY ACCOUNT</span><h2>Developer dashboard</h2><p>Signed in as <strong>{user.email}</strong>. Use a separate player account for saved game progress.</p></div>
        <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>
      </div>

      <div className="developer-dashboard-actions">
        <Link className="button button-primary" href="/submit-game">Submit a new game <ArrowRight size={15} aria-hidden="true" /></Link>
        <button className="button button-quiet" type="button" onClick={() => void loadDashboard(user.id)} disabled={loading}><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
        <button className="button button-quiet" type="button" onClick={() => void claimOlderGames()} disabled={claimBusy}>{claimBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <BadgeCheck size={15} aria-hidden="true" />} Claim older titles tied to this verified email</button>
      </div>

      <div className="developer-dashboard-notice"><ShieldCheck size={16} aria-hidden="true" /><p>New games still go through the existing review, rights, and separate publishing steps. Artwork uploads stay private until a reviewer approves them.</p></div>
      {errorMessage && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{statusMessage}</p>}

      <div className="developer-dashboard-section-heading"><div><span className="article-index">PUBLIC LISTINGS</span><h3>Your published games</h3></div><span>{visibleGames.length} {visibleGames.length === 1 ? "game" : "games"}</span></div>
      {(loading || !hasCurrentDashboard) && visibleGames.length === 0 ? (
        <div className="developer-dashboard-empty" role="status"><LoaderCircle className="admin-spinner" size={17} aria-hidden="true" /> Loading your games…</div>
      ) : visibleGames.length === 0 ? (
        <div className="developer-dashboard-empty"><strong>No published games linked yet.</strong><span>Submit a game for review, or claim an older submission using its verified contact email.</span></div>
      ) : (
        <div className="developer-managed-games">
          {visibleGames.map((game) => (
            <article className="developer-managed-game" key={game.id}>
              <div className="developer-managed-game-top">
                <div className="developer-managed-game-art">
                  <Image src={game.coverUrl || "/games/partner-placeholder.svg"} alt={`${game.title} current thumbnail`} width={148} height={96} unoptimized />
                  {game.hasPendingArtwork && game.pendingArtworkPreviewUrl && <Image className="developer-pending-art-preview" src={game.pendingArtworkPreviewUrl} alt={`${game.title} proposed thumbnail awaiting review`} width={148} height={96} unoptimized />}
                </div>
                <div className="developer-managed-game-title"><span className="developer-managed-status"><BadgeCheck size={13} aria-hidden="true" /> LIVE LISTING</span><h4>{game.title}</h4><Link href={`/games/${game.slug}`} target="_blank" rel="noopener noreferrer">Open public game page <ArrowRight size={13} aria-hidden="true" /></Link></div>
              </div>

              <div className="developer-project-actions">
                <span>Current version {game.currentVersionNumber || 1}</span>
                <div>
                  <button className="button button-quiet" type="button" onClick={() => setEditorGameId((current) => current === game.id ? "" : game.id)} disabled={Boolean(busyId)} aria-expanded={editorGameId === game.id}>
                    <Code2 size={14} aria-hidden="true" /> {editorGameId === game.id ? "Close editor" : "Update version"}
                  </button>
                  <button className="button button-quiet developer-delete-project" type="button" onClick={() => void archiveGame(game)} disabled={Boolean(busyId)}>
                    {busyId === game.id ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />} Archive project
                  </button>
                </div>
              </div>

              <section className="developer-engagement-report" aria-label={`${game.title} player engagement report`}>
                <div className="developer-engagement-heading"><div><span className="article-index">PLAYER ENGAGEMENT</span><strong>How players respond</strong></div><span>{game.engagement.feedbackCount} written</span></div>
                <div className="developer-engagement-metrics">
                  <span><Star size={13} aria-hidden="true" fill="currentColor" /> <strong>{game.engagement.ratingCount ? game.engagement.averageRating.toFixed(1) : "—"}</strong><small>{game.engagement.ratingCount} ratings</small></span>
                  <span><ThumbsUp size={13} aria-hidden="true" /> <strong>{game.engagement.likes}</strong><small>likes</small></span>
                  <span><ThumbsDown size={13} aria-hidden="true" /> <strong>{game.engagement.dislikes}</strong><small>dislikes</small></span>
                  <span><MessageSquareText size={13} aria-hidden="true" /> <strong>{game.engagement.feedbackCount}</strong><small>feedback notes</small></span>
                </div>
                {game.engagement.feedback.length > 0 ? (
                  <details className="developer-feedback-details">
                    <summary>Read recent player feedback <span>({game.engagement.feedback.length} of {game.engagement.feedbackCount})</span></summary>
                    <ul>{game.engagement.feedback.map((item, index) => <li key={`${item.updatedAt}-${index}`}><p>{item.text}</p><time>{item.updatedAt ? formatDate(item.updatedAt) : "Date unavailable"}</time></li>)}</ul>
                  </details>
                ) : <p className="developer-feedback-empty">No written feedback yet. Player comments will appear here.</p>}
              </section>

              <details className="developer-version-history">
                <summary><Archive size={13} aria-hidden="true" /> Version history <span>({game.versionHistory.length})</span></summary>
                {game.versionHistory.length > 0 ? (
                  <ol>{game.versionHistory.map((version) => (
                    <li key={version.versionNumber}>
                      <div><strong>Version {version.versionNumber}{version.versionNumber === game.currentVersionNumber ? <span className="developer-version-current">LIVE</span> : null}</strong><span>{version.sourceType === "uploaded" ? "HTML5 ZIP build" : "Hosted URL"} · released {formatDate(version.releasedAt)}</span></div>
                      {version.launchUrl && <a href={version.launchUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open saved build</a>}
                    </li>
                  ))}</ol>
                ) : <p>No release history is available yet.</p>}
              </details>

              {editorGameId === game.id && (
                <DeveloperBuildEditor
                  game={game}
                  onCancel={() => setEditorGameId("")}
                  onComplete={(message) => {
                    setEditorGameId("");
                    setStatusMessage(message);
                    void loadDashboard(user.id);
                  }}
                />
              )}

              <div className="developer-artwork-controls">
                <label className="developer-artwork-rights"><input type="checkbox" checked={rightsConfirmed[game.id] ?? false} disabled={busyId === game.id} onChange={(event) => { const checked = event.currentTarget.checked; setRightsConfirmed((current) => ({ ...current, [game.id]: checked })); }} /><span>I own or have permission to use the new artwork on Gamez.</span></label>
                <label className={`button button-quiet developer-upload-button${busyId === game.id ? " developer-upload-busy" : ""}`}>
                  {busyId === game.id ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
                  {busyId === game.id ? "Saving…" : "Request thumbnail change"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busyId)} onChange={(event) => void updateArtwork(game, event)} />
                </label>
                {game.hasPendingArtwork && <span className="developer-artwork-pending"><Clock3 size={13} aria-hidden="true" /> Artwork update in review; the current image remains public.</span>}
              </div>

              <div className="developer-ads-interest">
                <div><span className="developer-ads-icon"><Megaphone size={15} aria-hidden="true" /></span><div><strong>Gamez-managed ads</strong><p>Register interest in a future platform-managed ad slot. No ads or provider scripts are active yet.</p></div></div>
                <button className={game.developerAdsInterest ? "developer-interest-toggle developer-interest-active" : "developer-interest-toggle"} type="button" aria-pressed={game.developerAdsInterest} disabled={Boolean(busyId)} onClick={() => void updateAdsInterest(game)}>{game.developerAdsInterest ? "Interest registered" : "Register interest"}</button>
              </div>
            </article>
          ))}
        </div>
      )}

      {visibleArchivedGames.length > 0 && (
        <section className="developer-archived-projects" aria-labelledby="developer-archived-title">
          <span className="article-index">REMOVED FROM THE LOBBY</span>
          <h3 id="developer-archived-title">Archived projects</h3>
          <div className="developer-archived-project-list">
            {visibleArchivedGames.map((game) => (
              <div className="developer-archived-project" key={game.id}>
                <strong>{game.title} · version {game.currentVersionNumber || 1}</strong>
                <span>{game.archivedAt ? `Archived ${formatDate(game.archivedAt)}` : "Archived"} · build, artwork, history, and player checkpoints retained</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="developer-dashboard-section-heading developer-submissions-heading"><div><span className="article-index">SUBMISSION HISTORY</span><h3>Your submissions</h3></div><span>{visibleSubmissions.length} {visibleSubmissions.length === 1 ? "submission" : "submissions"}</span></div>
      {loading || !hasCurrentDashboard ? (
        <div className="developer-dashboard-empty" role="status"><LoaderCircle className="admin-spinner" size={17} aria-hidden="true" /> Loading submissions…</div>
      ) : visibleSubmissions.length === 0 ? (
        <div className="developer-dashboard-empty"><strong>No submissions yet.</strong><span>Start one when your HTML5 game and rights information are ready.</span></div>
      ) : (
        <ul className="developer-submission-list">
          {visibleSubmissions.map((submission) => {
            const displayedStatus = submission.released_at ? "released" : submission.status;
            return (
              <li key={submission.id}>
                <div>
                  <strong>{submission.title}{submission.target_published_game_id ? " · version update" : ""}</strong>
                  <span>Submitted {formatDate(submission.created_at)}{submission.released_at ? ` · released ${formatDate(submission.released_at)}` : ""}</span>
                </div>
                <span className={`developer-submission-status developer-submission-status-${displayedStatus}`}>{displayedStatus}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="developer-dashboard-footnote"><ShieldCheck size={15} aria-hidden="true" /><p>Gamez never sends your account email, password, user ID, or Supabase token to a game frame. Ads remain off until a provider, consent setup, and written terms are approved.</p></div>
    </section>
  );
}
