"use client";

import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { GameBuildPreview } from "@/components/game-build-preview";

type SharedGamePreviewProps = { title: string; token: string; expiresAt: string };

export function SharedGamePreview({ title, token, expiresAt }: SharedGamePreviewProps) {
  const archiveUrl = `/api/game-previews/${encodeURIComponent(token)}/archive`;
  const expiryLabel = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(expiresAt));

  return (
    <main className="shared-preview-page">
      <div className="shared-preview-shell">
        <Link className="shared-preview-back" href="/developers"><ArrowLeft size={14} aria-hidden="true" /> PlayThox developer portal</Link>
        <header className="shared-preview-heading">
          <span className="article-index"><ShieldCheck size={12} aria-hidden="true" /> PRIVATE BUILD · PUBLIC LINK</span>
          <h1>{title}<span className="heading-period">.</span></h1>
          <p>This draft runs in an isolated sandbox. The game cannot read the PlayThox page or account session. Link access ends {expiryLabel}.</p>
        </header>
        <GameBuildPreview title={`${title} shared draft`} archiveUrl={archiveUrl} credentials="omit" />
        <p className="shared-preview-footnote">Only share this link with people you trust. Anyone with the link can play this draft until it expires.</p>
      </div>
    </main>
  );
}
