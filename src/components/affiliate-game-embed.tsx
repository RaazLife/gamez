"use client";

import Link from "next/link";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { ArcadeGame } from "@/components/arcade-game";
import { BrandLogo } from "@/components/brand-logo";
import type { Game } from "@/lib/games";

export function AffiliateGameEmbed({ game }: { game: Game }) {
  return (
    <main className="affiliate-embed-page">
      <header className="affiliate-embed-header">
        <BrandLogo className="affiliate-embed-brand" />
        <span className="affiliate-embed-label"><ShieldCheck size={14} aria-hidden="true" /> APPROVED AFFILIATE EMBED</span>
        <Link className="affiliate-embed-details" href={`/games/${encodeURIComponent(game.slug)}`} target="_blank" rel="noopener noreferrer">
          Game details <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </header>
      <section className="affiliate-embed-stage" aria-label={`${game.title} game`}>
        <ArcadeGame
          game={game}
          playerFeaturesEnabled={false}
          showPlayerAccountPanel={false}
          showHousePromotion={false}
        />
      </section>
      <footer className="affiliate-embed-footer">
        <span>{game.title} · Powered by PlayThox</span>
        <span>External game starts only when you choose to play.</span>
      </footer>
    </main>
  );
}
