"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  Flame,
  Gamepad2,
  Heart,
  Search,
  Sparkles,
  Star,
  TrendingUp,
  Users,
} from "lucide-react";
import type { Game, GameDiscoveryStats } from "@/lib/games";
import { BrandLogo } from "@/components/brand-logo";
import { BrandWatermark } from "@/components/brand-watermark";
import { GameCard } from "@/components/game-card";
import { SiteHeader } from "@/components/site-header";

type HomeHubProps = { catalogue: Game[]; discoveryStats: GameDiscoveryStats[] };
type CollectionFilter = "all" | "trending" | "new";

type MobileCategoryDefinition = { key: "mind" | "rush" | "friends"; title: string; subtitle: string; emoji: string; match: RegExp };

function formatCount(value: number) {
  return new Intl.NumberFormat("en-IN", { notation: value >= 1_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

function getDateValue(value: string | null | undefined) {
  return value ? Date.parse(value) || 0 : 0;
}

const mobileCategoryDefinitions: MobileCategoryDefinition[] = [
  { key: "mind", title: "Train your brain", subtitle: "Puzzles, words and little wins", emoji: "🧠", match: /puzz|memory|word|logic|brain|match/i },
  { key: "rush", title: "Adrenaline rush", subtitle: "Quick action and fast runs", emoji: "🏎️", match: /race|racing|action|sport|arcade|drift|run/i },
  { key: "friends", title: "With friends", subtitle: "Games to share together", emoji: "🙌", match: /friend|party|multi.?player|social|co.?op|versus/i },
];

export function HomeHub({ catalogue, discoveryStats }: HomeHubProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [activeGenre, setActiveGenre] = useState("All games");
  const [activeCollection, setActiveCollection] = useState<CollectionFilter>("all");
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
    function focusSearch() {
      const isMobile = window.matchMedia("(max-width: 560px), (max-height: 500px) and (orientation: landscape) and (max-width: 900px)").matches;
      if (!isMobile) {
        searchRef.current?.focus();
        return;
      }
      const trigger = document.getElementById("mobile-search-trigger");
      if (trigger?.getAttribute("aria-expanded") === "true") document.getElementById("mobile-site-search")?.focus();
      else trigger?.click();
    }

    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        focusSearch();
      }
      if (event.key === "/" && !["INPUT", "TEXTAREA"].includes((event.target as HTMLElement)?.tagName)) {
        event.preventDefault();
        focusSearch();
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
  const discoveryBySlug = useMemo(() => new Map(discoveryStats.map((item) => [item.slug, item])), [discoveryStats]);
  const rankedGames = useMemo(() => catalogue
    .map((game, index) => ({ game, index, stats: discoveryBySlug.get(game.slug) }))
    .sort((left, right) => (right.stats?.trendingScore ?? 0) - (left.stats?.trendingScore ?? 0)
      || (right.stats?.playCount ?? 0) - (left.stats?.playCount ?? 0)
      || (right.stats?.playerCount ?? 0) - (left.stats?.playerCount ?? 0)
      || getDateValue(right.stats?.releasedAt ?? right.stats?.publishedAt) - getDateValue(left.stats?.releasedAt ?? left.stats?.publishedAt)
      || left.index - right.index)
    .map(({ game }) => game), [catalogue, discoveryBySlug]);
  const featuredGames = useMemo(() => rankedGames.slice(0, 3), [rankedGames]);
  const featuredGame = featuredGames[0] ?? catalogue[0] ?? null;
  const trendingGames = useMemo(() => rankedGames.filter((game) => {
    const stats = discoveryBySlug.get(game.slug);
    return Boolean(stats && (stats.trendingScore > 0 || stats.activePlayers30d > 0 || stats.playCount > 0));
  }), [discoveryBySlug, rankedGames]);
  const newlyLaunchedGames = useMemo(() => [...catalogue]
    .filter((game) => discoveryBySlug.get(game.slug)?.isNewlyLaunched)
    .sort((left, right) => getDateValue(discoveryBySlug.get(right.slug)?.publishedAt) - getDateValue(discoveryBySlug.get(left.slug)?.publishedAt)),
  [catalogue, discoveryBySlug]);

  const filteredGames = useMemo(() => {
    const query = search.trim().toLowerCase();
    const mobileCategory = mobileCategoryDefinitions.find((category) => category.key === activeMobileCategory);
    const collectionGames = activeCollection === "trending"
      ? trendingGames
      : activeCollection === "new"
        ? newlyLaunchedGames
        : catalogue;
    return collectionGames.filter((game) => {
      const searchable = `${game.title} ${game.genre} ${game.kicker} ${game.description}`;
      const matchesGenre = mobileCategory
        ? mobileCategory.match.test(searchable)
        : activeGenre === "All games" || game.genre === activeGenre;
      const matchesSearch = !query || searchable.toLowerCase().includes(query);
      return matchesGenre && matchesSearch;
    });
  }, [activeCollection, activeGenre, activeMobileCategory, catalogue, newlyLaunchedGames, search, trendingGames]);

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
    setActiveCollection("all");
    setActiveMobileCategory((current) => current === category ? null : category);
    document.getElementById("explore")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function chooseCollection(collection: Exclude<CollectionFilter, "all">) {
    setSearch("");
    setActiveGenre("All games");
    setActiveMobileCategory(null);
    setActiveCollection((current) => current === collection ? "all" : collection);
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
              <button
                className={`mobile-category-card mobile-collection-card${activeCollection === "trending" ? " mobile-collection-card-active" : ""}`}
                type="button"
                data-tone="trending"
                onClick={() => chooseCollection("trending")}
                aria-pressed={activeCollection === "trending"}
                aria-label={`Trending, ${trendingGames.length} ${trendingGames.length === 1 ? "game" : "games"}`}
              >
                <span className="mobile-collection-icon" aria-hidden="true"><TrendingUp size={17} /></span>
                <span className="mobile-category-copy"><strong>Trending</strong><small>Games players are into</small></span>
                <span className="mobile-category-count">{trendingGames.length} {trendingGames.length === 1 ? "GAME" : "GAMES"}</span>
              </button>
              <button
                className={`mobile-category-card mobile-collection-card${activeCollection === "new" ? " mobile-collection-card-active" : ""}`}
                type="button"
                data-tone="new"
                onClick={() => chooseCollection("new")}
                aria-pressed={activeCollection === "new"}
                aria-label={`Newly launched, ${newlyLaunchedGames.length} ${newlyLaunchedGames.length === 1 ? "game" : "games"}`}
              >
                <span className="mobile-collection-icon" aria-hidden="true"><Sparkles size={17} /></span>
                <span className="mobile-category-copy"><strong>Newly launched</strong><small>Fresh from the arcade</small></span>
                <span className="mobile-category-count">{newlyLaunchedGames.length} {newlyLaunchedGames.length === 1 ? "GAME" : "GAMES"}</span>
              </button>
            </div>
          </section>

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
              <div className="hero-notes" aria-label="PlayThox highlights">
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
              {featuredGame && <BrandWatermark variant="feature" />}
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

          {featuredGames.length ? (
            <section className="featured-games-section" aria-labelledby="featured-games-title">
              <div className="featured-games-heading">
                <div>
                  <span className="featured-games-kicker"><Flame size={14} aria-hidden="true" /> PLAYER PICKS · MOST PLAYED &amp; LOVED</span>
                  <h2 id="featured-games-title">What players are into.</h2>
                  <p>Featured picks rank by recent activity, recorded plays, and player feedback.</p>
                </div>
                <Link className="featured-games-link" href="#explore">Browse the full arcade <ArrowRight size={15} aria-hidden="true" /></Link>
              </div>
              <div className="featured-games-grid">
                {featuredGames.map((game, index) => {
                  const stats = discoveryBySlug.get(game.slug);
                  const statusLabel = stats?.isNewlyLaunched ? "NEW RELEASE" : stats?.activePlayers30d ? "TRENDING" : "PLAYER PICK";
                  return (
                    <Link
                      key={game.slug}
                      className="featured-game-card"
                      href={`/games/${game.slug}`}
                      style={{ backgroundImage: `linear-gradient(180deg, rgba(13,19,17,.1) 0%, rgba(13,19,17,.26) 35%, rgba(13,19,17,.93) 100%), url("${game.cover}")` }}
                      aria-label={`Featured player pick ${index + 1}: ${game.title}`}
                    >
                      <span className="featured-game-topline"><span>{index === 0 ? "TOP PLAYER PICK" : `FEATURED 0${index + 1}`}</span><span>{statusLabel}</span></span>
                      <BrandWatermark variant="feature" />
                      <span className="featured-game-copy">
                        <span className="featured-game-meta">{game.genre.toUpperCase()} <i>·</i> {game.playTime.toUpperCase()}</span>
                        <strong>{game.title}</strong>
                        <span className="featured-game-metrics">
                          <span><Flame size={13} aria-hidden="true" /> {formatCount(stats?.playCount ?? 0)} plays</span>
                          <span><Users size={13} aria-hidden="true" /> {formatCount(stats?.activePlayers30d ?? 0)} active</span>
                          {stats?.ratingCount ? <span><Star size={12} fill="currentColor" aria-hidden="true" /> {stats.averageRating.toFixed(1)}</span> : null}
                        </span>
                      </span>
                      <span className="featured-game-open" aria-hidden="true"><ArrowUpRight size={16} /></span>
                    </Link>
                  );
                })}
              </div>
              <p className="featured-games-footnote">Play counts are aggregate signed-in starts; guest play stays private and is not included.</p>
            </section>
          ) : (
            <section className="mobile-featured-empty" aria-label="PlayThox is growing">
              <Gamepad2 size={21} aria-hidden="true" />
              <span><strong>The lobby is growing.</strong><small>Reviewed partner games will appear here.</small></span>
            </section>
          )}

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
              <div className="collection-filter-list" role="group" aria-label="Curated game collections">
                <button type="button" className={`collection-filter${activeCollection === "trending" ? " collection-filter-active" : ""}`} aria-pressed={activeCollection === "trending"} onClick={() => { setActiveCollection("trending"); setActiveGenre("All games"); setActiveMobileCategory(null); }}>
                  <TrendingUp size={14} aria-hidden="true" /> Trending
                </button>
                <button type="button" className={`collection-filter${activeCollection === "new" ? " collection-filter-active" : ""}`} aria-pressed={activeCollection === "new"} onClick={() => { setActiveCollection("new"); setActiveGenre("All games"); setActiveMobileCategory(null); }}>
                  <Sparkles size={14} aria-hidden="true" /> Newly launched
                </button>
              </div>
              <div className="genre-list" role="tablist" aria-label="Filter games by genre">
                {categories.map((genre) => {
                  const selected = activeCollection === "all" && activeGenre === genre;
                  return (
                    <button
                      key={genre}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={`genre-chip${selected ? " genre-chip-active" : ""}`}
                      onClick={() => { setActiveGenre(genre); setActiveCollection("all"); setActiveMobileCategory(null); }}
                    >
                      {genre === "All games" && <Gamepad2 size={15} aria-hidden="true" />}
                      {genre}
                    </button>
                  );
                })}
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
                    discovery={discoveryBySlug.get(game.slug)}
                    featured={index === 0 && activeCollection === "all" && activeGenre === "All games" && !activeMobileCategory && !search}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <span className="empty-state-icon"><Search size={21} aria-hidden="true" /></span>
                <h3>{!catalogue.length ? "No games are published yet." : activeCollection === "new" ? "No games launched in the last 30 days." : activeCollection === "trending" && !trendingGames.length ? "The charts are warming up." : "No games match this search."}</h3>
                <p>
                  {!catalogue.length
                    ? "Approval alone does not publish a game. Listings appear after the rights agreement is signed and the build is safely hosted."
                    : activeCollection === "new"
                      ? "Check back after the next approved partner release, or browse the full catalogue."
                      : activeCollection === "trending" && !trendingGames.length
                        ? "Trending rankings appear as signed-in players start games and share feedback."
                        : "Try another search or switch the category."}
                </p>
                {catalogue.length ? (
                  <button type="button" className="button button-dark" onClick={() => { setSearch(""); setActiveGenre("All games"); setActiveCollection("all"); setActiveMobileCategory(null); }}>Clear filters</button>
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
              <p>Sometimes you want a whole adventure. Sometimes you just want a quick puzzle before your tea gets cold. PlayThox is a growing collection of free online games made for the little gaps in your day.</p>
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
            <BrandLogo className="footer-brand" />
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/affiliates">FOR AFFILIATES <span>✳</span></Link>
            <Link className="footer-made footer-developer-link" href="/developers">FOR DEVELOPERS <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
