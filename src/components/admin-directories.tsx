"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Check, Clock3, LoaderCircle, RefreshCw, RotateCcw, Search, ShieldCheck, UserRoundCheck, Users, X } from "lucide-react";
import { AccountAuthActivity } from "@/components/account-auth-activity";
import type { AccountAuthActivitySummary } from "@/lib/account-profile-types";

type DeveloperApplication = {
  id: string;
  kind: "application" | "profile_change";
  userId: string;
  email: string;
  emailConfirmedAt: string;
  displayName: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
  status: "pending" | "reviewing" | "approved" | "rejected";
  reviewerNotes: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  currentProfile: { displayName: string; socialUrl: string; websiteUrl: string | null; bio: string } | null;
};

type PlayerAccount = {
  id: string;
  email: string | null;
  fullName: string | null;
  username: string | null;
  avatarId: string | null;
  country: string | null;
  phone: string | null;
  emailVerified: boolean;
  joinedAt: string;
  lastSignInAt: string | null;
  developerStatus: "pending" | "reviewing" | "approved" | "rejected" | null;
  authActivity: AccountAuthActivitySummary;
};

type DeveloperAccount = {
  id: string;
  email: string | null;
  fullName: string | null;
  country: string | null;
  phone: string | null;
  developerName: string | null;
  developerStatus: "not_applied" | "pending" | "reviewing" | "approved" | "rejected";
  emailVerified: boolean;
  joinedAt: string;
  lastSignInAt: string | null;
  authActivity: AccountAuthActivitySummary;
};

type ApiBody = {
  error?: string;
  applications?: DeveloperApplication[];
  application?: DeveloperApplication;
  players?: PlayerAccount[];
  developers?: DeveloperAccount[];
  nextPage?: number | null;
};

type DirectoryProps = { onSessionExpired: () => void };

const applicationFilters = [
  { label: "Pending", value: "pending" },
  { label: "Reviewing", value: "reviewing" },
  { label: "Approved", value: "approved" },
  { label: "Rejected", value: "rejected" },
  { label: "All", value: "all" },
] as const;

