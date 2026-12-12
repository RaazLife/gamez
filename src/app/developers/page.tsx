import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, FileArchive, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Game Developer Partners",
  description: "Learn how PlayThox reviews HTML5 game submissions, embeds, licensing, and monetization before applying as a developer partner.",
  alternates: { canonical: "/developers" },
};

export default function DevelopersPage() {
  return (
    <>
      <SiteHeader />
      <main className="developer-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">For developers</span>
          </nav>

          <section className="developer-hero developer-guide-hero">
            <span className="developer-eyebrow"><span /> A HOME FOR HTML5 GAMES</span>
            <h1>Independent games.<br /><em>Thoughtfully played.</em></h1>
            <p>Independent developers can start in the browser code studio, import a ZIP or folder to edit, or submit a hosted HTTPS game. First, apply with a complete profile and verified email; a PlayThox admin must approve your developer account before game uploads or submissions open. Game approval and publication remain separate safeguards.</p>
            <div className="developer-hero-actions">
              <Link className="button button-primary" href="/developers/dashboard">Open developer dashboard <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="button button-quiet" href="/submit-game">Submit a game <ArrowRight size={15} aria-hidden="true" /></Link>
              <Link className="button button-quiet" href="/developers/docs">Integration handbook <ArrowRight size={15} aria-hidden="true" /></Link>
              <Link className="button button-quiet" href="/developers/docs#partner-api">Partner catalog API <ArrowRight size={15} aria-hidden="true" /></Link>
              <span><ShieldCheck size={15} aria-hidden="true" /> Review and written rights required</span>
            </div>
          </section>

          <section className="developer-guide-grid" aria-label="Partner review guide">
            <article className="developer-guide-card">
              <span className="developer-card-index">01 <FileArchive size={18} aria-hidden="true" /></span>
              <h2>Three ways to make a game.</h2>
              <p>Use the in-browser code studio, import a ZIP/folder to edit, or share a public HTTPS URL that allows embedding. ZIP builds need <code>index.html</code> at their root. For review, avoid login walls and disclose network calls, ads, analytics, and SDKs.</p>
              <ul>
                <li>Responsive across desktop and mobile screens.</li>
                <li>Provide controls, age guidance, and any known browser limitations.</li>
                <li>Use only HTTPS links and artwork you have permission to share.</li>
              </ul>
            </article>
            <article className="developer-guide-card">
              <span className="developer-card-index">02 <ShieldCheck size={18} aria-hidden="true" /></span>
              <h2>Rights before release.</h2>
              <p>Before publication, we need written permission covering the specific game and assets. You keep ownership; the agreement should state exactly what PlayThox may do.</p>
              <ul>
                <li>Host or embed, distribute to players, and promote the approved title.</li>
                <li>Display approved artwork, studio name, and attribution on the listing.</li>
                <li>Promote other PlayThox games around the player; these house promotions do not generate developer revenue.</li>
                <li>Any future paid-ad placements, reporting, revenue share, and payouts require a compatible provider, written terms, and separate activation.</li>
                <li>Define term, territory, updates, takedowns, warranties, and who handles support.</li>
                <li>The dashboard can record interest in future paid placements; it does not activate a network or replace approved provider setup and signed terms.</li>
              </ul>
            </article>
            <article className="developer-guide-card">
              <span className="developer-card-index">03 <Check size={18} aria-hidden="true" /></span>
              <h2>Review, agreement, then listing.</h2>
              <p>Every title starts as private and pending. Review approval is separate from publication: we verify rights, sign the publishing agreement, and confirm safe hosting before adding an indexable PlayThox page.</p>
              <ul>
                <li>Submitted ZIPs stay private and are not executed on PlayThox&apos;s own origin.</li>
                <li>Only approved, signed, safely hosted games enter the public catalogue and sitemap.</li>
                <li>Thumbnail changes from developer accounts remain private until a reviewer approves them.</li>
                <li>External embeds load only after a player chooses to start.</li>
              </ul>
            </article>
          </section>

          <section className="developer-save-guide" id="checkpoint-sync" aria-labelledby="checkpoint-sync-title">
            <div className="developer-save-guide-copy">
              <span className="article-index">OPTIONAL · PLAYER PROGRESS</span>
              <h2 id="checkpoint-sync-title">Let players sync a checkpoint.</h2>
              <p>Load the versioned <code>/sdk/v1.js</code> script and call <code>PlayThoxSDK.connect</code>. SDK v1 verifies the parent origin and handles the uploaded-build token; your game only restores and saves its own JSON state.</p>
              <ul>
                <li>Guest checkpoints stay on this device; signed-in players can sync supported saves across devices.</li>
                <li>Save small JSON objects at meaningful points. Never send emails, account IDs, passwords, or credentials.</li>
                <li>The SDK works in hosted games and uploaded ZIPs without relaxing the iframe sandbox.</li>
                <li>No account token is exposed to the game. Games without the bridge still play normally.</li>
              </ul>
              <p className="developer-save-guide-note">State limit: 48 KiB per save. Example: <code>{'{ level: 3, bestScore: 840 }'}</code>. The full guide covers restore timing, metrics, message limits, and manual restore acknowledgements.</p>
              <Link className="button button-quiet" href="/developers/docs#save-sync"><FileArchive size={15} aria-hidden="true" /> Read the SDK integration guide</Link>
            </div>
            <pre aria-label="PlayThox SDK save bridge example"><code>{`const playthox = window.PlayThoxSDK?.connect({
  playthoxOrigin: "https://gamez-psi.vercel.app",
  onRestore({ state }) {
    if (state) game.restoreProgress(state);
  },
});

function saveCheckpoint() {
  playthox?.save(
    { level: game.level, coins: game.coins },
    { score: game.score, playedSeconds: game.playedSeconds }
  );
}`}</code></pre>
          </section>

          <section className="developer-terms-note">
            <span className="developer-terms-icon"><ShieldCheck size={19} aria-hidden="true" /></span>
            <div>
              <strong>Rights checklist, not a contract.</strong>
              <p>This page is an operational checklist, not legal advice or a binding license. Have a qualified lawyer review the partner agreement, privacy disclosures, age-rating obligations, and any ad or revenue-share terms for the markets you serve.</p>
            </div>
          </section>

          <section className="developer-bottom-cta">
            <div><span className="article-index">READY WHEN YOU ARE</span><h2>Let&apos;s make a good break.</h2></div>
            <Link className="button button-primary" href="/developers/dashboard">Open developer dashboard <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>
        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <BrandLogo className="footer-brand" />
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/submit-game">SUBMIT A GAME <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
