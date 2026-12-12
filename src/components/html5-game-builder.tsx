"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { AlertCircle, Archive, CheckCircle2, Code2, Copy, ExternalLink, Eye, FileCode2, FileUp, FolderOpen, ImagePlus, Info, ListChecks, LoaderCircle, Pencil, Plus, RotateCcw, Share2, Trash2, X } from "lucide-react";
import { useDeveloperAuth } from "@/components/player-auth";
import { GameBuildPreview } from "@/components/game-build-preview";
import { fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";
import { uploadSignedArchiveWithTimeout } from "@/lib/upload-signed-archive";
import {
  addGameImageAssets,
  createStarterGameFiles,
  deleteGameBuildFile,
  isEditableGameText,
  isSafeGameBuildPath,
  MAX_BUILDER_FILES,
  MAX_BUILDER_FILE_BYTES,
  MAX_BUILDER_TOTAL_BYTES,
  MAX_EDITABLE_TEXT_BYTES,
  removeRecognizedExternalAdScripts,
  renameGameBuildFile,
  toBuildEditorFiles,
  toBuildFiles,
  validateGameBuild,
} from "@/lib/game-builder";
import type { BuildEditorFiles, UploadedGameImage } from "@/lib/game-builder";
import type { BuildFiles } from "@/lib/game-build-preview";

const MAX_FOLDER_FILES = MAX_BUILDER_FILES;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

type PreviewShareSummary = {
  id: string;
  title: string;
  createdAt: string;
  expiresAt: string;
};

type Html5GameBuilderProps = {
  title: string;
  files: BuildFiles | null;
  onFilesChange: (files: BuildFiles | null) => void;
  onAdScriptsRemoved?: (count: number) => void;
  onBuildReplaced?: () => void;
  previewId: string;
  disabled?: boolean;
  allowStarter?: boolean;
};

export function Html5GameBuilder({
  title,
  files,
  onFilesChange,
  onAdScriptsRemoved,
  onBuildReplaced,
  previewId,
  disabled = false,
  allowStarter = true,
}: Html5GameBuilderProps) {
  const { client, user, openAuthDialog } = useDeveloperAuth();
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [selectedPath, setSelectedPath] = useState("index.html");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [shareExpiresAt, setShareExpiresAt] = useState("");
  const [shareId, setShareId] = useState("");
  const [shareOwnerId, setShareOwnerId] = useState("");
  const [copied, setCopied] = useState(false);
  const [previewShares, setPreviewShares] = useState<PreviewShareSummary[]>([]);
  const [previewSharesOwnerId, setPreviewSharesOwnerId] = useState("");
  const [shareListLoading, setShareListLoading] = useState(false);
  const [revokingShareId, setRevokingShareId] = useState("");
  const [newFilePath, setNewFilePath] = useState("");
  const [renamePath, setRenamePath] = useState("");
  const [renameValue, setRenameValue] = useState("");
  const [assetFolderPath, setAssetFolderPath] = useState("assets");
  const [addedAssetPaths, setAddedAssetPaths] = useState<string[]>([]);
  const [copiedAssetSnippet, setCopiedAssetSnippet] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const editorFiles = useMemo(() => files ? toBuildEditorFiles(files) : {}, [files]);
  const buildChecks = useMemo(() => files ? validateGameBuild(files) : [], [files]);
  const buildAdFindings = buildChecks.filter((check) => check.id.startsWith("external-ad:"));
  const buildCheckErrors = buildChecks.filter((check) => check.severity === "error").length;
  const buildCheckWarnings = buildChecks.filter((check) => check.severity === "warning").length;
  const orderedPaths = useMemo(() => Object.keys(editorFiles).sort((left, right) => left.localeCompare(right)), [editorFiles]);
  const activePath = Object.hasOwn(editorFiles, selectedPath) ? selectedPath : orderedPaths.includes("index.html") ? "index.html" : orderedPaths[0] ?? "";
  const selectedFile = activePath ? editorFiles[activePath] : undefined;
  const userId = user?.id ?? "";
  const visiblePreviewShares = previewSharesOwnerId === userId ? previewShares : [];
  const currentShare = visiblePreviewShares.find((preview) => preview.id === shareId);
  const currentShareVisible = Boolean(shareUrl && shareId && shareOwnerId === userId && currentShare);
  const otherPreviewShares = visiblePreviewShares.filter((preview) => !currentShareVisible || preview.id !== shareId);

  const loadPreviewShares = useCallback(async () => {
    if (!client || !userId) return;
    setShareListLoading(true);
    try {
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        "/api/developers/previews",
        { cache: "no-store" },
        { timeoutMs: 15_000, timeoutMessage: "Your active preview links could not be loaded in time." },
      );
      const body = (rawBody ?? {}) as { error?: string; previews?: PreviewShareSummary[] };
      if (!response.ok) throw new Error(body.error || "Could not load your active preview links.");
      setPreviewSharesOwnerId(userId);
      setPreviewShares(Array.isArray(body.previews) ? body.previews : []);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not load your active preview links.");
    } finally {
      setShareListLoading(false);
    }
  }, [client, userId]);

  useEffect(() => {
    if (!client || !userId) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadPreviewShares();
    });
    return () => { active = false; };
  }, [client, loadPreviewShares, userId]);

  function applyFiles(nextFiles: BuildEditorFiles, message: string, replacesBuild = false) {
    const { files: buildFiles, removed } = removeRecognizedExternalAdScripts(toBuildFiles(nextFiles));
    if (replacesBuild) onBuildReplaced?.();
    if (removed.length > 0) onAdScriptsRemoved?.(removed.length);
    onFilesChange(buildFiles);
    setSelectedPath(Object.hasOwn(nextFiles, "index.html") ? "index.html" : Object.keys(nextFiles)[0] ?? "");
    setPreviewOpen(false);
    setShareUrl("");
    setShareExpiresAt("");
    setCopied(false);
    setRenamePath("");
    setRenameValue("");
    setAddedAssetPaths([]);
    setCopiedAssetSnippet(false);
    setErrorMessage("");
    setStatusMessage(removed.length > 0
      ? `${message} Automatically removed ${removed.length} recognized external ad script${removed.length === 1 ? "" : "s"}; review and test this cleaned build.`
      : message);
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
      applyFiles(toBuildEditorFiles(imported), `${Object.keys(imported).length} files loaded from ${file.name}. Edit the text files, then preview in the isolated sandbox.`, true);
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
      applyFiles(toBuildEditorFiles(nextFiles), `${selectedFiles.length} files loaded. Edit text files or preview the build in the isolated sandbox.`, true);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "This folder could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  async function importImageAssets(event: ChangeEvent<HTMLInputElement>) {
    const selectedImages = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (selectedImages.length === 0) return;
    if (!files) {
      setErrorMessage("Import a game build or load the starter before adding image assets.");
      return;
    }

    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const images: UploadedGameImage[] = [];
      for (const image of selectedImages) {
        if (image.size > MAX_BUILDER_FILE_BYTES) {
          throw new Error(`${image.name} exceeds the ${Math.floor(MAX_BUILDER_FILE_BYTES / (1024 * 1024))} MiB per-file limit.`);
        }
        images.push({ name: image.name, bytes: new Uint8Array(await image.arrayBuffer()) });
      }
      const result = addGameImageAssets(files, assetFolderPath, images);
      onFilesChange(result.files);
      setAddedAssetPaths(result.paths);
      setCopiedAssetSnippet(false);
      setSelectedPath(result.paths[0] ?? "index.html");
      setPreviewOpen(false);
      setShareUrl("");
      setShareExpiresAt("");
      setCopied(false);
      setStatusMessage(`${result.paths.length} image asset${result.paths.length === 1 ? "" : "s"} added. Link with an <img src="${result.paths[0]}"> element or CSS url("${result.paths[0]}").`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not add these image assets.");
    } finally {
      setBusy(false);
    }
  }

  async function copyImageSnippet(path: string) {
    const snippet = `<img src="${path}" alt="Describe this image">`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedAssetSnippet(true);
      setStatusMessage("HTML image snippet copied. Replace its alt text with a short description.");
      window.setTimeout(() => setCopiedAssetSnippet(false), 1800);
    } catch {
      window.prompt("Copy this HTML image snippet:", snippet);
    }
  }

  function startRename(path: string) {
    setRenamePath(path);
    setRenameValue(path);
    setErrorMessage("");
  }

  function commitRename(path: string) {
    if (!files) return;
    const nextPath = renameValue.trim();
    try {
      const nextFiles = renameGameBuildFile(files, path, nextPath);
      onFilesChange(nextFiles);
      setSelectedPath(nextPath);
      setRenamePath("");
      setRenameValue("");
      setAddedAssetPaths((current) => current.map((assetPath) => assetPath === path ? nextPath : assetPath));
      setPreviewOpen(false);
      setShareUrl("");
      setShareExpiresAt("");
      setCopied(false);
      setErrorMessage("");
      setStatusMessage(`${path} renamed to ${nextPath}. Update any HTML or CSS references if needed.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not rename this file.");
    }
  }

  function removeBuildFile(path: string) {
    if (!files) return;
    const indexWarning = path === "index.html" ? " The build will need a new root index.html before it can preview or submit." : "";
    if (!window.confirm(`Delete ${path} from this build?${indexWarning}`)) return;
    try {
      const nextFiles = deleteGameBuildFile(files, path);
      onFilesChange(nextFiles);
      setSelectedPath(Object.hasOwn(nextFiles, selectedPath) ? selectedPath : Object.hasOwn(nextFiles, "index.html") ? "index.html" : Object.keys(nextFiles)[0] ?? "");
      if (renamePath === path) {
        setRenamePath("");
        setRenameValue("");
      }
      setAddedAssetPaths((current) => current.filter((assetPath) => assetPath !== path));
      setPreviewOpen(false);
      setShareUrl("");
      setShareExpiresAt("");
      setCopied(false);
      setErrorMessage("");
      setStatusMessage(`${path} removed from this build.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not delete this file.");
    }
  }

  function addReadmeStarter() {
    if (!files) return;
    const existingReadmePath = Object.keys(files).find((path) => path.toLowerCase() === "readme.md");
    if (existingReadmePath && files[existingReadmePath].byteLength > 0) return;
    const readmePath = existingReadmePath ?? "README.md";
    if (!existingReadmePath && Object.keys(files).length >= MAX_BUILDER_FILES) {
      setErrorMessage(`A build can contain no more than ${MAX_BUILDER_FILES} files.`);
      return;
    }
    const template = `# ${title}\n\n## About this game\nDescribe the objective and what makes the game fun.\n\n## Controls\n- Keyboard:\n- Touch or mouse:\n\n## Build notes\nList any setup or build steps used before exporting the HTML5 files.\n\n## Credits and licenses\nList third-party art, audio, fonts, code, and their licenses or permissions.\n`;
    const nextFiles = { ...files, [readmePath]: new TextEncoder().encode(template) };
    onFilesChange(nextFiles);
    setSelectedPath(readmePath);
    setPreviewOpen(false);
    setShareUrl("");
    setShareExpiresAt("");
    setErrorMessage("");
    setStatusMessage("README.md starter added. Fill in the controls and any third-party asset credits.");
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
    onBuildReplaced?.();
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
      const previewId = ticket.id;
      const expiresAt = result.expiresAt;
      const previewTitle = title.trim().replace(/\s+/g, " ").slice(0, 80) || "Game preview";
      const createdAt = new Date().toISOString();
      setShareUrl(nextUrl);
      setShareId(previewId);
      setShareOwnerId(user.id);
      setShareExpiresAt(result.expiresAt);
      setCopied(false);
      setPreviewSharesOwnerId(user.id);
      setPreviewShares((current) => [{ id: previewId, title: previewTitle, createdAt, expiresAt }, ...(previewSharesOwnerId === user.id ? current.filter((preview) => preview.id !== previewId) : [])]);
      setStatusMessage("Shareable preview ready. Anyone with the link can play it until it expires. Revoke it below whenever you need to close access.");
      void loadPreviewShares();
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

  async function revokeShareLink(preview: PreviewShareSummary) {
    if (revokingShareId) return;
    if (!window.confirm(`Revoke the preview link for “${preview.title}”? New visits and build downloads will be denied immediately.`)) return;

    setRevokingShareId(preview.id);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const { response, body: rawBody } = await fetchJsonWithTimeout(
        `/api/developers/previews/${encodeURIComponent(preview.id)}`,
        { method: "DELETE", cache: "no-store" },
        { timeoutMs: 15_000, timeoutMessage: "The preview link could not be revoked in time. Please retry." },
      );
      const body = (rawBody ?? {}) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Could not revoke this preview link.");
      setPreviewShares((current) => current.filter((item) => item.id !== preview.id));
      if (preview.id === shareId) {
        setShareUrl("");
        setShareExpiresAt("");
        setCopied(false);
      }
      setStatusMessage(`The preview link for “${preview.title}” was revoked. New page and archive requests are blocked immediately.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not revoke this preview link.");
    } finally {
      setRevokingShareId("");
    }
  }

  return (
    <section className="html5-builder" aria-label={`HTML5 game code builder for ${title}`}>
      <div className="html5-builder-heading">
        <div>
          <span className="article-index"><Code2 size={12} aria-hidden="true" /> HTML5 CODE STUDIO</span>
          <h4>Build or edit your browser game.</h4>
          <p>Start from a playable template, import a ZIP/folder, rename or remove files, upload photos, and check common build requirements. Binary assets stay in the packaged game.</p>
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
        <label className="html5-builder-file-action" aria-disabled={disabled || busy || !files}>
          <ImagePlus size={14} aria-hidden="true" /> Upload images
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            multiple
            onChange={(event) => void importImageAssets(event)}
            disabled={disabled || busy || !files}
            aria-label="Upload JPG, PNG, or WebP game images"
          />
        </label>
        {allowStarter && <button className="html5-builder-file-action" type="button" onClick={loadStarter} disabled={disabled || busy}><RotateCcw size={14} aria-hidden="true" /> Load starter game</button>}
        <button className="html5-builder-file-action" type="button" onClick={() => setChecksOpen((open) => !open)} disabled={disabled || busy || !files} aria-expanded={checksOpen}>
          <ListChecks size={14} aria-hidden="true" /> {checksOpen ? "Hide build checks" : "Check build"}
        </button>
        {files && <span className="html5-builder-file-count"><Archive size={13} aria-hidden="true" /> {orderedPaths.length} files</span>}
      </div>

      {buildAdFindings.length > 0 && (
        <div className="html5-builder-ad-warning" role="alert" aria-live="polite">
          <strong>Third-party ad code needs review.</strong>
          <p>PlayThox detected a likely ad integration. Standalone script tags loading from recognized ad-provider hosts are automatically removed from imported and submitted ZIPs. Ambiguous inline, bundled, or dynamically loaded code is left untouched and must be removed by you; broad source rewriting could break the game. Use the optional <code>gamez.ads.requestBreak</code> integration for a PlayThox house promotion at a natural pause.</p>
          <ul>
            {buildAdFindings.map((finding) => <li key={finding.id}><code>{finding.path}</code><span>{finding.message}</span></li>)}
          </ul>
          <small>This is a static signature check, not a guarantee: custom or obfuscated ad loaders and hosted URLs still require manual review.</small>
        </div>
      )}

      {files && orderedPaths.length > 0 && (
        <div className="html5-builder-create-file">
          <label htmlFor={`${previewId}-new-file`}>Add source file</label>
          <input id={`${previewId}-new-file`} type="text" maxLength={1024} value={newFilePath} onChange={(event) => setNewFilePath(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSourceFile(); } }} placeholder="scripts/game.js" disabled={disabled || busy} />
          <button type="button" onClick={addSourceFile} disabled={disabled || busy || !newFilePath.trim()}><Plus size={13} aria-hidden="true" /> Add file</button>
        </div>
      )}

      {files && (
        <div className="html5-builder-asset-folder">
          <label htmlFor={`${previewId}-asset-folder`}>Save new images under</label>
          <input id={`${previewId}-asset-folder`} type="text" maxLength={1024} value={assetFolderPath} onChange={(event) => setAssetFolderPath(event.currentTarget.value)} placeholder="assets/images" disabled={disabled || busy} />
          <small>JPG, PNG, or WebP · files stay inside this build and can be linked from HTML or CSS.</small>
        </div>
      )}

      {files && orderedPaths.length > 0 ? (
        <div className="html5-builder-workspace">
          <nav className="html5-builder-tree" aria-label="Game source files">
            {orderedPaths.map((path) => (
              <div className="html5-builder-tree-row" key={path}>
                {renamePath === path ? (
                  <div className="html5-builder-tree-rename">
                    <input
                      autoFocus
                      type="text"
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") { event.preventDefault(); commitRename(path); }
                        if (event.key === "Escape") { setRenamePath(""); setRenameValue(""); }
                      }}
                      aria-label={`New name for ${path}`}
                      disabled={disabled || busy}
                    />
                    <button type="button" onClick={() => commitRename(path)} aria-label={`Save new name for ${path}`} title="Save name" disabled={disabled || busy}><CheckCircle2 size={13} aria-hidden="true" /></button>
                    <button type="button" onClick={() => { setRenamePath(""); setRenameValue(""); }} aria-label="Cancel rename" title="Cancel" disabled={disabled || busy}><X size={13} aria-hidden="true" /></button>
                  </div>
                ) : (
                  <>
                    <button className={`html5-builder-file-select ${activePath === path ? "html5-builder-file-active" : ""}`} type="button" onClick={() => setSelectedPath(path)} disabled={disabled || busy} title={path} aria-current={activePath === path ? "page" : undefined}>
                      <FileCode2 size={12} aria-hidden="true" /><span>{path}</span>
                    </button>
                    <div className="html5-builder-file-actions">
                      <button type="button" onClick={() => startRename(path)} aria-label={`Rename ${path}`} title={`Rename ${path}`} disabled={disabled || busy}><Pencil size={12} aria-hidden="true" /></button>
                      <button type="button" onClick={() => removeBuildFile(path)} aria-label={`Delete ${path}`} title={`Delete ${path}`} disabled={disabled || busy}><Trash2 size={12} aria-hidden="true" /></button>
                    </div>
                  </>
                )}
              </div>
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

      {checksOpen && files && (
        <section className="html5-builder-checks" aria-labelledby={`${previewId}-checks-title`}>
          <div className="html5-builder-checks-heading">
            <div>
              <span className="article-index"><ListChecks size={12} aria-hidden="true" /> GAME BUILD CHECKLIST</span>
              <h5 id={`${previewId}-checks-title`}>
                {buildCheckErrors > 0
                  ? `${buildCheckErrors} required check${buildCheckErrors === 1 ? "" : "s"} need attention`
                  : buildCheckWarnings > 0
                    ? "Build structure is ready; review these suggestions."
                    : "No blocking structure issues found."}
              </h5>
            </div>
            <button className="html5-builder-checks-close" type="button" onClick={() => setChecksOpen(false)} aria-label="Close build checks"><X size={14} aria-hidden="true" /></button>
          </div>
          <p className="html5-builder-checks-intro">PlayThox needs a static HTML5 build with a root <code>index.html</code>. README and package files are guidance, not submission requirements. These checks do not execute your JavaScript; preview the game before sending it for review.</p>
          <ul>
            {buildChecks.map((check) => (
              <li className={`html5-builder-check html5-builder-check-${check.severity}`} key={check.id}>
                {check.severity === "error"
                  ? <AlertCircle size={15} aria-hidden="true" />
                  : check.severity === "warning"
                    ? <AlertCircle size={15} aria-hidden="true" />
                    : <Info size={15} aria-hidden="true" />}
                <div>
                  <strong>{check.severity === "error" ? "Required" : check.severity === "warning" ? "Suggestion" : "Optional"}</strong>
                  <p>{check.message}</p>
                  {check.path && <code>{check.path}</code>}
                </div>
                {(check.id === "readme-recommended" || check.id === "readme-empty") && (
                  <button className="html5-builder-readme-action" type="button" onClick={addReadmeStarter} disabled={disabled || busy}>
                    {check.id === "readme-empty" ? "Fill README starter" : "Add README starter"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {addedAssetPaths.length > 0 && (
        <div className="html5-builder-added-assets" role="status">
          <strong>Image assets in this build</strong>
          <ul>
            {addedAssetPaths.map((path) => (
              <li key={path}>
                <code>{path}</code>
                <button type="button" onClick={() => void copyImageSnippet(path)} disabled={disabled || busy}>
                  <Copy size={12} aria-hidden="true" /> {copiedAssetSnippet ? "Snippet copied" : "Copy HTML snippet"}
                </button>
              </li>
            ))}
          </ul>
          <p>Use these relative paths in <code>&lt;img src=&quot;…&quot;&gt;</code> or CSS <code>url(&quot;…&quot;)</code>. The image bytes are packaged with the game.</p>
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
      {currentShareVisible && currentShare && (
        <div className="html5-builder-share-link" role="status">
          <label><span>Shareable preview link</span><input type="url" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} /></label>
          <div>
            <a href={shareUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink size={13} aria-hidden="true" /> Open</a>
            <button type="button" onClick={() => void copyShareLink()}><Copy size={13} aria-hidden="true" /> {copied ? "Copied" : "Copy link"}</button>
            <button className="html5-builder-share-revoke" type="button" onClick={() => void revokeShareLink(currentShare)} disabled={Boolean(revokingShareId)}>
              {revokingShareId === shareId ? <LoaderCircle className="admin-spinner" size={12} aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
              {revokingShareId === shareId ? "Revoking…" : "Revoke link"}
            </button>
          </div>
          {shareExpiresAt && <small>Anyone with this link can view the draft until {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(shareExpiresAt))}.</small>}
        </div>
      )}
      {client && user && (
        <section className="html5-builder-share-manager" aria-labelledby={`${previewId}-share-links-title`}>
          <div className="html5-builder-share-manager-heading">
            <div><strong id={`${previewId}-share-links-title`}>Active share links</strong><small>Previously created links remain manageable here. Revoking one blocks new page and archive requests immediately.</small></div>
            <button type="button" onClick={() => void loadPreviewShares()} disabled={shareListLoading} aria-label="Refresh active preview links">
              {shareListLoading ? <LoaderCircle className="admin-spinner" size={12} aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />}
              {shareListLoading ? "Loading…" : "Refresh"}
            </button>
          </div>
          {shareListLoading && otherPreviewShares.length === 0 ? (
            <p className="html5-builder-share-empty" role="status">Loading your active preview links…</p>
          ) : otherPreviewShares.length === 0 ? (
            <p className="html5-builder-share-empty">No other active preview links. Create a share link above when you&apos;re ready to share a draft.</p>
          ) : (
            <ul className="html5-builder-share-list">
              {otherPreviewShares.map((preview) => (
                <li className="html5-builder-share-card" key={preview.id}>
                  <div className="html5-builder-share-card-heading">
                    <strong>{preview.title}</strong>
                    <small>Created {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(preview.createdAt))} · expires {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(preview.expiresAt))}</small>
                  </div>
                  <div className="html5-builder-share-actions">
                    <span className="html5-builder-share-url-note">The original URL isn&apos;t stored. Use your saved copy to open it; you can still revoke it here.</span>
                    <button className="html5-builder-share-revoke" type="button" onClick={() => void revokeShareLink(preview)} disabled={Boolean(revokingShareId)} aria-label={`Revoke preview link for ${preview.title}`}>
                      {revokingShareId === preview.id ? <LoaderCircle className="admin-spinner" size={12} aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                      {revokingShareId === preview.id ? "Revoking…" : "Revoke link"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="html5-builder-note">The sandbox has no PlayThox account credentials and cannot access the parent page. Share links expire after 30 days. Text editing is limited to 2 MiB per file; new JPG, PNG, and WebP assets are checked by file signature. ZIP size is capped at 50 MiB and extracted files at 120 MiB total.</p>

      {previewOpen && files && (
        <div id={previewId} className="html5-builder-preview-anchor">
          <GameBuildPreview key={previewVersion} title={`${title} draft`} files={files} />
        </div>
      )}
    </section>
  );
}
