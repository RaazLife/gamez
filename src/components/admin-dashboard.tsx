"use client";

import { Check, Clock3, Download, LoaderCircle, LogIn, LogOut, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type SubmissionStatus = "pending" | "reviewing" | "approved" | "rejected" | "takedown";
type ReviewableStatus = "reviewing" | "approved" | "rejected";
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
  source_url: string | null;
  build_object_path: string | null;
  uploaded_file_name: string | null;
  status: SubmissionStatus;
  reviewer_notes: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type PortalView = "checking" | "signed-out" | "forbidden" | "unconfigured" | "error" | "ready";
type ApiBody = { error?: string; submissions?: Submission[]; submission?: Pick<Submission, "id" | "title" | "status" | "reviewer_notes" | "reviewed_at"> };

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

export function AdminDashboard() {
  const [view, setView] = useState<PortalView>("checking");
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [filter, setFilter] = useState("pending");
  const [refreshing, setRefreshing] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [busySubmissionId, setBusySubmissionId] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [loginError, setLoginError] = useState("");
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const loadSubmissions = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/submissions?status=${encodeURIComponent(filter)}`, { cache: "no-store" });
      const body = await readBody(response);
      if (response.status === 401) {
        setSubmissions([]);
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
      setReviewNotes((current) => Object.fromEntries(
        loaded.map((submission) => [submission.id, current[submission.id] ?? submission.reviewer_notes ?? ""]),
      ));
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
      setSubmissions([]);
      setReviewNotes({});
      setSuccessMessage("");
      setView("signed-out");
    } catch {
      setActionError("Could not reach the sign-out service. Please retry.");
    }
  }

  async function updateSubmission(submission: Submission, status: ReviewableStatus) {
    if (busySubmissionId) return;
    if (status === "approved" && !window.confirm(`Mark “${submission.title}” approved for review? This does not publish it.`)) return;
    if (status === "rejected" && !window.confirm(`Reject “${submission.title}”?`)) return;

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
          <p>Use an existing Supabase Auth account whose email is on the Gamez reviewer allowlist.</p>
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
        <p className="admin-auth-footnote">No public sign-up is provided here. Ask the project owner to create and allowlist a reviewer account.</p>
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
    <section className="admin-queue" aria-label="Partner game review queue">
      <div className="admin-queue-header">
        <div>
          <span className="article-index">PRIVATE QUEUE</span>
          <h2>Review submissions</h2>
          <p>Only the latest 100 matching submissions are shown.</p>
        </div>
        <div className="admin-queue-actions">
          <button className="button button-quiet" type="button" onClick={() => { setRefreshing(true); setActionError(""); void loadSubmissions(); }} disabled={refreshing}>
            {refreshing ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
            Refresh
          </button>
          <button className="button button-quiet" type="button" onClick={handleLogout}><LogOut size={15} aria-hidden="true" /> Sign out</button>
        </div>
      </div>

      <div className="admin-review-notice">
        <ShieldCheck size={17} aria-hidden="true" />
        <p>Approval records a review decision only. Keep ZIPs private; public listing requires a separate signed publishing agreement and a safely hosted build.</p>
      </div>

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
            const canReview = submission.status === "pending" || submission.status === "reviewing";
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
                  <span className="admin-submission-type">{submission.source_type === "uploaded" ? "HTML5 ZIP" : "Hosted URL"}</span>
                </div>

                <p className="admin-submission-kicker">{submission.kicker}</p>
                <p className="admin-submission-description">{submission.description}</p>

                <dl className="admin-submission-details">
                  <div><dt>Contact</dt><dd><a href={`mailto:${submission.developer_email}`}>{submission.developer_email}</a></dd></div>
                  {submission.developer_url && <div><dt>Website</dt><dd><a href={submission.developer_url} target="_blank" rel="noopener noreferrer">{submission.developer_url}</a></dd></div>}
                  {submission.controls && <div><dt>Controls</dt><dd>{submission.controls}</dd></div>}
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

                <label className="admin-review-notes">
                  <span>Internal reviewer notes <small>Optional · max 2,000 characters</small></span>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={reviewNotes[submission.id] ?? ""}
                    onChange={(event) => setReviewNotes((current) => ({ ...current, [submission.id]: event.currentTarget.value }))}
                    disabled={!canReview || isBusy}
                    placeholder="Record checks, rights questions, or feedback for the developer…"
                  />
                </label>

                {canReview ? (
                  <div className="admin-review-actions">
                    <button className="button button-quiet" type="button" onClick={() => void updateSubmission(submission, "reviewing")} disabled={Boolean(busySubmissionId)}>
                      {isBusy ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />} Mark reviewing
                    </button>
                    <div>
                      <button className="button button-quiet admin-reject-button" type="button" onClick={() => void updateSubmission(submission, "rejected")} disabled={Boolean(busySubmissionId)}>
                        <X size={15} aria-hidden="true" /> Reject
                      </button>
                      <button className="button button-primary" type="button" onClick={() => void updateSubmission(submission, "approved")} disabled={Boolean(busySubmissionId)}>
                        <Check size={15} aria-hidden="true" /> Approve
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="admin-final-status">This submission has a final review status. Status and notes are read-only here.</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
