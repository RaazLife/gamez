"use client";

import { useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Archive, Code2, Copy, ExternalLink, Eye, FileCode2, FileUp, FolderOpen, LoaderCircle, Plus, RotateCcw, Share2 } from "lucide-react";
import { useDeveloperAuth } from "@/components/player-auth";
import { GameBuildPreview } from "@/components/game-build-preview";
import { fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";
import { uploadSignedArchiveWithTimeout } from "@/lib/upload-signed-archive";
import {
  createStarterGameFiles,
  isEditableGameText,
  isSafeGameBuildPath,
  MAX_BUILDER_FILES,
  MAX_BUILDER_FILE_BYTES,
  MAX_BUILDER_TOTAL_BYTES,
  MAX_EDITABLE_TEXT_BYTES,
  toBuildEditorFiles,
  toBuildFiles,
} from "@/lib/game-builder";
import type { BuildEditorFiles } from "@/lib/game-builder";
import type { BuildFiles } from "@/lib/game-build-preview";

const MAX_FOLDER_FILES = MAX_BUILDER_FILES;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

type Html5GameBuilderProps = {
  title: string;
  files: BuildFiles | null;
  onFilesChange: (files: BuildFiles | null) => void;
  previewId: string;
  disabled?: boolean;
  allowStarter?: boolean;
};

export function Html5GameBuilder({
  title,
  files,
  onFilesChange,
  previewId,
  disabled = false,
  allowStarter = true,
}: Html5GameBuilderProps) {
  const { client, user, openAuthDialog } = useDeveloperAuth();
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [selectedPath, setSelectedPath] = useState("index.html");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [shareExpiresAt, setShareExpiresAt] = useState("");
  const [copied, setCopied] = useState(false);
  const [newFilePath, setNewFilePath] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const editorFiles = useMemo(() => files ? toBuildEditorFiles(files) : {}, [files]);
  const orderedPaths = useMemo(() => Object.keys(editorFiles).sort((left, right) => left.localeCompare(right)), [editorFiles]);
  const activePath = Object.hasOwn(editorFiles, selectedPath) ? selectedPath : orderedPaths.includes("index.html") ? "index.html" : orderedPaths[0] ?? "";
  const selectedFile = activePath ? editorFiles[activePath] : undefined;

  function applyFiles(nextFiles: BuildEditorFiles, message: string) {
    const buildFiles = toBuildFiles(nextFiles);
    onFilesChange(buildFiles);
    setSelectedPath(Object.hasOwn(nextFiles, "index.html") ? "index.html" : Object.keys(nextFiles)[0] ?? "");
    setPreviewOpen(false);
    setShareUrl("");
    setShareExpiresAt("");
    setCopied(false);
    setErrorMessage("");
    setStatusMessage(message);
  }

  async function importZip(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const { importGameZip } = await import("@/lib/game-builder");
      const imported = await importGameZip(file);
      applyFiles(toBuildEditorFiles(imported), `${Object.keys(imported).length} files loaded from ${file.name}. Edit the text files, then preview in the isolated sandbox.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This ZIP could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  async function importFolder(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (selectedFiles.length === 0) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      if (selectedFiles.length > MAX_FOLDER_FILES) throw new Error(`Choose a folder with no more than ${MAX_FOLDER_FILES} files.`);
      const firstRelativePath = selectedFiles[0].webkitRelativePath || selectedFiles[0].name;
      const firstSegments = firstRelativePath.split("/");
      const rootPrefix = firstSegments.length > 1 ? `${firstSegments[0]}/` : "";
      let totalBytes = 0;
      const nextFiles: BuildFiles = {};
      const seenPaths = new Set<string>();

      for (const file of selectedFiles) {
        const relativePath = file.webkitRelativePath || file.name;
        const path = rootPrefix && relativePath.startsWith(rootPrefix) ? relativePath.slice(rootPrefix.length) : relativePath;
        if (!isSafeGameBuildPath(path)) throw new Error(`This file path is hidden, unsupported, or unsafe: ${path}`);
        const pathKey = path.toLowerCase();
        if (seenPaths.has(pathKey)) throw new Error(`The folder has duplicate file names: ${path}`);
        if (file.size > MAX_BUILDER_FILE_BYTES) throw new Error(`Each file must be 32 MB or smaller: ${path}`);
        totalBytes += file.size;
        if (totalBytes > MAX_BUILDER_TOTAL_BYTES) throw new Error("The folder expands to more than 120 MB.");
        seenPaths.add(pathKey);
        nextFiles[path] = new Uint8Array(await file.arrayBuffer());
      }

      if (!Object.hasOwn(nextFiles, "index.html") || nextFiles["index.html"].byteLength === 0) {
        throw new Error("Choose a game folder with a non-empty index.html at its root.");
      }
      applyFiles(toBuildEditorFiles(nextFiles), `${selectedFiles.length} files loaded. Edit text files or preview the build in the isolated sandbox.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This folder could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  function addSourceFile() {
    const path = newFilePath.trim();
    if (!files || !path) return;
    if (!isSafeGameBuildPath(path)) {
      setErrorMessage("Enter a safe relative path without hidden folders, traversal, or unsupported extensions.");
      return;
    }
    if (!isEditableGameText(path, new Uint8Array())) {
      setErrorMessage("New editor files must be HTML, CSS, JavaScript, JSON, text, XML, SVG, or a web manifest.");
      return;
    }
    if (orderedPaths.length >= MAX_BUILDER_FILES) {
      setErrorMessage(`A build can contain no more than ${MAX_BUILDER_FILES} files.`);
      return;
    }
    if (orderedPaths.some((existingPath) => existingPath.toLowerCase() === path.toLowerCase())) {
      setErrorMessage("A file with that name already exists.");
      return;
    }
    const bytes = new TextEncoder().encode("");
    onFilesChange({ ...files, [path]: bytes });
    setSelectedPath(path);
    setNewFilePath("");
    setShareUrl("");
    setShareExpiresAt("");
    setCopied(false);
    setPreviewOpen(false);
    setErrorMessage("");
    setStatusMessage(`${path} added. Edit the file, then preview your build.`);
  }

  function updateSelectedFile(text: string) {
    if (!files || !activePath || !selectedFile || !isEditableGameText(activePath, selectedFile.bytes)) return;
    const nextBytes = new TextEncoder().encode(text);
    if (nextBytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
      setErrorMessage(`Text files may be no larger than ${MAX_EDITABLE_TEXT_BYTES / (1024 * 1024)} MB in the editor.`);
      return;
    }
    const totalBytes = Object.entries(files).reduce((total, [path, bytes]) => total + (path === activePath ? nextBytes.byteLength : bytes.byteLength), 0);
    if (totalBytes > MAX_BUILDER_TOTAL_BYTES) {
      setErrorMessage("This edit would make the build larger than 120 MB.");
      return;
    }
    const nextFiles = {
      ...files,
      [activePath]: nextBytes,
    };
    onFilesChange(nextFiles);
    setPreviewOpen(false);
    setShareUrl("");
    setShareExpiresAt("");
    setCopied(false);
    setErrorMessage("");
    setStatusMessage("Unsaved changes are in this editor. Preview the draft before you submit it.");
  }

  function loadStarter() {
    onFilesChange(createStarterGameFiles());
    setSelectedPath("index.html");
    setPreviewOpen(false);
    setShareUrl("");
    setShareExpiresAt("");
    setCopied(false);
    setErrorMessage("");
    setStatusMessage("Starter game loaded. Edit the HTML, CSS, and JavaScript, then preview your draft.");
  }

  function openPreview() {
    if (!files || !Object.hasOwn(files, "index.html")) return;
    setPreviewVersion((current) => current + 1);
    setPreviewOpen(true);
    setErrorMessage("");
  }

  async function createShareablePreview() {
    if (!files || !Object.hasOwn(files, "index.html") || shareBusy || busy) return;
    if (!client || !user) {
      openAuthDialog("signin");
      return;
    }

    setShareBusy(true);
    setErrorMessage("");
    setStatusMessage("Preparing a private, expiring preview link…");
    setShareUrl("");
    try {
      const { zipGameBuildFiles } = await import("@/lib/game-builder");
      const archiveBytes = await zipGameBuildFiles(files);
      const archiveBuffer = new ArrayBuffer(archiveBytes.byteLength);
      new Uint8Array(archiveBuffer).set(archiveBytes);
      const archive = new File([archiveBuffer], "game-preview.zip", { type: "application/zip" });

      const { response: ticketResponse, body: rawTicket } = await fetchJsonWithTimeout(
        "/api/developers/previews",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title, fileName: archive.name, fileSize: archive.size }),
          cache: "no-store",
        },
        { timeoutMs: 20_000, timeoutMessage: "The private preview upload link took too long to prepare. Please retry." },
      );
      const ticket = (rawTicket ?? {}) as {
        error?: string;
        id?: string;
        path?: string;
        token?: string;
        previewToken?: string;
        bucket?: string;
        maximumBytes?: number;
      };
      if (!ticketResponse.ok || !ticket.id || !ticket.path || !ticket.token || !ticket.previewToken || !ticket.bucket) {
        throw new Error(ticket.error || "A secure preview upload could not be prepared.");
      }
      if (ticket.maximumBytes && archive.size > ticket.maximumBytes) throw new Error("The preview ZIP exceeds the configured upload limit.");

      await uploadSignedArchiveWithTimeout({
        supabaseUrl,
        supabaseAnonKey,
        bucket: ticket.bucket,
        path: ticket.path,
        token: ticket.token,
        archive,
      });

      const { response: finalizeResponse, body: rawResult } = await fetchJsonWithTimeout(
        `/api/developers/previews/${encodeURIComponent(ticket.id)}/finalize`,
        { method: "POST", cache: "no-store" },
        { timeoutMs: 20_000, timeoutMessage: "The preview could not be verified in time. Please retry." },
      );
      const result = (rawResult ?? {}) as { error?: string; expiresAt?: string };
      if (!finalizeResponse.ok || !result.expiresAt) throw new Error(result.error || "The preview could not be validated. Please retry.");

      const nextUrl = new URL(`/preview/${ticket.previewToken}`, window.location.origin).toString();
      setShareUrl(nextUrl);
      setShareExpiresAt(result.expiresAt);
      setStatusMessage("Shareable preview ready. Anyone with the link can play it until it expires.");
    } catch (error) {
      setShareUrl("");
      setShareExpiresAt("");
      setErrorMessage(error instanceof Error ? error.message : "Could not create a shareable preview.");
      setStatusMessage("");
    } finally {
      setShareBusy(false);
    }
  }

  async function copyShareLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this preview link:", shareUrl);
    }
  }

  return (
    <section className="html5-builder" aria-label={`HTML5 game code builder for ${title}`}>
      <div className="html5-builder-heading">
        <div>
          <span className="article-index"><Code2 size={12} aria-hidden="true" /> HTML5 CODE STUDIO</span>
          <h4>Build or edit your browser game.</h4>
          <p>Start from a tiny playable template, import a ZIP, or open a game folder. Text files are editable; binary assets stay attached to the build.</p>
        </div>
        {busy && <LoaderCircle className="admin-spinner" size={18} aria-label="Loading game files" />}
      </div>

      <div className="html5-builder-toolbar">
        <label className="html5-builder-file-action">
          <FileUp size={14} aria-hidden="true" /> Import ZIP
          <input ref={zipInputRef} type="file" accept=".zip,application/zip,application/x-zip-compressed" onChange={(event) => void importZip(event)} disabled={disabled || busy} />
        </label>
        <label className="html5-builder-file-action">
          <FolderOpen size={14} aria-hidden="true" /> Open folder
          <input
            ref={(node) => { folderInputRef.current = node; node?.setAttribute("webkitdirectory", ""); node?.setAttribute("directory", ""); }}
            type="file"
            multiple
            onChange={(event) => void importFolder(event)}
            disabled={disabled || busy}
            aria-label="Open HTML5 game folder"
          />
        </label>
        {allowStarter && <button className="html5-builder-file-action" type="button" onClick={loadStarter} disabled={disabled || busy}><RotateCcw size={14} aria-hidden="true" /> Load starter game</button>}
        {files && <span className="html5-builder-file-count"><Archive size={13} aria-hidden="true" /> {orderedPaths.length} files</span>}
      </div>

      {files && orderedPaths.length > 0 && (
        <div className="html5-builder-create-file">
          <label htmlFor={`${previewId}-new-file`}>Add source file</label>
          <input id={`${previewId}-new-file`} type="text" maxLength={1024} value={newFilePath} onChange={(event) => setNewFilePath(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSourceFile(); } }} placeholder="scripts/game.js" disabled={disabled || busy} />
          <button type="button" onClick={addSourceFile} disabled={disabled || busy || !newFilePath.trim()}><Plus size={13} aria-hidden="true" /> Add file</button>
        </div>
      )}

      {files && orderedPaths.length > 0 ? (
        <div className="html5-builder-workspace">
          <nav className="html5-builder-tree" aria-label="Game source files">
            {orderedPaths.map((path) => (
              <button className={activePath === path ? "html5-builder-file-active" : ""} type="button" key={path} onClick={() => setSelectedPath(path)} disabled={busy} title={path}>
                <FileCode2 size={12} aria-hidden="true" /><span>{path}</span>
              </button>
            ))}
          </nav>
          <div className="html5-builder-editor">
            <div className="html5-builder-editor-toolbar"><strong>{activePath || "No file selected"}</strong>{selectedFile?.text === null && <span>Binary · read-only</span>}</div>
            {selectedFile?.text !== null && selectedFile ? (
              <textarea spellCheck={false} aria-label={`Edit ${activePath}`} value={selectedFile.text ?? ""} onChange={(event) => updateSelectedFile(event.currentTarget.value)} disabled={disabled || busy} />
            ) : (
              <div className="html5-builder-binary-note">This asset stays in your game and is included in preview and submission. The editor changes text files only.</div>
            )}
          </div>
        </div>
      ) : (
        <div className="html5-builder-empty">
          <FileCode2 size={19} aria-hidden="true" />
          <strong>{busy ? "Opening your build…" : "No build loaded yet."}</strong>
          <span>{allowStarter ? "Load the starter game or import an HTML5 ZIP/folder to begin." : "Import an HTML5 ZIP or folder to edit and preview its code."}</span>
        </div>
      )}

      {errorMessage && <p className="html5-builder-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="html5-builder-status" role="status">{statusMessage}</p>}
      <div className="html5-builder-preview-actions">
        <button className="button button-quiet" type="button" onClick={openPreview} disabled={disabled || busy || shareBusy || !files || !Object.hasOwn(files, "index.html")}><Eye size={14} aria-hidden="true" /> Preview in sandbox</button>
        <button className="button button-quiet" type="button" onClick={() => void createShareablePreview()} disabled={disabled || busy || shareBusy || !files || !Object.hasOwn(files, "index.html")}>
          {shareBusy ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Share2 size={14} aria-hidden="true" />}
          {shareBusy ? "Creating link…" : "Create share link"}
        </button>
        {previewOpen && <a className="html5-builder-preview-link" href={`#${previewId}`}>Jump to sandbox preview <span aria-hidden="true">↗</span></a>}
      </div>
      {shareUrl && (
        <div className="html5-builder-share-link" role="status">
          <label><span>Shareable preview link</span><input type="url" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} /></label>
          <div>
            <a href={shareUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink size={13} aria-hidden="true" /> Open</a>
            <button type="button" onClick={() => void copyShareLink()}><Copy size={13} aria-hidden="true" /> {copied ? "Copied" : "Copy link"}</button>
          </div>
          {shareExpiresAt && <small>Anyone with this link can view the draft until {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(shareExpiresAt))}.</small>}
        </div>
      )}
      <p className="html5-builder-note">The sandbox has no Gamez account credentials and cannot access the parent page. Share links expire after 30 days. Only text files up to 2 MB can be edited; maximum ZIP size is 50 MB and extracted size is 120 MB.</p>

      {previewOpen && files && (
        <div id={previewId} className="html5-builder-preview-anchor">
          <GameBuildPreview key={previewVersion} title={`${title} draft`} files={files} />
        </div>
      )}
    </section>
  );
}
