"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Archive, ArrowRight, BadgeCheck, Clock3, Code2, ImagePlus, LoaderCircle, LogOut, Megaphone, MessageSquareText, RefreshCw, RotateCcw, ShieldCheck, Star, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { DeveloperBuildEditor } from "@/components/developer-build-editor";
import { BrandWatermark } from "@/components/brand-watermark";
import { useDeveloperAuth } from "@/components/player-auth";
import { fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";

type PlayerFeedback = { text: string; updatedAt: string };
type GameEngagement = {
  ratingCount: number;
  averageRating: number;
  likes: number;
  dislikes: number;
  feedbackCount: number;
  feedback: PlayerFeedback[];
};
type GameAnalytics = {
  recordedStarts: number;
  registeredPlayers: number;
  activePlayers30d: number;
  housePromotionImpressions: number;
  housePromotionClicks: number;
  housePromotionImpressions30d: number;
  housePromotionClicks30d: number;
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
  analytics: GameAnalytics;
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
  analytics: GameAnalytics;
  versionHistory: GameVersion[];
};

type DeveloperSubmission = { id: string; title: string; status: string; created_at: string; target_published_game_id?: string | null; released_at?: string | null; rollback_target_version_number?: number | null; reviewer_notes?: string | null; reviewed_at?: string | null };
type DeveloperProfileChangeRequest = {
  id: string;
  displayName: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
  status: "pending" | "approved" | "rejected";
  reviewerNotes: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
};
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
  removedAdScripts?: number;
  profile?: DeveloperProfile | null;
  changeRequest?: DeveloperProfileChangeRequest | null;
};
type DeveloperProfileStatus = "not_applied" | "pending" | "reviewing" | "approved" | "rejected";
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
const allowedArtworkTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

async function readBody(response: Response): Promise<ApiBody> {
  return await response.json().catch(() => ({})) as ApiBody;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
}

function formatCount(value: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
}