async function readBody(response: Response): Promise<ApiBody> {
  return await response.json().catch(() => ({})) as ApiBody;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function statusLabel(status: PlayerAccount["developerStatus"]) {
  if (status === "approved") return "Developer approved";
  if (status === "reviewing") return "Developer under review";
  if (status === "pending") return "Developer pending";
  if (status === "rejected") return "Developer declined";
  return "Player account";
}

function developerAccountStatusLabel(status: DeveloperAccount["developerStatus"]) {
  if (status === "approved") return "Approved";
  if (status === "reviewing") return "Under review";
  if (status === "pending") return "Pending";
  if (status === "rejected") return "Declined";
  return "Not applied";
}

export function AdminDeveloperApplications({ onSessionExpired }: DirectoryProps) {
  const [filter, setFilter] = useState<(typeof applicationFilters)[number]["value"]>("pending");
  const [applications, setApplications] = useState<DeveloperApplication[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadApplications = useCallback(async (status = filter) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/developers?status=${encodeURIComponent(status)}`, { cache: "no-store" });
      const body = await readBody(response);
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not load developer applications.");
      const loaded = Array.isArray(body.applications) ? body.applications : [];
      setApplications(loaded);
      setNotes((current) => Object.fromEntries(loaded.map((item) => [item.id, current[item.id] ?? item.reviewerNotes ?? ""])));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load developer applications.");
    } finally {
      setLoading(false);
    }
  }, [filter, onSessionExpired]);

  useEffect(() => {
    void Promise.resolve().then(() => loadApplications(filter));
  }, [filter, loadApplications]);

  async function decide(application: DeveloperApplication, status: DeveloperApplication["status"]) {
    if (busyId) return;
    const isProfileChange = application.kind === "profile_change";
    if (isProfileChange && status !== "approved" && status !== "rejected") return;
    const reviewerNotes = notes[application.id] ?? "";
    if (status === "rejected" && reviewerNotes.trim().length < 10) {
      setError("Add at least 10 characters of helpful feedback before rejecting an application.");
      return;
    }
    const confirmation = isProfileChange
      ? status === "approved"
        ? `Approve the proposed profile changes for “${application.displayName}”? The current approved details will be replaced.`
        : `Reject the proposed profile changes for “${application.displayName}”? Their current approved details will stay active.`
      : status === "approved"
        ? `Approve developer access for “${application.displayName}”? This allows their account to use developer tools; each game still goes through review.`
        : status === "pending"
          ? `Return “${application.displayName}” to pending review? Developer tools will be paused until the account is approved again.`
          : status === "reviewing"
            ? `Mark “${application.displayName}” as reviewing? Developer tools will be paused while the team reviews the account.`
            : `Reject developer access for “${application.displayName}”? Developer tools will be paused.`;
    if (!window.confirm(confirmation)) return;

    setBusyId(application.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/developers", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: application.id, kind: application.kind, status, reviewerNotes }),
        cache: "no-store",
      });
      const body = await readBody(response);
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not save the developer decision.");
      setNotes((current) => ({ ...current, [application.id]: body.application?.reviewerNotes ?? reviewerNotes }));
      setMessage(isProfileChange
        ? status === "approved"
          ? `Profile changes approved for ${application.displayName}.`
          : `Profile changes rejected for ${application.displayName}; their current approved details remain active.`
        : status === "approved"
          ? `Developer access approved for ${application.displayName}.`
          : status === "pending"
            ? `Developer access for ${application.displayName} returned to pending review; developer tools are paused.`
            : status === "reviewing"
              ? `${application.displayName} is marked as reviewing; developer tools are paused.`
              : `Developer access declined for ${application.displayName}; developer tools are paused.`);
      await loadApplications(filter);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the developer decision.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="admin-directory" aria-labelledby="admin-developer-applications-title">
      <div className="admin-directory-heading">
        <div><span className="article-index">ACCOUNT APPROVAL</span><h3 id="admin-developer-applications-title">Developer applications</h3><p>Only approved accounts keep developer tools. You can return a developer to pending review, mark reviewing, or reject them after approval; game approval remains separate.</p></div>
        <button className="button button-quiet" type="button" onClick={() => void loadApplications(filter)} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
      </div>
      <div className="admin-directory-filters" role="group" aria-label="Filter developer applications">
        {applicationFilters.map((item) => <button key={item.value} className={filter === item.value ? "admin-filter admin-filter-active" : "admin-filter"} type="button" aria-pressed={filter === item.value} onClick={() => { setMessage(""); setFilter(item.value); }}>{item.label}</button>)}
      </div>
      {error && <p className="admin-error admin-action-message" role="alert">{error}</p>}
      {message && <p className="admin-success-message" role="status">{message}</p>}
      {loading && applications.length === 0 ? (
        <div className="admin-state-card" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Loading developer applications…</div>
      ) : applications.length === 0 ? (
        <div className="admin-empty-state"><strong>No {filter === "all" ? "" : `${filter} `}developer applications.</strong><span>New applications will appear here after a developer submits a complete verified profile.</span></div>
      ) : (
        <div className="admin-applicant-list">
          {applications.map((application) => {
            const busy = busyId === application.id;
            const pendingProfileChange = application.kind === "profile_change" && application.status === "pending";
            return (
              <article className="admin-applicant-card" key={application.id}>
                <div className="admin-applicant-topline"><span className={`admin-status admin-status-${application.status}`}>{application.status}</span><span>{application.kind === "profile_change" ? "Profile change" : "Developer application"} · submitted {formatDate(application.submittedAt)}</span></div>
                <div className="admin-applicant-heading"><div><h4>{application.displayName}</h4><a href={`mailto:${application.email}`}>{application.email}</a></div><span className="admin-applicant-verified"><BadgeCheck size={13} aria-hidden="true" /> Verified email</span></div>
                <div className="admin-applicant-links">
                  <a href={application.socialUrl} target="_blank" rel="noopener noreferrer">Social / portfolio <span aria-hidden="true">↗</span></a>
                  {application.websiteUrl && <a href={application.websiteUrl} target="_blank" rel="noopener noreferrer">Website <span aria-hidden="true">↗</span></a>}
                </div>
                <p className="admin-applicant-bio">{application.bio}</p>
                {application.kind === "profile_change" && application.currentProfile && (
                  <details className="admin-profile-current">
                    <summary>Currently approved details</summary>
                    <div className="admin-profile-current-links"><strong>{application.currentProfile.displayName}</strong><a href={application.currentProfile.socialUrl} target="_blank" rel="noopener noreferrer">Current social / portfolio <span aria-hidden="true">↗</span></a>{application.currentProfile.websiteUrl && <a href={application.currentProfile.websiteUrl} target="_blank" rel="noopener noreferrer">Current website <span aria-hidden="true">↗</span></a>}</div>
                    <p>{application.currentProfile.bio}</p>
                  </details>
                )}
                {application.kind === "profile_change" ? (
                  pendingProfileChange ? (
                    <>
                      <label className="admin-review-notes admin-applicant-notes"><span>Decision note <small>Visible to the developer · required for rejection</small></span><textarea rows={3} maxLength={2_000} value={notes[application.id] ?? ""} onChange={(event) => { const note = event.currentTarget.value; setNotes((current) => ({ ...current, [application.id]: note })); }} disabled={Boolean(busyId)} placeholder="Share a concise reason or next steps for the applicant…" /></label>
                      <div className="admin-applicant-actions">
                        <button className="button button-quiet admin-reject-button" type="button" onClick={() => void decide(application, "rejected")} disabled={Boolean(busyId)}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} Reject changes</button>
                        <button className="button button-primary" type="button" onClick={() => void decide(application, "approved")} disabled={Boolean(busyId)}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Approve profile changes</button>
                      </div>
                    </>
                  ) : (
                    <div className="admin-applicant-decision"><span>{application.status === "approved" ? <UserRoundCheck size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} Reviewed {formatDate(application.reviewedAt)}</span>{application.reviewerNotes && <p>{application.reviewerNotes}</p>}</div>
                  )
                ) : (
                  <>
                    <label className="admin-review-notes admin-applicant-notes"><span>Decision note <small>Visible to the developer · required for rejection</small></span><textarea rows={3} maxLength={2_000} value={notes[application.id] ?? ""} onChange={(event) => { const note = event.currentTarget.value; setNotes((current) => ({ ...current, [application.id]: note })); }} disabled={Boolean(busyId)} placeholder="Share a concise status update or next steps for the developer…" /></label>
                    <div className="admin-applicant-actions admin-developer-status-actions" aria-label="Developer account status controls">
                      <button className="button button-primary" type="button" aria-pressed={application.status === "approved"} onClick={() => void decide(application, "approved")} disabled={Boolean(busyId) || application.status === "approved"}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : application.status === "approved" ? <UserRoundCheck size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} {application.status === "approved" ? "Approved" : "Approve developer"}</button>
                      <button className="button button-quiet" type="button" aria-pressed={application.status === "reviewing"} onClick={() => void decide(application, "reviewing")} disabled={Boolean(busyId) || application.status === "reviewing"}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />} {application.status === "reviewing" ? "Reviewing" : "Mark reviewing"}</button>
                      <button className="button button-quiet" type="button" aria-pressed={application.status === "pending"} onClick={() => void decide(application, "pending")} disabled={Boolean(busyId) || application.status === "pending"}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />} {application.status === "pending" ? "Pending" : "Return to pending"}</button>
                      <button className="button button-quiet admin-reject-button" type="button" aria-pressed={application.status === "rejected"} onClick={() => void decide(application, "rejected")} disabled={Boolean(busyId) || application.status === "rejected"}>{busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} {application.status === "rejected" ? "Rejected" : "Reject developer"}</button>
                    </div>
                    <div className="admin-applicant-decision"><span>{application.status === "pending" || application.status === "reviewing"
                      ? <><Clock3 size={14} aria-hidden="true" /> Review open · submitted {formatDate(application.submittedAt)}</>
                      : <>{application.status === "approved" ? <UserRoundCheck size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} Reviewed {formatDate(application.reviewedAt)}</>}</span>{application.reviewerNotes && <p>{application.reviewerNotes}</p>}</div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function AdminPlayerList({ onSessionExpired }: DirectoryProps) {
  const [players, setPlayers] = useState<PlayerAccount[]>([]);
  const [page, setPage] = useState(1);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const loadPage = useCallback(async (pageToLoad: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/players?page=${pageToLoad}`, { cache: "no-store" });
      const body = await readBody(response);
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not load player accounts.");
      const loaded = Array.isArray(body.players) ? body.players : [];
      setPlayers((current) => append ? [...current, ...loaded] : loaded);
      setPage(pageToLoad);
      setNextPage(typeof body.nextPage === "number" ? body.nextPage : null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load player accounts.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void Promise.resolve().then(() => loadPage(1, false));
  }, [loadPage]);

  const visiblePlayers = players.filter((player) => `${player.fullName ?? ""} ${player.email ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <section className="admin-directory" aria-labelledby="admin-players-title">
      <div className="admin-directory-heading">
        <div><span className="article-index">ACCOUNT DIRECTORY</span><h3 id="admin-players-title">Player accounts</h3><p>Player names, signup and last-login dates, IP/location, browser details, and developer approval state. Reviewer accounts are excluded.</p></div>
        <button className="button button-quiet" type="button" onClick={() => void loadPage(1, false)} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
      </div>
      <label className="admin-player-search"><Search size={15} aria-hidden="true" /><span className="sr-only">Search visible player accounts by name or email</span><input type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} placeholder="Filter loaded accounts by name or email" /></label>
      {error && <p className="admin-error admin-action-message" role="alert">{error}</p>}
      {loading && players.length === 0 ? (
        <div className="admin-state-card" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Loading player accounts…</div>
      ) : visiblePlayers.length === 0 ? (
        <div className="admin-empty-state"><strong>{players.length === 0 ? "No player accounts found." : "No accounts match this filter."}</strong><span>{players.length === 0 ? "New player sign-ups will appear here after registration." : "Clear the filter or load another page of accounts."}</span></div>
      ) : (
        <div className="admin-player-table-wrap"><table className="admin-player-table"><thead><tr><th scope="col">Player</th><th scope="col">Developer status</th><th scope="col">Joined</th><th scope="col">Last sign-in</th><th scope="col">Signup/login origin</th></tr></thead><tbody>
          {visiblePlayers.map((player) => <tr key={player.id}><td data-label="Player">{player.fullName && <strong className="admin-account-person-name">{player.fullName}</strong>}{player.email ? <a href={`mailto:${player.email}`}>{player.email}</a> : <span>Email unavailable</span>}{player.username && <small>@{player.username}{player.avatarId ? ` · ${player.avatarId} avatar` : ""}</small>}{(player.country || player.phone) && <small>{[player.country, player.phone].filter(Boolean).join(" · ")}</small>}<small>{player.emailVerified ? "Email verified" : "Email not confirmed"}</small></td><td data-label="Developer status"><span className={`admin-player-badge${player.developerStatus === "approved" ? " admin-player-badge-approved" : player.developerStatus === "reviewing" ? " admin-player-badge-reviewing" : ""}`}>{player.developerStatus === "approved" ? <ShieldCheck size={12} aria-hidden="true" /> : player.developerStatus === "reviewing" ? <Clock3 size={12} aria-hidden="true" /> : <Users size={12} aria-hidden="true" />}{statusLabel(player.developerStatus)}</span></td><td data-label="Joined">{formatDate(player.joinedAt)}</td><td data-label="Last sign-in">{formatDate(player.lastSignInAt)}</td><td data-label="Signup/login origin"><details className="admin-account-activity-details"><summary>View details</summary><AccountAuthActivity activity={player.authActivity} /></details></td></tr>)}
        </tbody></table></div>
      )}
      {nextPage !== null && <div className="admin-player-pagination"><span>Page {page}</span><button className="button button-quiet" type="button" onClick={() => void loadPage(nextPage, true)} disabled={loadingMore}>{loadingMore ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />} Load more players</button></div>}
    </section>
  );
}

export function AdminDeveloperList({ onSessionExpired }: DirectoryProps) {
  const [developers, setDevelopers] = useState<DeveloperAccount[]>([]);
  const [page, setPage] = useState(1);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const loadPage = useCallback(async (pageToLoad: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/developers/accounts?page=${pageToLoad}`, { cache: "no-store" });
      const body = await readBody(response);
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not load developer accounts.");
      const loaded = Array.isArray(body.developers) ? body.developers : [];
      setDevelopers((current) => append ? [...current, ...loaded] : loaded);
      setPage(pageToLoad);
      setNextPage(typeof body.nextPage === "number" ? body.nextPage : null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load developer accounts.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void Promise.resolve().then(() => loadPage(1, false));
  }, [loadPage]);

  const visibleDevelopers = developers.filter((developer) => (
    `${developer.fullName ?? ""} ${developer.email ?? ""} ${developer.developerName ?? ""} ${developer.country ?? ""}`
  ).toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <section className="admin-directory" aria-labelledby="admin-developer-accounts-title">
      <div className="admin-directory-heading">
        <div><span className="article-index">ACCOUNT DIRECTORY</span><h3 id="admin-developer-accounts-title">Developer accounts</h3><p>Private name, country, phone, signup and last-login origin, browser, and developer-approval status. Only allowlisted admins can inspect this information.</p></div>
        <button className="button button-quiet" type="button" onClick={() => void loadPage(1, false)} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
      </div>
      <label className="admin-player-search"><Search size={15} aria-hidden="true" /><span className="sr-only">Search loaded developers by name, email, studio, or country</span><input type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} placeholder="Filter loaded developers" /></label>
      {error && <p className="admin-error admin-action-message" role="alert">{error}</p>}
      {loading && developers.length === 0 ? (
        <div className="admin-state-card" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Loading developer accounts…</div>
      ) : visibleDevelopers.length === 0 ? (
        <div className="admin-empty-state"><strong>{developers.length === 0 ? "No developer accounts found." : "No accounts match this filter."}</strong><span>{developers.length === 0 ? "New developer sign-ups will appear here after registration." : "Clear the filter or load another page of accounts."}</span></div>
      ) : (
        <div className="admin-player-table-wrap"><table className="admin-player-table admin-developer-account-table"><thead><tr><th scope="col">Developer</th><th scope="col">Application</th><th scope="col">Joined</th><th scope="col">Last sign-in</th><th scope="col">Signup/login origin</th></tr></thead><tbody>
          {visibleDevelopers.map((developer) => <tr key={developer.id}><td data-label="Developer">{developer.fullName && <strong className="admin-account-person-name">{developer.fullName}</strong>}{developer.email ? <a href={`mailto:${developer.email}`}>{developer.email}</a> : <span>Email unavailable</span>}{developer.developerName && <small>Studio: {developer.developerName}</small>}{(developer.country || developer.phone) && <small>{[developer.country, developer.phone].filter(Boolean).join(" · ")}</small>}<small>{developer.emailVerified ? "Email verified" : "Email not confirmed"}</small></td><td data-label="Application"><span className={`admin-player-badge${developer.developerStatus === "approved" ? " admin-player-badge-approved" : developer.developerStatus === "reviewing" ? " admin-player-badge-reviewing" : ""}`}>{developer.developerStatus === "approved" ? <ShieldCheck size={12} aria-hidden="true" /> : developer.developerStatus === "reviewing" ? <Clock3 size={12} aria-hidden="true" /> : <Users size={12} aria-hidden="true" />}{developerAccountStatusLabel(developer.developerStatus)}</span></td><td data-label="Joined">{formatDate(developer.joinedAt)}</td><td data-label="Last sign-in">{formatDate(developer.lastSignInAt)}</td><td data-label="Signup/login origin"><details className="admin-account-activity-details"><summary>View details</summary><AccountAuthActivity activity={developer.authActivity} /></details></td></tr>)}
        </tbody></table></div>
      )}
      {nextPage !== null && <div className="admin-player-pagination"><span>Page {page}</span><button className="button button-quiet" type="button" onClick={() => void loadPage(nextPage, true)} disabled={loadingMore}>{loadingMore ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />} Load more developers</button></div>}
    </section>
  );
}
