"use client";

import { useEffect, useRef, useState } from "react";
import { Clock3, Gamepad2, Play, Share2, Star, X } from "lucide-react";
import type { Game } from "@/lib/games";
import { ArcadeGame } from "@/components/arcade-game";
import { BrandWatermark } from "@/components/brand-watermark";
import { HousePromotion } from "@/components/house-promotion";

type RatingSummary = { ratingCount: number; averageRating: number };
type EngagementResponse = { summary?: RatingSummary | null };

function MobileGameRating({ slug }: { slug: string }) {
  const [summary, setSummary] = useState<RatingSummary | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/games/${encodeURIComponent(slug)}/engagement`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load public ratings.");
        return response.json() as Promise<EngagementResponse>;
      })
      .then((body) => {
        const next = body.summary;
        if (next && Number.isInteger(next.ratingCount) && next.ratingCount >= 0 && Number.isFinite(next.averageRating)) {
          setSummary({ ratingCount: next.ratingCount, averageRating: next.averageRating });
        } else {
          setSummary({ ratingCount: 0, averageRating: 0 });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSummary(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [slug]);

  const label = !loaded
    ? "Loading player rating"
    : summary?.ratingCount
      ? `${summary.averageRating.toFixed(1)} from ${summary.ratingCount} ${summary.ratingCount === 1 ? "rating" : "ratings"}`
      : summary
        ? "No player ratings yet"
        : "Player rating unavailable";

  return (
    <span className="mobile-game-rating" aria-label={label} title={label}>
      <Star size={15} fill={summary?.ratingCount ? "currentColor" : "none"} aria-hidden="true" />
      <strong>{summary?.ratingCount ? summary.averageRating.toFixed(1) : loaded ? "New" : "—"}</strong>
      <small>{summary?.ratingCount ? `(${summary.ratingCount})` : "rating"}</small>
    </span>
  );
}

function lockLandscape() {
  try {
    const orientation = window.screen.orientation as ScreenOrientation & { lock?: (value: "landscape") => Promise<void> };
    if (typeof orientation?.lock === "function") void orientation.lock("landscape").catch(() => undefined);
  } catch {
    // Orientation lock is unavailable in some browsers and platforms.
  }
}

function unlockOrientation() {
  try {
    window.screen.orientation?.unlock();
  } catch {
    // The platform may not support an orientation lock.
  }
}

export function GameMobileExperience({ game, promotedGame }: { game: Game; promotedGame?: Game | null }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [playerActive, setPlayerActive] = useState(false);
  const [shareMessage, setShareMessage] = useState("");

  useEffect(() => {
    const media = window.matchMedia("(max-width: 560px), (max-height: 500px) and (orientation: landscape) and (max-width: 900px)");
    const updateViewport = () => setIsMobile(media.matches);
    updateViewport();
    media.addEventListener("change", updateViewport);
    return () => media.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (!playerActive) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [playerActive]);

  useEffect(() => {
    if (!playerActive) return;
    function onFullscreenChange() {
      if (document.fullscreenElement === stageRef.current) return;
      stageRef.current?.classList.remove("game-player-stage-active");
      unlockOrientation();
      setPlayerActive(false);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [playerActive]);

  function launchPlayer() {
    const stage = stageRef.current;
    if (!stage) return;
    stage.classList.add("game-player-stage-active");
    setPlayerActive(true);
    try {
      if (typeof stage.requestFullscreen === "function") {
        void stage.requestFullscreen({ navigationUI: "hide" }).then(lockLandscape).catch(lockLandscape);
      } else {
        lockLandscape();
      }
    } catch {
      lockLandscape();
    }
  }

  function closePlayer() {
    const stage = stageRef.current;
    stage?.classList.remove("game-player-stage-active");
    unlockOrientation();
    setPlayerActive(false);
    if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => undefined);
  }

  async function shareGame() {
    setShareMessage("");
    const url = `${window.location.origin}/games/${encodeURIComponent(game.slug)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Play ${game.title} on PlayThox`, text: `Try ${game.title}, a free browser game on PlayThox.`, url });
        setShareMessage("The game link is ready to share.");
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setShareMessage("Game link copied — send it to a friend.");
        return;
      }
      window.prompt("Copy this game link to play with a friend:", url);
      setShareMessage("Copy the link to invite a friend.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareMessage("Could not share the game link. Please try again.");
    }
  }

  return (
    <div className="game-mobile-experience">
      <section
        className="mobile-game-hero"
        aria-labelledby="mobile-game-title"
        style={{ backgroundImage: `linear-gradient(180deg, rgba(13,18,20,.16) 0%, rgba(13,18,20,.28) 29%, rgba(13,18,20,.94) 66%, rgba(13,18,20,.99) 100%), url("${game.cover}")` }}
      >
        <BrandWatermark variant="frame" />
        <div className="mobile-game-art-copy">
          <span className="mobile-game-type"><Gamepad2 size={13} aria-hidden="true" /> {game.genre} <span aria-hidden="true">·</span> {game.source ? "PARTNER GAME" : "ARCADE ORIGINAL"}</span>
          <h1 id="mobile-game-title">{game.title}<span>.</span></h1>
          <p className="mobile-game-kicker">{game.kicker}</p>
          <div className="mobile-game-facts">
            <MobileGameRating slug={game.slug} />
            <span><Clock3 size={14} aria-hidden="true" /> {game.playTime}</span>
            {game.source && game.source.developerUrl ? (
              <a href={game.source.developerUrl} target="_blank" rel="noopener noreferrer">By {game.source.developerName}</a>
            ) : game.source ? (
              <span>By {game.source.developerName}</span>
            ) : (
              <span>{game.difficulty}</span>
            )}
          </div>
          <div className="mobile-game-actions">
            <button className="mobile-game-play-action" type="button" onClick={launchPlayer}>
              <Play size={17} fill="currentColor" aria-hidden="true" /> Play now
            </button>
            <button className="mobile-game-share-action" type="button" onClick={() => void shareGame()}>
              <Share2 size={17} aria-hidden="true" /> Play with friends
            </button>
          </div>
          {shareMessage && <p className="mobile-game-share-status" role="status">{shareMessage}</p>}
        </div>
      </section>

      <div ref={stageRef} className="game-player-stage" aria-label={`${game.title} game player`}>
        {(!isMobile || playerActive) && <ArcadeGame game={game} autoStart={playerActive} promotedGame={promotedGame} />}
        {playerActive && (
          <button className="mobile-game-exit" type="button" onClick={closePlayer} aria-label="Close game and return to details">
            <X size={20} aria-hidden="true" /><span>Exit</span>
          </button>
        )}
      </div>
      {promotedGame && <HousePromotion game={promotedGame} placement="after-frame" />}
    </div>
  );
}
