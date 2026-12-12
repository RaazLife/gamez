"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Clock3, LoaderCircle, RefreshCw, RotateCcw, ShieldCheck, UserRoundCheck, X } from "lucide-react";
import { AccountAuthActivity } from "@/components/account-auth-activity";
import type { AccountAuthActivitySummary } from "@/lib/account-profile-types";
import { safeHttpsUrl } from "@/lib/game-source";

type AffiliateStatus = "pending" | "reviewing" | "active" | "rejected" | "suspended";
type AffiliateApplication = {
  id: string;
  userId: string;
  email: string | null;
  emailConfirmed: boolean;
  organizationName: string | null;
  websiteUrl: string | null;
  intendedUse: string | null;
  status: AffiliateStatus;
  reviewerNotes: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  joinedAt: string | null;
  lastSignInAt: string | null;
  authActivity: AccountAuthActivitySummary;
};
type ApiBody = {
  error?: string;
  applications?: AffiliateApplication[];
  application?: AffiliateApplication;
};
type Props = { onSessionExpired: () => void };

const filters: Array<{ label: string; value: AffiliateStatus | "all" }> = [
  { label: "Pending", value: "pending" },
  { label: "Reviewing", value: "reviewing" },
  { label: "Approved", value: "active" },
  { label: "Rejected", value: "rejected" },
  { label: "Suspended", value: "suspended" },
  { label: "All", value: "all" },
];
const decisionOptions: AffiliateStatus[] = ["active", "reviewing", "pending", "rejected", "suspended"];

