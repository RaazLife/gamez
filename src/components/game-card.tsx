import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight, Heart } from "lucide-react";
import type { Game } from "@/lib/games";

type GameCardProps = {
  game: Game;
  saved?: boolean;
  onToggleSaved?: (slug: string) => void;
  featured?: boolean;
};

export function GameCard({ game, saved = false, onToggleSaved, featured = false }: GameCardProps) {
  return (
    <article className={`game-card${featured ? " game-card-featured" : ""}`} style={{ "--game-accent": game.accent } as CSSProperties}>
      <Link className="game-card-link" href={`/games/${game.slug}`} aria-label={`Play ${game.title}`}>
        <div className="game-card-art">
          {game.cover.startsWith("https://") ? (
            <div
              className="cover-image remote-cover-image"
              role="img"
              aria-label={`${game.title} game artwork`}
              style={{ backgroundImage: `url("${game.cover}")` }}
            />
          ) : (
            <Image
              src={game.cover}
              alt={`${game.title} game artwork`}
              fill
              sizes="(max-width: 560px) 82vw, (max-width: 900px) 42vw, (max-width: 1240px) 28vw, 250px"
              className="cover-image"
            />
          )}
          <span className="game-card-badge">{game.badge}</span>
          <span className="game-card-play" aria-hidden="true"><ArrowUpRight size={19} /></span>
          <span className="game-card-art-grain" aria-hidden="true" />
        </div>
        <div className="game-card-info">
          <div className="game-card-copy">
            <div className="game-card-title-row">
              <h3>{game.title}</h3>
            </div>
            <p>{game.kicker}</p>
          </div>
          <span className="game-card-category">{game.genre}</span>
        </div>
      </Link>
      {onToggleSaved && (
        <button
          className={`game-save${saved ? " is-saved" : ""}`}
          type="button"
          onClick={() => onToggleSaved(game.slug)}
          aria-label={saved ? `Remove ${game.title} from saved games` : `Save ${game.title}`}
          aria-pressed={saved}
        >
          <Heart size={17} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      )}
    </article>
  );
}
