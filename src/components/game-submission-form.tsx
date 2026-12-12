"use client";

import Link from "next/link";
import { Archive, ArrowUpRight, Check, Code2, FileArchive, Link2, LoaderCircle, RefreshCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { HostedGamePreview } from "@/components/game-build-preview";
import { Html5GameBuilder } from "@/components/html5-game-builder";
import { useDeveloperAuth } from "@/components/player-auth";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { createStarterGameFiles, findThirdPartyAdCode, importGameZip, removeRecognizedExternalAdScripts, zipGameBuildFiles } from "@/lib/game-builder";
import { fetchBodyWithTimeout, fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";
import { uploadSignedArchiveWithTimeout } from "@/lib/upload-signed-archive";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import type { BuildFiles } from "@/lib/game-build-preview";

type SourceType = "hosted" | "uploaded" | "code";
type GameSubmissionFormProps = { enabled: boolean };

type ApiResponse = { error?: string; id?: string; status?: string; path?: string; token?: string; bucket?: string; maximumBytes?: number; removedAdScripts?: number };
type DeveloperAccessStatus = "checking" | "not_applied" | "pending" | "reviewing" | "approved" | "rejected" | "error";
type DeveloperProfileSnapshot = {
  displayName: string;
  contactEmail: string;
  emailConfirmedAt: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
  status: "pending" | "reviewing" | "approved" | "rejected";
};
type ProfileApiResponse = { error?: string; status?: string; profile?: DeveloperProfileSnapshot | null };
type DeveloperSubmissionDraft = {
  id: string;
  title: string;
  genre: string;
  kicker: string;
  description: string;
  controls: string;
  coverUrl: string | null;
  sourceType: "hosted" | "uploaded";
  buildMethod: "hosted_url" | "code_editor" | "zip_upload";
  sourceUrl: string | null;
  uploadedFileName: string | null;
  hasBuild: boolean;
  updatedAt: string;
};
type DraftApiResponse = { error?: string; draft?: DeveloperSubmissionDraft; drafts?: DeveloperSubmissionDraft[] };

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const configuredMaxBytes = Number(process.env.NEXT_PUBLIC_MAX_GAME_ZIP_BYTES);
const maxZipBytes = Number.isSafeInteger(configuredMaxBytes) && configuredMaxBytes > 0
  ? Math.min(configuredMaxBytes, 50 * 1024 * 1024)
  : 50 * 1024 * 1024;

export function GameSubmissionForm({ enabled }: GameSubmissionFormProps) {
  const { client, user, authReady, openAuthDialog } = useDeveloperAuth();
  const [sourceType, setSourceType] = useState<SourceType>("hosted");
  const [gameTitle, setGameTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [kicker, setKicker] = useState("");
  const [description, setDescription] = useState("");
  const [controls, setControls] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [hostedPreviewUrl, setHostedPreviewUrl] = useState("");
  const [buildFiles, setBuildFiles] = useState<BuildFiles | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [adsPolicyConfirmed, setAdsPolicyConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitStep, setSubmitStep] = useState<"idle" | "preparing" | "ticket" | "uploading" | "submitting">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [submissionId, setSubmissionId] = useState("");
  const [removedAdScriptCount, setRemovedAdScriptCount] = useState(0);
  const [builderRemovedAdScripts, setBuilderRemovedAdScripts] = useState(0);
  const [drafts, setDrafts] = useState<DeveloperSubmissionDraft[]>([]);
  const [draftId, setDraftId] = useState("");
  const [selectedDraftId, setSelectedDraftId] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftListBusy, setDraftListBusy] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const [draftError, setDraftError] = useState("");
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
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        "/api/developers/profile",
        { cache: "no-store", signal },
        {
          timeoutMs: 12_000,
          timeoutMessage: "The developer approval service took too long to respond. Check your connection, then retry.",
        },
      );
      const body = (rawBody ?? {}) as ProfileApiResponse;
      if (signal?.aborted || requestSequence !== approvalCheckSequenceRef.current || approvalUserIdRef.current !== userId) return;
      if (!response.ok) throw new Error(body.error || "Could not confirm developer approval.");
      const status = body.status;
      if (status !== "not_applied" && status !== "pending" && status !== "reviewing" && status !== "approved" && status !== "rejected") {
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
    setGenre("");
    setKicker("");
    setDescription("");
    setControls("");
    setCoverUrl("");
    setSourceUrl("");
    setHostedPreviewUrl("");
    setBuildFiles(null);
    setBuilderRemovedAdScripts(0);
    setDrafts([]);
    setDraftId("");
    setSelectedDraftId("");
    setDraftMessage("");
    setDraftError("");
    setTurnstileToken("");
    setTurnstileResetNonce((current) => current + 1);
    setRightsConfirmed(false);
    setAdsPolicyConfirmed(false);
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

  useEffect(() => {
    if (!currentUserId || visibleApprovalStatus !== "approved") return;
    const controller = new AbortController();
    let active = true;
    void Promise.resolve().then(() => {
      if (!active || controller.signal.aborted) return;
      setDraftListBusy(true);
      void fetchJsonWithTimeout(
        "/api/developers/submission-drafts?kind=submission",
        { cache: "no-store", signal: controller.signal },
        { timeoutMs: 12_000, timeoutMessage: "Saved drafts could not be checked in time. You can still continue and retry." },
      ).then(({ response, body: rawBody }) => {
        const body = (rawBody ?? {}) as DraftApiResponse;
        if (!response.ok) throw new Error(body.error || "Could not load saved drafts.");
        if (active) {
          setDrafts(Array.isArray(body.drafts) ? body.drafts : []);
          setDraftError("");
        }
      }).catch((error) => {
        if (!active || controller.signal.aborted) return;
        setDraftError(error instanceof Error ? error.message : "Could not load saved drafts.");
      }).finally(() => {
        if (active) setDraftListBusy(false);
      });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [currentUserId, visibleApprovalStatus]);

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
    return <div className="submission-closed" role="status"><span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span><div><strong>PlayThox accounts are not configured.</strong><p>Developer submissions need a verified developer account. Please try again later or contact PlayThox.</p></div></div>;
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
    return <div className="submission-closed" role="status"><span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span><div><strong>Checking developer approval.</strong><p>We&apos;re checking your confirmed developer account. The check times out after 12 seconds and offers a retry instead of waiting indefinitely.</p><div className="developer-approval-actions"><button className="button button-quiet" type="button" onClick={() => void checkDeveloperAccess(user.id)}><ShieldCheck size={14} aria-hidden="true" /> Check again</button></div></div></div>;
  }
  if (visibleApprovalStatus !== "approved") {
    const statusMessage = visibleApprovalStatus === "pending"
      ? "Your complete developer profile is waiting for admin review. You can submit a game after approval."
      : visibleApprovalStatus === "reviewing"
        ? "An admin marked your developer account as under review. Developer tools and game submissions remain paused until the account is approved."
        : visibleApprovalStatus === "rejected"
          ? "Your developer application needs changes before you can submit games. Update your profile and reapply from your developer account page."
          : visibleApprovalStatus === "not_applied"
            ? "Apply for developer access with a verified email, a public social or portfolio link, and a complete developer bio. Game submissions open only after admin approval."
            : visibleApprovalError || "Developer approval could not be confirmed. No submission has been sent.";
    return (
      <div className="submission-closed" role="status">
        <span className="submission-closed-mark"><ShieldCheck size={19} aria-hidden="true" /></span>
        <div>
          <strong>{visibleApprovalStatus === "error" ? "Developer access could not be checked." : visibleApprovalStatus === "reviewing" ? "Developer account under review." : "Admin approval required."}</strong>
          <p>{statusMessage}</p>
          <div className="developer-approval-actions">
            <Link className="button button-primary" href="/developers/account">Open developer account</Link>
            {visibleApprovalStatus === "error" && <button className="button button-quiet" type="button" onClick={() => void checkDeveloperAccess(user.id)}>Retry</button>}
          </div>
        </div>
      </div>
    );
  }

  async function refreshDraftList() {
    if (draftListBusy) return;
    setDraftListBusy(true);
    setDraftError("");
    try {
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        "/api/developers/submission-drafts?kind=submission",
        { cache: "no-store" },
        { timeoutMs: 12_000, timeoutMessage: "Saved drafts could not be checked in time. Please retry." },
      );
      const body = (rawBody ?? {}) as DraftApiResponse;
      if (!response.ok) throw new Error(body.error || "Could not load saved drafts.");
      const nextDrafts = Array.isArray(body.drafts) ? body.drafts : [];
      setDrafts(nextDrafts);
      if (selectedDraftId && !nextDrafts.some((draft) => draft.id === selectedDraftId)) setSelectedDraftId("");
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "Could not load saved drafts.");
    } finally {
      setDraftListBusy(false);
    }
  }

  async function deleteSavedDraft(requestedDraftId = selectedDraftId) {
    if (!requestedDraftId || draftBusy) return;
    const draft = drafts.find((item) => item.id === requestedDraftId);
    if (!draft || !window.confirm(`Delete the saved draft “${draft.title || "Untitled draft"}”? This also deletes its private ZIP build.`)) return;
    setDraftBusy(true);
    setDraftError("");
    setDraftMessage("");
    try {
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        `/api/developers/submission-drafts/${encodeURIComponent(requestedDraftId)}`,
        { method: "DELETE" },
        { timeoutMs: 15_000, timeoutMessage: "The saved draft could not be deleted in time. Refresh the list before retrying." },
      );
      const body = (rawBody ?? {}) as ApiResponse;
      if (!response.ok) throw new Error(body.error || "Could not delete this saved draft.");
      setDrafts((current) => current.filter((item) => item.id !== requestedDraftId));
      setSelectedDraftId("");
      if (draftId === requestedDraftId) setDraftId("");
      setDraftMessage(draftId === requestedDraftId
        ? "Saved draft deleted. Your current edits remain in this form; save them as a new draft if needed."
        : "Saved draft deleted.");
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "Could not delete this saved draft.");
    } finally {
      setDraftBusy(false);
    }
  }

  function startNewDraft() {
    setDraftId("");
    setSelectedDraftId("");
    setSourceType("hosted");
    setGameTitle("");
    setGenre("");
    setKicker("");
    setDescription("");
    setControls("");
    setCoverUrl("");
    setSourceUrl("");
    setHostedPreviewUrl("");
    setBuildFiles(null);
    setBuilderRemovedAdScripts(0);
    setRightsConfirmed(false);
    setAdsPolicyConfirmed(false);
    setTurnstileToken("");
    setTurnstileResetNonce((current) => current + 1);
    setSubmissionId("");
    setErrorMessage("");
    setDraftMessage("A new draft is ready. Your other saved drafts are unchanged.");
    setDraftError("");
  }

  async function loadSavedDraft(requestedDraftId = selectedDraftId) {
    if (!requestedDraftId || draftBusy) return;
    setDraftBusy(true);
    setDraftError("");
    setDraftMessage("");
    try {
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        `/api/developers/submission-drafts?id=${encodeURIComponent(requestedDraftId)}`,
        { cache: "no-store" },
        { timeoutMs: 12_000, timeoutMessage: "The saved draft took too long to load. Please retry." },
      );
      const body = (rawBody ?? {}) as DraftApiResponse;
      if (!response.ok || !body.draft) throw new Error(body.error || "Could not load this saved draft.");
      const draft = body.draft;
      let restoredFiles: BuildFiles | null = null;
      if (draft.sourceType === "uploaded" && draft.hasBuild) {
        const { response: archiveResponse, body: archiveBody } = await fetchBodyWithTimeout(
          `/api/developers/submission-drafts/${encodeURIComponent(draft.id)}/archive`,
          { cache: "no-store" },
          async (response) => response.ok ? response.arrayBuffer() : response.json().catch(() => ({})),
          { timeoutMs: 60_000, timeoutMessage: "The saved ZIP took too long to load. Check your connection and retry." },
        );
        if (!archiveResponse.ok) {
          throw new Error((archiveBody as { error?: string }).error || "The saved build could not be loaded. Save the ZIP again.");
        }
        const archive = new File([archiveBody as ArrayBuffer], draft.uploadedFileName || "game-draft.zip", { type: "application/zip" });
        restoredFiles = await importGameZip(archive);
      }

      setDraftId(draft.id);
      setSelectedDraftId(draft.id);
      setSourceType(draft.sourceType === "hosted" ? "hosted" : draft.buildMethod === "code_editor" ? "code" : "uploaded");
      setGameTitle(draft.title);
      setGenre(draft.genre);
      setKicker(draft.kicker);
      setDescription(draft.description);
      setControls(draft.controls);
      setCoverUrl(draft.coverUrl ?? "");
      setSourceUrl(draft.sourceUrl ?? "");
      setHostedPreviewUrl("");
      setBuildFiles(restoredFiles);
      setBuilderRemovedAdScripts(0);
      setRightsConfirmed(false);
      setAdsPolicyConfirmed(false);
      setTurnstileToken("");
      setTurnstileResetNonce((current) => current + 1);
      setSubmissionId("");
      setErrorMessage("");
      setDraftMessage("Saved draft loaded. Preview the build and confirm your rights before sending it for review.");
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "Could not load this saved draft.");
    } finally {
      setDraftBusy(false);
    }
  }

  async function saveDraft() {
    if (!client || busy || draftBusy) return;
    setDraftBusy(true);
    setDraftError("");
    setDraftMessage("Saving a private draft…");
    try {
      let buildObjectPath = "";
      if (sourceType !== "hosted" && buildFiles && Object.hasOwn(buildFiles, "index.html")) {
        const archiveBytes = await zipGameBuildFiles(buildFiles);
        if (archiveBytes.byteLength > maxZipBytes) {
          throw new Error(`The draft ZIP must be no larger than ${Math.floor(maxZipBytes / (1024 * 1024))} MB.`);
        }
        const archiveBuffer = new ArrayBuffer(archiveBytes.byteLength);
        new Uint8Array(archiveBuffer).set(archiveBytes);
        const archive = new File([archiveBuffer], "game-draft.zip", { type: "application/zip" });
        const { response: ticketResponse, body: rawTicket } = await fetchJsonWithTimeout(
          "/api/developers/submission-drafts/upload-url",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ fileName: archive.name, fileSize: archive.size }),
          },
          { timeoutMs: 15_000, timeoutMessage: "A private draft upload could not be prepared in time. Please retry." },
        );
        const ticket = (rawTicket ?? {}) as ApiResponse;
        if (!ticketResponse.ok || !ticket.path || !ticket.token || !ticket.bucket) {
          throw new Error(ticket.error || "A private draft upload could not be prepared.");
        }
        if (ticket.maximumBytes && archive.size > ticket.maximumBytes) {
          throw new Error(`The draft ZIP must be no larger than ${Math.floor(ticket.maximumBytes / (1024 * 1024))} MB.`);
        }
        setDraftMessage("Uploading your private draft ZIP… Large builds may take a minute.");
        await uploadSignedArchiveWithTimeout({
          supabaseUrl,
          supabaseAnonKey,
          bucket: ticket.bucket,
          path: ticket.path,
          token: ticket.token,
          archive,
        });
        buildObjectPath = ticket.path;
      }

      const previousDraft = drafts.find((draft) => draft.id === draftId);
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        "/api/developers/submission-drafts",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: draftId || undefined,
            kind: "submission",
            title: gameTitle,
            genre,
            kicker,
            description,
            controls,
            coverUrl,
            sourceType: sourceType === "hosted" ? "hosted" : "uploaded",
            buildMethod: sourceType === "hosted" ? "hosted_url" : sourceType === "code" ? "code_editor" : "zip_upload",
            sourceUrl: sourceType === "hosted" ? sourceUrl : "",
            buildObjectPath,
            reuseExistingBuild: sourceType !== "hosted" && !buildObjectPath && Boolean(previousDraft?.hasBuild),
          }),
        },
        { timeoutMs: 15_000, timeoutMessage: "The draft could not be saved in time. Your edits remain in this form; retry when the service is available." },
      );
      const body = (rawBody ?? {}) as DraftApiResponse;
      if (!response.ok || !body.draft) throw new Error(body.error || "Could not save this draft.");
      setDraftId(body.draft.id);
      setSelectedDraftId(body.draft.id);
      setDrafts((current) => [body.draft!, ...current.filter((draft) => draft.id !== body.draft!.id)].slice(0, 50));
      setDraftMessage(`Draft saved privately${body.draft.updatedAt ? ` · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(body.draft.updatedAt))}` : ""}.`);
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "Could not save this draft.");
      setDraftMessage("");
    } finally {
      setDraftBusy(false);
    }
  }

  function previewHostedGame() {
    try {
      const previewUrl = safeGameLaunchUrl(sourceUrl, window.location.origin);
      if (!previewUrl) throw new Error("Enter a public HTTPS game URL on a different origin from PlayThox.");
      setHostedPreviewUrl(previewUrl);
      setDraftError("");
    } catch (error) {
      setHostedPreviewUrl("");
      setDraftError(error instanceof Error ? error.message : "This hosted game could not be previewed.");
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setErrorMessage("");
    setSubmissionId("");
    setRemovedAdScriptCount(0);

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
    let buildFilesForSubmission = buildFiles;
    let autoRemovedAdScripts = 0;

    if (!turnstileToken) {
      setErrorMessage("Complete the verification check before submitting.");
      return;
    }
    if (sourceType === "hosted" && !safeGameLaunchUrl(sourceUrl, window.location.origin)) {
      setErrorMessage("Enter a public HTTPS game URL on a different origin from PlayThox.");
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
    if (!adsPolicyConfirmed) {
      setErrorMessage("Confirm that this game contains no third-party ad-network code or ad SDKs.");
      return;
    }
    if (sourceType !== "hosted" && buildFiles) {
      const sanitized = removeRecognizedExternalAdScripts(buildFiles);
      buildFilesForSubmission = sanitized.files;
      autoRemovedAdScripts = sanitized.removed.length;
      if (autoRemovedAdScripts > 0) setBuildFiles(sanitized.files);
      const adFindings = findThirdPartyAdCode(sanitized.files);
      if (adFindings.length > 0) {
        const detectedPaths = [...new Set(adFindings.map((finding) => finding.path).filter((path): path is string => Boolean(path)))];
        setErrorMessage(`Potential third-party ad code remains in ${detectedPaths.join(", ")}. PlayThox removed standalone recognized provider script tags, but bundled, inline, or dynamic ad code must be removed by the developer.`);
        return;
      }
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
    setSubmitStep(sourceType === "hosted" ? "submitting" : "preparing");
    try {
      let buildObjectPath = "";
      const token = turnstileToken;

      if (sourceType !== "hosted" && buildFilesForSubmission) {
        setErrorMessage("");
        const archiveBytes = await zipGameBuildFiles(buildFilesForSubmission);
        if (archiveBytes.byteLength > maxZipBytes) {
          throw new Error(`The packaged game ZIP must be no larger than ${Math.floor(maxZipBytes / (1024 * 1024))} MB.`);
        }
        const archiveBuffer = new ArrayBuffer(archiveBytes.byteLength);
        new Uint8Array(archiveBuffer).set(archiveBytes);
        const archive = new File([archiveBuffer], "game-build.zip", { type: "application/zip" });

        setSubmitStep("ticket");
        const { response: ticketResponse, body: rawTicket } = await fetchJsonWithTimeout(
          "/api/game-submissions/upload-url",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ fileName: archive.name, fileSize: archive.size, turnstileToken: token, website }),
          },
          { timeoutMs: 20_000, timeoutMessage: "The secure upload ticket took too long to prepare. Check your connection and retry." },
        );
        const ticket = (rawTicket ?? {}) as ApiResponse;
        if (!ticketResponse.ok || !ticket.path || !ticket.token || !ticket.bucket) {
          throw new Error(ticket.error || "A secure upload could not be prepared.");
        }
        if (ticket.maximumBytes && archive.size > ticket.maximumBytes) {
          throw new Error(`The packaged game ZIP must be no larger than ${Math.floor(ticket.maximumBytes / (1024 * 1024))} MB.`);
        }

        setSubmitStep("uploading");
        await uploadSignedArchiveWithTimeout({
          supabaseUrl,
          supabaseAnonKey,
          bucket: ticket.bucket,
          path: ticket.path,
          token: ticket.token,
          archive,
        });

        buildObjectPath = ticket.path;
        setTurnstileToken("");
        setTurnstileResetNonce((current) => current + 1);
      }

      setSubmitStep("submitting");
      const { response: submitResponse, body: rawResult } = await fetchJsonWithTimeout(
        "/api/game-submissions",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
          draftId: draftId || undefined,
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
          adsPolicyConfirmed,
          turnstileToken: sourceType === "hosted" ? token : "",
          website,
        }),
        },
        { timeoutMs: 20_000, timeoutMessage: "The submission service took too long to respond. Check your developer dashboard before retrying to avoid sending a duplicate." },
      );
      const result = (rawResult ?? {}) as ApiResponse;
      if (!submitResponse.ok || !result.id) throw new Error(result.error || "Your submission could not be saved.");
      const serverRemovedAdScripts = typeof result.removedAdScripts === "number" && Number.isSafeInteger(result.removedAdScripts) && result.removedAdScripts > 0
        ? result.removedAdScripts
        : 0;
      setRemovedAdScriptCount(sourceType === "hosted" ? 0 : builderRemovedAdScripts + autoRemovedAdScripts + serverRemovedAdScripts);
      setSubmissionId(result.id);
      setTurnstileToken("");
      setTurnstileResetNonce((current) => current + 1);
      setBuildFiles(null);
      setDrafts((current) => current.filter((draft) => draft.id !== draftId));
      setDraftId("");
      setSelectedDraftId("");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Something went wrong. Please try again.");
      setTurnstileToken("");
      setTurnstileResetNonce((current) => current + 1);
    } finally {
      setBusy(false);
      setSubmitStep("idle");
    }
  }

  function selectSourceType(nextType: SourceType) {
    setSourceType(nextType);
    setRightsConfirmed(false);
    setAdsPolicyConfirmed(false);
    setHostedPreviewUrl("");
    setDraftError("");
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
            {removedAdScriptCount > 0 && <p>{removedAdScriptCount} standalone script tag{removedAdScriptCount === 1 ? " was" : "s were"} automatically removed from recognized third-party ad providers before review. Bundled or inline code is not rewritten.</p>}
            {submissionId !== "received" && <small>Reference: {submissionId.slice(0, 8)}</small>}
          </div>
        </div>
      ) : (
        <>
          <section className="submission-draft-tools" aria-label="Saved game submission drafts">
            <div><strong>Private drafts</strong><p>Save your listing details and edited build, then return later. Draft previews stay private.</p></div>
            <div className="submission-draft-actions">
              {drafts.length > 0 && (
                <>
                  <label className="submission-draft-select">
                    <span>Saved draft</span>
                    <select value={selectedDraftId} onChange={(event) => setSelectedDraftId(event.currentTarget.value)} disabled={draftBusy || draftListBusy}>
                      <option value="">Choose a saved draft</option>
                      {drafts.map((draft) => <option key={draft.id} value={draft.id}>{draft.title || "Untitled draft"} · {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(draft.updatedAt))}</option>)}
                    </select>
                  </label>
                  <button className="button button-quiet" type="button" onClick={() => void loadSavedDraft()} disabled={!selectedDraftId || draftBusy || draftListBusy}>
                    {draftBusy ? <LoaderCircle className="submission-spinner" size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />} Load draft
                  </button>
                  <button className="button button-quiet submission-draft-delete" type="button" onClick={() => void deleteSavedDraft()} disabled={!selectedDraftId || draftBusy || draftListBusy}>
                    <Trash2 size={14} aria-hidden="true" /> Delete draft
                  </button>
                </>
              )}
              <button className="button button-quiet" type="button" onClick={() => void refreshDraftList()} disabled={draftListBusy || draftBusy}>
                <RefreshCw size={14} aria-hidden="true" /> {draftListBusy ? "Checking drafts…" : "Refresh drafts"}
              </button>
              {draftId && <button className="button button-quiet" type="button" onClick={startNewDraft} disabled={draftBusy || busy}>Start a new draft</button>}
              <button className="button button-primary" type="button" onClick={() => void saveDraft()} disabled={draftBusy || busy}>
                {draftBusy ? <LoaderCircle className="submission-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />} {draftBusy ? "Saving draft…" : draftId ? "Save changes" : "Save draft"}
              </button>
            </div>
            {draftError && <p className="submission-draft-error" role="alert">{draftError}</p>}
            {draftMessage && <p className="submission-draft-success" role="status">{draftMessage}</p>}
          </section>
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
              <select name="genre" required value={genre} onChange={(event) => { setGenre(event.currentTarget.value); setRightsConfirmed(false); setAdsPolicyConfirmed(false); }}>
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
              <input name="controls" type="text" maxLength={120} value={controls} onChange={(event) => setControls(event.currentTarget.value)} placeholder="Arrow keys, touch, mouse…" />
            </label>
            <label className="form-field form-field-wide">
              <span>Short tagline <small>Optional</small></span>
              <input name="kicker" type="text" maxLength={110} value={kicker} onChange={(event) => setKicker(event.currentTarget.value)} placeholder="A one-line reason to play" />
            </label>
            <label className="form-field form-field-wide">
              <span>Game description <i>*</i></span>
              <textarea name="description" required minLength={20} maxLength={240} rows={4} value={description} onChange={(event) => setDescription(event.currentTarget.value)} placeholder="What do players do, and what makes the game fun?" />
              <small>20–240 characters. Keep it original and useful to players.</small>
            </label>
            <label className="form-field form-field-wide">
              <span>Artwork URL <small>Optional</small></span>
              <input name="coverUrl" type="url" maxLength={2048} value={coverUrl} onChange={(event) => setCoverUrl(event.currentTarget.value)} placeholder="https://… (use artwork you have rights to)" />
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
              <span><strong>Build in PlayThox</strong><small>Start from a small HTML/CSS/JS game—no ZIP or host required.</small></span>
            </label>
          </fieldset>

          {sourceType === "hosted" ? (
            <label className="form-field form-field-wide source-input-field">
              <span>Playable game URL <i>*</i></span>
              <input name="sourceUrl" type="url" required maxLength={2048} value={sourceUrl} placeholder="https://games.yourstudio.com/my-game/" onChange={(event) => { setSourceUrl(event.currentTarget.value); setHostedPreviewUrl(""); setRightsConfirmed(false); setAdsPolicyConfirmed(false); }} />
              <button className="button button-quiet hosted-game-preview-button" type="button" onClick={previewHostedGame} disabled={!sourceUrl.trim()}>Preview hosted game</button>
              <small>The URL must allow embedding from PlayThox. We&apos;ll also preview it in a restrictive sandbox.</small>
            </label>
          ) : (
            <Html5GameBuilder
              title={gameTitle.trim() || "your game"}
              files={buildFiles}
              previewId="new-game-sandbox-preview"
              disabled={busy}
              allowStarter={sourceType === "code"}
              onBuildReplaced={() => setBuilderRemovedAdScripts(0)}
              onAdScriptsRemoved={(count) => setBuilderRemovedAdScripts((current) => current + count)}
              onFilesChange={(nextFiles) => {
                setBuildFiles(nextFiles);
                setRightsConfirmed(false);
                setAdsPolicyConfirmed(false);
              }}
            />
          )}
          {sourceType === "hosted" && hostedPreviewUrl && (
            <HostedGamePreview title={`${gameTitle.trim() || "Game"} hosted draft`} url={hostedPreviewUrl} onClose={() => setHostedPreviewUrl("")} />
          )}

          <label className="rights-confirmation">
            <input name="adsPolicyConfirmed" type="checkbox" required checked={adsPolicyConfirmed} onChange={(event) => setAdsPolicyConfirmed(event.currentTarget.checked)} />
            <span>I confirm this game contains no third-party ad-network code or ad SDKs. The exact first-party PlayThox SDK URL (https://gamez-psi.vercel.app/sdk/v1.js) is the only first-party SDK URL allowlisted and is preserved for checkpoint saves, multiplayer, and PlayThox house-promotion breaks. Uploaded builds are scanned for recognized third-party providers; hosted URLs are reviewed manually.</span>
          </label>
          <div className="submission-privacy-note"><span>Signed public games may display labelled first-party PlayThox promotions. These are not paid ads or developer revenue and require no per-title opt-in.</span></div>

          <label className="rights-confirmation">
            <input name="rightsConfirmed" type="checkbox" required checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.currentTarget.checked)} />
            <span>I have authority to submit this game and its artwork, and can provide proof of the necessary rights. I understand this grants PlayThox permission to review the submission only; publication and monetization require a separate written agreement.</span>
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
            <p aria-live="polite">{busy
              ? submitStep === "preparing" ? "Packaging your HTML5 build locally…" : submitStep === "ticket" ? "Preparing a secure, private upload link…" : submitStep === "uploading" ? "Uploading the private ZIP to Supabase… Large builds may take a minute." : "Saving your submission to the review queue…"
              : "Submissions are reviewed manually. Sending the form does not grant a publishing license."}</p>
            <button className="button button-primary submission-submit" type="submit" disabled={busy || !authReady}>
              {busy ? <><LoaderCircle size={16} className="submission-spinner" aria-hidden="true" /> {submitStep === "preparing" ? "Preparing build…" : submitStep === "ticket" ? "Preparing upload…" : submitStep === "uploading" ? "Uploading ZIP…" : "Sending…"}</> : !authReady ? "Checking account…" : <>Send for review <ArrowUpRight size={16} aria-hidden="true" /></>}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
