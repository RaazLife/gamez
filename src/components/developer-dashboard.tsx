"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ChangeEvent } from "react";
import { ArrowRight, BadgeCheck, Clock3, ImagePlus, LoaderCircle, LogOut, Megaphone, RefreshCw, ShieldCheck } from "lucide-react";
import { usePlayerAuth } from "@/components/player-auth";

type DeveloperGame = {
  id: string;
  slug: string;
  title: string;
  coverUrl: string | null;
  developerAdsInterest: boolean;
  hasPendingArtwork: boolean;
  pendingArtworkPreviewUrl: string | null;
};

type DeveloperSubmission = { id: string; title: string; status: string; created_at: string };
type ApiBody = {
  error?: string;
  games?: DeveloperGame[];
  submissions?: DeveloperSubmission[];
  claimedGames?: number;
  claimedSubmissions?: number;
  path?: string;
  token?: string;
  bucket?: string;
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

export function DeveloperDashboard() {
  const { client, user, authReady, openAuthDialog, signOut } = usePlayerAuth();
  const [games, setGames] = useState<DeveloperGame[]>([]);
  const [submissions, setSubmissions] = useState<DeveloperSubmission[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const loadDashboard = useCallback(async (userId: string) => {
    setLoading(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/developers/games", { cache: "no-store" });
      const body = await readBody(response);
      if (!response.ok) {
        setErrorMessage(body.error || "Could not load your developer account.");
        setGames([]);
        setSubmissions([]);
        setLoadedUserId(userId);
        return;
      }
      setGames(Array.isArray(body.games) ? body.games : []);
      setSubmissions(Array.isArray(body.submissions) ? body.submissions : []);
      setLoadedUserId(userId);
    } catch {
      setGames([]);
      setSubmissions([]);
      setLoadedUserId(userId);
      setErrorMessage("Could not reach the developer service. Please retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadDashboard(user.id);
    });
    return () => { active = false; };
  }, [authReady, loadDashboard, user]);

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

  async function handleSignOut() {
    const success = await signOut();
    if (success) {
      setGames([]);
      setSubmissions([]);
      setLoadedUserId("");
    }
    setStatusMessage(success ? "You are signed out. Guest play and local saves remain available." : "Could not sign out. Please retry.");
  }

  if (!authReady) {
    return <section className="developer-portal-state" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Checking your Gamez account…</section>;
  }
  if (!client) {
    return <section className="developer-portal-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Developer accounts are not configured.</strong><p>Account settings are not ready yet. You can still read the partner guide and keep playing as a guest.</p></div></section>;
  }
  if (!user) {
    return (
      <section className="developer-portal-state developer-portal-signin">
        <span className="developer-portal-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
        <div><span className="article-index">VERIFIED DEVELOPER ACCESS</span><h2>Sign in to your Gamez account.</h2><p>Use the same account for player saves and developer tools. Confirm your email before managing games.</p>
          <button className="button button-primary" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create an account <ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      </section>
    );
  }
  if (!user.email_confirmed_at) {
    return <section className="developer-portal-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Confirm your account email.</strong><p>Follow the Supabase Auth confirmation link, then sign in again to open the developer area.</p></div></section>;
  }

  const hasCurrentDashboard = loadedUserId === user.id;
  const visibleGames = hasCurrentDashboard ? games : [];
  const visibleSubmissions = hasCurrentDashboard ? submissions : [];

  return (
    <section className="developer-dashboard" aria-label="Developer account">
      <div className="developer-dashboard-header">
        <div><span className="article-index">YOUR GAMEZ ACCOUNT</span><h2>Developer dashboard</h2><p>Signed in as <strong>{user.email}</strong>. Player saves and developer access use this same verified account.</p></div>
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

              <div className="developer-artwork-controls">
                <label className="developer-artwork-rights"><input type="checkbox" checked={rightsConfirmed[game.id] ?? false} onChange={(event) => setRightsConfirmed((current) => ({ ...current, [game.id]: event.currentTarget.checked }))} /><span>I own or have permission to use the new artwork on Gamez.</span></label>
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

      <div className="developer-dashboard-section-heading developer-submissions-heading"><div><span className="article-index">IN REVIEW</span><h3>Your submissions</h3></div><span>{visibleSubmissions.length} {visibleSubmissions.length === 1 ? "submission" : "submissions"}</span></div>
      {loading || !hasCurrentDashboard ? (
        <div className="developer-dashboard-empty" role="status"><LoaderCircle className="admin-spinner" size={17} aria-hidden="true" /> Loading submissions…</div>
      ) : visibleSubmissions.length === 0 ? (
        <div className="developer-dashboard-empty"><strong>No submissions yet.</strong><span>Start one when your HTML5 game and rights information are ready.</span></div>
      ) : (
        <ul className="developer-submission-list">
          {visibleSubmissions.map((submission) => (
            <li key={submission.id}><div><strong>{submission.title}</strong><span>Submitted {formatDate(submission.created_at)}</span></div><span className={`developer-submission-status developer-submission-status-${submission.status}`}>{submission.status}</span></li>
          ))}
        </ul>
      )}

      <div className="developer-dashboard-footnote"><ShieldCheck size={15} aria-hidden="true" /><p>Gamez never sends your account email, password, user ID, or Supabase token to a game frame. Ads remain off until a provider, consent setup, and written terms are approved.</p></div>
    </section>
  );
}
