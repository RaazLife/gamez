"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowUpRight, Megaphone, X } from "lucide-react";
import type { Game } from "@/lib/games";
import type { GameAdBreakPlacement } from "@/lib/game-ad-break";
import type { HousePromotionPlacement as HousePromotionEventPlacement } from "@/lib/house-promotion-analytics";
import { trackHousePromotionEvent } from "@/lib/track-house-promotion";

export type HousePromotionPlacement = "after-frame" | "sidebar";

type HousePromotionProps = { game: Game; placement: HousePromotionPlacement };
type HouseAdBreakProps = { game: Game; placement: GameAdBreakPlacement; onContinue: () => void };

export function HousePromotion({ game, placement }: HousePromotionProps) {
  const titleId = `house-promo-${placement}-${game.slug}`;
  const promotionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const promotion = promotionRef.current;
    if (!promotion || typeof IntersectionObserver === "undefined") return;

    let impressionSent = false;
    let visibleTimer: number | null = null;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (impressionSent || !entry) return;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        if (visibleTimer === null) {
          visibleTimer = window.setTimeout(() => {
            impressionSent = true;
            trackHousePromotionEvent(game.slug, placement, "impression");
            observer.disconnect();
          }, 1000);
        }
      } else if (visibleTimer !== null) {
        window.clearTimeout(visibleTimer);
        visibleTimer = null;
      }
    }, { threshold: [0.5] });

    observer.observe(promotion);
    return () => {
      observer.disconnect();
      if (visibleTimer !== null) window.clearTimeout(visibleTimer);
    };
  }, [game.slug, placement]);

  function trackClick() {
    trackHousePromotionEvent(game.slug, placement, "click");
  }

  return (
    <aside
      ref={promotionRef}
      className={`playthox-house-promo playthox-house-promo-${placement}`}
      aria-labelledby={titleId}
      data-ad-provider="playthox-house"
      data-ad-placement={placement}
      data-game-slug={game.slug}
    >
      <div className="playthox-house-promo-label"><Megaphone size={13} aria-hidden="true" /> PLAYTHOX PROMOTION <span>HOUSE PICK</span></div>
      <Link className="playthox-house-promo-link" href={`/games/${game.slug}`} aria-label={`Play ${game.title}, a PlayThox promotion`} onClick={trackClick}>
        <span className="playthox-house-promo-art">
          <Image src={game.cover} alt={`${game.title} artwork`} fill sizes={placement === "sidebar" ? "240px" : "(max-width: 560px) 32vw, 190px"} unoptimized />
        </span>
        <span className="playthox-house-promo-copy">
          <span className="playthox-house-promo-genre">{game.genre} · FREE TO PLAY</span>
          <strong id={titleId}>{game.title}</strong>
          <span>{game.kicker}</span>
        </span>
        <span className="playthox-house-promo-cta">Play now <ArrowUpRight size={14} aria-hidden="true" /></span>
      </Link>
    </aside>
  );
}

