"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, ExternalLink, Gamepad2, ShieldCheck } from "lucide-react";
import type { Game } from "@/lib/games";
import { safeGameLaunchUrl } from "@/lib/game-source";

type PartnerGameFrameProps = { game: Game };

export function PartnerGameFrame({ game }: PartnerGameFrameProps) {
  const source = game.source;
  const [launchUrl, setLaunchUrl] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!source) return;
    // External games must never run on Gamez's own origin.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resolve the browser origin after hydration before enabling an external frame.
    setLaunchUrl(safeGameLaunchUrl(source.url, window.location.origin));
  }, [source]);

  if (!source || !launchUrl) {
    return (
      <div className="partner-game-closed">
        <ShieldCheck size={22} aria-hidden="true" />
        <strong>This game can&apos;t be loaded safely.</strong>
        <span>Please return to the lobby and choose another game.</span>
      </div>
    );
  }

  return (
    <div className="partner-game-shell">
      {started ? (
        <iframe
          className="partner-game-iframe"
          key={launchUrl}
          src={launchUrl}
          title={`${game.title} by ${source.developerName}`}
          loading="eager"
          referrerPolicy="no-referrer"
          sandbox={source.type === "hosted"
            ? "allow-scripts allow-same-origin allow-forms allow-pointer-lock"
            : "allow-scripts allow-forms allow-pointer-lock"}
          allow="autoplay; fullscreen; gamepad"
          allowFullScreen
        />
      ) : (
        <div
          className="partner-game-launch"
          style={{ backgroundImage: `linear-gradient(180deg, rgba(16, 27, 22, .12), rgba(16, 27, 22, .78)), url("${game.cover}")` }}
        >
          <span className="partner-game-launch-icon"><Gamepad2 size={22} aria-hidden="true" /></span>
          <span className="partner-game-launch-copy">
            <span className="partner-game-byline">A GAME BY {source.developerName.toUpperCase()}</span>
            <strong>{game.title}</strong>
            <span>Gamez will load this game from its developer in a sandboxed player.</span>
          </span>
          <button className="partner-game-start" type="button" onClick={() => setStarted(true)}>
            Play game <ArrowUpRight size={16} aria-hidden="true" />
          </button>
          <a className="partner-game-external" href={launchUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${game.title} on the developer's site`}>
            <ExternalLink size={14} aria-hidden="true" /> Open on developer site
          </a>
        </div>
      )}
    </div>
  );
}
