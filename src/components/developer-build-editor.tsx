"use client";

import { useEffect, useState } from "react";
import { Archive, Eye, LoaderCircle, Save } from "lucide-react";
import { Html5GameBuilder } from "@/components/html5-game-builder";
import { useDeveloperAuth } from "@/components/player-auth";
import { HostedGamePreview } from "@/components/game-build-preview";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import { findThirdPartyAdCode, importGameZip, removeRecognizedExternalAdScripts, zipGameBuildFiles } from "@/lib/game-builder";
import { fetchBodyWithTimeout, fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";
import { uploadSignedArchiveWithTimeout } from "@/lib/upload-signed-archive";
import type { BuildFiles } from "@/lib/game-build-preview";

type DeveloperBuildEditorProps = {
  game: { id: string; slug: string; title: string; sourceType: "hosted" | "uploaded"; currentVersionNumber: number };
  onComplete: (message: string) => void;
  onCancel: () => void;
};

type UploadTicket = { error?: string; path?: string; token?: string; bucket?: string; maximumBytes?: number };
type VersionDraft = {
  id: string;
  sourceType: "hosted" | "uploaded";
  buildMethod: "hosted_url" | "code_editor" | "zip_upload";
  sourceUrl: string | null;
  uploadedFileName: string | null;
  hasBuild: boolean;
  updatedAt: string;
};
type DraftApiResponse = { error?: string; draft?: VersionDraft; drafts?: VersionDraft[] };
type VersionApiResponse = { error?: string; id?: string; removedAdScripts?: number };

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const maxZipBytes = 50 * 1024 * 1024;

async function downloadBuildFiles(url: string, fileName: string, signal: AbortSignal) {
  const { response, body } = await fetchBodyWithTimeout(
    url,
    { cache: "no-store", signal },
    async (archiveResponse) => archiveResponse.ok ? archiveResponse.arrayBuffer() : archiveResponse.json().catch(() => ({})),
    { timeoutMs: 60_000, timeoutMessage: "The private ZIP took too long to load. Check your connection and retry." },
  );
  if (!response.ok) throw new Error((body as { error?: string }).error || "The uploaded build could not be loaded.");
  return importGameZip(new File([body as ArrayBuffer], fileName, { type: "application/zip" }));
}

export function DeveloperBuildEditor({ game, onComplete, onCancel }: DeveloperBuildEditorProps) {
  const { client, user } = useDeveloperAuth();
  const [files, setFiles] = useState<BuildFiles | null>(null);
  const [submissionType, setSubmissionType] = useState<"hosted" | "uploaded">(game.sourceType);
  const [hostedUrl, setHostedUrl] = useState("");
  const [hostedPreviewUrl, setHostedPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [draftId, setDraftId] = useState("");
  const [loadingCurrentBuild, setLoadingCurrentBuild] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [adsPolicyConfirmed, setAdsPolicyConfirmed] = useState(false);
  const [builderRemovedAdScripts, setBuilderRemovedAdScripts] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    if (!client || !user?.id) return;
    const controller = new AbortController();
    let active = true;

    async function loadCurrentBuild() {
      setLoadingCurrentBuild(true);
      try {
        const imported = await downloadBuildFiles(
          `/api/developers/games/${encodeURIComponent(game.id)}/versions/latest-archive`,
          `${game.slug}-version-${game.currentVersionNumber}.zip`,
          controller.signal,
        );
        if (active) {
          setFiles(imported);
          setStatusMessage(`Loaded ${Object.keys(imported).length} files from live version ${game.currentVersionNumber}. Edit or preview the private draft before submitting.`);
        }
      } catch (error) {
        if (active && !controller.signal.aborted) {
          setStatusMessage("");
          setErrorMessage(error instanceof Error ? error.message : "The current uploaded build could not be loaded.");
        }
      } finally {
        if (active) setLoadingCurrentBuild(false);
      }
    }

    async function initializeEditor() {
      let draft: VersionDraft | null = null;
      try {
        const { response, body: rawBody } = await fetchJsonWithTimeout(
          `/api/developers/submission-drafts?kind=version_update&targetGameId=${encodeURIComponent(game.id)}`,
          { cache: "no-store", signal: controller.signal },
          { timeoutMs: 12_000, timeoutMessage: "Saved version drafts could not be checked in time. You can still edit the live build and retry." },
        );
        const body = (rawBody ?? {}) as DraftApiResponse;
        if (!response.ok) throw new Error(body.error || "Could not check saved version drafts.");
        draft = Array.isArray(body.drafts) ? body.drafts[0] ?? null : null;
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        setErrorMessage(error instanceof Error ? error.message : "Could not check saved version drafts.");
      }
      if (!active || controller.signal.aborted) return;

      if (draft) {
        setDraftId(draft.id);
        setSubmissionType(draft.sourceType);
        setHostedUrl(draft.sourceUrl ?? "");
        if (draft.sourceType === "uploaded" && draft.hasBuild) {
          setLoadingCurrentBuild(true);
          try {
            const imported = await downloadBuildFiles(
              `/api/developers/submission-drafts/${encodeURIComponent(draft.id)}/archive`,
              draft.uploadedFileName || `${game.slug}-version-draft.zip`,
              controller.signal,
            );
            if (active) {
              setFiles(imported);
              setStatusMessage(`Restored your saved version draft (${Object.keys(imported).length} files). Preview the build before submitting it.`);
            }
          } catch (error) {
            if (active && !controller.signal.aborted) {
              setErrorMessage(error instanceof Error ? error.message : "The saved version build could not be loaded.");
              if (game.sourceType === "uploaded") await loadCurrentBuild();
            }
          } finally {
            if (active) setLoadingCurrentBuild(false);
          }
        } else if (draft.sourceType === "uploaded" && game.sourceType === "uploaded") {
          await loadCurrentBuild();
          if (active && !controller.signal.aborted) {
            setStatusMessage("Saved draft details restored; the live build is loaded below. Save again after editing to attach it to the draft.");
          }
        } else {
          setStatusMessage(draft.sourceType === "hosted"
            ? "Restored your saved hosted version draft. Preview the URL or continue editing it."
            : "Restored your saved draft. Import an HTML5 ZIP to preview and submit an uploaded build.");
        }
      } else if (game.sourceType === "uploaded") {
        await loadCurrentBuild();
      } else {
        setStatusMessage("No saved version draft yet. Enter a new hosted URL or switch to an uploaded build.");
      }
      if (active) setInitializing(false);
    }

    void Promise.resolve().then(() => {
      if (!active || controller.signal.aborted) return;
      setInitializing(true);
      setFiles(null);
      setBuilderRemovedAdScripts(0);
      setDraftId("");
      setHostedUrl("");
      setHostedPreviewUrl("");
      setRightsConfirmed(false);
      setAdsPolicyConfirmed(false);
      setErrorMessage("");
      setStatusMessage("Checking for a saved version draft…");
      void initializeEditor();
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, game.currentVersionNumber, game.id, game.slug, game.sourceType, user?.id]);

  function updateSubmissionType(nextType: "hosted" | "uploaded") {
    setSubmissionType(nextType);
    setRightsConfirmed(false);
    setAdsPolicyConfirmed(false);
    setHostedPreviewUrl("");
    setErrorMessage("");
    setStatusMessage("");
  }

  function resolveHostedUrl() {
    try {
      const configuredOrigin = new URL(siteUrl).origin;
      const safeUrl = safeGameLaunchUrl(hostedUrl, configuredOrigin);
      if (!safeUrl || isGamezOrigin(safeUrl, [configuredOrigin, window.location.origin])) {
        throw new Error("Use a public HTTPS game URL on a separate host, not the PlayThox site origin.");
      }
      return safeUrl;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Use a public HTTPS")) throw error;
      throw new Error("The PlayThox site URL is not configured safely.");
    }
  }

  function openHostedPreview() {
    try {
      setHostedPreviewUrl(resolveHostedUrl());
      setErrorMessage("");
      setStatusMessage("");
    } catch (error) {
      setHostedPreviewUrl("");
      setErrorMessage(error instanceof Error ? error.message : "This hosted URL could not be previewed.");
    }
  }

  async function saveVersionDraft() {
    if (!client || busy || draftBusy || initializing) return;
    setDraftBusy(true);
    setErrorMessage("");
    setStatusMessage("Saving a private version draft…");
    try {
      let buildObjectPath = "";
      if (submissionType === "uploaded") {
        if (!files || !Object.hasOwn(files, "index.html")) {
          throw new Error("Load the current build or import an HTML5 ZIP before saving an uploaded version draft.");
        }
        const zipBytes = await zipGameBuildFiles(files);
        if (zipBytes.byteLength > maxZipBytes) throw new Error("The packaged build exceeds the 50 MB upload limit.");
        const archiveBuffer = new ArrayBuffer(zipBytes.byteLength);
        new Uint8Array(archiveBuffer).set(zipBytes);
        const archive = new File([archiveBuffer], `${game.slug}-version-draft.zip`, { type: "application/zip" });
        const { response: ticketResponse, body: rawTicket } = await fetchJsonWithTimeout(
          "/api/developers/submission-drafts/upload-url",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ fileName: archive.name, fileSize: archive.size }),
          },
          { timeoutMs: 20_000, timeoutMessage: "A private draft upload link took too long to prepare. Please retry." },
        );
        const ticket = (rawTicket ?? {}) as UploadTicket;
        if (!ticketResponse.ok || !ticket.path || !ticket.token || !ticket.bucket) {
          throw new Error(ticket.error || "A private draft upload could not be prepared.");
        }
        if (ticket.maximumBytes && archive.size > ticket.maximumBytes) {
          throw new Error(`The version draft ZIP must be no larger than ${Math.floor(ticket.maximumBytes / (1024 * 1024))} MB.`);
        }
        setStatusMessage("Uploading the private version draft ZIP… Large builds may take a minute.");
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

      const { response, body: rawBody } = await fetchJsonWithTimeout(
        "/api/developers/submission-drafts",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: draftId || undefined,
            kind: "version_update",
            targetPublishedGameId: game.id,
            sourceType: submissionType,
            buildMethod: submissionType === "hosted" ? "hosted_url" : "zip_upload",
            sourceUrl: submissionType === "hosted" ? hostedUrl.trim() : "",
            buildObjectPath,
          }),
        },
        { timeoutMs: 20_000, timeoutMessage: "The version draft could not be saved in time. Your edits remain here; retry when the service is available." },
      );
      const body = (rawBody ?? {}) as DraftApiResponse;
      if (!response.ok || !body.draft) throw new Error(body.error || "Could not save the version draft.");
      setDraftId(body.draft.id);
      setStatusMessage(`Version draft saved privately${body.draft.updatedAt ? ` · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(body.draft.updatedAt))}` : ""}. Preview it before sending it for review.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not save the version draft.");
      setStatusMessage("");
    } finally {
      setDraftBusy(false);
    }
  }

  async function submitVersion() {
    if (!client || busy || draftBusy || initializing || !rightsConfirmed || !adsPolicyConfirmed) return;
    if (submissionType === "uploaded" && (!files || !Object.hasOwn(files, "index.html"))) return;
    if (submissionType === "hosted" && !hostedUrl.trim()) return;
    let filesForSubmission = files;
    let autoRemovedAdScripts = 0;
    if (submissionType === "uploaded" && files) {
      const sanitized = removeRecognizedExternalAdScripts(files);
      filesForSubmission = sanitized.files;
      autoRemovedAdScripts = sanitized.removed.length;
      if (autoRemovedAdScripts > 0) {
        setFiles(sanitized.files);
        setStatusMessage(`Automatically removed ${autoRemovedAdScripts} recognized external ad script${autoRemovedAdScripts === 1 ? "" : "s"}; testing the cleaned build before submission…`);
      }
      const adFindings = findThirdPartyAdCode(sanitized.files);
      if (adFindings.length > 0) {
        const detectedPaths = [...new Set(adFindings.map((finding) => finding.path).filter((path): path is string => Boolean(path)))];
        setErrorMessage(`Potential third-party ad code remains in ${detectedPaths.join(", ")}. PlayThox removes standalone recognized provider script tags, but bundled, inline, or dynamic code must be removed by the developer.`);
        return;
      }
    }
    setBusy(true);
    setErrorMessage("");
    setStatusMessage(submissionType === "hosted" ? "Checking the hosted update…" : "Packaging this build locally…");
    try {
      if (submissionType === "hosted") {
        const sourceUrl = resolveHostedUrl();
        const { response, body: rawBody } = await fetchJsonWithTimeout(
          `/api/developers/games/${encodeURIComponent(game.id)}/versions`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sourceUrl, rightsConfirmed, adsPolicyConfirmed, draftId: draftId || undefined }),
            cache: "no-store",
          },
          { timeoutMs: 20_000, timeoutMessage: "The version request took too long. Check your developer dashboard before retrying." },
        );
        const result = (rawBody ?? {}) as VersionApiResponse;
        if (!response.ok || !result.id) throw new Error(result.error || "The hosted version could not be sent for review.");
        onComplete(`“${game.title}” hosted version update submitted for review. The existing listing stays live until a reviewer approves and separately releases it.`);
        return;
      }

      const zipBytes = await zipGameBuildFiles(filesForSubmission as BuildFiles);
      if (zipBytes.byteLength > maxZipBytes) throw new Error("The packaged build exceeds the 50 MB upload limit.");
      const archiveBuffer = new ArrayBuffer(zipBytes.byteLength);
      new Uint8Array(archiveBuffer).set(zipBytes);
      const archive = new File([archiveBuffer], `${game.slug}-update.zip`, { type: "application/zip" });
      setStatusMessage("Preparing a secure, private upload link…");
      const { response: ticketResponse, body: rawTicket } = await fetchJsonWithTimeout(
        `/api/developers/games/${encodeURIComponent(game.id)}/versions/upload-url`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fileName: archive.name, fileSize: archive.size }),
          cache: "no-store",
        },
        { timeoutMs: 20_000, timeoutMessage: "The secure upload ticket took too long to prepare. Check your connection and retry." },
      );
      const ticket = (rawTicket ?? {}) as UploadTicket;
      if (!ticketResponse.ok || !ticket.path || !ticket.token || !ticket.bucket) {
        throw new Error(ticket.error || "A private upload could not be prepared.");
      }
      if (ticket.maximumBytes && archive.size > ticket.maximumBytes) {
        throw new Error(`The update ZIP must be no larger than ${Math.floor(ticket.maximumBytes / (1024 * 1024))} MB.`);
      }
      setStatusMessage("Uploading your private version ZIP… Large builds may take a minute.");
      await uploadSignedArchiveWithTimeout({
        supabaseUrl,
        supabaseAnonKey,
        bucket: ticket.bucket,
        path: ticket.path,
        token: ticket.token,
        archive,
      });

      setStatusMessage("Saving your version update to the private review queue…");
      const { response: submitResponse, body: rawResult } = await fetchJsonWithTimeout(
        `/api/developers/games/${encodeURIComponent(game.id)}/versions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ buildObjectPath: ticket.path, rightsConfirmed, adsPolicyConfirmed, draftId: draftId || undefined }),
          cache: "no-store",
        },
        { timeoutMs: 20_000, timeoutMessage: "The version request took too long. Check your developer dashboard before retrying." },
      );
      const result = (rawResult ?? {}) as VersionApiResponse;
      if (!submitResponse.ok || !result.id) throw new Error(result.error || "The version update could not be sent for review.");
      const serverRemovedAdScripts = typeof result.removedAdScripts === "number" && Number.isSafeInteger(result.removedAdScripts) && result.removedAdScripts > 0
        ? result.removedAdScripts
        : 0;
      const removedAdScriptCount = builderRemovedAdScripts + autoRemovedAdScripts + serverRemovedAdScripts;
      onComplete(`“${game.title}” version update submitted for private review.${removedAdScriptCount > 0 ? ` PlayThox automatically removed ${removedAdScriptCount} recognized external ad script tag${removedAdScriptCount === 1 ? "" : "s"}.` : ""} The live game stays unchanged until a reviewer approves and separately releases it.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not submit this version update.");
      setStatusMessage("");
    } finally {
      setBusy(false);
    }
  }

  const canSubmit = submissionType === "hosted"
    ? Boolean(hostedUrl.trim())
    : Boolean(files && Object.hasOwn(files, "index.html"));
  const canSaveDraft = submissionType === "hosted" || Boolean(files && Object.hasOwn(files, "index.html"));

  return (
    <section className="developer-build-editor" aria-label={`Version update editor for ${game.title}`}>
      <div className="developer-build-editor-heading">
        <div>
          <span className="article-index">VERSION UPDATE · PRIVATE REVIEW</span>
          <h5>{submissionType === "hosted" ? "Preview a hosted update before you submit." : "Import and edit a build before review."}</h5>
          <p>{submissionType === "hosted"
            ? "Enter the new public HTTPS game URL. The current listing remains unchanged while the update is reviewed."
            : <>The latest released PlayThox ZIP is loaded automatically when available. Edit its HTML, CSS, and JavaScript or import a different ZIP/folder; the live listing stays untouched during review.</>}</p>
        </div>
        <button className="button button-quiet" type="button" onClick={onCancel} disabled={busy || draftBusy}>Close</button>
      </div>

      <div className="developer-build-mode-toggle" role="group" aria-label="Choose how to submit the version update">
        <button className={submissionType === "uploaded" ? "developer-build-mode-active" : ""} type="button" aria-pressed={submissionType === "uploaded"} onClick={() => updateSubmissionType("uploaded")} disabled={busy || draftBusy || initializing}><Archive size={14} aria-hidden="true" /> Import ZIP / folder</button>
        <button className={submissionType === "hosted" ? "developer-build-mode-active" : ""} type="button" aria-pressed={submissionType === "hosted"} onClick={() => updateSubmissionType("hosted")} disabled={busy || draftBusy || initializing}>Hosted URL</button>
      </div>

      {initializing && <p className="developer-build-current-loading" role="status"><LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> Checking saved version drafts…</p>}
      {submissionType === "uploaded" && loadingCurrentBuild && !initializing && <p className="developer-build-current-loading" role="status"><LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> Loading private build files…</p>}
      {submissionType === "uploaded" ? (
        <Html5GameBuilder
          title={game.title}
          files={files}
          onFilesChange={(nextFiles) => {
            setFiles(nextFiles);
            setRightsConfirmed(false);
            setAdsPolicyConfirmed(false);
          }}
          previewId={`version-preview-${game.id}`}
          disabled={busy || draftBusy || loadingCurrentBuild || initializing}
          allowStarter={false}
          onBuildReplaced={() => setBuilderRemovedAdScripts(0)}
          onAdScriptsRemoved={(count) => setBuilderRemovedAdScripts((current) => current + count)}
        />
      ) : (
        <label className="developer-build-hosted-field">
          <span>New public HTTPS game URL</span>
          <input type="url" value={hostedUrl} onChange={(event) => { setHostedUrl(event.currentTarget.value); setHostedPreviewUrl(""); setRightsConfirmed(false); setAdsPolicyConfirmed(false); }} disabled={busy || draftBusy || initializing} maxLength={2048} placeholder="https://your-host.example/game/" />
          <small>Use a separate public host, not the PlayThox site origin. Your current version stays live until review and a separate release approval.</small>
        </label>
      )}

      {errorMessage && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{statusMessage}</p>}
      {canSubmit && (
        <>
          <label className="developer-version-rights">
            <input type="checkbox" checked={adsPolicyConfirmed} onChange={(event) => setAdsPolicyConfirmed(event.currentTarget.checked)} disabled={busy || draftBusy || initializing} />
            <span>I confirm this version contains no third-party ad-network code or ad SDKs. The exact first-party PlayThox SDK URL (https://gamez-psi.vercel.app/sdk/v1.js) is the only first-party SDK URL allowlisted and is preserved for checkpoint saves, multiplayer, and PlayThox house-promotion breaks. Uploaded builds are scanned for recognized third-party providers; hosted URLs require manual review.</span>
          </label>
          <label className="developer-version-rights">
            <input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.currentTarget.checked)} disabled={busy || draftBusy || initializing} />
            <span>I own or have permission to submit this version, including its code and assets, for PlayThox review.</span>
          </label>
        </>
      )}
      <p className="developer-build-editor-note">All signed public listings may display labelled first-party PlayThox promotions; they are not paid ads or developer revenue and do not require per-title opt-in.</p>
      <div className="developer-build-editor-actions">
        {submissionType === "hosted" && (
          <button className="button button-quiet" type="button" onClick={openHostedPreview} disabled={!hostedUrl.trim() || busy || draftBusy || initializing}><Eye size={14} aria-hidden="true" /> {hostedPreviewUrl ? "Refresh preview" : "Preview hosted URL"}</button>
        )}
        <button className="button button-quiet" type="button" onClick={() => void saveVersionDraft()} disabled={!canSaveDraft || busy || draftBusy || initializing}>
          {draftBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {draftBusy ? "Saving draft…" : draftId ? "Save draft changes" : "Save private draft"}
        </button>
        <button className="button button-primary" type="button" onClick={() => void submitVersion()} disabled={!canSubmit || !rightsConfirmed || !adsPolicyConfirmed || busy || draftBusy || initializing}>
          {busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {busy ? "Preparing update…" : "Submit version for review"}
        </button>
      </div>
      <p className="developer-build-editor-note">{submissionType === "uploaded"
        ? "Your uploaded ZIP is editable in the browser builder, and each approved release remains in version history. Preview links are private to anyone you share them with and expire after 30 days."
        : "The hosted preview runs in a sandbox without PlayThox account credentials. Some hosts block framing; review the URL and the final hosted build before submitting."}</p>

      {submissionType === "hosted" && hostedPreviewUrl && (
        <HostedGamePreview title={`${game.title} draft`} url={hostedPreviewUrl} onClose={() => setHostedPreviewUrl("")} />
      )}
    </section>
  );
}