function hasOpenVersionRequest(gameId: string, submissions: DeveloperSubmission[]) {
  return submissions.some((submission) =>
    submission.target_published_game_id === gameId &&
    !submission.released_at &&
    ["pending", "reviewing", "approved"].includes(submission.status),
  );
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
  const [profileLoadedUserId, setProfileLoadedUserId] = useState("");
  const [developerProfile, setDeveloperProfile] = useState<DeveloperProfile | null>(null);
  const [profileChangeRequest, setProfileChangeRequest] = useState<DeveloperProfileChangeRequest | null>(null);
  const [profileErrorMessage, setProfileErrorMessage] = useState("");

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

  const profileRequestSequence = useRef(0);
  const loadDeveloperProfile = useCallback(async (userId: string, signal?: AbortSignal) => {
    const requestSequence = ++profileRequestSequence.current;
    setProfileStatus("loading");
    setProfileErrorMessage("");
    try {
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        "/api/developers/profile",
        { cache: "no-store", signal },
        {
          timeoutMs: 12_000,
          timeoutMessage: "The developer approval service took too long to respond. Check your connection, then retry.",
        },
      );
      const body = rawBody as ApiBody;
      if (signal?.aborted || requestSequence !== profileRequestSequence.current) return;
      if (!response.ok) throw new Error(body.error || "Could not load your developer profile.");
      if (body.status !== "not_applied" && body.status !== "pending" && body.status !== "reviewing" && body.status !== "approved" && body.status !== "rejected") {
        throw new Error("Developer approval status is unavailable. Please retry.");
      }
      if (body.status === "approved" && !body.profile) {
        throw new Error("The approved developer profile is incomplete. Contact PlayThox support.");
      }
      const status = body.status as DeveloperProfileStatus;
      setProfileLoadedUserId(userId);
      setProfileStatus(status);
      setDeveloperProfile(body.profile ?? null);
      setProfileChangeRequest(body.changeRequest ?? null);
      if (status === "approved") {
        await loadDashboard(userId);
      } else {
        setGames([]);
        setArchivedGames([]);
        setSubmissions([]);
        setLoadedUserId("");
      }
    } catch (error) {
      if (signal?.aborted || requestSequence !== profileRequestSequence.current) return;
      setProfileLoadedUserId(userId);
      setProfileStatus("error");
      setProfileErrorMessage(error instanceof Error ? error.message : "Could not load your developer profile.");
      setGames([]);
      setArchivedGames([]);
      setSubmissions([]);
      setLoadedUserId("");
    }
  }, [loadDashboard]);

  const userId = user?.id ?? "";
  const userEmailConfirmed = Boolean(user?.email_confirmed_at);

  useEffect(() => {
    if (userId || !profileLoadedUserId) return;
    void Promise.resolve().then(() => setProfileLoadedUserId(""));
  }, [profileLoadedUserId, userId]);

  useEffect(() => {
    if (!authReady || !userId || !userEmailConfirmed || profileLoadedUserId === userId) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadDeveloperProfile(userId, controller.signal);
    });
    return () => controller.abort();
  }, [authReady, loadDeveloperProfile, profileLoadedUserId, userEmailConfirmed, userId]);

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
      setErrorMessage("PlayThox accounts are not configured in this browser.");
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
        : `Recorded your interest in possible future paid-ad placements for “${game.title}”.`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save your monetization interest.");
    } finally {
      setBusyId("");
    }
  }

  async function requestVersionRollback(game: DeveloperGame, version: GameVersion) {
    if (!user || busyId || version.versionNumber === game.currentVersionNumber) return;
    const confirmed = window.confirm(
      `Confirm that you have the rights to restore this previously released build and that it contains no third-party ad code. PlayThox may show labelled first-party house promotions in or around the player; they are not paid ads or developer revenue. Send version ${version.versionNumber} of “${game.title}” to admin review? The current live version will stay unchanged until the request is approved and separately released.`,
    );
    if (!confirmed) return;

    setBusyId(`rollback:${game.id}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/versions/rollback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ versionNumber: version.versionNumber, rightsConfirmed: true, adsPolicyConfirmed: true }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not submit the rollback for review.");
      const removedAdScripts = Number.isSafeInteger(body.removedAdScripts) && (body.removedAdScripts ?? 0) > 0 ? body.removedAdScripts ?? 0 : 0;
      setStatusMessage(`Your request to restore version ${version.versionNumber} of “${game.title}” is in admin review. The current live version is unchanged until a separate release.${removedAdScripts > 0 ? ` PlayThox removed ${removedAdScripts} recognized external ad script tag${removedAdScripts === 1 ? "" : "s"} from the private rollback copy.` : ""}`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not submit the rollback for review.");
    } finally {
      setBusyId("");
    }
  }

  async function reopenSubmission(submission: DeveloperSubmission) {
    if (!user || busyId || (submission.status !== "approved" && submission.status !== "rejected")) return;
    const confirmed = window.confirm(
      `Return “${submission.title}” to pending admin review? Any existing publication or archive state remains unchanged.`,
    );
    if (!confirmed) return;

    setBusyId(`submission:${submission.id}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/developers/submissions/${encodeURIComponent(submission.id)}/reopen`, {
        method: "POST",
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not return this submission to review.");
      setStatusMessage(`“${submission.title}” was returned to pending review. The admin team and your account were emailed.`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not return this submission to review.");
    } finally {
      setBusyId("");
    }
  }

  async function archiveGame(game: DeveloperGame) {
    if (!user || busyId) return;
    const confirmed = window.confirm(
      `Archive “${game.title}” and remove it from the public PlayThox lobby? PlayThox will stop launching it, but the build, artwork, submission and review history, and all player checkpoints are retained. An admin can restore the listing and its saves later.`,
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
      setProfileChangeRequest(null);
      setProfileStatus("loading");
    }
    setStatusMessage(success ? "You are signed out. Guest play and local saves remain available." : "Could not sign out. Please retry.");
  }

  const currentProfileStatus = profileLoadedUserId === userId ? profileStatus : "loading";
  const hasApprovedProfileSnapshot = Boolean(
    userId &&
    currentProfileStatus === "approved" &&
    developerProfile?.status === "approved",
  );

  if (!authReady && !hasApprovedProfileSnapshot) {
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
  if (currentProfileStatus === "loading" && !hasApprovedProfileSnapshot) {
    return <section className="developer-portal-state" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /><div><strong>Checking developer approval.</strong><p>This check should finish shortly. If it appears stuck, retry it; the form will report a service error instead of waiting forever.</p><div className="developer-approval-actions"><button className="button button-quiet" type="button" onClick={() => void loadDeveloperProfile(user.id)}><RefreshCw size={14} aria-hidden="true" /> Retry status check</button></div></div></section>;
  }
  if (currentProfileStatus === "error") {
    return (
      <section className="developer-portal-state developer-portal-signin" role="alert">
        <span className="developer-portal-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
        <div><span className="article-index">DEVELOPER PROFILE</span><h2>Developer access is unavailable.</h2><p>{profileErrorMessage}</p>
          <div className="developer-approval-actions"><button className="button button-primary" type="button" onClick={() => void loadDeveloperProfile(user.id)}>Retry</button><button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button></div>
        </div>
      </section>
    );
  }
  if (currentProfileStatus !== "approved") {
    const isPending = currentProfileStatus === "pending";
    const isReviewing = currentProfileStatus === "reviewing";
    const isUnderReview = isPending || isReviewing;
    const isRejected = currentProfileStatus === "rejected";
    return (
      <section className="developer-profile-panel" aria-label="Developer approval application">
        <div className="developer-profile-panel-header">
          <div><span className="article-index">{isReviewing ? "ACCOUNT MARKED REVIEWING" : isPending ? "APPLICATION UNDER REVIEW" : isRejected ? "PROFILE NEEDS CHANGES" : "INDEPENDENT DEVELOPER ACCESS"}</span><h2>{isReviewing ? "Your developer account is under review." : isPending ? "Your profile is with our team." : isRejected ? "Update your developer profile." : "Set up your developer account."}</h2><p>Developer information and bio are managed from your account page. Game submissions and build uploads stay closed until an admin approves your developer account.</p></div>
          <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>
        </div>

        {isUnderReview ? (
          <div className="developer-profile-review-state" role="status">
            <span className="developer-profile-review-icon"><Clock3 size={18} aria-hidden="true" /></span>
            <div>
              <strong>{isReviewing ? "An admin marked your account as reviewing." : "Waiting for admin review"}</strong>
              <p>{isReviewing ? "Developer tools are paused while the team reviews your account. You can check here for a status update." : "We’ll review the verified email, public profile, social link, and developer bio. You can check again here after review."}</p>
              {developerProfile?.submittedAt && <small>Review opened {formatDate(developerProfile.submittedAt)}.</small>}
              {developerProfile?.reviewerNotes && <small>Admin note: {developerProfile.reviewerNotes}</small>}
            </div>
          </div>
        ) : (
          <>
            {isRejected && developerProfile?.reviewerNotes && <div className="developer-profile-feedback"><strong>Admin feedback</strong><p>{developerProfile.reviewerNotes}</p></div>}
            <div className="developer-profile-review-state">
              <span className="developer-profile-review-icon"><ShieldCheck size={18} aria-hidden="true" /></span>
              <div><strong>{isRejected ? "Your profile can be updated and resubmitted." : "A complete profile is required."}</strong><p>Update your own details and bio from the developer account page. Changes are reviewed by the PlayThox admin team.</p></div>
            </div>
          </>
        )}

        <div className="developer-profile-pending-footer">
          <Link className="button button-primary" href="/developers/account">{isRejected ? "Update profile and reapply" : "Open developer account"}<ArrowRight size={14} aria-hidden="true" /></Link>
          {isUnderReview && <button className="button button-quiet" type="button" onClick={() => void loadDeveloperProfile(user.id)}><RefreshCw size={14} aria-hidden="true" /> Check application status</button>}
        </div>
      </section>
    );
  }

  const hasCurrentDashboard = loadedUserId === user.id;
  const visibleGames = hasCurrentDashboard ? games : [];
  const visibleArchivedGames = hasCurrentDashboard ? archivedGames : [];
  const visibleSubmissions = hasCurrentDashboard ? submissions : [];

  return (
    <section className="developer-dashboard" aria-label="Developer account">
      {!authReady && hasApprovedProfileSnapshot && <p className="submission-reviewing-note" role="status"><ShieldCheck size={15} aria-hidden="true" /> Your developer session is refreshing. Your editor and imported build will stay open.</p>}
      <div className="developer-dashboard-header">
        <div><span className="article-index">DEVELOPER-ONLY ACCOUNT</span><h2>Developer dashboard</h2><p>Signed in as <strong>{user.email}</strong>. Use a separate player account for saved game progress.</p></div>
        <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>
      </div>

      <div className="developer-dashboard-actions">
        <Link className="button button-primary" href="/submit-game">Submit a new game <ArrowRight size={15} aria-hidden="true" /></Link>
        <Link className="button button-quiet" href="/developers/account">Account details <ArrowRight size={14} aria-hidden="true" /></Link>
        <button className="button button-quiet" type="button" onClick={() => void loadDashboard(user.id)} disabled={loading}><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
        <button className="button button-quiet" type="button" onClick={() => void claimOlderGames()} disabled={claimBusy}>{claimBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <BadgeCheck size={15} aria-hidden="true" />} Claim older titles tied to this verified email</button>
      </div>

      <div className="developer-dashboard-notice"><ShieldCheck size={16} aria-hidden="true" /><p>New games and rollback requests go through admin review; a previous build only becomes live after a separate approved release. Artwork uploads stay private until a reviewer approves them.</p></div>
      <div className="developer-monetization-status"><Megaphone size={16} aria-hidden="true" /><p><strong>PlayThox house promotions are active; paid ads are not.</strong> House-promotion impressions and clicks are reported separately and never count as revenue. No paid-network revenue share is active.</p></div>
      <section className="developer-revenue-status" aria-label="Paid revenue and payouts status">
        <div><span className="article-index">PAID REVENUE & PAYOUTS · NOT ACTIVE</span><strong>No earnings, revenue share, or payout balance is available.</strong><p>Activation requires an approved compatible web ad provider, a signed per-game revenue split, and an agreed compliant payout method. Only then can provider statements be reconciled into actual revenue, developer shares, and payout status. No payout details are collected here.</p></div>
        <span className="developer-revenue-status-badge">Awaiting provider and terms</span>
      </section>
      {profileChangeRequest?.status === "pending" && <div className="developer-dashboard-notice"><Clock3 size={16} aria-hidden="true" /><p>Your profile changes were sent for admin review on {profileChangeRequest.submittedAt ? formatDate(profileChangeRequest.submittedAt) : "recently"}. Your current approved details remain active until a reviewer decides.</p></div>}
      {profileChangeRequest?.status === "rejected" && profileChangeRequest.reviewerNotes && <div className="developer-profile-feedback"><strong>Admin feedback on your last profile change</strong><p>{profileChangeRequest.reviewerNotes} <Link href="/developers/account">Review your account details</Link></p></div>}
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
                  <BrandWatermark variant="thumbnail" />
                  {game.hasPendingArtwork && game.pendingArtworkPreviewUrl && (
                    <span className="developer-pending-art-wrap">
                      <Image className="developer-pending-art-preview" src={game.pendingArtworkPreviewUrl} alt={`${game.title} proposed thumbnail awaiting review`} width={148} height={96} unoptimized />
                      <BrandWatermark variant="micro" />
                    </span>
                  )}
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

              <section className="developer-analytics-report" aria-label={`${game.title} analytics report`}>
                <div className="developer-analytics-heading"><div><span className="article-index">GAME ANALYTICS</span><strong>Recorded player activity</strong></div><span>Per title · refreshed with dashboard</span></div>
                <div className="developer-analytics-metrics">
                  <span><strong>{formatCount(game.analytics.recordedStarts)}</strong><small>signed-in play starts, all-time</small></span>
                  <span><strong>{formatCount(game.analytics.registeredPlayers)}</strong><small>players with a recorded start</small></span>
                  <span><strong>{formatCount(game.analytics.activePlayers30d)}</strong><small>players active in last 30 days</small></span>
                </div>
                <div className="developer-house-analytics">
                  <div className="developer-house-analytics-heading">
                    <div><span><Megaphone size={13} aria-hidden="true" /></span><div><strong>House-promotion performance</strong><small>First-party PlayThox recommendations · not paid ad metrics</small></div></div>
                    <span>{game.analytics.housePromotionImpressions > 0 ? `${((game.analytics.housePromotionClicks / game.analytics.housePromotionImpressions) * 100).toFixed(1)}% CTR` : "— CTR"}</span>
                  </div>
                  <div className="developer-house-metrics">
                    <span><strong>{formatCount(game.analytics.housePromotionImpressions)}</strong><small>shown, all-time</small></span>
                    <span><strong>{formatCount(game.analytics.housePromotionClicks)}</strong><small>clicks, all-time</small></span>
                    <span><strong>{formatCount(game.analytics.housePromotionImpressions30d)}</strong><small>shown, 30 days</small></span>
                    <span><strong>{formatCount(game.analytics.housePromotionClicks30d)}</strong><small>clicks, 30 days</small></span>
                  </div>
                  <p className="developer-house-analytics-note">A shown event requires a visible placement; these best-effort counts do not identify individual players and never represent revenue, earnings, or a payout.</p>
                </div>
              </section>

              <details className="developer-version-history">
                <summary><Archive size={13} aria-hidden="true" /> Version history <span>({game.versionHistory.length})</span></summary>
                {game.versionHistory.length > 0 ? (
                  <ol>{game.versionHistory.map((version) => (
                    <li key={version.versionNumber}>
                      <div><strong>Version {version.versionNumber}{version.versionNumber === game.currentVersionNumber ? <span className="developer-version-current">LIVE</span> : null}</strong><span>{version.sourceType === "uploaded" ? "HTML5 ZIP build" : "Hosted URL"} · released {formatDate(version.releasedAt)}</span></div>
                      {version.launchUrl && <a href={version.launchUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open saved build</a>}
                      {version.versionNumber < game.currentVersionNumber && (
                        <button
                          className="developer-version-rollback"
                          type="button"
                          onClick={() => void requestVersionRollback(game, version)}
                          disabled={Boolean(busyId) || hasOpenVersionRequest(game.id, visibleSubmissions)}
                        >
                          {busyId === `rollback:${game.id}` ? <LoaderCircle className="admin-spinner" size={12} aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />}
                          {hasOpenVersionRequest(game.id, visibleSubmissions) ? "Review already open" : "Request rollback review"}
                        </button>
                      )}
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
                <label className="developer-artwork-rights"><input type="checkbox" checked={rightsConfirmed[game.id] ?? false} disabled={busyId === game.id} onChange={(event) => { const checked = event.currentTarget.checked; setRightsConfirmed((current) => ({ ...current, [game.id]: checked })); }} /><span>I own or have permission to use the new artwork on PlayThox.</span></label>
                <label className={`button button-quiet developer-upload-button${busyId === game.id ? " developer-upload-busy" : ""}`}>
                  {busyId === game.id ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
                  {busyId === game.id ? "Saving…" : "Request thumbnail change"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busyId)} onChange={(event) => void updateArtwork(game, event)} />
                </label>
                {game.hasPendingArtwork && <span className="developer-artwork-pending"><Clock3 size={13} aria-hidden="true" /> Artwork update in review; the current image remains public.</span>}
              </div>

              <div className="developer-ads-interest">
                <div><span className="developer-ads-icon"><Megaphone size={15} aria-hidden="true" /></span><div><strong>Future paid-ad interest</strong><p>House promotions are live, but no paid ad network or revenue share is active. Register interest in possible future paid placements.</p></div></div>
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
            const displayedStatus = submission.released_at && submission.status === "approved" ? "released" : submission.status;
            const rollbackLabel = submission.rollback_target_version_number
              ? ` · rollback to version ${submission.rollback_target_version_number}`
              : submission.target_published_game_id ? " · version update" : "";
            const canRequestReview = submission.status === "approved" || submission.status === "rejected";
            return (
              <li key={submission.id}>
                <div>
                  <strong>{submission.title}{rollbackLabel}</strong>
                  <span>Submitted {formatDate(submission.created_at)}{submission.released_at ? ` · released ${formatDate(submission.released_at)}` : ""}</span>
                </div>
                <div className="developer-submission-actions">
                  <span className={`developer-submission-status developer-submission-status-${displayedStatus}`}>{displayedStatus}</span>
                  {canRequestReview && (
                    <button className="developer-submission-reopen" type="button" onClick={() => void reopenSubmission(submission)} disabled={Boolean(busyId)}>
                      {busyId === `submission:${submission.id}` ? <LoaderCircle className="admin-spinner" size={12} aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />}
                      Request review again
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="developer-dashboard-footnote"><ShieldCheck size={15} aria-hidden="true" /><p>PlayThox never sends your account email, password, user ID, or Supabase token to a game frame. Paid ads remain off until a compatible provider, consent setup, and signed terms are approved.</p></div>
    </section>
  );
}
