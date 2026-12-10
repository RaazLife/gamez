"use client";

import { useEffect, useState } from "react";
import { Archive, Eye, LoaderCircle, Save } from "lucide-react";
import { Html5GameBuilder } from "@/components/html5-game-builder";
import { useDeveloperAuth } from "@/components/player-auth";
import { HostedGamePreview } from "@/components/game-build-preview";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import { importGameZip, zipGameBuildFiles } from "@/lib/game-builder";
import type { BuildFiles } from "@/lib/game-build-preview";

type DeveloperBuildEditorProps = {
  game: { id: string; slug: string; title: string; sourceType: "hosted" | "uploaded"; currentVersionNumber: number };
  onComplete: (message: string) => void;
  onCancel: () => void;
};

type UploadTicket = { error?: string; path?: string; token?: string; bucket?: string };

export function DeveloperBuildEditor({ game, onComplete, onCancel }: DeveloperBuildEditorProps) {
  const { client } = useDeveloperAuth();
  const [files, setFiles] = useState<BuildFiles | null>(null);
  const [submissionType, setSubmissionType] = useState<"hosted" | "uploaded">(game.sourceType);
  const [hostedUrl, setHostedUrl] = useState("");
  const [hostedPreviewUrl, setHostedPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingCurrentBuild, setLoadingCurrentBuild] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    if (game.sourceType !== "uploaded") return;
    let active = true;
    async function loadCurrentBuild() {
      setLoadingCurrentBuild(true);
      setStatusMessage(`Loading the uploaded source for live version ${game.currentVersionNumber}…`);
      setErrorMessage("");
      try {
        const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/versions/latest-archive`, { cache: "no-store" });
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error || "The current uploaded build could not be loaded.");
        }
        const archive = new File([await response.arrayBuffer()], `${game.slug}-version-${game.currentVersionNumber}.zip`, { type: "application/zip" });
        const imported = await importGameZip(archive);
        if (active) {
          setFiles(imported);
          setStatusMessage(`Loaded ${Object.keys(imported).length} source files from live version ${game.currentVersionNumber}. Edit the draft and submit it for review.`);
        }
      } catch (error) {
        if (active) {
          setStatusMessage("");
          setErrorMessage(error instanceof Error ? error.message : "The current uploaded build could not be loaded.");
        }
      } finally {
        if (active) setLoadingCurrentBuild(false);
      }
    }
    void loadCurrentBuild();
    return () => { active = false; };
  }, [game.currentVersionNumber, game.id, game.slug, game.sourceType]);

  function updateSubmissionType(nextType: "hosted" | "uploaded") {
    setSubmissionType(nextType);
    setRightsConfirmed(false);
    setHostedPreviewUrl("");
    setErrorMessage("");
    setStatusMessage("");
  }

  function resolveHostedUrl() {
    try {
      const configuredOrigin = new URL(siteUrl).origin;
      const safeUrl = safeGameLaunchUrl(hostedUrl, configuredOrigin);
      if (!safeUrl || isGamezOrigin(safeUrl, [configuredOrigin, window.location.origin])) {
        throw new Error("Use a public HTTPS game URL on a separate host, not the Gamez site origin.");
      }
      return safeUrl;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Use a public HTTPS")) throw error;
      throw new Error("The Gamez site URL is not configured safely.");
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

  async function submitVersion() {
    if (!client || busy || !rightsConfirmed) return;
    if (submissionType === "uploaded" && (!files || !Object.hasOwn(files, "index.html"))) return;
    if (submissionType === "hosted" && !hostedUrl.trim()) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage(submissionType === "hosted" ? "Verifying the hosted game URL…" : "Packaging this build…");
    try {
      if (submissionType === "hosted") {
        const sourceUrl = resolveHostedUrl();
        const response = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/versions`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sourceUrl, rightsConfirmed }),
          cache: "no-store",
        });
        const result = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) throw new Error(result.error || "The hosted version could not be sent for review.");
        onComplete(`“${game.title}” hosted version update submitted for review. The existing listing stays live until a reviewer approves and separately releases it.`);
        return;
      }

      const zipBytes = await zipGameBuildFiles(files as BuildFiles);
      const archiveBuffer = new ArrayBuffer(zipBytes.byteLength);
      new Uint8Array(archiveBuffer).set(zipBytes);
      const archive = new File([archiveBuffer], `${game.slug}-update.zip`, { type: "application/zip" });
      const ticketResponse = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/versions/upload-url`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fileName: archive.name, fileSize: archive.size }),
        cache: "no-store",
      });
      const ticket = await ticketResponse.json().catch(() => ({})) as UploadTicket;
      if (!ticketResponse.ok || !ticket.path || !ticket.token || !ticket.bucket) {
        throw new Error(ticket.error || "A private upload could not be prepared.");
      }
      const { error: uploadError } = await client.storage
        .from(ticket.bucket)
        .uploadToSignedUrl(ticket.path, ticket.token, archive, { contentType: "application/zip", upsert: false });
      if (uploadError) throw new Error("The private build upload did not finish. Please retry.");

      const submitResponse = await fetch(`/api/developers/games/${encodeURIComponent(game.id)}/versions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ buildObjectPath: ticket.path, rightsConfirmed }),
        cache: "no-store",
      });
      const result = await submitResponse.json().catch(() => ({})) as { error?: string; id?: string };
      if (!submitResponse.ok) throw new Error(result.error || "The version update could not be sent for review.");
      onComplete(`“${game.title}” version update submitted for private review. The live game stays unchanged until a reviewer approves and separately releases it.`);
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

  return (
    <section className="developer-build-editor" aria-label={`Version update editor for ${game.title}`}>
      <div className="developer-build-editor-heading">
        <div>
          <span className="article-index">VERSION UPDATE · PRIVATE REVIEW</span>
          <h5>{submissionType === "hosted" ? "Preview a hosted update before you submit." : "Import and edit a build before review."}</h5>
          <p>{submissionType === "hosted"
            ? "Enter the new public HTTPS game URL. The current listing remains unchanged while the update is reviewed."
            : <>The latest released Gamez ZIP is loaded automatically when available. Edit its HTML, CSS, and JavaScript or import a different ZIP/folder; the live listing stays untouched during review.</>}</p>
        </div>
        <button className="button button-quiet" type="button" onClick={onCancel} disabled={busy}>Close</button>
      </div>

      <div className="developer-build-mode-toggle" role="group" aria-label="Choose how to submit the version update">
        <button className={submissionType === "uploaded" ? "developer-build-mode-active" : ""} type="button" aria-pressed={submissionType === "uploaded"} onClick={() => updateSubmissionType("uploaded")} disabled={busy}><Archive size={14} aria-hidden="true" /> Import ZIP / folder</button>
        <button className={submissionType === "hosted" ? "developer-build-mode-active" : ""} type="button" aria-pressed={submissionType === "hosted"} onClick={() => updateSubmissionType("hosted")} disabled={busy}>Hosted URL</button>
      </div>

      {submissionType === "uploaded" && loadingCurrentBuild && <p className="developer-build-current-loading" role="status"><LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> Loading live version {game.currentVersionNumber} source files…</p>}
      {submissionType === "uploaded" ? (
        <Html5GameBuilder
          title={game.title}
          files={files}
          onFilesChange={(nextFiles) => {
            setFiles(nextFiles);
            setRightsConfirmed(false);
          }}
          previewId={`version-preview-${game.id}`}
          disabled={busy || loadingCurrentBuild}
          allowStarter={false}
        />
      ) : (
        <label className="developer-build-hosted-field">
          <span>New public HTTPS game URL</span>
          <input type="url" value={hostedUrl} onChange={(event) => { setHostedUrl(event.currentTarget.value); setHostedPreviewUrl(""); setRightsConfirmed(false); }} disabled={busy} maxLength={2048} placeholder="https://your-host.example/game/" />
          <small>Use a separate public host, not the Gamez site origin. Your current version stays live until review and a separate release approval.</small>
        </label>
      )}

      {errorMessage && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{statusMessage}</p>}
      {canSubmit && (
        <label className="developer-version-rights">
          <input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.currentTarget.checked)} disabled={busy} />
          <span>I own or have permission to submit this version, including its code and assets, for Gamez review.</span>
        </label>
      )}
      <div className="developer-build-editor-actions">
        {submissionType === "hosted" && (
          <button className="button button-quiet" type="button" onClick={openHostedPreview} disabled={!hostedUrl.trim() || busy}><Eye size={14} aria-hidden="true" /> {hostedPreviewUrl ? "Refresh preview" : "Preview hosted URL"}</button>
        )}
        <button className="button button-primary" type="button" onClick={() => void submitVersion()} disabled={!canSubmit || !rightsConfirmed || busy}>
          {busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {busy ? "Preparing update…" : "Submit version for review"}
        </button>
      </div>
      <p className="developer-build-editor-note">{submissionType === "uploaded"
        ? "Your uploaded ZIP is editable in the browser builder, and each approved release remains in version history. Preview links are private to anyone you share them with and expire after 30 days."
        : "The hosted preview runs in a sandbox without Gamez account credentials. Some hosts block framing; review the URL and the final hosted build before submitting."}</p>

      {submissionType === "hosted" && hostedPreviewUrl && (
        <HostedGamePreview title={`${game.title} draft`} url={hostedPreviewUrl} onClose={() => setHostedPreviewUrl("")} />
      )}
    </section>
  );
}
