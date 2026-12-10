"use client";

import { useRef, useState } from "react";
import { zip } from "fflate";
import { Archive, Eye, FileCode2, FolderOpen, LoaderCircle, Save } from "lucide-react";
import { usePlayerAuth } from "@/components/player-auth";
import { GameBuildPreview, HostedGamePreview } from "@/components/game-build-preview";
import { isGamezOrigin, safeGameLaunchUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import type { BuildFiles } from "@/lib/game-build-preview";

type EditorFile = { bytes: Uint8Array; text: string | null };
type DeveloperBuildEditorProps = {
  game: { id: string; slug: string; title: string; sourceType: "hosted" | "uploaded" };
  onComplete: (message: string) => void;
  onCancel: () => void;
};

type UploadTicket = { error?: string; path?: string; token?: string; bucket?: string; maximumBytes?: number };

const MAX_ZIP_BYTES = 50 * 1024 * 1024;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;
const editableExtensions = new Set(["html", "htm", "css", "js", "mjs", "json", "txt", "md", "xml", "svg", "webmanifest"]);
const forbiddenExtensions = /\.(?:exe|com|dll|so|dylib|bat|cmd|ps1|sh|bash|php\d*|cgi|py|rb|pl|jar|war|ear|class|msi|msix|appx|apk|ipa|app|dmg|pkg|scr|sys|pif|hta|vbs|vbe|deb|rpm|zip|zipx|7z|rar|tar|tgz|tbz2|txz|gz|bz2|xz|zst|lzma|lz4|cab|iso)$/i;

function extensionOf(path: string) {
  return path.slice(path.lastIndexOf(".") + 1).toLowerCase();
}

function isSafeBuildPath(path: string) {
  return path.length > 0 && path.length <= 1024 &&
    !path.startsWith("/") && !path.includes("\\") && !/[\u0000-\u001f\u007f%?#:]/.test(path) &&
    /^[A-Za-z0-9._ /()+,!$&;=@~'-]+$/.test(path) &&
    path.split("/").every((segment) => segment && segment !== "." && segment !== ".." && !segment.startsWith(".")) &&
    !forbiddenExtensions.test(path);
}

function zipBuild(files: Record<string, Uint8Array>) {
  return new Promise<Uint8Array>((resolve, reject) => {
    zip(files, { level: 3 }, (error, data) => error ? reject(error) : resolve(data));
  });
}

export function DeveloperBuildEditor({ game, onComplete, onCancel }: DeveloperBuildEditorProps) {
  const { client } = usePlayerAuth();
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Record<string, EditorFile>>({});
  const [selectedPath, setSelectedPath] = useState("");
  const [submissionType, setSubmissionType] = useState<"hosted" | "uploaded">(game.sourceType);
  const [hostedUrl, setHostedUrl] = useState("");
  const [hostedPreviewUrl, setHostedPreviewUrl] = useState("");
  const [previewFiles, setPreviewFiles] = useState<BuildFiles | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function readDirectory(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (selectedFiles.length === 0) return;
    setErrorMessage("");
    setStatusMessage("");
    setRightsConfirmed(false);
    setPreviewFiles(null);
    setPreviewOpen(false);

    try {
      if (selectedFiles.length > 300) throw new Error("Choose a folder with no more than 300 files.");
      const firstRelativePath = selectedFiles[0].webkitRelativePath || selectedFiles[0].name;
      const firstSegments = firstRelativePath.split("/");
      const rootPrefix = firstSegments.length > 1 ? `${firstSegments[0]}/` : "";
      let totalBytes = 0;
      const nextFiles: Record<string, EditorFile> = {};
      const seenPaths = new Set<string>();

      for (const file of selectedFiles) {
        const relativePath = file.webkitRelativePath || file.name;
        const path = rootPrefix && relativePath.startsWith(rootPrefix) ? relativePath.slice(rootPrefix.length) : relativePath;
        if (!isSafeBuildPath(path)) throw new Error(`This file path is hidden, unsupported, or unsafe: ${path}`);
        if (seenPaths.has(path.toLowerCase())) throw new Error(`The folder has duplicate file names: ${path}`);
        if (file.size > MAX_FILE_BYTES) throw new Error(`Each file must be 32 MB or smaller: ${path}`);
        totalBytes += file.size;
        if (totalBytes > MAX_TOTAL_BYTES) throw new Error("The folder expands to more than 120 MB.");
        seenPaths.add(path.toLowerCase());
        const bytes = new Uint8Array(await file.arrayBuffer());
        const editable = editableExtensions.has(extensionOf(path)) && file.size <= 2 * 1024 * 1024;
        nextFiles[path] = {
          bytes,
          text: editable ? new TextDecoder().decode(bytes) : null,
        };
      }

      if (!Object.hasOwn(nextFiles, "index.html")) throw new Error("Choose a game folder with index.html at its root.");
      setFiles(nextFiles);
      setSelectedPath("index.html");
      setStatusMessage(`${selectedFiles.length} files loaded. Edit text files, preview in a sandbox, or submit this folder as a private version update.`);
    } catch (error) {
      setFiles({});
      setSelectedPath("");
      setErrorMessage(error instanceof Error ? error.message : "This folder could not be opened.");
    }
  }

  function updateSelectedFile(text: string) {
    setFiles((current) => {
      const file = current[selectedPath];
      if (!file || file.text === null) return current;
      return {
        ...current,
        [selectedPath]: { bytes: new TextEncoder().encode(text), text },
      };
    });
    setPreviewFiles(null);
    setRightsConfirmed(false);
  }

  function updateSubmissionType(nextType: "hosted" | "uploaded") {
    setSubmissionType(nextType);
    setRightsConfirmed(false);
    setHostedPreviewUrl("");
    setPreviewOpen(false);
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

  function openPreview() {
    const snapshot = Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.bytes]));
    setPreviewFiles(snapshot);
    setPreviewVersion((current) => current + 1);
    setPreviewOpen(true);
  }

  async function submitVersion() {
    if (!client || busy || !rightsConfirmed) return;
    if (submissionType === "uploaded" && Object.keys(files).length === 0) return;
    if (submissionType === "hosted" && !hostedUrl.trim()) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage(submissionType === "hosted" ? "Verifying the hosted game URL…" : "Packaging this folder…");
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

      const build = Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.bytes]));
      const zipBytes = await zipBuild(build);
      if (zipBytes.byteLength < 1 || zipBytes.byteLength > MAX_ZIP_BYTES) {
        throw new Error("The ZIP must be no larger than 50 MB. Remove large assets and try again.");
      }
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

  const selectedFile = files[selectedPath];
  const orderedPaths = Object.keys(files).sort((left, right) => left.localeCompare(right));

  return (
    <section className="developer-build-editor" aria-label={`Version update editor for ${game.title}`}>
      <div className="developer-build-editor-heading">
        <div>
          <span className="article-index">VERSION UPDATE · PRIVATE REVIEW</span>
          <h5>{submissionType === "hosted" ? "Preview a hosted update before you submit." : "Edit a folder and preview before you submit."}</h5>
          <p>{submissionType === "hosted"
            ? "Enter the new public HTTPS game URL. The current listing remains unchanged while the update is reviewed."
            : <>Choose a game directory with <code>index.html</code> at its root. The live listing remains untouched while the new build is reviewed.</>}</p>
        </div>
        <button className="button button-quiet" type="button" onClick={onCancel} disabled={busy}>Close</button>
      </div>
      <div className="developer-build-mode-toggle" role="group" aria-label="Choose how to submit the version update">
        <button className={submissionType === "uploaded" ? "developer-build-mode-active" : ""} type="button" aria-pressed={submissionType === "uploaded"} onClick={() => updateSubmissionType("uploaded")} disabled={busy}><FolderOpen size={14} aria-hidden="true" /> Upload folder</button>
        <button className={submissionType === "hosted" ? "developer-build-mode-active" : ""} type="button" aria-pressed={submissionType === "hosted"} onClick={() => updateSubmissionType("hosted")} disabled={busy}>Hosted URL</button>
      </div>
      {submissionType === "uploaded" ? (
        <label className="developer-build-folder-picker">
          <FolderOpen size={16} aria-hidden="true" />
          <span>Choose game folder</span>
          <input
            ref={(node) => { folderInputRef.current = node; node?.setAttribute("webkitdirectory", ""); node?.setAttribute("directory", ""); }}
            type="file"
            multiple
            onChange={(event) => void readDirectory(event)}
            disabled={busy}
            aria-label="Choose game folder"
          />
        </label>
      ) : (
        <label className="developer-build-hosted-field">
          <span>New public HTTPS game URL</span>
          <input type="url" value={hostedUrl} onChange={(event) => { setHostedUrl(event.currentTarget.value); setHostedPreviewUrl(""); setRightsConfirmed(false); }} disabled={busy} maxLength={2048} placeholder="https://your-host.example/game/" />
          <small>Use a separate public host, not the Gamez site origin. Your current version stays live until review and a separate release approval.</small>
        </label>
      )}

      {submissionType === "uploaded" && Object.keys(files).length > 0 && (
        <div className="developer-build-editor-workspace">
          <nav className="developer-build-file-tree" aria-label="Build files">
            <strong><Archive size={13} aria-hidden="true" /> {orderedPaths.length} files</strong>
            {orderedPaths.map((path) => (
              <button className={selectedPath === path ? "developer-build-file-active" : ""} type="button" key={path} onClick={() => setSelectedPath(path)} title={path}>
                <FileCode2 size={12} aria-hidden="true" /><span>{path}</span>
              </button>
            ))}
          </nav>
          <div className="developer-build-file-editor">
            <div className="developer-build-file-toolbar"><strong>{selectedPath}</strong>{selectedFile?.text === null && <span>Binary / read-only</span>}</div>
            {selectedFile?.text !== null ? (
              <textarea spellCheck={false} aria-label={`Edit ${selectedPath}`} value={selectedFile?.text ?? ""} onChange={(event) => updateSelectedFile(event.currentTarget.value)} disabled={busy} />
            ) : (
              <div className="developer-build-binary-note">This file is retained in the build and included in the preview, but this lightweight editor does not modify binary assets.</div>
            )}
          </div>
        </div>
      )}

      {errorMessage && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="developer-dashboard-message developer-dashboard-success" role="status">{statusMessage}</p>}
      {(submissionType === "uploaded" ? Object.keys(files).length > 0 : Boolean(hostedUrl.trim())) && (
        <label className="developer-version-rights">
          <input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.currentTarget.checked)} disabled={busy} />
          <span>I own or have permission to submit this version, including its code and assets, for Gamez review.</span>
        </label>
      )}
      <div className="developer-build-editor-actions">
        {submissionType === "uploaded" ? (
          <button className="button button-quiet" type="button" onClick={openPreview} disabled={Object.keys(files).length === 0 || busy || !Object.keys(files).some((path) => path === "index.html")}><Eye size={14} aria-hidden="true" /> {previewOpen ? "Refresh preview" : "Preview build"}</button>
        ) : (
          <button className="button button-quiet" type="button" onClick={openHostedPreview} disabled={!hostedUrl.trim() || busy}><Eye size={14} aria-hidden="true" /> {hostedPreviewUrl ? "Refresh preview" : "Preview hosted URL"}</button>
        )}
        <button className="button button-primary" type="button" onClick={() => void submitVersion()} disabled={!rightsConfirmed || busy || (submissionType === "uploaded" ? Object.keys(files).length === 0 : !hostedUrl.trim())}>
          {busy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {busy ? "Preparing update…" : "Submit version for review"}
        </button>
      </div>
      <p className="developer-build-editor-note">{submissionType === "uploaded"
        ? "Only text files up to 2 MB are editable here. Preview is sandboxed and maps common local HTML/CSS assets; external services, runtime downloads, and some build tools may behave differently. Maximum ZIP size is 50 MB."
        : "The hosted preview runs in a sandbox without Gamez account credentials. Some hosts block framing; review the URL and the final hosted build before submitting."}</p>

      {submissionType === "uploaded" && previewOpen && previewFiles && (
        <GameBuildPreview key={previewVersion} title={`${game.title} draft`} files={previewFiles} onClose={() => setPreviewOpen(false)} />
      )}
      {submissionType === "hosted" && hostedPreviewUrl && (
        <HostedGamePreview title={`${game.title} draft`} url={hostedPreviewUrl} onClose={() => setHostedPreviewUrl("")} />
      )}
    </section>
  );
}
