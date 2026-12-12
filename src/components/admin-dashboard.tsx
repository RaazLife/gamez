"use client";

import Image from "next/image";
import { Archive, ArrowUpRight, Check, Clock3, Download, Eye, Image as ImageIcon, LoaderCircle, LogIn, LogOut, Megaphone, RefreshCw, RotateCcw, ShieldCheck, Users, X } from "lucide-react";
import { AdminDeveloperApplications, AdminDeveloperList, AdminPlayerList } from "@/components/admin-directories";
import { GameBuildPreview } from "@/components/game-build-preview";
import { useCallback, useEffect, useState } from "react";

type SubmissionStatus = "pending" | "reviewing" | "approved" | "rejected" | "takedown";
type ReviewableStatus = "pending" | "reviewing" | "approved" | "rejected";
type Publication = { id: string; slug: string; title: string; is_published: boolean; license_status: string; current_version_number: number; house_promotion_eligible: boolean };
type AdminGame = {
  id: string;
  developer_user_id: string | null;
  slug: string;
  title: string;
  is_published: boolean;
  license_status: string;
  archived_at: string | null;
  current_version_number: number;
  house_promotion_eligible: boolean;
  current_release_ads_policy_confirmed: boolean;
};
type PublishDraft = {
  slug: string;
  launchUrl: string;
  agreementReference: string;
  agreementSignedAt: string;
  hostingNotes: string;
  agreementConfirmed: boolean;
  hostingConfirmed: boolean;
  housePromotionConfirmed: boolean;
};
type AdInterest = {
  id: string;
  slug: string;
  title: string;
  requestedAt: string | null;
  developerName: string | null;
  developerEmail: string | null;
};
type HousePromotionSummary = {
  impressions: number;
  clicks: number;
  impressions30d: number;
  clicks30d: number;
  promotedGames: number;
};
type ArtworkRequest = {
  id: string;
  slug: string;
  title: string;
  currentCoverUrl: string | null;
  previewUrl: string | null;
  canApprove: boolean;
  requestedAt: string | null;
  developerName: string | null;
  developerEmail: string | null;
};
type Submission = {
  id: string;
  title: string;
  developer_name: string;
  developer_email: string;
  developer_url: string | null;
  genre: string;
  kicker: string;
  description: string;
  controls: string;
  cover_url: string | null;
  source_type: "hosted" | "uploaded";
  build_method: "hosted_url" | "code_editor" | "zip_upload";
  source_url: string | null;
  build_object_path: string | null;
  uploaded_file_name: string | null;
  status: SubmissionStatus;
  reviewer_notes: string | null;
  reviewed_at: string | null;
  created_at: string;
  target_published_game_id: string | null;
  released_at: string | null;
  rollback_target_version_number: number | null;
  ads_policy_confirmed: boolean;
  published_game: Publication | null;
};

type PortalView = "checking" | "signed-out" | "forbidden" | "unconfigured" | "error" | "ready";
type AdminSection = "submissions" | "developers" | "developer-accounts" | "players";
type AdminAccount = {
  id: string;
  role: "admin";
  email: string | null;
  emailConfirmedAt: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
};
type ApiBody = {
  error?: string;
  submissions?: Submission[];
  games?: AdminGame[];
  artworkRequests?: ArtworkRequest[];
  adInterests?: AdInterest[];
  housePromotionSummary?: HousePromotionSummary;
  submission?: Pick<Submission, "id" | "title" | "status" | "reviewer_notes" | "reviewed_at">;
  publishedGame?: { versionNumber?: number };
  removedAdScripts?: number;
  result?: string;
  account?: AdminAccount;
};

const emptyHousePromotionSummary: HousePromotionSummary = {
  impressions: 0,
  clicks: 0,
  impressions30d: 0,
  clicks30d: 0,
  promotedGames: 0,
};

const filters: Array<{ label: string; value: string }> = [
  { label: "Pending", value: "pending" },
  { label: "Reviewing", value: "reviewing" },
  { label: "Approved", value: "approved" },
  { label: "Rejected", value: "rejected" },
  { label: "All", value: "all" },
];

const statusLabels: Record<SubmissionStatus, string> = {
  pending: "Pending",
  reviewing: "Reviewing",
  approved: "Approved",
  rejected: "Rejected",
  takedown: "Takedown",
};

async function readBody(response: Response): Promise<ApiBody> {
  return await response.json().catch(() => ({})) as ApiBody;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatCount(value: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
}

function slugFromTitle(title: string) {
  const slug = title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/g, "");
  return slug || "partner-game";
}

function createPublishDraft(submission: Submission): PublishDraft {
  return {
    slug: slugFromTitle(submission.title),
    launchUrl: submission.source_type === "hosted" ? submission.source_url ?? "" : "",
    agreementReference: "",
    agreementSignedAt: "",
    hostingNotes: "",
    agreementConfirmed: false,
    hostingConfirmed: false,
    housePromotionConfirmed: false,
  };
}