export function PlayerHousePromotion({ game, onExit }: { game: Game | null; onExit?: () => void }) {
  const promotionRef = useRef<HTMLElement>(null);
  const analyticsPlacement: HousePromotionEventPlacement = "in-frame-player";
  const promotedSlug = game?.slug ?? null;

  useEffect(() => {
    const promotion = promotionRef.current;
    if (!promotion || !promotedSlug || typeof IntersectionObserver === "undefined") return;

    let impressionSent = false;
    let visibleTimer: number | null = null;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (impressionSent || !entry) return;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        if (visibleTimer === null) {
          visibleTimer = window.setTimeout(() => {
            impressionSent = true;
            trackHousePromotionEvent(promotedSlug, analyticsPlacement, "impression");
            observer.disconnect();
          }, 1000);
        }
      } else if (visibleTimer !== null) {
        window.clearTimeout(visibleTimer);
        visibleTimer = null;
      }
    }, { threshold: [0.5] });

    observer.observe(promotion);
    return () => {
      observer.disconnect();
      if (visibleTimer !== null) window.clearTimeout(visibleTimer);
    };
  }, [analyticsPlacement, promotedSlug]);

  function trackClick() {
    if (promotedSlug) trackHousePromotionEvent(promotedSlug, analyticsPlacement, "click");
  }

  const titleId = game ? `player-promo-${game.slug}` : "player-promo-explore-title";
  return (
    <aside
      ref={promotionRef}
      className="playthox-player-promo"
      aria-labelledby={titleId}
      data-ad-provider="playthox-house"
      data-ad-placement="in-frame-player"
      data-game-slug={game?.slug}
    >
      <div className="playthox-player-promo-label"><Megaphone size={13} aria-hidden="true" /><span>PLAYTHOX PROMOTION</span><small>HOUSE PICK</small></div>
      {game ? (
        <Link className="playthox-player-promo-link" href={`/games/${game.slug}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${game.title}, a PlayThox house promotion, in a new tab`} onClick={trackClick}>
          <span className="playthox-player-promo-art"><Image src={game.cover} alt="" fill sizes="54px" unoptimized /></span>
          <span className="playthox-player-promo-copy">
            <span>{game.genre} · FREE TO PLAY</span>
            <strong id={titleId}>{game.title}</strong>
            <small>PlayThox house promotion · not a paid ad</small>
          </span>
          <span className="playthox-player-promo-cta">Play now <ArrowUpRight size={13} aria-hidden="true" /></span>
        </Link>
      ) : (
        <Link className="playthox-player-promo-link playthox-player-promo-fallback" href="/#explore" target="_blank" rel="noopener noreferrer" onClick={trackClick}>
          <span className="playthox-player-promo-art"><Image src="/brand-mark.svg" alt="" fill sizes="54px" /></span>
          <span className="playthox-player-promo-copy">
            <span>PLAYTHOX LOBBY</span>
            <strong id={titleId}>Explore more games</strong>
            <small>First-party house promotion · not a paid ad</small>
          </span>
          <span className="playthox-player-promo-cta">Visit lobby <ArrowUpRight size={13} aria-hidden="true" /></span>
        </Link>
      )}
      {onExit && <button className="arcade-fullscreen-exit" type="button" onClick={onExit} aria-label="Exit full screen"><X size={15} aria-hidden="true" /><span>Exit</span></button>}
    </aside>
  );
}

export function HouseAdBreak({ game, placement, onContinue }: HouseAdBreakProps) {
  const continueButtonRef = useRef<HTMLButtonElement>(null);
  const impressionSentRef = useRef(false);
  const analyticsPlacement: HousePromotionEventPlacement = `in-frame-${placement}`;

  useEffect(() => {
    continueButtonRef.current?.focus();
    if (!impressionSentRef.current) {
      impressionSentRef.current = true;
      trackHousePromotionEvent(game.slug, analyticsPlacement, "impression");
    }
    const dismissTimer = window.setTimeout(onContinue, 12_000);
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onContinue();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(dismissTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [analyticsPlacement, game.slug, onContinue]);

  function trackBreakClick() {
    trackHousePromotionEvent(game.slug, analyticsPlacement, "click");
  }

  const titleId = `house-ad-break-title-${game.slug}`;
  return (
    <div
      className="playthox-house-ad-break"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-ad-provider="playthox-house"
      data-ad-placement={`in-frame-${placement}`}
      data-game-slug={game.slug}
    >
      <section className="playthox-house-ad-break-card">
        <span className="playthox-house-ad-break-kicker"><Megaphone size={14} aria-hidden="true" /> PLAYTHOX PROMOTION · QUICK BREAK</span>
        <Link className="playthox-house-ad-break-art-link" href={`/games/${game.slug}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${game.title} in a new tab`} onClick={trackBreakClick}>
          <Image src={game.cover} alt={`${game.title} artwork`} fill sizes="(max-width: 560px) 88vw, 420px" unoptimized priority />
        </Link>
        <div className="playthox-house-ad-break-copy">
          <span>{game.genre} · FREE TO PLAY</span>
          <h2 id={titleId}>Try {game.title} next.</h2>
          <p>{game.kicker} This PlayThox promotion is not a paid ad and does not generate developer revenue.</p>
        </div>
        <div className="playthox-house-ad-break-actions">
          <Link href={`/games/${game.slug}`} target="_blank" rel="noopener noreferrer" onClick={trackBreakClick}>Open game <ArrowUpRight size={15} aria-hidden="true" /></Link>
          <button ref={continueButtonRef} type="button" onClick={onContinue}>Continue playing</button>
        </div>
      </section>
    </div>
  );
}
