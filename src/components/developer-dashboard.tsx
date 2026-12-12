"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { Archive, ArrowRight, BadgeCheck, BarChart3, Check, CircleUserRound, ClipboardList, Clock3, Code2, Gamepad2, Home, ImagePlus, LayoutDashboard, LoaderCircle, LogOut, Megaphone, Menu, MessageSquareText, Plus, RefreshCw, RotateCcw, ShieldCheck, Star, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { DeveloperAccountPage } from "@/components/developer-account-page";
import { DeveloperBuildEditor } from "@/components/developer-build-editor";
import { DeveloperApiAccess } from "@/components/developer-api-access";
import { GameSubmissionForm } from "@/components/game-submission-form";
import { BrandWatermark } from "@/components/brand-watermark";
import { useDeveloperAuth } from "@/components/player-auth";
import { fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";
import type { DeveloperSection } from "@/lib/developer-navigation";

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
  customEvents?: Array<{ name: string; events30d: number }>;
};
type GameVersion = { versionNumber: number; sourceType: "hosted" | "uploaded"; releasedAt: string; launchUrl: string | null };
type DeveloperAffiliatePermission = { status: "active" | "revoked" | "not_enabled"; consentedAt: string | null; revokedAt: string | null };
type DeveloperGame = {
  id: string;
  slug: string;
  title: string;
  coverUrl: string | null;
  developerAdsInterest: boolean;
  affiliatePermission: DeveloperAffiliatePermission;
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

const developerNavigation: Array<{ section: DeveloperSection; label: string; icon: LucideIcon }> = [
  { section: "overview", label: "Overview", icon: LayoutDashboard },
  { section: "new-game", label: "Add a new game", icon: Plus },
  { section: "games", label: "Published games", icon: Gamepad2 },
  { section: "analytics", label: "Analytics", icon: BarChart3 },
  { section: "api-access", label: "API access", icon: Code2 },
  { section: "submissions", label: "Submission history", icon: ClipboardList },
  { section: "profile", label: "Developer profile", icon: CircleUserRound },
];

const developerSectionCopy: Record<DeveloperSection, { title: string; description: string }> = {
  overview: { title: "Overview", description: "Your studio, releases, review activity, and account tools in one place." },
  "new-game": { title: "Add a new game", description: "Start a private game submission for PlayThox review." },
  games: { title: "Published games", description: "Manage live listings, update builds, review artwork, and safely archive projects." },
  analytics: { title: "Analytics", description: "See recorded play activity and first-party house-promotion performance by title." },
  "api-access": { title: "API access", description: "Register partner integrations and manage secure, read-only access to the public PlayThox game catalog." },
  submissions: { title: "Submission history", description: "Track game reviews, version updates, and rollback requests." },
  profile: { title: "Developer profile", description: "Manage your public studio profile, private details, and sign-in activity." },
};

function developerSectionHref(section: DeveloperSection) {
  if (section === "overview") return "/developers/dashboard";
  if (section === "api-access") return "/developers/integrations";
  return `/developers/dashboard?section=${encodeURIComponent(section)}`;
}

function DeveloperGateShell({ children }: { children: ReactNode }) {
  return (
    <div className="developer-gate-shell">
      <header className="developer-gate-header">
        <BrandLogo className="developer-gate-brand" />
        <Link href="/developers">INDEPENDENT DEVELOPER GUIDE <ArrowRight size={13} aria-hidden="true" /></Link>
      </header>
      <div className="developer-gate-content">{children}</div>
      <footer className="developer-gate-footer"><Link href="/">Return to the PlayThox lobby</Link><span>Secure developer access · game approval and publication remain separate steps</span></footer>
    </div>
  );
}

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

export function DeveloperDashboard({ initialSection = "overview" }: { initialSection?: DeveloperSection }) {
  const { client, user, authReady, openAuthDialog, signOut } = useDeveloperAuth();
  const section = initialSection;
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const mobileNavigationToggleRef = useRef<HTMLButtonElement>(null);
  const [games, setGames] = useState<DeveloperGame[]>([]);
  const [archivedGames, setArchivedGames] = useState<ArchivedDeveloperGame[]>([]);
  const [submissions, setSubmissions] = useState<DeveloperSubmission[]>([]);
  const [editorGameId, setEditorGameId] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState<Record<string, boolean>>({});
  const [affiliateRightsConfirmed, setAffiliateRightsConfirmed] = useState<Record<string, boolean>>({});
  const [affiliateTermsAccepted, setAffiliateTermsAccepted] = useState<Record<string, boolean>>({});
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
    if (!mobileNavigationOpen) return;
    const mobileBreakpoint = window.matchMedia("(max-width: 900px)");
    if (!mobileBreakpoint.matches) return;
    const navigationToggle = mobileNavigationToggleRef.current;
    const sidebar = document.getElementById("developer-control-sidebar");
    const focusableElements = () => Array.from(sidebar?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
    focusableElements()[0]?.focus();
    const handleNavigationKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileNavigationOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const handleBreakpointChange = (event: MediaQueryListEvent) => {
      if (!event.matches) setMobileNavigationOpen(false);
    };
    document.addEventListener("keydown", handleNavigationKeydown);
    mobileBreakpoint.addEventListener("change", handleBreakpointChange);
    return () => {
      document.removeEventListener("keydown", handleNavigationKeydown);
      mobileBreakpoint.removeEventListener("change", handleBreakpointChange);
      if (sidebar?.contains(document.activeElement)) navigationToggle?.focus();
    };
  }, [mobileNavigationOpen]);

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

  async function enableAffiliateDistribution(game: DeveloperGame) {
    if (!user || busyId) return;
    if (!affiliateRightsConfirmed[game.id] || !affiliateTermsAccepted[game.id]) {
      setErrorMessage("Confirm game rights and accept the title-specific affiliate distribution terms before enabling this game.");
      return;
    }

    setBusyId(`affiliate:${game.id}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/affiliate-permission`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          rightsConfirmed: true,
          termsAccepted: true,
          externalEmbedAllowed: true,
          affiliateDistributionAllowed: true,
        }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not enable affiliate distribution for this title.");
      setAffiliateRightsConfirmed((current) => ({ ...current, [game.id]: false }));
      setAffiliateTermsAccepted((current) => ({ ...current, [game.id]: false }));
      setStatusMessage(`“${game.title}” can now appear in the eligible affiliate catalog.`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not enable affiliate distribution for this title.");
    } finally {
      setBusyId("");
    }
  }

  async function revokeAffiliateDistribution(game: DeveloperGame) {
    if (!user || busyId) return;
    const confirmed = window.confirm(`Remove “${game.title}” from the affiliate catalog and disable its approved affiliate embed? You can enable it again later by accepting the title-specific terms.`);
    if (!confirmed) return;

    setBusyId(`affiliate:${game.id}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/affiliate-permission`, {
        method: "DELETE",
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || "Could not revoke affiliate distribution for this title.");
      setStatusMessage(`Affiliate distribution for “${game.title}” is revoked. The title is no longer listed for affiliates.`);
      await loadDashboard(user.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not revoke affiliate distribution for this title.");
    } finally {
      setBusyId("");
    }
  }

  async function requestVersionRollback(game: DeveloperGame, version: GameVersion) {
    if (!user || busyId || version.versionNumber === game.currentVersionNumber) return;
    const confirmed = window.confirm(
      `Confirm that you have the rights to restore this previously released build and that it contains no third-party ad code. Send version ${version.versionNumber} of “${game.title}” to admin review? The current live version will stay unchanged until the request is approved and separately released.`,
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
    setMobileNavigationOpen(false);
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
    return <DeveloperGateShell><section className="developer-portal-state" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Checking your developer account…</section></DeveloperGateShell>;
  }
  if (!client) {
    return <DeveloperGateShell><section className="developer-portal-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Developer accounts are not configured.</strong><p>Account settings are not ready yet. You can still read the partner guide and keep playing as a guest.</p></div></section></DeveloperGateShell>;
  }
  if (!user) {
    return (
      <DeveloperGateShell>
      <section className="developer-portal-state developer-portal-signin">
        <span className="developer-portal-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
        <div><span className="article-index">VERIFIED DEVELOPER ACCESS</span><h2>Sign in to your developer account.</h2><p>Use a separate, verified developer account for applications and game tools. Player and admin accounts cannot access this area.</p>
          <button className="button button-primary" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create a developer account <ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      </section>
      </DeveloperGateShell>
    );
  }
  if (!user.email_confirmed_at) {
    return <DeveloperGateShell><section className="developer-portal-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Confirm your account email.</strong><p>Follow the Supabase Auth confirmation link, then sign in again to open the developer area.</p></div></section></DeveloperGateShell>;
  }
  if (currentProfileStatus === "loading" && !hasApprovedProfileSnapshot) {
    return <DeveloperGateShell><section className="developer-portal-state" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /><div><strong>Checking developer approval.</strong><p>This check should finish shortly. If it appears stuck, retry it; the form will report a service error instead of waiting forever.</p><div className="developer-approval-actions"><button className="button button-quiet" type="button" onClick={() => void loadDeveloperProfile(user.id)}><RefreshCw size={14} aria-hidden="true" /> Retry status check</button></div></div></section></DeveloperGateShell>;
  }
  if (currentProfileStatus === "error") {
    return (
      <DeveloperGateShell>
      <section className="developer-portal-state developer-portal-signin" role="alert">
        <span className="developer-portal-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
        <div><span className="article-index">DEVELOPER PROFILE</span><h2>Developer access is unavailable.</h2><p>{profileErrorMessage}</p>
          <div className="developer-approval-actions"><button className="button button-primary" type="button" onClick={() => void loadDeveloperProfile(user.id)}>Retry</button><button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button></div>
        </div>
      </section>
      </DeveloperGateShell>
    );
  }
  if (currentProfileStatus !== "approved") {
    const isPending = currentProfileStatus === "pending";
    const isReviewing = currentProfileStatus === "reviewing";
    const isUnderReview = isPending || isReviewing;
    const isRejected = currentProfileStatus === "rejected";
    return (
      <DeveloperGateShell>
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
      </DeveloperGateShell>
    );
  }

  const hasCurrentDashboard = loadedUserId === user.id;
  const visibleGames = hasCurrentDashboard ? games : [];
  const visibleArchivedGames = hasCurrentDashboard ? archivedGames : [];
  const visibleSubmissions = hasCurrentDashboard ? submissions : [];

  const activeSection = developerSectionCopy[section];
  const analyticsTotals = visibleGames.reduce((totals, game) => ({
    recordedStarts: totals.recordedStarts + game.analytics.recordedStarts,
    registeredPlayers: totals.registeredPlayers + game.analytics.registeredPlayers,
    activePlayers30d: totals.activePlayers30d + game.analytics.activePlayers30d,
    housePromotionImpressions: totals.housePromotionImpressions + game.analytics.housePromotionImpressions,
    housePromotionClicks: totals.housePromotionClicks + game.analytics.housePromotionClicks,
    housePromotionImpressions30d: totals.housePromotionImpressions30d + game.analytics.housePromotionImpressions30d,
    housePromotionClicks30d: totals.housePromotionClicks30d + game.analytics.housePromotionClicks30d,
  }), {
    recordedStarts: 0,
    registeredPlayers: 0,
    activePlayers30d: 0,
    housePromotionImpressions: 0,
    housePromotionClicks: 0,
    housePromotionImpressions30d: 0,
    housePromotionClicks30d: 0,
  });
  const gameSubmissionEnabled = process.env.NEXT_PUBLIC_GAME_SUBMISSIONS_ENABLED === "true"
    && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)
    && Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    && Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

  return (
    <div className={`developer-control-layout${mobileNavigationOpen ? " developer-control-navigation-open" : ""}`}>
      {mobileNavigationOpen && <button className="developer-control-backdrop" type="button" aria-label="Close developer navigation" onClick={() => setMobileNavigationOpen(false)} />}
      <aside className={`developer-control-sidebar${mobileNavigationOpen ? " developer-control-sidebar-open" : ""}`} id="developer-control-sidebar" aria-label="Developer control panel navigation">
        <div className="developer-control-brand-row">
          <BrandLogo className="developer-control-brand" />
          <button className="developer-control-close" type="button" aria-label="Close developer navigation" onClick={() => setMobileNavigationOpen(false)}><X size={18} aria-hidden="true" /></button>
        </div>
        <span className="developer-control-workspace-badge"><ShieldCheck size={13} aria-hidden="true" /> INDEPENDENT DEVELOPER</span>
        <div className="developer-control-nav-label">YOUR WORKSPACE</div>
        <nav className="developer-control-nav" aria-label="Developer pages">
          {developerNavigation.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                className={`developer-control-nav-link${section === item.section ? " developer-control-nav-link-active" : ""}`}
                href={developerSectionHref(item.section)}
                key={item.section}
                aria-current={section === item.section ? "page" : undefined}
                onClick={() => setMobileNavigationOpen(false)}
              >
                <span className="developer-control-nav-icon"><Icon size={17} aria-hidden="true" /></span>
                <span>{item.label}</span>
                {section === item.section && <span className="developer-control-nav-active-mark" aria-hidden="true" />}
              </Link>
            );
          })}
        </nav>
        <div className="developer-control-sidebar-bottom">
          <div className="developer-control-session">
            <span className="developer-control-session-avatar"><CircleUserRound size={18} aria-hidden="true" /></span>
            <span><strong>{developerProfile?.displayName || "Developer account"}</strong><small>{user.email}</small></span>
          </div>
          <Link className="developer-control-utility-link" href="/developers" onClick={() => setMobileNavigationOpen(false)}><Home size={15} aria-hidden="true" /> Partner guide</Link>
          <button className="developer-control-logout" type="button" onClick={() => void handleSignOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>
        </div>
      </aside>

      <div className="developer-control-main">
        <header className="developer-control-header">
          <div className="developer-control-heading">
            <button ref={mobileNavigationToggleRef} className="developer-control-menu-toggle" type="button" aria-label="Open developer navigation" aria-controls="developer-control-sidebar" aria-expanded={mobileNavigationOpen} onClick={() => setMobileNavigationOpen(true)}><Menu size={19} aria-hidden="true" /><span>Menu</span></button>
            <div><span className="developer-control-kicker">PLAYTHOX · CREATOR WORKSPACE</span><h1>{activeSection.title}</h1><p>{activeSection.description}</p></div>
          </div>
          <div className="developer-control-header-actions">
            <span className="developer-control-session-status"><span aria-hidden="true" /> Developer access active</span>
            {(section === "overview" || section === "games" || section === "analytics" || section === "submissions") && <button className="developer-control-refresh" type="button" onClick={() => void loadDashboard(user.id)} disabled={loading}>{loading ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}<span>Refresh</span></button>}
            <Link className="developer-control-profile-link" href={developerSectionHref("profile")} aria-label="Open developer profile" title={user.email ?? "Developer profile"}><CircleUserRound size={19} aria-hidden="true" /></Link>
          </div>
        </header>

        {!authReady && hasApprovedProfileSnapshot && <p className="submission-reviewing-note developer-control-session-note" role="status"><ShieldCheck size={15} aria-hidden="true" /> Your developer session is refreshing. Your editor and imported build will stay open.</p>}
        {errorMessage && <p className="developer-dashboard-message developer-dashboard-error developer-control-message" role="alert">{errorMessage}</p>}
        {statusMessage && <p className="developer-dashboard-message developer-dashboard-success developer-control-message" role="status" aria-live="polite">{statusMessage}</p>}

        <section className={`developer-control-content developer-control-content-${section}`} aria-label="Independent developer workspace">
          {section === "overview" && (
            <div className="developer-overview">
              <section className="developer-overview-welcome">
                <div><span className="article-index">CREATOR WORKSPACE</span><h2>Welcome, {developerProfile?.displayName || "developer"}.</h2><p>Your releases, reviews, and studio tools are ready in one secure place. New games stay private until they pass review and the separate publishing steps.</p></div>
                <div className="developer-overview-welcome-actions">
                  <Link className="button button-primary" href={developerSectionHref("new-game")}><Plus size={15} aria-hidden="true" /> Add a new game <ArrowRight size={14} aria-hidden="true" /></Link>
                  <button className="button button-quiet" type="button" onClick={() => void claimOlderGames()} disabled={claimBusy}>{claimBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <BadgeCheck size={14} aria-hidden="true" />} Claim older titles</button>
                </div>
              </section>

              <div className="developer-overview-metrics" aria-label="Developer account overview">
                <article><span className="developer-overview-metric-icon developer-metric-games"><Gamepad2 size={17} aria-hidden="true" /></span><div><small>Live games</small><strong>{visibleGames.length}</strong><span>Published PlayThox listings</span></div></article>
                <article><span className="developer-overview-metric-icon developer-metric-review"><ClipboardList size={17} aria-hidden="true" /></span><div><small>Open reviews</small><strong>{visibleSubmissions.filter((submission) => submission.status === "pending" || submission.status === "reviewing").length}</strong><span>Submissions awaiting a decision</span></div></article>
                <article><span className="developer-overview-metric-icon developer-metric-starts"><BarChart3 size={17} aria-hidden="true" /></span><div><small>Signed-in play starts</small><strong>{formatCount(analyticsTotals.recordedStarts)}</strong><span>Across your live titles</span></div></article>
                <article><span className="developer-overview-metric-icon developer-metric-promo"><Megaphone size={17} aria-hidden="true" /></span><div><small>House-promotion clicks</small><strong>{formatCount(analyticsTotals.housePromotionClicks30d)}</strong><span>First-party · last 30 days</span></div></article>
              </div>

              <div className="developer-overview-panels">
                <section className="developer-overview-panel" aria-labelledby="developer-quick-actions-title">
                  <div className="developer-overview-panel-heading"><div><span className="article-index">SHORTCUTS</span><h3 id="developer-quick-actions-title">Quick actions</h3></div><span>Workspace</span></div>
                  <div className="developer-quick-actions">
                    {developerNavigation.filter((item) => item.section !== "overview").map((item) => { const Icon = item.icon; return <Link href={developerSectionHref(item.section)} key={item.section}><span><Icon size={16} aria-hidden="true" /></span><strong>{item.label}</strong><ArrowRight size={13} aria-hidden="true" /></Link>; })}
                  </div>
                </section>
                <section className="developer-overview-panel developer-overview-recent" aria-labelledby="developer-recent-submissions-title">
                  <div className="developer-overview-panel-heading"><div><span className="article-index">REVIEW ACTIVITY</span><h3 id="developer-recent-submissions-title">Recent submissions</h3></div><Link href={developerSectionHref("submissions")}>View history <ArrowRight size={12} aria-hidden="true" /></Link></div>
                  {loading || !hasCurrentDashboard ? <div className="developer-overview-empty" role="status"><LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> Loading review activity…</div> : visibleSubmissions.length === 0 ? <div className="developer-overview-empty">No submissions yet. Add a game when your build and rights details are ready.</div> : <ul>{visibleSubmissions.slice(0, 4).map((submission) => <li key={submission.id}><span className={`developer-submission-status developer-submission-status-${submission.status}`}>{submission.status}</span><span><strong>{submission.title}</strong><small>Submitted {formatDate(submission.created_at)}{submission.released_at ? ` · released ${formatDate(submission.released_at)}` : ""}</small></span></li>)}</ul>}
                </section>
              </div>

              <div className="developer-overview-notices">
                <div className="developer-dashboard-notice"><ShieldCheck size={16} aria-hidden="true" /><p>New games and rollback requests go through admin review. A previous build only becomes live after a separate approved release; artwork stays private until a reviewer approves it.</p></div>
                <div className="developer-monetization-status"><Megaphone size={16} aria-hidden="true" /><p><strong>PlayThox house promotions are active; paid ads are not.</strong> House-promotion impressions and clicks are reported separately and never count as revenue.</p></div>
              </div>
              <section className="developer-revenue-status" aria-label="Paid revenue and payouts status">
                <div><span className="article-index">PAID REVENUE & PAYOUTS · NOT ACTIVE</span><strong>No earnings, revenue share, or payout balance is available.</strong><p>Paid reporting requires a compatible provider, separate activation, and signed per-game terms. No payout details are collected here.</p></div>
                <span className="developer-revenue-status-badge">Awaiting provider and terms</span>
              </section>
              {profileChangeRequest?.status === "pending" && <div className="developer-dashboard-notice"><Clock3 size={16} aria-hidden="true" /><p>Your profile changes were sent for admin review on {profileChangeRequest.submittedAt ? formatDate(profileChangeRequest.submittedAt) : "recently"}. Your approved details remain active until review.</p></div>}
              {profileChangeRequest?.status === "rejected" && profileChangeRequest.reviewerNotes && <div className="developer-profile-feedback"><strong>Admin feedback on your last profile change</strong><p>{profileChangeRequest.reviewerNotes} <Link href={developerSectionHref("profile")}>Review your profile</Link></p></div>}
            </div>
          )}

          {section === "new-game" && (
            <section className="developer-new-game-panel" aria-labelledby="developer-new-game-title">
              <div className="developer-new-game-heading"><span className="article-index">PRIVATE REVIEW · GAME SUBMISSION</span><h2 id="developer-new-game-title">Bring a new game to the lobby.</h2><p>Use the browser studio, import a ZIP or folder, or submit a hosted HTTPS build. Your work stays private while it is reviewed.</p></div>
              <GameSubmissionForm enabled={gameSubmissionEnabled} />
            </section>
          )}

          {section === "api-access" && <DeveloperApiAccess />}

          {section === "games" && (
            <>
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

              <section className="developer-affiliate-permission" aria-label={`${game.title} affiliate distribution permission`}>
                <div className="developer-affiliate-permission-heading"><span className="developer-affiliate-permission-icon"><ShieldCheck size={15} aria-hidden="true" /></span><div><span className="article-index">OPTIONAL · TITLE-SPECIFIC PERMISSION</span><strong>Affiliate distribution and embedding</strong><p>Choose whether this published game may appear in the eligible affiliate catalog.</p></div></div>
                {game.affiliatePermission.status === "active" ? (
                  <div className="developer-affiliate-permission-active">
                    <span><BadgeCheck size={14} aria-hidden="true" /> Listed for approved affiliates</span>
                    <small>Permission recorded {game.affiliatePermission.consentedAt ? formatDate(game.affiliatePermission.consentedAt) : "with the current terms"}. This remains limited to a live, licensed release and an approved developer account.</small>
                    <button className="button button-quiet" type="button" onClick={() => void revokeAffiliateDistribution(game)} disabled={Boolean(busyId)}>{busyId === `affiliate:${game.id}` ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} Revoke affiliate permission</button>
                  </div>
                ) : (
                  <div className="developer-affiliate-permission-form">
                    <span className="developer-affiliate-permission-off">{game.affiliatePermission.status === "revoked" ? "Permission revoked · not listed" : "Not listed for affiliates"}</span>
                    <p>Approved affiliate accounts can discover and embed this game only after you give title-specific consent. Your account must remain approved and the game must remain published under its signed PlayThox license.</p>
                    <label><input type="checkbox" checked={affiliateRightsConfirmed[game.id] ?? false} disabled={Boolean(busyId)} onChange={(event) => { const checked = event.currentTarget.checked; setAffiliateRightsConfirmed((current) => ({ ...current, [game.id]: checked })); }} /><span>I own or control the rights to this game and have authority to allow its external embedding and affiliate distribution.</span></label>
                    <label><input type="checkbox" checked={affiliateTermsAccepted[game.id] ?? false} disabled={Boolean(busyId)} onChange={(event) => { const checked = event.currentTarget.checked; setAffiliateTermsAccepted((current) => ({ ...current, [game.id]: checked })); }} /><span>I accept the title-specific PlayThox Affiliate Distribution and External Embedding Terms v1. This permission is revocable. No commission, earnings, or payout is active or promised by accepting it.</span></label>
                    <button className="button button-primary" type="button" onClick={() => void enableAffiliateDistribution(game)} disabled={Boolean(busyId) || !affiliateRightsConfirmed[game.id] || !affiliateTermsAccepted[game.id]}>{busyId === `affiliate:${game.id}` ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Enable for affiliates</button>
                  </div>
                )}
              </section>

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
                <div className="developer-custom-event-report">
                  <div><strong>Custom game events · last 30 days</strong><span>Daily aggregates only; no player IDs or event payloads are stored.</span></div>
                  {game.analytics.customEvents?.length ? (
                    <ul>{game.analytics.customEvents.map((event) => <li key={event.name}><code>{event.name}</code><strong>{formatCount(event.events30d)}</strong></li>)}</ul>
                  ) : <p>Events appear after a name reaches 10 occurrences in the 30-day window.</p>}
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


            </>
          )}

          {section === "analytics" && (
            <section className="developer-analytics-workspace" aria-labelledby="developer-analytics-title">
              <div className="developer-analytics-workspace-heading"><div><span className="article-index">MEASURE WHAT MATTERS</span><h2 id="developer-analytics-title">Your game analytics</h2><p>Real, privacy-conscious activity recorded by PlayThox. House promotions are first-party recommendations, not paid ads or earnings.</p></div><span><BarChart3 size={15} aria-hidden="true" /> {visibleGames.length} live {visibleGames.length === 1 ? "title" : "titles"}</span></div>
              {loading || !hasCurrentDashboard ? (
                <div className="developer-dashboard-empty" role="status"><LoaderCircle className="admin-spinner" size={17} aria-hidden="true" /> Loading analytics…</div>
              ) : visibleGames.length === 0 ? (
                <div className="developer-dashboard-empty"><strong>No live titles to report yet.</strong><span>Published games and their activity will appear here after a release is approved and listed.</span></div>
              ) : (
                <>
                  <div className="developer-analytics-summary" aria-label="Per-title analytics totals">
                    <article><span>Signed-in play starts</span><strong>{formatCount(analyticsTotals.recordedStarts)}</strong><small>All-time · across live titles</small></article>
                    <article><span>Players with a start</span><strong>{formatCount(analyticsTotals.registeredPlayers)}</strong><small>Per-title total · not unique across games</small></article>
                    <article><span>Active players</span><strong>{formatCount(analyticsTotals.activePlayers30d)}</strong><small>Last 30 days · per-title total</small></article>
                    <article><span>Promotions shown</span><strong>{formatCount(analyticsTotals.housePromotionImpressions30d)}</strong><small>First-party · last 30 days</small></article>
                    <article><span>Promotion clicks</span><strong>{formatCount(analyticsTotals.housePromotionClicks30d)}</strong><small>First-party · last 30 days</small></article>
                  </div>
                  <div className="developer-analytics-table-wrap"><table className="developer-analytics-table"><thead><tr><th scope="col">Game</th><th scope="col">Play starts</th><th scope="col">Players</th><th scope="col">Active · 30d</th><th scope="col">Promos shown</th><th scope="col">Promo clicks</th><th scope="col">CTR</th></tr></thead><tbody>
                    {visibleGames.map((game) => {
                      const ctr = game.analytics.housePromotionImpressions > 0 ? (game.analytics.housePromotionClicks / game.analytics.housePromotionImpressions) * 100 : null;
                      return <tr key={game.id}><td data-label="Game"><Link href={developerSectionHref("games")}><strong>{game.title}</strong><small>Version {game.currentVersionNumber || 1}</small></Link></td><td data-label="Play starts">{formatCount(game.analytics.recordedStarts)}</td><td data-label="Players">{formatCount(game.analytics.registeredPlayers)}</td><td data-label="Active · 30 days">{formatCount(game.analytics.activePlayers30d)}</td><td data-label="Promos shown">{formatCount(game.analytics.housePromotionImpressions)}</td><td data-label="Promo clicks">{formatCount(game.analytics.housePromotionClicks)}</td><td data-label="Promo CTR">{ctr === null ? "—" : `${ctr.toFixed(1)}%`}</td></tr>;
                    })}
                  </tbody></table></div>
                </>
              )}
              <div className="developer-analytics-disclosure"><ShieldCheck size={16} aria-hidden="true" /><p>Signed-in play starts and first-party promotion events are best-effort aggregates. They do not identify individual players. Promotion clicks and views are not paid revenue, developer earnings, or payout status.</p></div>
            </section>
          )}

          {section === "submissions" && (
            <>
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


            </>
          )}

          {section === "profile" && <section className="developer-profile-workspace"><DeveloperAccountPage /></section>}
        </section>

        <div className="developer-dashboard-footnote"><ShieldCheck size={15} aria-hidden="true" /><p>PlayThox never sends your account email, password, user ID, or Supabase token to a game frame. Paid third-party ads remain off until a compatible provider, consent setup, and signed terms are approved.</p></div>
        <footer className="developer-control-footer"><span>PlayThox creator workspace</span><span>Private review · rights, publishing, and monetization remain separate safeguards</span></footer>
      </div>
    </div>
  );
}
