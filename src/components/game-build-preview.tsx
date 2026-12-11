"use client";

import { useEffect, useState } from "react";
import { unzipSync } from "fflate";
import { createBuildPreview } from "@/lib/game-build-preview";
import type { BuildFiles } from "@/lib/game-build-preview";

type GameBuildPreviewProps = {
  title: string;
  archiveUrl?: string;
  files?: BuildFiles;
  onClose?: () => void;
  credentials?: RequestCredentials;
};

type HostedGamePreviewProps = {
  title: string;
  url: string;
  onClose: () => void;
};

export function HostedGamePreview({ title, url, onClose }: HostedGamePreviewProps) {
  return (
    <section className="game-build-preview" aria-label={`${title} hosted version preview`}>
      <div className="game-build-preview-heading">
        <strong>Sandboxed hosted preview · {title}</strong>
        <button type="button" className="button button-quiet" onClick={onClose}>Close preview</button>
      </div>
      <iframe
        className="game-build-preview-frame"
        title={`${title} hosted-version sandbox preview`}
        src={url}
        sandbox="allow-scripts allow-pointer-lock"
        referrerPolicy="no-referrer"
        allow="autoplay; gamepad"
      />
      <p className="game-build-preview-footnote">The proposed URL is loaded without PlayThox credentials in a restrictive sandbox. A host that blocks embedding or requires same-origin features may not render correctly here.</p>
    </section>
  );
}

export function GameBuildPreview({ title, archiveUrl, files, onClose, credentials = "same-origin" }: GameBuildPreviewProps) {
  const [html, setHtml] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrls: string[] = [];
    async function preparePreview() {
      try {
        let buildFiles = files;
        if (!buildFiles && archiveUrl) {
          const response = await fetch(archiveUrl, { cache: "no-store", credentials });
          if (!response.ok) {
            const body: unknown = await response.json().catch(() => null);
            const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
              ? body.error
              : "The private build could not be loaded for preview.";
            throw new Error(message);
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          buildFiles = unzipSync(bytes);
        }
        if (!buildFiles) throw new Error("No build archive is available to preview.");
        const preview = createBuildPreview(buildFiles);
        objectUrls = preview.objectUrls;
        if (active) setHtml(preview.html);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "This build could not be previewed.");
      } finally {
        if (active) setBusy(false);
      }
    }

    void preparePreview();
    return () => {
      active = false;
      for (const objectUrl of objectUrls) URL.revokeObjectURL(objectUrl);
    };
  }, [archiveUrl, credentials, files]);

  return (
    <section className="game-build-preview" aria-label={`${title} build preview`}>
      <div className="game-build-preview-heading">
        <strong>Sandboxed preview · {title}</strong>
        {onClose && <button type="button" className="button button-quiet" onClick={onClose}>Close preview</button>}
      </div>
      {busy ? (
        <p className="game-build-preview-state" role="status">Preparing the private build preview…</p>
      ) : error ? (
        <p className="game-build-preview-error" role="alert">{error}</p>
      ) : (
        <iframe
          className="game-build-preview-frame"
          title={`${title} sandboxed build preview`}
          srcDoc={html}
          sandbox="allow-scripts allow-pointer-lock"
          referrerPolicy="no-referrer"
          allow="autoplay; gamepad"
        />
      )}
      <p className="game-build-preview-footnote">Local scripts and styles linked from index.html, plus their local image and font references, are loaded from this build (for example, scripts/game.js and style.css). The game runs without PlayThox account credentials or access to the parent page; behavior may differ from the final hosted environment.</p>
    </section>
  );
}