export function AdminDashboard() {
  const [view, setView] = useState<PortalView>("checking");
  const [adminAccount, setAdminAccount] = useState<AdminAccount | null>(null);
  const [accountError, setAccountError] = useState("");
  const [section, setSection] = useState<AdminSection>("submissions");
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [games, setGames] = useState<AdminGame[]>([]);
  const [previewSubmissionId, setPreviewSubmissionId] = useState("");
  const [versionPublishFormId, setVersionPublishFormId] = useState("");
  const [versionPublishDrafts, setVersionPublishDrafts] = useState<Record<string, PublishDraft>>({});
  const [artworkRequests, setArtworkRequests] = useState<ArtworkRequest[]>([]);
  const [adInterests, setAdInterests] = useState<AdInterest[]>([]);
  const [housePromotionSummary, setHousePromotionSummary] = useState<HousePromotionSummary>(emptyHousePromotionSummary);
  const [filter, setFilter] = useState("pending");
  const [refreshing, setRefreshing] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [busySubmissionId, setBusySubmissionId] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [publishFormSubmissionId, setPublishFormSubmissionId] = useState("");
  const [publishDrafts, setPublishDrafts] = useState<Record<string, PublishDraft>>({});
  const [loginError, setLoginError] = useState("");
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const handleDirectorySessionExpired = useCallback(() => {
    setAdminAccount(null);
    setView("signed-out");
  }, []);

  const loadSubmissions = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/submissions?status=${encodeURIComponent(filter)}`, { cache: "no-store" });
      const body = await readBody(response);
      if (response.status === 401) {
        setAdminAccount(null);
        setSubmissions([]);
        setGames([]);
        setArtworkRequests([]);
        setAdInterests([]);
        setHousePromotionSummary(emptyHousePromotionSummary);
        setView("signed-out");
        return;
      }
      if (response.status === 403) {
        setView("forbidden");
        setLoginError(body.error || "This account is not authorized to review submissions.");
        return;
      }
      if (response.status === 503) {
        setView("unconfigured");
        setLoginError(body.error || "Admin access is not configured yet.");
        return;
      }
      if (!response.ok) {
        setView("error");
        setLoginError(body.error || "The review queue could not be loaded.");
        return;
      }

      const loaded = Array.isArray(body.submissions) ? body.submissions : [];
      setSubmissions(loaded);
      setGames(Array.isArray(body.games) ? body.games : []);
      setArtworkRequests(Array.isArray(body.artworkRequests) ? body.artworkRequests : []);
      setAdInterests(Array.isArray(body.adInterests) ? body.adInterests : []);
      setHousePromotionSummary(body.housePromotionSummary ?? emptyHousePromotionSummary);
      setReviewNotes((current) => Object.fromEntries(
        loaded.map((submission) => [submission.id, current[submission.id] ?? submission.reviewer_notes ?? ""]),
      ));
      try {
        const accountResponse = await fetch("/api/admin/account", { cache: "no-store" });
        const accountBody = await readBody(accountResponse);
        if (accountResponse.ok && accountBody.account?.role === "admin") {
          setAdminAccount(accountBody.account);
          setAccountError("");
        } else {
          setAdminAccount(null);
          setAccountError(accountBody.error || "Your admin account details could not be loaded.");
        }
      } catch {
        setAdminAccount(null);
        setAccountError("Your admin account details could not be loaded.");
      }
      setLoginError("");
      setView("ready");
    } catch {
      setView("error");
      setLoginError("Could not reach the private review service. Please retry.");
    } finally {
      setRefreshing(false);
    }
  }, [filter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadSubmissions();
    });
    return () => { active = false; };
  }, [loadSubmissions]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginBusy) return;
    setLoginBusy(true);
    setLoginError("");

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setLoginError(body.error || "Unable to sign in.");
        if (response.status === 403) setView("forbidden");
        if (response.status === 503) setView("unconfigured");
        return;
      }

      setLoginPassword("");
      setSuccessMessage("");
      await loadSubmissions();
    } catch {
      setLoginError("Could not reach the sign-in service. Please try again.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    setActionError("");
    try {
      const response = await fetch("/api/admin/logout", { method: "POST", cache: "no-store" });
      if (!response.ok) {
        const body = await readBody(response);
        setActionError(body.error || "Could not end the reviewer session.");
        return;
      }
      setAdminAccount(null);
      setAccountError("");
      setSubmissions([]);
      setGames([]);
      setPreviewSubmissionId("");
      setVersionPublishFormId("");
      setArtworkRequests([]);
      setAdInterests([]);
      setReviewNotes({});
      setSuccessMessage("");
      setSection("submissions");
      setView("signed-out");
    } catch {
      setActionError("Could not reach the sign-out service. Please retry.");
    }
  }

  async function updateSubmission(submission: Submission, status: ReviewableStatus) {
    if (busySubmissionId || submission.status === status) return;
    const publishedNote = submission.published_game?.is_published
      ? " The public listing will remain live; use the separate archive action if it should be taken out of the lobby."
      : status === "approved" ? " Approval does not publish the game; publishing remains a separate step." : "";
    if (!window.confirm(`Change “${submission.title}” to ${statusLabels[status].toLowerCase()}?${publishedNote}`)) return;

    setBusySubmissionId(submission.id);
    setActionError("");
    setSuccessMessage("");
    try {
      const response = await fetch("/api/admin/submissions", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: submission.id,
          status,
          reviewerNotes: reviewNotes[submission.id] ?? submission.reviewer_notes ?? "",
        }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setActionError(body.error || "Could not save this review decision.");
        if (response.status === 401) setView("signed-out");
        if (response.status === 403) setView("forbidden");
        return;
      }

      setSuccessMessage(`“${submission.title}” marked ${statusLabels[status].toLowerCase()}.`);
      if (body.submission) {
        setReviewNotes((current) => ({
          ...current,
          [submission.id]: body.submission?.reviewer_notes ?? "",
        }));
      }
      await loadSubmissions();
    } catch {
      setActionError("Could not reach the review service. Please retry.");
    } finally {
      setBusySubmissionId("");
    }
  }

  async function publishSubmission(submission: Submission, draft: PublishDraft) {
    if (busySubmissionId || submission.status !== "approved" || submission.published_game?.is_published) return;
    if (!window.confirm(`Publish “${submission.title}” publicly now? It will be listed on PlayThox immediately.${draft.housePromotionConfirmed ? " The ad-free review will also qualify it for labelled PlayThox house promotions (not paid advertising)." : " House-promotion eligibility will remain off."}`)) return;

    setBusySubmissionId(submission.id);
    setActionError("");
    setSuccessMessage("");
    try {
      const response = await fetch(`/api/admin/submissions/${encodeURIComponent(submission.id)}/publish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setActionError(body.error || "Could not publish this game.");
        if (response.status === 401) setView("signed-out");
        if (response.status === 403) setView("forbidden");
        return;
      }

      setPublishFormSubmissionId("");
      const removedAdScripts = Number.isSafeInteger(body.removedAdScripts) && (body.removedAdScripts ?? 0) > 0 ? body.removedAdScripts ?? 0 : 0;
      setSuccessMessage(`“${submission.title}” is now publicly listed at /games/${draft.slug}.${draft.housePromotionConfirmed ? " It is qualified for labelled PlayThox house promotions." : " House promotions are off for this title."}${removedAdScripts > 0 ? ` PlayThox automatically removed ${removedAdScripts} recognized ad script tag${removedAdScripts === 1 ? "" : "s"} before publishing.` : ""}`);
      await loadSubmissions();
    } catch {
      setActionError("Could not reach the publishing service. Please retry.");
    } finally {
      setBusySubmissionId("");
    }
  }

  async function archiveProject(game: AdminGame, restore = false) {
    if (busySubmissionId) return;
    const message = restore
      ? `Restore “${game.title}” at /games/${game.slug}? The latest signed version and retained player checkpoints will be available again.`
      : `Archive “${game.title}” and remove it from the public PlayThox lobby? PlayThox will stop launching it, but the published build, artwork, submission and review history, and all player checkpoints are retained. You can restore the listing and saves later.`;
    if (!window.confirm(message)) return;

    const busyId = `project:${game.id}`;
    setBusySubmissionId(busyId);
    setActionError("");
    setSuccessMessage("");
    try {
      const response = await fetch(`/api/admin/games/${encodeURIComponent(game.id)}`, {
        method: restore ? "POST" : "DELETE",
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setActionError(body.error || (restore ? "Could not restore this project." : "Could not archive this project."));
        if (response.status === 401) setView("signed-out");
        if (response.status === 403) setView("forbidden");
        return;
      }
      setSuccessMessage(restore
        ? `“${game.title}” restored at /games/${game.slug}. Its retained player checkpoints are available again.`
        : `“${game.title}” archived. The build, artwork, submission history, and player checkpoints are retained for restoration.`);
      await loadSubmissions();
    } catch {
      setActionError("Could not reach the project management service. Please retry.");
    } finally {
      setBusySubmissionId("");
    }
  }

  async function reviewHousePromotionEligibility(game: AdminGame, eligible: boolean) {
    if (busySubmissionId || !game.is_published || game.license_status !== "signed") return;
    if (eligible && !game.current_release_ads_policy_confirmed) {
      setActionError("The developer must confirm the ad-free policy for the current release before PlayThox house promotions can be enabled.");
      return;
    }
    const reviewNotes = window.prompt(
      eligible
        ? `Record the ad-free review for “${game.title}” (20–1,000 characters). Only enable PlayThox house promotions after checking the current release for third-party ads.`
        : `Record why PlayThox house promotions are being disabled for “${game.title}” (20–1,000 characters).`,
    );
    if (reviewNotes === null) return;
    if (eligible && !window.confirm(`I confirmed that the current release of “${game.title}” contains no third-party ad placements or SDKs. Enable labelled PlayThox house promotions?`)) return;

    const busyId = `house-promo:${game.id}`;
    setBusySubmissionId(busyId);
    setActionError("");
    setSuccessMessage("");
    try {
      const response = await fetch(`/api/admin/games/${encodeURIComponent(game.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ housePromotionEligible: eligible, confirmedNoThirdPartyAds: eligible, reviewNotes }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setActionError(body.error || "Could not update house-promotion eligibility.");
        if (response.status === 401) setView("signed-out");
        if (response.status === 403) setView("forbidden");
        return;
      }
      setSuccessMessage(eligible
        ? `“${game.title}” is qualified for labelled PlayThox house promotions after review.`
        : `PlayThox house promotions are disabled for “${game.title}”.`);
      await loadSubmissions();
    } catch {
      setActionError("Could not reach the house-promotion review service. Please retry.");
    } finally {
      setBusySubmissionId("");
    }
  }

  async function releaseVersion(submission: Submission, draft: PublishDraft) {
    if (busySubmissionId || !submission.target_published_game_id || submission.status !== "approved" || submission.released_at) return;
    const versionNumber = (submission.published_game?.current_version_number ?? 1) + 1;
    if (!window.confirm(`Release version ${versionNumber} of “${submission.title}” now? This replaces the live build only after approval, signed-agreement confirmation, and hosting verification.`)) return;

    setBusySubmissionId(submission.id);
    setActionError("");
    setSuccessMessage("");
    try {
      const response = await fetch(`/api/admin/submissions/${encodeURIComponent(submission.id)}/release-version`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agreementReference: draft.agreementReference,
          agreementSignedAt: draft.agreementSignedAt,
          hostingNotes: draft.hostingNotes,
          agreementConfirmed: draft.agreementConfirmed,
          hostingConfirmed: draft.hostingConfirmed,
        }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setActionError(body.error || "Could not release this game version.");
        if (response.status === 401) setView("signed-out");
        if (response.status === 403) setView("forbidden");
        return;
      }
      setVersionPublishFormId("");
      const releasedVersionNumber = body.publishedGame?.versionNumber ?? versionNumber;
      const removedAdScripts = Number.isSafeInteger(body.removedAdScripts) && (body.removedAdScripts ?? 0) > 0 ? body.removedAdScripts ?? 0 : 0;
      setSuccessMessage(`Version ${releasedVersionNumber} of “${submission.title}” is now live.${removedAdScripts > 0 ? ` PlayThox automatically removed ${removedAdScripts} recognized ad script tag${removedAdScripts === 1 ? "" : "s"} before release.` : ""}`);
      await loadSubmissions();
    } catch {
      setActionError("Could not reach the version release service. Please retry.");
    } finally {
      setBusySubmissionId("");
    }
  }

  async function reviewArtwork(request: ArtworkRequest, decision: "approve" | "reject") {
    if (busySubmissionId) return;
    const action = decision === "approve" ? "approve" : "reject";
    const prompt = decision === "approve"
      ? `Approve the new thumbnail for “${request.title}”? It will replace the live artwork.`
      : `Reject the proposed thumbnail for “${request.title}”?`;
    if (!window.confirm(prompt)) return;

    setBusySubmissionId(`artwork:${request.id}`);
    setActionError("");
    setSuccessMessage("");
    try {
      const response = await fetch("/api/admin/artwork", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: request.id, decision: action }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (!response.ok) {
        setActionError(body.error || "Could not save this artwork review.");
        if (response.status === 401) setView("signed-out");
        if (response.status === 403) setView("forbidden");
        return;
      }
      setSuccessMessage(decision === "approve"
        ? `The thumbnail for “${request.title}” is now approved and public.`
        : `The thumbnail request for “${request.title}” was rejected.`);
      await loadSubmissions();
    } catch {
      setActionError("Could not reach the artwork review service. Please retry.");
    } finally {
      setBusySubmissionId("");
    }
  }

  if (view === "checking") {
    return <div className="admin-state-card" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Checking reviewer access…</div>;
  }

  if (view === "signed-out") {
    return (
      <section className="admin-auth-card" aria-labelledby="admin-login-title">
        <div className="admin-auth-mark"><ShieldCheck size={19} aria-hidden="true" /></div>
        <div className="admin-auth-heading">
          <span className="article-index">AUTHORIZED REVIEWERS</span>
          <h2 id="admin-login-title">Sign in to review</h2>
          <p>Use an existing Supabase Auth account whose email is on the PlayThox reviewer allowlist.</p>
        </div>
        <form className="admin-login-form" onSubmit={handleLogin}>
          <label className="form-field">
            <span>Reviewer email</span>
            <input
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              value={loginEmail}
              onChange={(event) => setLoginEmail(event.currentTarget.value)}
              placeholder="reviewer@example.com"
            />
          </label>
          <label className="form-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              maxLength={256}
              value={loginPassword}
              onChange={(event) => setLoginPassword(event.currentTarget.value)}
            />
          </label>
          {loginError && <p className="admin-error" role="alert">{loginError}</p>}
          <button className="button button-primary admin-login-button" type="submit" disabled={loginBusy}>
            {loginBusy ? <><LoaderCircle className="admin-spinner" size={16} aria-hidden="true" /> Signing in…</> : <>Sign in <LogIn size={16} aria-hidden="true" /></>}
          </button>
        </form>
        <p className="admin-auth-footnote">No admin sign-up is provided here. Create and confirm an account through the standard PlayThox registration flow using an email already on the server-side reviewer allowlist.</p>
      </section>
    );
  }

  if (view === "forbidden") {
    return (
      <section className="admin-state-card admin-state-warning" role="alert">
        <ShieldCheck size={20} aria-hidden="true" />
        <div><strong>Reviewer access required</strong><p>{loginError || "This account is not on the reviewer allowlist."}</p></div>
        <button className="button button-quiet" type="button" onClick={handleLogout}><LogOut size={15} aria-hidden="true" /> Sign out</button>
      </section>
    );
  }

  if (view === "unconfigured") {
    return (
      <section className="admin-state-card admin-state-warning" role="status">
        <ShieldCheck size={20} aria-hidden="true" />
        <div>
          <strong>Admin access needs setup</strong>
          <p>{loginError || "Configure the server-side reviewer allowlist and Supabase service key before using this page."}</p>
          <small>Set <code>GAMEZ_ADMIN_EMAILS</code> to the allowed Supabase Auth email address(es), then redeploy.</small>
        </div>
      </section>
    );
  }

  if (view === "error") {
    return (
      <section className="admin-state-card admin-state-warning" role="alert">
        <div><strong>Review queue unavailable</strong><p>{loginError}</p></div>
        <button className="button button-quiet" type="button" onClick={() => void loadSubmissions()}><RefreshCw size={15} aria-hidden="true" /> Retry</button>
      </section>
    );
  }

  return (
    <section className="admin-queue" aria-label="PlayThox admin dashboard">
      <div className="admin-queue-header">
        <div>
          <span className="article-index">PRIVATE ADMIN CONSOLE</span>
          <h2>Review and manage PlayThox accounts</h2>
          <p>Use the sections below for game submissions, developer approvals, and private player and developer account directories.</p>
        </div>
        <div className="admin-queue-actions">
          <button className="button button-quiet" type="button" onClick={() => { setRefreshing(true); setActionError(""); void loadSubmissions(); }} disabled={refreshing}>
            {refreshing ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
            Refresh
          </button>
          <button className="button button-quiet" type="button" onClick={handleLogout}><LogOut size={15} aria-hidden="true" /> Sign out</button>
        </div>
      </div>

      <section className="admin-own-account" aria-label="Your admin account details">
        <span className="admin-own-account-mark"><ShieldCheck size={15} aria-hidden="true" /></span>
        <div className="admin-own-account-copy">
          <span className="article-index">YOUR ADMIN ACCOUNT</span>
          {adminAccount ? <><strong>{adminAccount.email ?? "Admin email unavailable"}</strong><span>Admin · {adminAccount.emailConfirmedAt ? "email confirmed" : "email not confirmed"} · joined {adminAccount.createdAt ? formatDate(adminAccount.createdAt) : "date unavailable"} · last sign-in {adminAccount.lastSignInAt ? formatDate(adminAccount.lastSignInAt) : "not available"}</span></> : <span>{accountError || "Loading your admin account details…"}</span>}
        </div>
      </section>

      <div className="admin-review-notice">
        <ShieldCheck size={17} aria-hidden="true" />
        <p>Approval records a review decision only. ZIPs remain private during review; public listing requires a separate signed publishing agreement and a safely hosted build.</p>
      </div>

      <div className="admin-console-tabs" role="group" aria-label="Admin dashboard sections">
        <button className={section === "submissions" ? "admin-console-tab admin-console-tab-active" : "admin-console-tab"} type="button" aria-pressed={section === "submissions"} onClick={() => setSection("submissions")}><ShieldCheck size={14} aria-hidden="true" /> Game submissions</button>
        <button className={section === "developers" ? "admin-console-tab admin-console-tab-active" : "admin-console-tab"} type="button" aria-pressed={section === "developers"} onClick={() => setSection("developers")}><ShieldCheck size={14} aria-hidden="true" /> Developer applicants</button>
        <button className={section === "developer-accounts" ? "admin-console-tab admin-console-tab-active" : "admin-console-tab"} type="button" aria-pressed={section === "developer-accounts"} onClick={() => setSection("developer-accounts")}><Users size={14} aria-hidden="true" /> Developer accounts</button>
        <button className={section === "players" ? "admin-console-tab admin-console-tab-active" : "admin-console-tab"} type="button" aria-pressed={section === "players"} onClick={() => setSection("players")}><Users size={14} aria-hidden="true" /> Player list</button>
      </div>

      {section === "developers" ? (
        <AdminDeveloperApplications onSessionExpired={handleDirectorySessionExpired} />
      ) : section === "developer-accounts" ? (
        <AdminDeveloperList onSessionExpired={handleDirectorySessionExpired} />
      ) : section === "players" ? (
        <AdminPlayerList onSessionExpired={handleDirectorySessionExpired} />
      ) : (
        <div className="admin-submissions-panel">
      {games.length > 0 && (
        <section className="admin-project-queue" aria-labelledby="admin-project-title">
          <div className="admin-project-heading"><div><span className="article-index">PUBLICATION CONTROL</span><h3 id="admin-project-title">Published and archived projects</h3><p>Archive removes the public page while retaining builds and checkpoints. Only titles manually qualified as ad-free show labelled PlayThox house promotions in the player.</p></div><span>{games.length} projects</span></div>
          <div className="admin-project-list">
            {games.map((game) => {
              const isBusy = busySubmissionId === `project:${game.id}`;
              const canRestore = !game.is_published && game.archived_at !== null && game.license_status === "signed";
              return (
                <article className="admin-project-row" key={game.id}>
                  <div className="admin-project-details">
                    <strong>{game.title}</strong>
                    <span>/{game.slug} · version {game.current_version_number || 1} · {game.license_status}</span>
                    <span>{game.is_published ? "Live listing" : game.archived_at ? `Archived ${formatDate(game.archived_at)}` : "Not publicly listed"}</span>
                    {game.is_published && <span>PlayThox house promotions: {game.house_promotion_eligible ? "qualified" : "off"}</span>}
                    {game.is_published && <span>Developer ad-free confirmation for current release: {game.current_release_ads_policy_confirmed ? "confirmed" : "required"}</span>}
                  </div>
                  {game.is_published ? (
                    <div className="admin-project-actions">
                      <a href={`/games/${game.slug}`} target="_blank" rel="noopener noreferrer">Open listing <ArrowUpRight size={12} aria-hidden="true" /></a>
                      <button className="button button-quiet" type="button" onClick={() => void reviewHousePromotionEligibility(game, !game.house_promotion_eligible)} disabled={Boolean(busySubmissionId) || (!game.house_promotion_eligible && !game.current_release_ads_policy_confirmed)} title={game.current_release_ads_policy_confirmed ? "Manual admin review controls whether labelled PlayThox house promotions appear in the game player" : "The developer must confirm the ad-free policy for the current release before admin qualification review"}>
                        {busySubmissionId === `house-promo:${game.id}` ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Megaphone size={14} aria-hidden="true" />}
                        {game.house_promotion_eligible ? "Disable house promotions" : game.current_release_ads_policy_confirmed ? "Review ad-free eligibility" : "Await developer confirmation"}
                      </button>
                      <button className="button button-quiet admin-archive-action" type="button" onClick={() => void archiveProject(game)} disabled={Boolean(busySubmissionId)}>
                        {isBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />} Archive project
                      </button>
                    </div>
                  ) : (
                    <button className="button button-quiet admin-restore-action" type="button" onClick={() => void archiveProject(game, true)} disabled={Boolean(busySubmissionId) || !canRestore} title={canRestore ? "Restore the last signed public version" : "This project is not eligible for restoration"}>
                      {isBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />} Restore listing
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {artworkRequests.length > 0 && (
        <section className="admin-artwork-queue" aria-labelledby="admin-artwork-title">
          <div className="admin-artwork-heading">
            <div><span className="article-index">PENDING ARTWORK</span><h3 id="admin-artwork-title">Thumbnail changes awaiting review</h3><p>Proposed images stay private. Live artwork changes only after approval while the listing remains published.</p></div>
            <span className="admin-artwork-count">{artworkRequests.length} pending</span>
          </div>
          <div className="admin-artwork-list">
            {artworkRequests.map((request) => {
              const busyId = `artwork:${request.id}`;
              const isBusy = busySubmissionId === busyId;
              return (
                <article className="admin-artwork-card" key={request.id}>
                  <div className="admin-artwork-title-row"><div><h4>{request.title}</h4><span>/{request.slug} · {request.developerName || "Developer account"}{request.requestedAt ? ` · requested ${formatDate(request.requestedAt)}` : ""}</span>{request.developerEmail && <a href={`mailto:${request.developerEmail}`}>{request.developerEmail}</a>}</div><ImageIcon size={17} aria-hidden="true" /></div>
                  <div className="admin-artwork-previews">
                    <div><span>Current</span><Image src={request.currentCoverUrl || "/games/partner-placeholder.svg"} alt={`${request.title} current artwork`} width={180} height={112} unoptimized /></div>
                    <div><span>Proposed</span>{request.previewUrl ? <Image src={request.previewUrl} alt={`${request.title} proposed artwork`} width={180} height={112} unoptimized /> : <div className="admin-artwork-missing">Private preview unavailable</div>}</div>
                  </div>
                  {!request.canApprove && <p className="admin-artwork-ineligible">Cannot approve until the listing is live under a signed license. Rejection remains available.</p>}
                  <div className="admin-artwork-actions">
                    <button className="button button-quiet admin-reject-button" type="button" disabled={Boolean(busySubmissionId)} onClick={() => void reviewArtwork(request, "reject")}>{isBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} Reject</button>
                    <button className="button button-primary" type="button" disabled={Boolean(busySubmissionId) || !request.previewUrl || !request.canApprove} onClick={() => void reviewArtwork(request, "approve")}>{isBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Approve thumbnail</button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {adInterests.length > 0 && (
        <section className="admin-ad-interest" aria-labelledby="admin-ad-interest-title">
          <div className="admin-ad-interest-heading"><Megaphone size={17} aria-hidden="true" /><div><span className="article-index">NOT AN AD ACTIVATION</span><h3 id="admin-ad-interest-title">Developer monetization interest</h3><p>These developers asked about future paid placements. PlayThox house-promotion slots are live, but no paid ad provider or revenue-share program is active.</p></div></div>
          <ul>
            {adInterests.map((interest) => (
              <li key={interest.id}>
                <div><strong>{interest.title}</strong><span>/{interest.slug} · {interest.developerName || "Developer"}</span>{interest.developerEmail && <a href={`mailto:${interest.developerEmail}`}>{interest.developerEmail}</a>}</div>
                <time>{interest.requestedAt ? formatDate(interest.requestedAt) : "Date unavailable"}</time>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="admin-house-promotion-report" aria-labelledby="admin-house-promotion-title">
        <div className="admin-house-promotion-heading"><Megaphone size={17} aria-hidden="true" /><div><span className="article-index">FIRST-PARTY TELEMETRY · NOT REVENUE</span><h3 id="admin-house-promotion-title">House-promotion reporting</h3><p>PlayThox cross-promotions are measured separately from paid-ad inventory, revenue, and developer payouts.</p></div></div>
        <div className="admin-house-promotion-metrics">
          <span><strong>{formatCount(housePromotionSummary.impressions)}</strong><small>shown, all-time</small></span>
          <span><strong>{formatCount(housePromotionSummary.clicks)}</strong><small>clicks, all-time</small></span>
          <span><strong>{formatCount(housePromotionSummary.impressions30d)}</strong><small>shown, last 30 days</small></span>
          <span><strong>{formatCount(housePromotionSummary.clicks30d)}</strong><small>clicks, last 30 days</small></span>
          <span><strong>{formatCount(housePromotionSummary.promotedGames)}</strong><small>games promoted</small></span>
        </div>
        <p className="admin-house-promotion-note">No paid web ad provider is connected. These first-party promotion counts do not produce revenue or earnings; paid reporting and payout processing stay unavailable until a compatible provider and signed per-game terms are approved.</p>
      </section>

      <div className="admin-filters" aria-label="Filter submissions by status">
        {filters.map((item) => (
          <button
            key={item.value}
            className={filter === item.value ? "admin-filter admin-filter-active" : "admin-filter"}
            type="button"
            aria-pressed={filter === item.value}
            onClick={() => { setActionError(""); setSuccessMessage(""); setRefreshing(true); setFilter(item.value); }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {actionError && <p className="admin-error admin-action-message" role="alert">{actionError}</p>}
      {successMessage && <p className="admin-success-message" role="status" aria-live="polite">{successMessage}</p>}

      {refreshing && submissions.length === 0 ? (
        <div className="admin-state-card" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Loading submissions…</div>
      ) : submissions.length === 0 ? (
        <div className="admin-empty-state"><strong>No {filter === "all" ? "" : `${filter} `}submissions.</strong><span>New entries will appear here after they are sent for review.</span></div>
      ) : (
        <div className="admin-submission-list">
          {submissions.map((submission) => {
            const isBusy = busySubmissionId === submission.id;
            const isPublic = Boolean(submission.published_game?.is_published);
            return (
              <article className="admin-submission-card" key={submission.id}>
                <div className="admin-submission-topline">
                  <span className={`admin-status admin-status-${submission.status}`}>{statusLabels[submission.status]}</span>
                  <span>Received {formatDate(submission.created_at)}</span>
                </div>
                <div className="admin-submission-title-row">
                  <div>
                    <h3>{submission.title}</h3>
                    <p className="admin-submission-byline">By {submission.developer_name} · {submission.genre}</p>
                  </div>
                  <span className="admin-submission-type">{submission.target_published_game_id ? submission.rollback_target_version_number ? `ROLLBACK REQUEST · V${submission.rollback_target_version_number} · ${submission.published_game ? `/${submission.published_game.slug}` : "existing listing"}` : `VERSION UPDATE · ${submission.published_game ? `/${submission.published_game.slug}` : "existing listing"}` : submission.build_method === "code_editor" ? "BROWSER CODE EDITOR" : submission.build_method === "zip_upload" ? "ZIP IMPORT" : "HOSTED URL"}</span>
                </div>

                <p className="admin-submission-kicker">{submission.kicker}</p>
                <p className="admin-submission-description">{submission.description}</p>

                <dl className="admin-submission-details">
                  <div><dt>Contact</dt><dd><a href={`mailto:${submission.developer_email}`}>{submission.developer_email}</a></dd></div>
                  {submission.developer_url && <div><dt>Website</dt><dd><a href={submission.developer_url} target="_blank" rel="noopener noreferrer">{submission.developer_url}</a></dd></div>}
                  {submission.controls && <div><dt>Controls</dt><dd>{submission.controls}</dd></div>}
                  <div><dt>Ad policy</dt><dd>{submission.ads_policy_confirmed ? "Developer confirmed no third-party ads" : "No developer ad-free confirmation"}</dd></div>
                  {submission.reviewed_at && <div><dt>Reviewed</dt><dd>{formatDate(submission.reviewed_at)}</dd></div>}
                </dl>

                <div className="admin-submission-source">
                  {submission.source_type === "uploaded" ? (
                    submission.build_object_path ? (
                      <a className="admin-download-link" href={`/api/admin/submissions/${submission.id}/download`} referrerPolicy="no-referrer">
                        <Download size={15} aria-hidden="true" /> {submission.uploaded_file_name || "Download private ZIP"}
                      </a>
                    ) : <span className="admin-muted">No ZIP is attached to this row.</span>
                  ) : submission.source_url ? (
                    <a className="admin-download-link" href={submission.source_url} target="_blank" rel="noopener noreferrer">
                      <LogIn size={15} aria-hidden="true" /> Open hosted game URL
                    </a>
                  ) : <span className="admin-muted">No hosted URL is attached to this row.</span>}
                  {submission.cover_url && <a href={submission.cover_url} target="_blank" rel="noopener noreferrer">View artwork URL</a>}
                </div>
                {submission.source_type === "uploaded" && submission.build_object_path && (
                  <button className="admin-preview-toggle" type="button" onClick={() => setPreviewSubmissionId((current) => current === submission.id ? "" : submission.id)} aria-expanded={previewSubmissionId === submission.id} disabled={Boolean(busySubmissionId)}>
                    <Eye size={14} aria-hidden="true" /> {previewSubmissionId === submission.id ? "Close sandbox preview" : "Preview uploaded build"}
                  </button>
                )}
                {previewSubmissionId === submission.id && submission.source_type === "uploaded" && (
                  <GameBuildPreview
                    title={submission.title}
                    archiveUrl={`/api/admin/submissions/${encodeURIComponent(submission.id)}/preview-archive`}
                    onClose={() => setPreviewSubmissionId("")}
                  />
                )}

                <label className="admin-review-notes">
                  <span>Review notes <small>Shared with the developer by email · optional · max 2,000 characters</small></span>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={reviewNotes[submission.id] ?? ""}
                    onChange={(event) => { const note = event.currentTarget.value; setReviewNotes((current) => ({ ...current, [submission.id]: note })); }}
                    disabled={isBusy}
                    placeholder="Record feedback or review context to share with the developer…"
                  />
                </label>

                <div className="admin-review-actions">
                  <div className="admin-review-state-actions">
                    {submission.status !== "pending" && (
                      <button className="button button-quiet" type="button" onClick={() => void updateSubmission(submission, "pending")} disabled={Boolean(busySubmissionId)}>
                        {isBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />} Return to pending
                      </button>
                    )}
                    {submission.status !== "reviewing" && (
                      <button className="button button-quiet" type="button" onClick={() => void updateSubmission(submission, "reviewing")} disabled={Boolean(busySubmissionId)}>
                        {isBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />} Mark reviewing
                      </button>
                    )}
                  </div>
                  <div>
                    {submission.status !== "rejected" && (
                      <button className="button button-quiet admin-reject-button" type="button" onClick={() => void updateSubmission(submission, "rejected")} disabled={Boolean(busySubmissionId)}>
                        <X size={15} aria-hidden="true" /> Reject
                      </button>
                    )}
                    {submission.status !== "approved" && (
                      <button className="button button-primary" type="button" onClick={() => void updateSubmission(submission, "approved")} disabled={Boolean(busySubmissionId)}>
                        <Check size={15} aria-hidden="true" /> Approve
                      </button>
                    )}
                  </div>
                </div>
                <p className="admin-final-status">{isPublic ? "Review status can be changed after publication. This updates the review record only; the public listing remains live until separately archived." : "Review status can be returned to pending or under review at any time."} Every status change schedules a developer email notification; delivery requires the Resend sender to be configured.</p>

                {submission.target_published_game_id && (
                  <section className="admin-publish-panel" aria-label={`Version release controls for ${submission.title}`}>
                    {submission.released_at ? (
                      <div className="admin-published-state"><span><Check size={15} aria-hidden="true" /> VERSION RELEASED</span><small>Released {formatDate(submission.released_at)} · current public version {submission.published_game?.current_version_number ?? "updated"}</small></div>
                    ) : submission.status !== "approved" ? (
                      <p className="admin-final-status">A version update cannot be released until its private submission is approved.</p>
                    ) : !submission.published_game?.is_published || submission.published_game.license_status !== "signed" ? (
                      <p className="admin-final-status">The existing listing must be live under a signed release before this version can replace it. Restore or resolve the project first.</p>
                    ) : (
                      <>
                        <div className="admin-publish-heading">
                          <div><span className="admin-publish-kicker">{submission.rollback_target_version_number ? `ROLLBACK FROM VERSION ${submission.rollback_target_version_number} · RELEASE AS VERSION ${((submission.published_game.current_version_number ?? 1) + 1)}` : `VERSION ${((submission.published_game.current_version_number ?? 1) + 1)} · SEPARATE RELEASE STEP`}</span><strong>{submission.rollback_target_version_number ? `Approval does not replace the live build; version ${submission.rollback_target_version_number} will be restored as a new release.` : "Approval does not replace the live build."}</strong></div>
                          <button className="button button-primary admin-publish-toggle" type="button" onClick={() => {
                            setActionError("");
                            setVersionPublishDrafts((current) => current[submission.id] ? current : { ...current, [submission.id]: createPublishDraft(submission) });
                            setVersionPublishFormId((current) => current === submission.id ? "" : submission.id);
                          }} disabled={Boolean(busySubmissionId)} aria-expanded={versionPublishFormId === submission.id}>
                            {versionPublishFormId === submission.id ? <X size={14} aria-hidden="true" /> : <ArrowUpRight size={14} aria-hidden="true" />}
                            {versionPublishFormId === submission.id ? "Close" : "Review release details"}
                          </button>
                        </div>
                        {versionPublishFormId === submission.id && (() => {
                          const draft = versionPublishDrafts[submission.id] ?? createPublishDraft(submission);
                          const updateDraft = (changes: Partial<PublishDraft>) => setVersionPublishDrafts((current) => ({
                            ...current,
                            [submission.id]: { ...(current[submission.id] ?? createPublishDraft(submission)), ...changes },
                          }));
                          const canSubmit = draft.agreementConfirmed && draft.hostingConfirmed && !busySubmissionId;
                          return (
                            <form className="admin-publish-form" onSubmit={(event) => { event.preventDefault(); void releaseVersion(submission, draft); }}>
                              <div className="admin-publish-warning"><ShieldCheck size={16} aria-hidden="true" /><span>The current version stays live until this update is separately released. The uploaded ZIP is validated and deployed to the isolated static host; prior released builds remain stored.</span></div>
                              <div className="admin-publish-generated">
                                <strong>Public page</strong><span>/games/{submission.published_game.slug} · current version {submission.published_game.current_version_number ?? 1}</span>
                                <strong>Proposed build</strong><span>{submission.rollback_target_version_number ? `Restored source from previously released version ${submission.rollback_target_version_number} · ${submission.source_type === "uploaded" ? "private ZIP; preview before release" : submission.source_url}` : submission.source_type === "uploaded" ? "Private ZIP · preview it above before release" : submission.source_url}</span>
                              </div>
                              <div className="admin-publish-two-column">
                                <label className="admin-publish-field">Internal signed-agreement record ID<input value={draft.agreementReference} onChange={(event) => updateDraft({ agreementReference: event.currentTarget.value })} required minLength={3} maxLength={120} placeholder="e.g. contract record number" /><small>Use a private record ID or filename, not a public document link.</small></label>
                                <label className="admin-publish-field">Agreement signed on<input type="date" value={draft.agreementSignedAt} onChange={(event) => updateDraft({ agreementSignedAt: event.currentTarget.value })} required max={new Date().toISOString().slice(0, 10)} /></label>
                              </div>
                              <label className="admin-publish-field">Hosting and safety review notes <small>Required · max 1,000 characters</small><textarea value={draft.hostingNotes} onChange={(event) => updateDraft({ hostingNotes: event.currentTarget.value })} required minLength={20} maxLength={1000} rows={3} placeholder="Record the preview and build checks completed for this release…" /></label>
                              <label className="admin-publish-confirmation"><input type="checkbox" checked={draft.agreementConfirmed} onChange={(event) => updateDraft({ agreementConfirmed: event.currentTarget.checked })} required /><span>I verified the signed written agreement still covers this game version, its assets, hosting, and PlayThox&apos;s public listing.</span></label>
                              <label className="admin-publish-confirmation"><input type="checkbox" checked={draft.hostingConfirmed} onChange={(event) => updateDraft({ hostingConfirmed: event.currentTarget.checked })} required /><span>I reviewed the proposed build, verified its HTTPS host and sandbox safety, and confirmed that no third-party ad code remains.</span></label>
                              <div className="admin-publish-actions"><span>The current listing changes only after all release checks pass.</span><button className="button button-primary" type="submit" disabled={!canSubmit}>{busySubmissionId === submission.id ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />} Release version update</button></div>
                            </form>
                          );
                        })()}
                      </>
                    )}
                  </section>
                )}

                {submission.status === "approved" && !submission.target_published_game_id && (
                  <section className="admin-publish-panel" aria-label={`Publishing controls for ${submission.title}`}>
                    {submission.published_game?.is_published && submission.published_game.license_status === "signed" ? (
                      <div className="admin-published-state">
                        <span><Check size={15} aria-hidden="true" /> PUBLICLY PUBLISHED · SIGNED</span>
                        <a href={`/games/${submission.published_game.slug}`} target="_blank" rel="noopener noreferrer">
                          Open /games/{submission.published_game.slug} <ArrowUpRight size={13} aria-hidden="true" />
                        </a>
                      </div>
                    ) : (
                      <>
                        <div className="admin-publish-heading">
                          <div><span className="admin-publish-kicker">SEPARATE RELEASE STEP</span><strong>Approval does not publish this game.</strong></div>
                          <button
                            className="button button-primary admin-publish-toggle"
                            type="button"
                            onClick={() => {
                              setActionError("");
                              setPublishDrafts((current) => current[submission.id] ? current : { ...current, [submission.id]: createPublishDraft(submission) });
                              setPublishFormSubmissionId((current) => current === submission.id ? "" : submission.id);
                            }}
                            disabled={Boolean(busySubmissionId)}
                            aria-expanded={publishFormSubmissionId === submission.id}
                          >
                            {publishFormSubmissionId === submission.id ? <X size={14} aria-hidden="true" /> : <ArrowUpRight size={14} aria-hidden="true" />}
                            {publishFormSubmissionId === submission.id ? "Close" : "Set up publishing"}
                          </button>
                        </div>
                        {publishFormSubmissionId === submission.id && (() => {
                          const draft = publishDrafts[submission.id] ?? createPublishDraft(submission);
                          const updateDraft = (changes: Partial<PublishDraft>) => setPublishDrafts((current) => ({
                            ...current,
                            [submission.id]: { ...(current[submission.id] ?? createPublishDraft(submission)), ...changes },
                          }));
                          const canSubmit = draft.agreementConfirmed && draft.hostingConfirmed && !busySubmissionId;
                          return (
                            <form className="admin-publish-form" onSubmit={(event) => { event.preventDefault(); void publishSubmission(submission, draft); }}>
                              <div className="admin-publish-warning">
                                <ShieldCheck size={16} aria-hidden="true" />
                                <span>{submission.source_type === "uploaded"
                                  ? "The uploaded ZIP stays private. On publish, PlayThox validates it and deploys its static files to the separate HTTPS game host; no external launch URL is needed."
                                  : "Publishing is immediate. The hosted game will load from its independently hosted HTTPS URL in a sandboxed player."}</span>
                              </div>
                              <label className="admin-publish-field">
                                Public game URL slug
                                <div className="admin-slug-input"><span>/games/</span><input value={draft.slug} onChange={(event) => updateDraft({ slug: event.currentTarget.value.toLowerCase() })} required minLength={1} maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" autoComplete="off" /></div>
                                <small>Lowercase letters, numbers, and single hyphens. This creates the public listing URL.</small>
                              </label>
                              {submission.source_type === "uploaded" ? (
                                <div className="admin-publish-field admin-generated-host">
                                  Uploaded game hosting
                                  <div><ShieldCheck size={14} aria-hidden="true" /> Static ZIP deployment · separate HTTPS origin</div>
                                  <small>PlayThox will use the uploaded archive&apos;s root <code>index.html</code> and safely serve the extracted build. The public player remains sandboxed; the original ZIP stays private.</small>
                                </div>
                              ) : (
                                <label className="admin-publish-field">
                                  Independently hosted game URL
                                  <input type="url" value={draft.launchUrl} onChange={(event) => updateDraft({ launchUrl: event.currentTarget.value })} required maxLength={2048} placeholder="https://your-approved-host.example/game/" />
                                  <small>Must use HTTPS and a separate host; PlayThox rejects its own origin and unsafe URLs.</small>
                                </label>
                              )}
                              <div className="admin-publish-two-column">
                                <label className="admin-publish-field">
                                  Internal signed-agreement record ID
                                  <input value={draft.agreementReference} onChange={(event) => updateDraft({ agreementReference: event.currentTarget.value })} required minLength={3} maxLength={120} placeholder="e.g. contract record number" />
                                  <small>Use a private record ID or filename, not a public document link.</small>
                                </label>
                                <label className="admin-publish-field">
                                  Agreement signed on
                                  <input type="date" value={draft.agreementSignedAt} onChange={(event) => updateDraft({ agreementSignedAt: event.currentTarget.value })} required max={new Date().toISOString().slice(0, 10)} />
                                </label>
                              </div>
                              <label className="admin-publish-field">
                                Hosting and safety review notes <small>Required · max 1,000 characters</small>
                                <textarea value={draft.hostingNotes} onChange={(event) => updateDraft({ hostingNotes: event.currentTarget.value })} required minLength={20} maxLength={1000} rows={3} placeholder="Record the host, how the build was reviewed, and the checks completed before release…" />
                              </label>
                              <label className="admin-publish-confirmation">
                                <input type="checkbox" checked={draft.agreementConfirmed} onChange={(event) => updateDraft({ agreementConfirmed: event.currentTarget.checked })} required />
                                <span>I verified a separate written agreement is signed by the rights holder and covers this game, its assets, hosting, and PlayThox&apos;s public listing.</span>
                              </label>
                              <label className="admin-publish-confirmation">
                                <input type="checkbox" checked={draft.hostingConfirmed} onChange={(event) => updateDraft({ hostingConfirmed: event.currentTarget.checked })} required />
                                <span>{submission.source_type === "uploaded"
                                  ? "I inspected the uploaded ZIP, verified this release will use the separate HTTPS static game host, confirmed the sandboxed player restrictions, and checked that no third-party ad code remains."
                                  : "I verified the game is safely hosted over HTTPS on an approved origin separate from PlayThox, reviewed its final sandboxed player build, and confirmed that no third-party ad code or placements remain."}</span>
                              </label>
                              {submission.ads_policy_confirmed ? (
                                <label className="admin-publish-confirmation">
                                  <input type="checkbox" checked={draft.housePromotionConfirmed} onChange={(event) => updateDraft({ housePromotionConfirmed: event.currentTarget.checked })} />
                                  <span>Optional: qualify this verified ad-free game for labelled PlayThox house promotions inside or around its player. These first-party recommendations are not paid ads or developer revenue.</span>
                                </label>
                              ) : (
                                <p className="admin-final-status">House-promotion eligibility will remain off because the developer has not confirmed the ad-free policy.</p>
                              )}
                              <div className="admin-publish-actions">
                                <span>Review, agreement, and hosting checks are recorded with this release.</span>
                                <button className="button button-primary" type="submit" disabled={!canSubmit}>
                                  {isBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />}
                                  {isBusy ? "Publishing…" : "Publish game"}
                                </button>
                              </div>
                            </form>
                          );
                        })()}
                      </>
                    )}
                  </section>
                )}
              </article>
            );
          })}
        </div>
      )}
        </div>
      )}
    </section>
  );
}
