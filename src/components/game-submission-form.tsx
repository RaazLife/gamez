"use client";

import { createClient } from "@supabase/supabase-js";
import Link from "next/link";
import { ArrowUpRight, Check, Code2, FileArchive, Link2, LoaderCircle, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Html5GameBuilder } from "@/components/html5-game-builder";
import { useDeveloperAuth } from "@/components/player-auth";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { createStarterGameFiles, zipGameBuildFiles } from "@/lib/game-builder";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import type { BuildFiles } from "@/lib/game-build-preview";

type SourceType = "hosted" | "uploaded" | "code";
type GameSubmissionFormProps = { enabled: boolean };

type ApiResponse = { error?: string; id?: string; status?: string; path?: string; token?: string; bucket?: string };
type DeveloperAccessStatus = "checking" | "not_applied" | "pending" | "approved" | "rejected" | "error";
type DeveloperProfileSnapshot = {
  displayName: string;
  contactEmail: string;
  emailConfirmedAt: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
  status: "pending" | "approved" | "rejected";
};
type ProfileApiResponse = { error?: string; status?: string; profile?: DeveloperProfileSnapshot | null };

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const bucketName = process.env.NEXT_PUBLIC_GAME_SUBMISSION_BUCKET || "game-submissions";
const configuredMaxBytes = Number(process.env.NEXT_PUBLIC_MAX_GAME_ZIP_BYTES);
const maxZipBytes = Number.isSafeInteger(configuredMaxBytes) && configuredMaxBytes > 0
  ? Math.min(configuredMaxBytes, 50 * 1024 * 1024)
  : 50 * 1024 * 1024;

function responseError(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
  return fallback;
}

