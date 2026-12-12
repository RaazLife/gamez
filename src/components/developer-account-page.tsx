"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowRight, Clock3, LoaderCircle, LogOut, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { AccountAuthActivity } from "@/components/account-auth-activity";
import { useDeveloperAuth } from "@/components/player-auth";
import { ACCOUNT_GENDER_OPTIONS } from "@/lib/account-profile-types";
import type { AccountAuthActivitySummary, AccountProfileDetails } from "@/lib/account-profile-types";

type ProfileStatus = "not_applied" | "pending" | "reviewing" | "approved" | "rejected";
type Profile = {
  displayName: string;
  contactEmail: string;
  emailConfirmedAt: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
  status: ProfileStatus;
  reviewerNotes: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
};
type ProfileChangeRequest = {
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
type Account = {
  id: string;
  role: "developer";
  email: string;
  emailConfirmedAt: string;
  createdAt: string | null;
  lastSignInAt: string | null;
};
type ProfileDraft = { displayName: string; socialUrl: string; websiteUrl: string; bio: string };
type ApiResponse = {
  error?: string;
  status?: ProfileStatus;
  profile?: Profile | null;
  accountProfile?: AccountProfileDetails | null;
  authActivity?: AccountAuthActivitySummary;
  changeRequest?: ProfileChangeRequest | null;
  account?: Account;
};

const blankDraft: ProfileDraft = { displayName: "", socialUrl: "", websiteUrl: "", bio: "" };

function formatDate(value: string | null | undefined) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function toDraft(profile: Profile | null | undefined): ProfileDraft {
  return {
    displayName: profile?.displayName ?? "",
    socialUrl: profile?.socialUrl ?? "",
    websiteUrl: profile?.websiteUrl ?? "",
    bio: profile?.bio ?? "",
  };
}

function toChangeDraft(profile: ProfileChangeRequest | null | undefined): ProfileDraft {
  return {
    displayName: profile?.displayName ?? "",
    socialUrl: profile?.socialUrl ?? "",
    websiteUrl: profile?.websiteUrl ?? "",
    bio: profile?.bio ?? "",
  };
}

export function DeveloperAccountPage() {
  const { client, user, authReady, openAuthDialog, signOut } = useDeveloperAuth();
  const [status, setStatus] = useState<ProfileStatus | "loading" | "error">("loading");
  const [account, setAccount] = useState<Account | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [changeRequest, setChangeRequest] = useState<ProfileChangeRequest | null>(null);
  const [draft, setDraft] = useState<ProfileDraft>(blankDraft);
  const [authActivity, setAuthActivity] = useState<AccountAuthActivitySummary | null>(null);
  const [personalDraft, setPersonalDraft] = useState<AccountProfileDetails>({ fullName: "", country: null, phone: null, gender: null });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [personalBusy, setPersonalBusy] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const userId = user?.id ?? "";
  const emailConfirmed = Boolean(user?.email_confirmed_at);

  const loadProfile = useCallback(async (requestedUserId: string) => {
    if (!requestedUserId) return;
    setLoading(true);
    setStatus("loading");
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/developers/profile", { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as ApiResponse;
      if (!response.ok) throw new Error(body.error || "Could not load your developer account details.");
      if (body.account?.id !== requestedUserId || body.account.role !== "developer") {
        throw new Error("This developer account response could not be verified. Please sign in again.");
      }
      if (body.status !== "not_applied" && body.status !== "pending" && body.status !== "reviewing" && body.status !== "approved" && body.status !== "rejected") {
        throw new Error("Developer profile status is unavailable. Please retry.");
      }
      const nextProfile = body.profile ?? null;
      const nextChangeRequest = body.changeRequest ?? null;
      const nextAccountProfile = body.accountProfile ?? { fullName: "", country: null, phone: null, gender: null };
      setAccount(body.account);
      setProfile(nextProfile);
      setPersonalDraft(nextAccountProfile);
      setAuthActivity(body.authActivity ?? null);
      setChangeRequest(nextChangeRequest);
      setStatus(body.status);
      setDraft(body.status === "approved" && nextChangeRequest && nextChangeRequest.status !== "approved"
        ? toChangeDraft(nextChangeRequest)
        : toDraft(nextProfile));
      setLoadedUserId(requestedUserId);
    } catch (error) {
      setAccount(null);
      setProfile(null);
      setAuthActivity(null);
      setPersonalDraft({ fullName: "", country: null, phone: null, gender: null });
      setChangeRequest(null);
      setDraft(blankDraft);
      setStatus("error");
      setLoadedUserId(requestedUserId);
      setErrorMessage(error instanceof Error ? error.message : "Could not load your developer account details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !userId || !emailConfirmed) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadProfile(userId);
    });
    return () => { active = false; };
  }, [authReady, emailConfirmed, loadProfile, userId]);

  async function savePersonalProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || personalBusy) return;
    setPersonalBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/developers/account-details", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(personalDraft),
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as { error?: string; accountProfile?: AccountProfileDetails };
      if (!response.ok) throw new Error(body.error || "Could not save your personal developer details.");
      if (!body.accountProfile) throw new Error("Your details were saved, but the updated profile could not be confirmed.");
      setPersonalDraft(body.accountProfile);
      setStatusMessage("Your personal developer details were updated.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save your personal developer details.");
    } finally {
      setPersonalBusy(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || busy) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch("/api/developers/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as ApiResponse;
      if (!response.ok) throw new Error(body.error || "Could not save your developer profile.");
      if (!body.profile || (body.status !== "pending" && body.status !== "approved")) {
        throw new Error("Your profile was saved, but its review status could not be confirmed.");
      }
      setProfile(body.profile);
      setStatus(body.status);
      setChangeRequest(body.changeRequest ?? null);
      setDraft(body.changeRequest?.status === "pending" ? toChangeDraft(body.changeRequest) : toDraft(body.profile));
      setStatusMessage(body.status === "approved"
        ? "Your proposed profile changes were sent to the PlayThox admin team. Your current approved details remain active until review."
        : "Your developer application has been sent to the PlayThox admin team for review.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save your developer profile.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    const success = await signOut();
    if (!success) setErrorMessage("Could not sign out. Please try again.");
  }

  if (!authReady) {
    return <section className="developer-account-state" role="status"><LoaderCircle className="account-spinner" size={18} aria-hidden="true" /> Checking your developer account…</section>;
  }
  if (!client) {
    return <section className="developer-account-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Developer accounts are not configured.</strong><p>Your account details are temporarily unavailable.</p></div></section>;
  }
  if (!user) {
    return (
      <section className="developer-account-state developer-account-signin">
        <span className="account-panel-icon"><UserRound size={19} aria-hidden="true" /></span>
        <div><span className="article-index">DEVELOPER ACCOUNT</span><h2>Sign in to manage your profile.</h2><p>Developer details are private to this separate developer account. Player and admin accounts cannot access them.</p><button className="button button-primary" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create a developer account <ArrowRight size={15} aria-hidden="true" /></button></div>
      </section>
    );
  }
  if (!user.email_confirmed_at) {
    return <section className="developer-account-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Confirm your developer account email.</strong><p>Follow the Supabase Auth confirmation link before changing profile information.</p></div></section>;
  }
  if (status === "loading" || (loadedUserId !== user.id && status !== "error")) {
    return <section className="developer-account-state" role="status"><LoaderCircle className="account-spinner" size={18} aria-hidden="true" /><span>Loading your developer profile…</span></section>;
  }
  if (status === "error") {
    return <section className="developer-account-state developer-account-error" role="alert"><div><strong>Developer account details could not be loaded.</strong><p>{errorMessage}</p></div><button className="button button-primary" type="button" onClick={() => void loadProfile(user.id)}>Retry</button></section>;
  }

  const applicationUnderReview = status === "pending" || status === "reviewing";
  const pendingChangeRequest = status === "approved" && changeRequest?.status === "pending";
  const canEdit = status === "not_applied" || status === "rejected" || (status === "approved" && !pendingChangeRequest);
  const applicationRejected = status === "rejected";
  const lastChangeRejected = status === "approved" && changeRequest?.status === "rejected";
  const visibleAccount = loadedUserId === user.id ? account : null;
  const applicationStatusLabel = status === "approved" ? "Approved" : status === "reviewing" ? "Under review" : status === "pending" ? "Submitted" : status === "rejected" ? "Changes requested" : "Not started";
  const applicationStatusCopy = status === "approved"
    ? "Your developer account is approved. Game submissions and publishing remain separate review steps."
    : status === "reviewing"
      ? "The PlayThox team is actively reviewing your application. Developer tools are paused until a decision."
      : status === "pending"
        ? "Your application is in the review queue. You can follow its status and feedback here."
        : status === "rejected"
          ? "Review feedback is available below. Update your details and send them back for review."
          : "Complete your developer profile below when you are ready to apply.";

  return (
    <section className="developer-account-card" aria-label="Your developer account details">
      <div className="developer-account-heading">
        <div><span className="article-index">DEVELOPER-ONLY ACCOUNT</span><h2>Your developer details</h2><p>Review and edit your profile from this account page. The verified contact email stays tied to your confirmed sign-in.</p></div>
        <div className="developer-account-heading-actions">
          <button className="button button-quiet" type="button" onClick={() => void loadProfile(user.id)} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
          <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button>
        </div>
      </div>

      {errorMessage && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{statusMessage}</p>}

      <nav className="developer-account-menu" aria-label="Developer account menu">
        <a href="#developer-personal-details"><UserRound size={14} aria-hidden="true" /> Personal details</a>
        <a href="#developer-account-security"><ShieldCheck size={14} aria-hidden="true" /> Sign-in security</a>
        <a href="#developer-profile-application"><ArrowRight size={14} aria-hidden="true" /> Application</a>
      </nav>

      <section className="developer-account-summary" aria-label="Developer sign-in information">
        <div><span>Account type</span><strong>Developer</strong></div>
        <div><span>Verified contact email</span><strong>{visibleAccount?.email ?? user.email}</strong></div>
        <div><span>Email status</span><strong>{visibleAccount?.emailConfirmedAt ? "Confirmed" : "Not available"}</strong></div>
        <div><span>Account created</span><strong>{formatDate(visibleAccount?.createdAt ?? user.created_at)}</strong></div>
        <div><span>Last sign-in</span><strong>{formatDate(visibleAccount?.lastSignInAt ?? user.last_sign_in_at)}</strong></div>
      </section>

      <section className={`developer-profile-status developer-profile-status-${status}`} aria-label="Developer application status">
        <span className="developer-profile-status-mark"><ShieldCheck size={17} aria-hidden="true" /></span>
        <div><span className="article-index">APPLICATION STATUS</span><strong>{applicationStatusLabel}</strong><p>{applicationStatusCopy}</p></div>
      </section>

      <section className="developer-personal-details" id="developer-personal-details" aria-labelledby="developer-personal-details-title">
        <div className="account-section-heading"><span className="account-panel-icon"><UserRound size={16} aria-hidden="true" /></span><div><span className="article-index">PERSONAL PROFILE</span><h3 id="developer-personal-details-title">Your contact details</h3></div></div>
        <p className="developer-personal-details-copy">These private account details are separate from your public developer or studio profile and can be edited at any time. Your gender selection is never displayed publicly.</p>
        <form className="account-personal-form developer-personal-form" onSubmit={(event) => void savePersonalProfile(event)}>
          <label className="form-field"><span>Full name <i>*</i></span><input type="text" required minLength={2} maxLength={100} autoComplete="name" value={personalDraft.fullName ?? ""} onChange={(event) => { const fullName = event.currentTarget.value; setPersonalDraft((current) => ({ ...current, fullName })); }} placeholder="Your full name" disabled={personalBusy} /></label>
          <label className="form-field"><span>Country</span><input type="text" maxLength={100} autoComplete="country-name" value={personalDraft.country ?? ""} onChange={(event) => { const country = event.currentTarget.value; setPersonalDraft((current) => ({ ...current, country })); }} placeholder="e.g. India" disabled={personalBusy} /></label>
          <label className="form-field"><span>Phone number</span><input type="tel" maxLength={32} autoComplete="tel" value={personalDraft.phone ?? ""} onChange={(event) => { const phone = event.currentTarget.value; setPersonalDraft((current) => ({ ...current, phone })); }} placeholder="+91 98765 43210" disabled={personalBusy} /><small>Use an international prefix and 7–15 digits.</small></label>
          <label className="form-field"><span>Gender <small>Optional</small></span><select value={personalDraft.gender ?? ""} onChange={(event) => { const gender = event.currentTarget.value; setPersonalDraft((current) => ({ ...current, gender: gender ? gender as AccountProfileDetails["gender"] : null })); }} disabled={personalBusy}><option value="">Not specified</option>{ACCOUNT_GENDER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><small>Private to your account; never shown publicly.</small></label>
          <button className="button button-primary" type="submit" disabled={personalBusy}>{personalBusy ? <LoaderCircle className="account-spinner" size={14} aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}{personalBusy ? "Saving…" : "Save contact details"}</button>
        </form>
      </section>

      <div id="developer-account-security" className="developer-account-security"><AccountAuthActivity activity={authActivity} /></div>

      {applicationUnderReview && (
        <div className="developer-profile-review-state" role="status">
          <span className="developer-profile-review-icon"><Clock3 size={18} aria-hidden="true" /></span>
          <div>
            <strong>{status === "reviewing" ? "An admin marked your developer account as under review." : "Your developer application is under review."}</strong>
            <p>{status === "reviewing" ? "Developer tools are paused while the team reviews your account. Your profile details cannot be edited until an admin decides the application." : "You can view the profile details below, but they cannot be edited until the team has decided the application."}</p>
            {profile?.submittedAt && <small>Review opened {formatDate(profile.submittedAt)}.</small>}
          </div>
        </div>
      )}

      {pendingChangeRequest && (
        <div className="developer-profile-review-state" role="status">
          <span className="developer-profile-review-icon"><Clock3 size={18} aria-hidden="true" /></span>
          <div><strong>Profile changes are waiting for admin review.</strong><p>Your current approved details remain active while the proposed update is reviewed.</p>{changeRequest?.submittedAt && <small>Changes sent {formatDate(changeRequest.submittedAt)}.</small>}</div>
        </div>
      )}

      {(applicationRejected || applicationUnderReview) && profile?.reviewerNotes && <div className="developer-profile-feedback"><strong>{applicationRejected ? "Admin feedback" : "Admin note"}</strong><p>{profile.reviewerNotes}</p></div>}
      {lastChangeRejected && changeRequest?.reviewerNotes && <div className="developer-profile-feedback"><strong>Admin feedback on your profile changes</strong><p>{changeRequest.reviewerNotes}</p></div>}

      <form className="developer-profile-form" id="developer-profile-application" onSubmit={(event) => void saveProfile(event)}>
        <div className="developer-profile-form-grid">
          <label className="form-field"><span>Developer or studio name <i>*</i></span><input type="text" required minLength={2} maxLength={100} autoComplete="organization" value={draft.displayName} onChange={(event) => { const displayName = event.currentTarget.value; setDraft((current) => ({ ...current, displayName })); }} placeholder="Your name or studio" disabled={!canEdit || busy} /></label>
          <label className="form-field"><span>Verified contact email <i>*</i></span><input type="email" value={visibleAccount?.email ?? user.email ?? ""} readOnly autoComplete="email" /><small>This is the confirmed email for the current developer account.</small></label>
          <label className="form-field"><span>Public social or portfolio URL <i>*</i></span><input type="url" required maxLength={2048} value={draft.socialUrl} onChange={(event) => { const socialUrl = event.currentTarget.value; setDraft((current) => ({ ...current, socialUrl })); }} placeholder="https://instagram.com/yourstudio" disabled={!canEdit || busy} /><small>Use a public HTTPS profile reviewers can verify.</small></label>
          <label className="form-field"><span>Developer website <small>Optional</small></span><input type="url" maxLength={2048} value={draft.websiteUrl} onChange={(event) => { const websiteUrl = event.currentTarget.value; setDraft((current) => ({ ...current, websiteUrl })); }} placeholder="https://yourstudio.com" disabled={!canEdit || busy} /></label>
          <label className="form-field form-field-wide"><span>Developer bio <i>*</i></span><textarea required minLength={50} maxLength={1000} rows={5} value={draft.bio} onChange={(event) => { const bio = event.currentTarget.value; setDraft((current) => ({ ...current, bio })); }} placeholder="Tell us who you are, the games you make, and where we can see your work." disabled={!canEdit || busy} /><small>50–1,000 characters. Share relevant experience, genres, and portfolio context.</small></label>
        </div>
        <div className="developer-profile-form-actions">
          <p>{status === "approved" ? "Approved profile edits are sent to admin review; your current approved details stay active until the decision." : applicationUnderReview ? "Your developer application is under review. Developer tools stay closed until an admin approves your account." : "Your profile application does not publish a game. Game review and written publishing terms remain separate steps."}</p>
          {canEdit && <button className="button button-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle className="account-spinner" size={15} aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}{busy ? "Sending for review…" : status === "approved" ? "Send profile changes for review" : applicationRejected ? "Update profile and reapply" : "Apply for developer approval"}</button>}
          {!canEdit && <Link className="button button-quiet" href="/developers/dashboard"><ArrowLeft size={14} aria-hidden="true" /> Back to developer dashboard</Link>}
        </div>
      </form>

      <div className="developer-account-footer">
        <ShieldCheck size={15} aria-hidden="true" />
        <p>Submission forms use your approved account profile for developer name, verified email, and website. Those fields cannot be edited on a game submission.</p>
        {status === "approved" && <Link href="/developers/dashboard">Open developer dashboard <ArrowRight size={13} aria-hidden="true" /></Link>}
      </div>
    </section>
  );
}
