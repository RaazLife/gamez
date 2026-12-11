"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  Gamepad2,
  Heart,
  Search,
  Sparkles,
} from "lucide-react";
import type { Game } from "@/lib/games";
import { GameCard } from "@/components/game-card";
import { SiteHeader } from "@/components/site-header";

type HomeHubProps = { catalogue: Game[] };

type MobileCategoryDefinition = { key: "mind" | "rush" | "friends"; title: string; subtitle: string; emoji: string; match: RegExp };

const mobileCategoryDefinitions: MobileCategoryDefinition[] = [
  { key: "mind", title: "Train your brain", subtitle: "Puzzles, words and little wins", emoji: "🧠", match: /puzz|memory|word|logic|brain|match/i },
  { key: "rush", title: "Adrenaline rush", subtitle: "Quick action and fast runs", emoji: "🏎️", match: /race|racing|action|sport|arcade|drift|run/i },
  { key: "friends", title: "With friends", subtitle: "Games to share together", emoji: "🙌", match: /friend|party|multi.?player|social|co.?op|versus/i },
];

export function HomeHub({ catalogue }: HomeHubProps) {
  const router = useRouter();
  const featuredGame = catalogue[0] ?? null;
  const [search, setSearch] = useState("");
  const [activeGenre, setActiveGenre] = useState("All games");
  const [activeMobileCategory, setActiveMobileCategory] = useState<MobileCategoryDefinition["key"] | null>(null);
  const [savedGames, setSavedGames] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("q");
    if (fromUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Read the submitted search after client hydration to avoid SSR mismatch.
      setSearch(fromUrl);
    }

    try {
      const saved = window.localStorage.getItem("gamez:saved-games");
      if (saved) setSavedGames(JSON.parse(saved) as string[]);
    } catch {
      // Keep the page useful when storage is unavailable or blocked.
    }
  }, []);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "/" && !["INPUT", "TEXTAREA"].includes((event.target as HTMLElement)?.tagName)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape" && document.activeElement === searchRef.current) {
        setSearch("");
        searchRef.current?.blur();
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const categories = useMemo(() => ["All games", ...Array.from(new Set(catalogue.map((game) => game.genre)))], [catalogue]);
  const mobileCategories = useMemo(() => mobileCategoryDefinitions.map((category) => {
    const games = catalogue.filter((game) => category.match.test(`${game.genre} ${game.title} ${game.kicker} ${game.description}`));
    return { ...category, games };
  }), [catalogue]);

  const filteredGames = useMemo(() => {
    const query = search.trim().toLowerCase();
    const mobileCategory = mobileCategoryDefinitions.find((category) => category.key === activeMobileCategory);
    return catalogue.filter((game) => {
      const searchable = `${game.title} ${game.genre} ${game.kicker} ${game.description}`;
      const matchesGenre = mobileCategory
        ? mobileCategory.match.test(searchable)
        : activeGenre === "All games" || game.genre === activeGenre;
      const matchesSearch = !query || searchable.toLowerCase().includes(query);
      return matchesGenre && matchesSearch;
    });
  }, [activeGenre, activeMobileCategory, catalogue, search]);

  function toggleSaved(slug: string) {
    setSavedGames((current) => {
      const updated = current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug];
      try {
        window.localStorage.setItem("gamez:saved-games", JSON.stringify(updated));
      } catch {
        // Saving is a nice-to-have, not a blocker for playing.
      }
      return updated;
    });
  }

  function chooseMobileCategory(category: MobileCategoryDefinition["key"]) {
    setSearch("");
    setActiveGenre("All games");
    setActiveMobileCategory((current) => current === category ? null : category);
    document.getElementById("explore")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function surpriseMe() {
    if (!catalogue.length) return;
    const game = catalogue[Math.floor(Math.random() * catalogue.length)];
    router.push(`/games/${game.slug}`);
  }

  return (
    <>
      <SiteHeader
        currentSearch={search}
        onSearchChange={setSearch}
        inputRef={searchRef}
        playHref={featuredGame ? `/games/${featuredGame.slug}` : "/#explore"}
        playLabel={featuredGame ? "Play now" : "Browse games"}
      />
      <main className="home-page">
        <div className="page-shell home-page-shell">
          <section className="mobile-home-categories" aria-label="Choose a game category">
            <div className="mobile-home-section-heading"><span>FIND YOUR NEXT GAME</span><span>SWIPE TO EXPLORE</span></div>
            <div className="mobile-category-rail">
              {mobileCategories.map((category) => (
                <button
                  key={category.key}
                  className="mobile-category-card"
                  type="button"
                  data-tone={category.key}
                  disabled={!category.games.length}
                  onClick={() => chooseMobileCategory(category.key)}
                  aria-pressed={activeMobileCategory === category.key}
                  aria-label={`${category.title}, ${category.games.length ? `${category.games.length} games` : "more games coming soon"}`}
                >
                  <span className="mobile-category-emoji" aria-hidden="true">{category.emoji}</span>
                  <span className="mobile-category-copy"><strong>{category.title}</strong><small>{category.subtitle}</small></span>
                  <span className="mobile-category-count">{category.games.length ? `${category.games.length} ${category.games.length === 1 ? "GAME" : "GAMES"}` : "COMING SOON"}</span>
                </button>
              ))}
            </div>
          </section>

          {featuredGame ? (
            <section className="mobile-featured-strip" aria-label={`Featured game: ${featuredGame.title}`}>
              <Link className="mobile-featured-link" href={`/games/${featuredGame.slug}`} style={{ backgroundImage: `linear-gradient(90deg, rgba(14,17,24,.96) 0%, rgba(14,17,24,.74) 48%, rgba(14,17,24,.1) 100%), url("${featuredGame.cover}")` }}>
                <span className="mobile-featured-kicker">FEATURED GAME</span>
                <strong>{featuredGame.title}</strong>
                <span className="mobile-featured-action">Play now <ArrowRight size={15} aria-hidden="true" /></span>
              </Link>
            </section>
          ) : (
            <section className="mobile-featured-empty" aria-label="Gamez is growing">
              <Gamepad2 size={21} aria-hidden="true" />
              <span><strong>The lobby is growing.</strong><small>Reviewed partner games will appear here.</small></span>
            </section>
          )}

          <section className="hero-panel" aria-labelledby="hero-title">
            <div className="hero-copy">
              <p className="eyebrow"><span className="eyebrow-dot" /> {featuredGame ? "A LITTLE ARCADE FOR THE IN-BETWEEN" : "A PARTNER ARCADE, BUILT WITH CARE"}</p>
              <h1 id="hero-title">
                {featuredGame ? <>Good games.<br /><span>Great breaks.</span></> : <>The next good game<br /><span>is on its way.</span></>}
              </h1>
              <p className="hero-description">
                {featuredGame
                  ? "A handpicked corner of the internet for your next five-minute escape. Find something fun, press play, and get right to it."
                  : "The lobby only lists reviewed games with signed publishing rights and safe hosting. New partner games will appear here once their release checks are complete."}
              </p>
              <div className="hero-actions">
                {featuredGame ? (
                  <Link className="button button-primary" href={`/games/${featuredGame.slug}`}>
                    Play {featuredGame.title} <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                ) : (
                  <a className="button button-primary" href="#explore">View the published catalogue <ArrowRight size={17} aria-hidden="true" /></a>
                )}
                <a className="button button-quiet" href="#explore">Browse the arcade</a>
              </div>
              <div className="hero-notes" aria-label="Gamez highlights">
                <span><Check size={14} aria-hidden="true" /> Reviewed releases</span>
                <span><Check size={14} aria-hidden="true" /> Signed rights</span>
                <span><Check size={14} aria-hidden="true" /> Safe external hosting</span>
              </div>
            </div>
            <div className={`hero-visual${featuredGame ? "" : " hero-visual-empty"}`}>
              {featuredGame ? (
                <div
                  className="hero-cover"
                  role="img"
                  aria-label={`${featuredGame.title} game artwork`}
                  style={{ backgroundImage: `url("${featuredGame.cover}")` }}
                />
              ) : (
                <div className="hero-empty-art">
                  <Gamepad2 size={42} aria-hidden="true" />
                  <strong>Partner games coming soon</strong>
                  <span>Only approved, safely published games appear here.</span>
                </div>
              )}
              <div className="hero-visual-shade" aria-hidden="true" />
              {featuredGame && (
                <>
                  <span className="hero-stamp"><Sparkles size={13} aria-hidden="true" /> PUBLISHED PARTNER PICK</span>
                  <Link className="hero-game-label" href={`/games/${featuredGame.slug}`}>
                    <span className="hero-game-meta">{featuredGame.genre.toUpperCase()} <span>·</span> {featuredGame.playTime.toUpperCase()}</span>
                    <strong>{featuredGame.title}</strong>
                    <span className="hero-game-play">Play this game <ArrowUpRight size={15} aria-hidden="true" /></span>
                  </Link>
                </>
              )}
              <span className="hero-orbit hero-orbit-one" aria-hidden="true" />
              <span className="hero-orbit hero-orbit-two" aria-hidden="true" />
            </div>
          </section>

          <section className="lobby-section" id="explore" aria-labelledby="lobby-title">
            <div className="section-heading">
              <div>
                <p className="section-kicker">THE LOBBY <span>·</span> {catalogue.length ? `${catalogue.length} PUBLISHED ${catalogue.length === 1 ? "GAME" : "GAMES"}` : "NO PUBLISHED GAMES YET"}</p>
                <h2 id="lobby-title"><span className="desktop-lobby-title">Find your kind of fun</span><span className="mobile-lobby-title">Top games to play</span><span className="heading-period">.</span></h2>
              </div>
              <button className="surprise-button" type="button" onClick={surpriseMe} disabled={!catalogue.length}>
                <Sparkles size={15} aria-hidden="true" /> Surprise me <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="discover-row" id="categories">
              <div className="genre-list" role="tablist" aria-label="Filter games by category">
                {categories.map((genre) => (
                  <button
                    key={genre}
                    type="button"
                    role="tab"
                    aria-selected={activeGenre === genre}
                    className={`genre-chip${activeGenre === genre ? " genre-chip-active" : ""}`}
                    onClick={() => { setActiveGenre(genre); setActiveMobileCategory(null); }}
                  >
                    {genre === "All games" && <Gamepad2 size={15} aria-hidden="true" />}
                    {genre}
                  </button>
                ))}
              </div>
              <span className="result-count">{filteredGames.length} {filteredGames.length === 1 ? "game" : "games"}</span>
            </div>

            {filteredGames.length ? (
              <div className="game-grid">
                {filteredGames.map((game, index) => (
                  <GameCard
                    key={game.slug}
                    game={game}
                    saved={savedGames.includes(game.slug)}
                    onToggleSaved={toggleSaved}
                    featured={index === 0 && activeGenre === "All games" && !search}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <span className="empty-state-icon"><Search size={21} aria-hidden="true" /></span>
                <h3>{catalogue.length ? "No games match this search." : "No games are published yet."}</h3>
                <p>
                  {catalogue.length
                    ? "Try another search or switch the category."
                    : "Approval alone does not publish a game. Listings appear after the rights agreement is signed and the build is safely hosted."}
                </p>
                {catalogue.length ? (
                  <button type="button" className="button button-dark" onClick={() => { setSearch(""); setActiveGenre("All games"); setActiveMobileCategory(null); }}>Clear filters</button>
                ) : (
                  <Link className="button button-dark" href="/developers">For game developers <ArrowRight size={15} aria-hidden="true" /></Link>
                )}
              </div>
            )}
          </section>

          {catalogue.length > 0 && (
            <section className="saved-note" aria-label="Saved games tip">
              <div className="saved-note-icon"><Heart size={18} aria-hidden="true" /></div>
              <div><strong>Found a keeper?</strong><p>Tap the little heart on any game to save it for next time. Your list stays right here on this device.</p></div>
              <span className="saved-note-count">{savedGames.length ? `${savedGames.length} SAVED` : "YOUR OWN SHORTLIST"}</span>
            </section>
          )}

          <section className="about-section" id="about" aria-labelledby="about-title">
            <div className="about-heading">
              <span className="about-index">01 / ABOUT THE ARCADE</span>
              <h2 id="about-title">Big fun.<br /><em>Small commitment.</em></h2>
            </div>
            <div className="about-copy">
              <p>Sometimes you want a whole adventure. Sometimes you just want a quick puzzle before your tea gets cold. Gamez is a growing collection of free online games made for the little gaps in your day.</p>
              <p>Every published game runs right in your browser. Pick an arcade challenge, a gentle puzzle or a quick race; play with a keyboard, mouse or touch screen, and come back whenever you feel like it. No install, and no account is required to play.</p>
              <div className="about-facts">
                <span><Clock3 size={15} aria-hidden="true" /> Games for a spare minute</span>
                <span><Gamepad2 size={15} aria-hidden="true" /> Built for the browser</span>
              </div>
            </div>
          </section>
        </div>

        <footer className="site-footer">
          <div className="footer-inner">
            <Link className="brand footer-brand" href="/">
              <Image src="/brand-mark.svg" alt="" width={30} height={30} />
              <span>gamez<span className="brand-period">.</span></span>
            </Link>
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/developers">FOR DEVELOPERS <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
