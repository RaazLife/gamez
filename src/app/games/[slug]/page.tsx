import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Clock3, Gamepad2, Keyboard, MousePointer2 } from "lucide-react";
import { GameMobileExperience } from "@/components/game-mobile-experience";
import { HousePromotion } from "@/components/house-promotion";
import { GameEngagement } from "@/components/game-engagement";
import { GameCard } from "@/components/game-card";
import { SiteHeader } from "@/components/site-header";
import { getPublicGameReleaseInfo, getPublishedGames } from "@/lib/catalog";
import { getGame, getRelatedGames, isHousePromotionEligible, type GameMode, siteUrl } from "@/lib/games";

type GamePageProps = { params: Promise<{ slug: string }> };

export const dynamicParams = true;
export const revalidate = 300;

export async function generateMetadata({ params }: GamePageProps): Promise<Metadata> {
  const { slug } = await params;
  const catalogue = await getPublishedGames();
  const game = getGame(slug, catalogue);
  if (!game) return { title: "Game not found", robots: { index: false, follow: false } };

  return {
    title: `Play ${game.title} Free Online`,
    description: `${game.description} Play ${game.title} free in your browser on PlayThox. No downloads needed.`,
    alternates: { canonical: `/games/${game.slug}` },
    openGraph: {
      type: "website",
      title: `${game.title} — Play free online on PlayThox`,
      description: game.description,
      url: `/games/${game.slug}`,
      images: [{ url: new URL(game.cover, siteUrl).toString(), width: 900, height: 600, alt: `${game.title} game artwork` }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${game.title} — Play free online on PlayThox`,
      description: game.description,
      images: [new URL(game.cover, siteUrl).toString()],
    },
  };
}

function formatReleaseDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function getHowToPlay(mode: GameMode | null, title: string, sourceType?: "hosted" | "uploaded") {
  if (mode === null) return [
    "Press Play game to launch the HTML5 game.",
    "Use the controls shown inside the game. Controls can vary between partner titles.",
    sourceType === "uploaded"
      ? "This uploaded build runs from a separate static host inside the sandboxed player."
      : "This hosted game runs in a sandboxed frame. If the developer blocks embedding, use the link below the player.",
  ];
  if (mode === "lane") return ["Press Start driving to begin a run.", "Move left or right to change lanes and steer clear of traffic.", "Keep going to build your distance. If you clip a car, start a fresh run and try again."];
  if (mode === "stack") return [`Start ${title} to set the scoop in motion.`, "Tap the moving layer or press Space when it lines up with the stack.", "Keep your layers balanced and see how tall you can make your sundae."];
  if (mode === "memory") return ["Press Start matching to shuffle the cards.", "Flip any two cards. If the pictures match, they stay face-up.", "Find all six pairs. There is no timer, so take your time and remember what you have seen."];
  return [`Press Start popping to begin a 30-second round of ${title}.`, "Tap or click each floating bubble before it drifts away.", "Pop as many as you can and see if you can beat your personal best."];
}

export default async function GamePage({ params }: GamePageProps) {
  const { slug } = await params;
  const catalogue = await getPublishedGames();
  const game = getGame(slug, catalogue);
  if (!game) notFound();

  const related = getRelatedGames(game.slug, 3, catalogue);
  const eligiblePromotionTargets = related.filter(isHousePromotionEligible);
  const currentGameSupportsHousePromotions = isHousePromotionEligible(game);
  const playerPromotion = currentGameSupportsHousePromotions ? eligiblePromotionTargets[0] ?? null : null;
  const sidebarPromotion = currentGameSupportsHousePromotions ? eligiblePromotionTargets[1] ?? eligiblePromotionTargets[0] ?? null : null;
  const steps = getHowToPlay(game.mode, game.title, game.source?.type);
  const releaseInfo = game.source ? await getPublicGameReleaseInfo(game.slug) : null;
  const releaseDate = releaseInfo ? formatReleaseDate(releaseInfo.releasedAt) : null;
  const gameStructuredData = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: game.title,
    description: game.longDescription,
    url: `${siteUrl}/games/${game.slug}`,
    image: new URL(game.cover, siteUrl).toString(),
    genre: game.genre,
    ...(game.source ? { author: { "@type": "Organization", name: game.source.developerName } } : {}),
    gamePlatform: "Web browser",
    applicationCategory: "GameApplication",
    playMode: "SinglePlayer",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    publisher: { "@type": "Organization", name: "PlayThox", url: siteUrl },
  };
  const breadcrumbData = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
      { "@type": "ListItem", position: 2, name: "Games", item: `${siteUrl}/#explore` },
      { "@type": "ListItem", position: 3, name: game.title, item: `${siteUrl}/games/${game.slug}` },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(gameStructuredData).replace(/</g, "\\u003c") }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbData).replace(/</g, "\\u003c") }} />
      <SiteHeader playHref={`/games/${game.slug}`} playLabel="Play this game" backHref="/" />
      <main className="game-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/#explore">{game.genre}</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{game.title}</span>
          </nav>

          <section className="game-detail-heading" aria-labelledby="game-title">
            <div className="game-title-copy">
              <div className="game-title-kicker"><span className="game-title-dot" style={{ background: game.accent }} /> {game.genre.toUpperCase()} <span>·</span> FREE BROWSER GAME</div>
              <h1 id="game-title">{game.title}<span className="heading-period">.</span></h1>
              <p>{game.kicker}</p>
            </div>
            <div className="game-title-facts">
              <span><Clock3 size={15} aria-hidden="true" /> {game.playTime}</span>
              <span><Gamepad2 size={15} aria-hidden="true" /> {game.difficulty}</span>
            </div>
          </section>

          <div className="game-layout">
            <div className="game-main-column">
              <GameMobileExperience game={game} promotedGame={playerPromotion} />
              <section className="game-description" aria-labelledby="about-game-title">
                <div className="game-description-header">
                  <span className="article-index">01 / THE GAME</span>
                  <span className="free-pill"><Check size={13} aria-hidden="true" /> Free to play</span>
                </div>
                <h2 id="about-game-title">A good little game for a spare minute.</h2>
                <p>{game.longDescription}</p>
                {game.source && (
                  <p className="game-developer-credit">
                    Game provided by <strong>{game.source.developerName}</strong>
                    {game.source.developerUrl && (
                      <> · <a href={game.source.developerUrl} target="_blank" rel="noopener noreferrer">Visit developer</a></>
                    )}
                  </p>
                )}
              </section>
              <section className="game-release-info" aria-labelledby="game-release-title">
                <div className="game-release-heading">
                  <span className="article-index">VERSION &amp; UPDATES</span>
                  <h2 id="game-release-title">Release details</h2>
                </div>
                {releaseInfo ? (
                  <div className="game-release-facts">
                    <span><small>LIVE VERSION</small><strong>v{releaseInfo.versionNumber}</strong></span>
                    {releaseDate && <span><small>LAST RELEASED</small><strong>{releaseDate}</strong></span>}
                  </div>
                ) : (
                  <p>Version numbers and release dates are not publicly available for this title yet.</p>
                )}
              </section>
              {game.source && <GameEngagement slug={game.slug} title={game.title} />}
            </div>

            <aside className="game-sidebar">
              <section className="how-to-card" aria-labelledby="how-to-title">
                <div className="sidebar-card-heading">
                  <span className="sidebar-icon"><Keyboard size={17} aria-hidden="true" /></span>
                  <div><span className="article-index">QUICK START</span><h2 id="how-to-title">How to play</h2></div>
                </div>
                <ol className="how-to-steps">
                  {steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
                <div className="control-tip"><MousePointer2 size={15} aria-hidden="true" /><span>{game.controls}</span></div>
              </section>

              <section className="sidebar-note">
                <span className="sidebar-note-mark">g<span>.</span></span>
                <p><strong>No account required to play.</strong> No install. Just a game and the time you have.</p>
              </section>
              {sidebarPromotion && <HousePromotion game={sidebarPromotion} placement="sidebar" />}
            </aside>
          </div>

          <section className="game-faq" aria-labelledby="faq-title">
            <div className="faq-intro">
              <span className="article-index">THE SMALL PRINT</span>
              <h2 id="faq-title">A couple of things worth knowing.</h2>
            </div>
            <div className="faq-list">
              <details>
                <summary>Can I play {game.title} for free?<span>+</span></summary>
                <p>Yes. This PlayThox demo is free to play right in your browser. There is nothing to download and no account required.</p>
              </details>
              <details>
                <summary>Does it work on my phone?<span>+</span></summary>
                <p>Yes. The game page is responsive, and {game.title} supports touch input as well as its keyboard or mouse controls.</p>
              </details>
              <details>
                <summary>Do I need to install anything?<span>+</span></summary>
                <p>No. Guest play is always available. Supported games save a session on this device, and signing in can sync supported progress between devices. Some uploaded games keep saves inside the game itself.</p>
              </details>
            </div>
          </section>

          {related.length > 0 && (
            <section className="related-section" aria-labelledby="related-title">
              <div className="section-heading related-heading">
                <div><p className="section-kicker">KEEP THE BREAK GOING</p><h2 id="related-title">A few more from the lobby<span className="heading-period">.</span></h2></div>
                <Link className="text-link" href="/#explore">All games <ArrowRight size={15} aria-hidden="true" /></Link>
              </div>
              <div className="game-grid related-grid">
                {related.map((relatedGame) => <GameCard key={relatedGame.slug} game={relatedGame} />)}
              </div>
            </section>
          )}
        </div>

        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <BrandLogo className="footer-brand" />
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/developers">FOR DEVELOPERS <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