async function readBody(response: Response): Promise<ApiBody> {
  return await response.json().catch(() => ({})) as ApiBody;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function statusLabel(status: AffiliateStatus) {
  if (status === "active") return "Approved";
  if (status === "reviewing") return "Reviewing";
  if (status === "rejected") return "Rejected";
  if (status === "suspended") return "Suspended";
  return "Pending";
}

function safeWebsite(value: string | null) {
  return value ? safeHttpsUrl(value) : null;
}

export function AdminAffiliateApplications({ onSessionExpired }: Props) {
  const [filter, setFilter] = useState<AffiliateStatus | "all">("pending");
  const [applications, setApplications] = useState<AffiliateApplication[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadApplications = useCallback(async (status = filter) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/affiliates?status=${encodeURIComponent(status)}`, { cache: "no-store" });
      const body = await readBody(response);
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not load affiliate applications.");
      const loaded = Array.isArray(body.applications) ? body.applications : [];
      setApplications(loaded);
      setNotes((current) => Object.fromEntries(loaded.map((item) => [item.id, current[item.id] ?? item.reviewerNotes ?? ""])));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load affiliate applications.");
    } finally {
      setLoading(false);
    }
  }, [filter, onSessionExpired]);

  useEffect(() => {
    void Promise.resolve().then(() => loadApplications(filter));
  }, [filter, loadApplications]);

  async function decide(application: AffiliateApplication, status: AffiliateStatus) {
    if (busyId) return;
    const reviewerNotes = notes[application.id] ?? "";
    if ((status === "rejected" || status === "suspended") && reviewerNotes.trim().length < 10) {
      setError("Add at least 10 characters of helpful feedback before rejecting or suspending an account.");
      return;
    }
    const prompt = status === "active"
      ? `Approve affiliate access for “${application.organizationName || application.email}”? The dashboard and API will unlock.`
      : status === "reviewing"
        ? `Mark “${application.organizationName || application.email}” as under review? Dashboard and API access will stay locked.`
        : status === "pending"
          ? `Return “${application.organizationName || application.email}” to the pending review queue? Access will stay locked.`
          : status === "suspended"
            ? `Suspend “${application.organizationName || application.email}”? Their dashboard and API access will be disabled.`
            : `Reject “${application.organizationName || application.email}”? Their dashboard and API access will remain locked.`;
    if (!window.confirm(prompt)) return;

    setBusyId(application.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/affiliates", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: application.id, status, reviewerNotes }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not save the affiliate decision.");
      setMessage(status === "active"
        ? `Affiliate access approved for ${application.organizationName || application.email}.`
        : status === "reviewing"
          ? `${application.organizationName || application.email} is marked as reviewing; access remains locked.`
          : status === "pending"
            ? `${application.organizationName || application.email} was returned to pending review.`
            : status === "suspended"
              ? `Affiliate access suspended for ${application.organizationName || application.email}.`
              : `Affiliate access rejected for ${application.organizationName || application.email}.`);
      await loadApplications(filter);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the affiliate decision.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="admin-directory" aria-labelledby="admin-affiliate-applications-title">
      <div className="admin-directory-heading">
        <div><span className="article-index">AFFILIATE ACCOUNT APPROVAL</span><h3 id="admin-affiliate-applications-title">Affiliate applications</h3><p>New accounts stay locked until an allowlisted admin approves them. Review their verified email, public platform, stated use, and private sign-in activity before granting dashboard and API access.</p></div>
        <button className="button button-quiet" type="button" onClick={() => void loadApplications(filter)} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
      </div>
      <div className="admin-directory-filters" role="group" aria-label="Filter affiliate applications">
        {filters.map((item) => <button key={item.value} className={filter === item.value ? "admin-filter admin-filter-active" : "admin-filter"} type="button" aria-pressed={filter === item.value} onClick={() => { setMessage(""); setFilter(item.value); }}>{item.label}</button>)}
      </div>
      {error && <p className="admin-error admin-action-message" role="alert">{error}</p>}
      {message && <p className="admin-success-message" role="status">{message}</p>}
      {loading && applications.length === 0 ? (
        <div className="admin-state-card" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Loading affiliate applications…</div>
      ) : applications.length === 0 ? (
        <div className="admin-empty-state"><strong>No {filter === "all" ? "" : `${statusLabel(filter)} `}affiliate applications.</strong><span>New affiliate sign-ups will appear here after the applicant confirms their email and submits the platform details.</span></div>
      ) : (
        <div className="admin-applicant-list">
          {applications.map((application) => {
            const busy = busyId === application.id;
            const websiteUrl = safeWebsite(application.websiteUrl);
            return (
              <article className="admin-applicant-card" key={application.id}>
                <div className="admin-applicant-topline"><span className={`admin-status admin-status-${application.status === "active" ? "approved" : application.status}`}>{statusLabel(application.status)}</span><span>Submitted {formatDate(application.submittedAt)} · joined {formatDate(application.joinedAt)}</span></div>
                <div className="admin-applicant-heading"><div><h4>{application.organizationName || "Affiliate applicant"}</h4>{application.email ? <a href={`mailto:${application.email}`}>{application.email}</a> : <span>Email unavailable</span>}</div><span className="admin-applicant-verified">{application.emailConfirmed ? <><BadgeCheck size={13} aria-hidden="true" /> Verified email</> : "Email not confirmed"}</span></div>
                {websiteUrl && <div className="admin-applicant-links"><a href={websiteUrl} target="_blank" rel="noopener noreferrer">Open public platform <span aria-hidden="true">↗</span></a></div>}
                <div className="admin-applicant-bio"><strong>Intended use</strong><br />{application.intendedUse || "No application details were recorded for this legacy account."}</div>
                <div className="admin-affiliate-activity-grid"><span><strong>Last sign-in</strong>{formatDate(application.lastSignInAt)}</span><span><strong>Account status</strong>{statusLabel(application.status)}</span></div>
                <details className="admin-account-activity-details admin-affiliate-activity-details"><summary>Review private sign-up / sign-in activity</summary><AccountAuthActivity activity={application.authActivity} /></details>
                <label className="admin-review-notes admin-applicant-notes"><span>Decision note <small>Visible to the applicant · required for rejection or suspension</small></span><textarea rows={3} maxLength={2_000} value={notes[application.id] ?? ""} onChange={(event) => { const note = event.currentTarget.value; setNotes((current) => ({ ...current, [application.id]: note })); }} disabled={Boolean(busyId)} placeholder="Share a concise status update or next steps for the applicant…" /></label>
                <div className="admin-applicant-actions admin-affiliate-actions" aria-label="Affiliate account status controls">
                  {decisionOptions.map((status) => {
                    const active = application.status === status;
                    const Icon = status === "active" ? UserRoundCheck : status === "reviewing" ? Clock3 : status === "pending" ? RotateCcw : status === "rejected" ? X : ShieldCheck;
                    return <button key={status} className={`button ${status === "active" ? "button-primary" : "button-quiet"}${status === "rejected" || status === "suspended" ? " admin-reject-button" : ""}`} type="button" aria-pressed={active} onClick={() => void decide(application, status)} disabled={Boolean(busyId) || active}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Icon size={14} aria-hidden="true" />}{active ? statusLabel(status) : status === "active" ? "Approve affiliate" : status === "reviewing" ? "Mark reviewing" : status === "pending" ? "Return to pending" : status === "rejected" ? "Reject account" : "Suspend access"}</button>;
                  })}
                </div>
                {application.reviewedAt && <div className="admin-applicant-decision"><span><Clock3 size={14} aria-hidden="true" /> Reviewed {formatDate(application.reviewedAt)}</span>{application.reviewerNotes && <p>{application.reviewerNotes}</p>}</div>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