export function GameSubmissionForm({ enabled }: GameSubmissionFormProps) {
  const { client, user, authReady, openAuthDialog } = useDeveloperAuth();
  const [sourceType, setSourceType] = useState<SourceType>("hosted");
  const [gameTitle, setGameTitle] = useState("");
  const [buildFiles, setBuildFiles] = useState<BuildFiles | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [submissionId, setSubmissionId] = useState("");
  const [approvalUserId, setApprovalUserId] = useState("");
  const [approvalStatus, setApprovalStatus] = useState<DeveloperAccessStatus>("checking");
  const [approvalError, setApprovalError] = useState("");
  const [developerProfile, setDeveloperProfile] = useState<DeveloperProfileSnapshot | null>(null);
  const approvalUserIdRef = useRef("");
  const approvalStatusRef = useRef<DeveloperAccessStatus>("checking");
  const approvalCheckSequenceRef = useRef(0);
  const submissionUserIdRef = useRef("");
  const currentUserId = user?.id ?? "";
  const userEmailConfirmed = Boolean(user?.email_confirmed_at);
  const visibleApprovalStatus = approvalUserId === currentUserId ? approvalStatus : "checking";
  const visibleApprovalError = approvalUserId === currentUserId ? approvalError : "";
  const hasApprovedAccessSnapshot = Boolean(currentUserId) && visibleApprovalStatus === "approved";
  const onTurnstileToken = useCallback((token: string) => setTurnstileToken(token), []);
  const checkDeveloperAccess = useCallback(async (userId: string, signal?: AbortSignal) => {
    const requestSequence = ++approvalCheckSequenceRef.current;
    const hasApprovedSnapshot = approvalUserIdRef.current === userId && approvalStatusRef.current === "approved";
    approvalUserIdRef.current = userId;
    setApprovalUserId(userId);
    if (!hasApprovedSnapshot) {
      approvalStatusRef.current = "checking";
      setApprovalStatus("checking");
      setDeveloperProfile(null);
    }
    setApprovalError("");
    try {
      const response = await fetch("/api/developers/profile", { cache: "no-store", signal });
      const body = await response.json().catch(() => ({})) as ProfileApiResponse;
      if (signal?.aborted || requestSequence !== approvalCheckSequenceRef.current || approvalUserIdRef.current !== userId) return;
      if (!response.ok) throw new Error(body.error || "Could not confirm developer approval.");
      const status = body.status;
      if (status !== "not_applied" && status !== "pending" && status !== "approved" && status !== "rejected") {
        throw new Error("Developer approval status is unavailable. Retry from your account page.");
      }
      if (status === "approved" && (!body.profile || body.profile.status !== "approved")) {
        throw new Error("Your approved developer profile could not be loaded. Retry from your account page.");
      }
      setDeveloperProfile(status === "approved" ? body.profile ?? null : null);
      approvalStatusRef.current = status;
      setApprovalStatus(status);
    } catch (error) {
      if (signal?.aborted || requestSequence !== approvalCheckSequenceRef.current || approvalUserIdRef.current !== userId) return;
      const message = error instanceof Error ? error.message : "Could not confirm developer approval.";
      if (hasApprovedSnapshot) {
        approvalStatusRef.current = "approved";
        setApprovalError(message);
        return;
      }
      approvalStatusRef.current = "error";
      setApprovalStatus("error");
      setApprovalError(message);
    }
  }, []);

  useEffect(() => {
    if (submissionUserIdRef.current === currentUserId) return;
    const hadPreviousAccount = Boolean(submissionUserIdRef.current);
    submissionUserIdRef.current = currentUserId;
    approvalCheckSequenceRef.current += 1;
    approvalUserIdRef.current = "";
    approvalStatusRef.current = "checking";
    setApprovalUserId("");
    setApprovalStatus("checking");
    setApprovalError("");
    setDeveloperProfile(null);
    if (!hadPreviousAccount) return;
    setSourceType("hosted");
    setGameTitle("");
    setBuildFiles(null);
    setTurnstileToken("");
    setTurnstileResetNonce((current) => current + 1);
    setRightsConfirmed(false);
    setSubmissionId("");
    setErrorMessage("");
  }, [currentUserId]);

  useEffect(() => {
    if (!enabled || !supabaseUrl || !supabaseAnonKey || !turnstileSiteKey || !authReady || !currentUserId || !userEmailConfirmed) return;
    if (approvalUserIdRef.current === currentUserId && approvalStatusRef.current !== "checking") return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void checkDeveloperAccess(currentUserId, controller.signal);
    });
    return () => controller.abort();
  }, [authReady, checkDeveloperAccess, currentUserId, enabled, userEmailConfirmed]);

  if (!enabled || !supabaseUrl || !supabaseAnonKey || !turnstileSiteKey) {
    return (
      <div className="submission-closed" role="status">
        <span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span>
        <div>
          <strong>Secure submissions will open soon.</strong>
          <p>The private review queue and upload storage are ready. We&apos;re finishing the anti-spam verification setup before opening intake; nothing is collected or uploaded yet.</p>
        </div>
      </div>
    );
  }

  if (!authReady && !hasApprovedAccessSnapshot) {
    return <div className="submission-closed" role="status"><span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span><div><strong>Checking your developer account.</strong><p>Sign in with a verified developer account before sending a submission.</p></div></div>;
  }
  if (!client) {
    return <div className="submission-closed" role="status"><span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span><div><strong>Gamez accounts are not configured.</strong><p>Developer submissions need a verified developer account. Please try again later or contact Gamez.</p></div></div>;
  }
  if (!user) {
    return (
      <div className="submission-closed" role="status">
        <span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span>
        <div>
          <strong>Sign in to submit a game.</strong>
          <p>Use a verified developer account so your submission and any approved listing can be managed by you. Developer accounts are separate from player and admin access.</p>
          <button className="button button-primary developer-auth-button" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create a developer account</button>
        </div>
      </div>
    );
  }
  if (!user.email_confirmed_at) {
    return <div className="submission-closed" role="status"><span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span><div><strong>Confirm your email first.</strong><p>Follow the confirmation link from Supabase Auth, then sign in again to send a developer submission.</p></div></div>;
  }
  if (visibleApprovalStatus === "checking") {
    return <div className="submission-closed" role="status"><span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span><div><strong>Checking developer approval.</strong><p>Game submissions open after a complete developer profile has been approved by a Gamez admin.</p></div></div>;
  }
  if (visibleApprovalStatus !== "approved") {
    const statusMessage = visibleApprovalStatus === "pending"
      ? "Your complete developer profile is waiting for admin review. You can submit a game after approval."
      : visibleApprovalStatus === "rejected"
        ? "Your developer application needs changes before you can submit games. Update your profile and reapply from your developer account page."
        : visibleApprovalStatus === "not_applied"
          ? "Apply for developer access with a verified email, a public social or portfolio link, and a complete developer bio. Game submissions open only after admin approval."
          : visibleApprovalError || "Developer approval could not be confirmed. No submission has been sent.";
    return (
      <div className="submission-closed" role="status">
        <span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span>
        <div>
          <strong>{visibleApprovalStatus === "error" ? "Developer access could not be checked." : "Admin approval required."}</strong>
          <p>{statusMessage}</p>
          <div className="developer-approval-actions">
            <Link className="button button-primary" href="/developers/account">Open developer account</Link>
            {visibleApprovalStatus === "error" && <button className="button button-quiet" type="button" onClick={() => void checkDeveloperAccess(user.id)}>Retry</button>}
          </div>
        </div>
      </div>
    );
  }

  async function readApiResponse(response: Response, fallback: string): Promise<ApiResponse> {
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(responseError(body, fallback));
    return body as ApiResponse;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setErrorMessage("");
    setSubmissionId("");

    const formData = new FormData(event.currentTarget);
    const website = String(formData.get("companyWebsite") ?? "");
    const title = String(formData.get("title") ?? "").trim();
    const developerName = String(formData.get("developerName") ?? "").trim();
    const developerEmail = String(formData.get("developerEmail") ?? "").trim();
    const developerUrl = String(formData.get("developerUrl") ?? "").trim();
    const genre = String(formData.get("genre") ?? "");
    const kicker = String(formData.get("kicker") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const controls = String(formData.get("controls") ?? "").trim();
    const sourceUrl = String(formData.get("sourceUrl") ?? "").trim();
    const coverUrl = String(formData.get("coverUrl") ?? "").trim();

    if (!turnstileToken) {
      setErrorMessage("Complete the verification check before submitting.");
      return;
    }
    if (sourceType === "hosted" && !safeGameLaunchUrl(sourceUrl, window.location.origin)) {
      setErrorMessage("Enter a public HTTPS game URL on a different origin from Gamez.");
      return;
    }
    if (sourceType !== "hosted" && (!buildFiles || !Object.hasOwn(buildFiles, "index.html"))) {
      setErrorMessage(sourceType === "code"
        ? "Build a game or load a ZIP before sending it for review."
        : "Import an HTML5 ZIP or folder before sending it for review.");
      return;
    }
    if (!rightsConfirmed) {
      setErrorMessage("Confirm that you own or have permission to submit the game and artwork.");
      return;
    }
    if (developerUrl && !safeHttpsUrl(developerUrl)) {
      setErrorMessage("Your developer website must be a public HTTPS URL.");
      return;
    }
    if (coverUrl && !safeHttpsUrl(coverUrl)) {
      setErrorMessage("Artwork must use a public HTTPS URL.");
      return;
    }

    setBusy(true);
    try {
      let buildObjectPath = "";
      const token = turnstileToken;

      if (sourceType !== "hosted" && buildFiles) {
        setErrorMessage("");
        const archiveBytes = await zipGameBuildFiles(buildFiles);
        if (archiveBytes.byteLength > maxZipBytes) {
          throw new Error(`The packaged game ZIP must be no larger than ${Math.floor(maxZipBytes / (1024 * 1024))} MB.`);
        }
        const archiveBuffer = new ArrayBuffer(archiveBytes.byteLength);
        new Uint8Array(archiveBuffer).set(archiveBytes);
        const archive = new File([archiveBuffer], "game-build.zip", { type: "application/zip" });

        const ticketResponse = await fetch("/api/game-submissions/upload-url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fileName: archive.name, fileSize: archive.size, turnstileToken: token, website }),
        });
        const ticket = await readApiResponse(ticketResponse, "A secure upload could not be prepared.");
        if (!ticket.path || !ticket.token || !ticket.bucket) throw new Error("A secure upload could not be prepared.");

        const storage = createClient(supabaseUrl, supabaseAnonKey, {
          auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
        });
        const { error: uploadError } = await storage.storage
          .from(ticket.bucket || bucketName)
          .uploadToSignedUrl(ticket.path, ticket.token, archive, { contentType: "application/zip", upsert: false });
        if (uploadError) throw new Error("The private ZIP upload did not finish. Please try again.");

        buildObjectPath = ticket.path;
        setTurnstileToken("");
        setTurnstileResetNonce((current) => current + 1);
      }

      const submitResponse = await fetch("/api/game-submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          developerName,
          developerEmail,
          developerUrl,
          genre,
          kicker,
          description,
          controls,
          coverUrl,
          sourceType: sourceType === "hosted" ? "hosted" : "uploaded",
          buildMethod: sourceType === "hosted" ? "hosted_url" : sourceType === "code" ? "code_editor" : "zip_upload",
          sourceUrl: sourceType === "hosted" ? sourceUrl : "",
          buildObjectPath,
          rightsConfirmed,
          turnstileToken: sourceType === "hosted" ? token : "",
          website,
        }),
      });
      const result = await readApiResponse(submitResponse, "Your submission could not be saved.");
      setSubmissionId(result.id ?? "received");
      setTurnstileToken("");
      setTurnstileResetNonce((current) => current + 1);
      setBuildFiles(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Something went wrong. Please try again.");
      setTurnstileToken("");
      setTurnstileResetNonce((current) => current + 1);
    } finally {
      setBusy(false);
    }
  }

  function selectSourceType(nextType: SourceType) {
    setSourceType(nextType);
    setRightsConfirmed(false);
    if (nextType === "code") setBuildFiles((current) => current ?? createStarterGameFiles());
  }

  return (
    <form className="submission-form" onSubmit={handleSubmit}>
      {!authReady && hasApprovedAccessSnapshot && <p className="submission-reviewing-note" role="status"><ShieldCheck size={15} aria-hidden="true" />Refreshing your account check. Your entered details and imported game files are staying in this form.</p>}
      {authReady && visibleApprovalError && <div className="submission-reviewing-note submission-reviewing-warning" role="status"><ShieldCheck size={15} aria-hidden="true" /><span>We couldn&apos;t refresh your approval status ({visibleApprovalError}). Your approved session and form contents are being kept. Retry the check before sending.</span><button className="button button-quiet" type="button" onClick={() => void checkDeveloperAccess(user.id)} disabled={busy}>Retry check</button></div>}
      {submissionId ? (
        <div className="submission-success" role="status" aria-live="polite">
          <span className="submission-success-mark"><Check size={18} aria-hidden="true" /></span>
          <div>
            <strong>Thanks — your game is in the review queue.</strong>
            <p>We won&apos;t publish it until the build, rights, and listing details have been reviewed and a separate publishing agreement is in place.</p>
            {submissionId !== "received" && <small>Reference: {submissionId.slice(0, 8)}</small>}
          </div>
        </div>
      ) : (
        <>
          <div className="submission-form-grid">
            <label className="form-field">
              <span>Game title <i>*</i></span>
              <input name="title" type="text" required maxLength={80} autoComplete="off" value={gameTitle} onChange={(event) => setGameTitle(event.currentTarget.value)} placeholder="The name players will see" />
            </label>
            <label className="form-field">
              <span>Developer / studio <i>*</i></span>
              <input name="developerName" type="text" required maxLength={100} autoComplete="organization" value={developerProfile?.displayName ?? ""} readOnly aria-describedby="submission-profile-note" />
              <small id="submission-profile-note">Prefilled from your approved developer profile. <Link href="/developers/account">Edit details from your developer account.</Link></small>
            </label>
            <label className="form-field">
              <span>Contact email <i>*</i></span>
              <input name="developerEmail" type="email" required maxLength={254} autoComplete="email" value={developerProfile?.contactEmail ?? user.email ?? ""} readOnly aria-describedby="verified-submission-email-note" />
              <small id="verified-submission-email-note">Your confirmed developer account email is used for contact.</small>
            </label>
            <label className="form-field">
              <span>Developer website <small>Optional</small></span>
              <input name="developerUrl" type="url" maxLength={2048} value={developerProfile?.websiteUrl ?? ""} readOnly aria-describedby="submission-website-note" placeholder="Add a website in your account" />
              <small id="submission-website-note">Prefilled from your approved developer profile; update it from <Link href="/developers/account">account details</Link>.</small>
            </label>
            <label className="form-field">
              <span>Genre <i>*</i></span>
              <select name="genre" required defaultValue="">
                <option value="" disabled>Choose a genre</option>
                <option>Arcade</option>
                <option>Puzzle</option>
                <option>Racing</option>
                <option>Casual</option>
                <option>Action</option>
                <option>Adventure</option>
                <option>Sports</option>
                <option>Other</option>
              </select>
            </label>
            <label className="form-field">
              <span>Controls <small>Optional</small></span>
              <input name="controls" type="text" maxLength={120} placeholder="Arrow keys, touch, mouse…" />
            </label>
            <label className="form-field form-field-wide">
              <span>Short tagline <small>Optional</small></span>
              <input name="kicker" type="text" maxLength={110} placeholder="A one-line reason to play" />
            </label>
            <label className="form-field form-field-wide">
              <span>Game description <i>*</i></span>
              <textarea name="description" required minLength={20} maxLength={240} rows={4} placeholder="What do players do, and what makes the game fun?" />
              <small>20–240 characters. Keep it original and useful to players.</small>
            </label>
            <label className="form-field form-field-wide">
              <span>Artwork URL <small>Optional</small></span>
              <input name="coverUrl" type="url" maxLength={2048} placeholder="https://… (use artwork you have rights to)" />
            </label>
          </div>

          <fieldset className="source-choice">
            <legend>Choose how you want to build or provide the game <i>*</i></legend>
            <label className={`source-choice-card${sourceType === "hosted" ? " source-choice-active" : ""}`}>
              <input type="radio" name="sourceType" value="hosted" checked={sourceType === "hosted"} onChange={() => selectSourceType("hosted")} />
              <span className="source-choice-icon"><Link2 size={18} aria-hidden="true" /></span>
              <span><strong>Hosted HTTPS URL</strong><small>Point us to a public game on your own host.</small></span>
            </label>
            <label className={`source-choice-card${sourceType === "uploaded" ? " source-choice-active" : ""}`}>
              <input type="radio" name="sourceType" value="uploaded" checked={sourceType === "uploaded"} onChange={() => selectSourceType("uploaded")} />
              <span className="source-choice-icon"><FileArchive size={18} aria-hidden="true" /></span>
              <span><strong>Upload an HTML5 ZIP</strong><small>Import it into the code editor, make changes, and preview it.</small></span>
            </label>
            <label className={`source-choice-card${sourceType === "code" ? " source-choice-active" : ""}`}>
              <input type="radio" name="sourceType" value="code" checked={sourceType === "code"} onChange={() => selectSourceType("code")} />
              <span className="source-choice-icon"><Code2 size={18} aria-hidden="true" /></span>
              <span><strong>Build in Gamez</strong><small>Start from a small HTML/CSS/JS game—no ZIP or host required.</small></span>
            </label>
          </fieldset>

          {sourceType === "hosted" ? (
            <label className="form-field form-field-wide source-input-field">
              <span>Playable game URL <i>*</i></span>
              <input name="sourceUrl" type="url" required maxLength={2048} placeholder="https://games.yourstudio.com/my-game/" onChange={() => setRightsConfirmed(false)} />
              <small>The URL must allow embedding from Gamez. We&apos;ll also preview it in a restrictive sandbox.</small>
            </label>
          ) : (
            <Html5GameBuilder
              title={gameTitle.trim() || "your game"}
              files={buildFiles}
              previewId="new-game-sandbox-preview"
              disabled={busy}
              allowStarter={sourceType === "code"}
              onFilesChange={(nextFiles) => {
                setBuildFiles(nextFiles);
                setRightsConfirmed(false);
              }}
            />
          )}

          <label className="rights-confirmation">
            <input name="rightsConfirmed" type="checkbox" required checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.currentTarget.checked)} />
            <span>I have authority to submit this game and its artwork, and can provide proof of the necessary rights. I understand this grants Gamez permission to review the submission only; publication and monetization require a separate written agreement.</span>
          </label>

          <div className="submission-privacy-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>ZIPs stay private for review. Approval alone does not publish a game; a signed agreement and safe hosting are required first.</span>
          </div>
          <TurnstileWidget siteKey={turnstileSiteKey} onToken={onTurnstileToken} resetNonce={turnstileResetNonce} />

          <label className="submission-honeypot" aria-hidden="true">
            Company website
            <input name="companyWebsite" tabIndex={-1} autoComplete="off" />
          </label>

          {errorMessage && <p className="submission-error" role="alert">{errorMessage}</p>}
          <div className="submission-form-actions">
            <p>Submissions are reviewed manually. Sending the form does not grant a publishing license.</p>
            <button className="button button-primary submission-submit" type="submit" disabled={busy || !authReady}>
              {busy ? <><LoaderCircle size={16} className="submission-spinner" aria-hidden="true" /> Sending…</> : !authReady ? "Checking account…" : <>Send for review <ArrowUpRight size={16} aria-hidden="true" /></>}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
