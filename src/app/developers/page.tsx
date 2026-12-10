import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, FileArchive, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Game Developer Partners",
  description: "Learn how Gamez reviews HTML5 game submissions, embeds, licensing, and monetization before applying as a developer partner.",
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
            <p>Gamez is opening the lobby to licensed games from independent developers. Verified accounts can follow submissions and request reviewed artwork changes for their published games; every new title still passes the existing review and release safeguards.</p>
            <div className="developer-hero-actions">
              <Link className="button button-primary" href="/submit-game">Submit a game <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="button button-quiet" href="/developers/dashboard">Developer dashboard <ArrowRight size={15} aria-hidden="true" /></Link>
              <span><ShieldCheck size={15} aria-hidden="true" /> Nothing is published automatically</span>
            </div>
          </section>

          <section className="developer-guide-grid" aria-label="Partner review guide">
            <article className="developer-guide-card">
              <span className="developer-card-index">01 <FileArchive size={18} aria-hidden="true" /></span>
              <h2>Hosted game or HTML5 build.</h2>
              <p>Share a public HTTPS URL that allows embedding, or upload a ZIP with <code>index.html</code> at its root. For the first review, avoid login walls and disclose any network calls, ads, analytics, or SDKs.</p>
              <ul>
                <li>Responsive across desktop and mobile screens.</li>
                <li>Provide controls, age guidance, and any known browser limitations.</li>
                <li>Use only HTTPS links and artwork you have permission to share.</li>
              </ul>
            </article>
            <article className="developer-guide-card">
              <span className="developer-card-index">02 <ShieldCheck size={18} aria-hidden="true" /></span>
              <h2>Rights before release.</h2>
              <p>Before publication, we need written permission covering the specific game and assets. You keep ownership; the agreement should state exactly what Gamez may do.</p>
              <ul>
                <li>Host or embed, distribute to players, and promote the approved title.</li>
                <li>Display approved artwork, studio name, and attribution on the listing.</li>
                <li>Place ads around the game, plus any agreed revenue share, reporting, and payment terms.</li>
                <li>Define term, territory, updates, takedowns, warranties, and who handles support.</li>
                <li>The dashboard can record interest in Gamez-managed ads; that does not activate ads or replace an approved provider and signed terms.</li>
              </ul>
            </article>
            <article className="developer-guide-card">
              <span className="developer-card-index">03 <Check size={18} aria-hidden="true" /></span>
              <h2>Review, agreement, then listing.</h2>
              <p>Every title starts as private and pending. Review approval is separate from publication: we verify rights, sign the publishing agreement, and confirm safe hosting before adding an indexable Gamez page.</p>
              <ul>
                <li>Submitted ZIPs stay private and are not executed on Gamez&apos;s own origin.</li>
                <li>Only approved, signed, safely hosted games enter the public catalogue and sitemap.</li>
                <li>Thumbnail changes from developer accounts remain private until a reviewer approves them.</li>
                <li>External embeds load only after a player chooses to start.</li>
              </ul>
            </article>
          </section>

          <section className="developer-save-guide" id="checkpoint-sync" aria-labelledby="checkpoint-sync-title">
            <div className="developer-save-guide-copy">
              <span className="article-index">OPTIONAL · PLAYER PROGRESS</span>
              <h2 id="checkpoint-sync-title">Let players keep a checkpoint.</h2>
              <p>Gamez can save a small JSON checkpoint per game. On launch, accept <code>gamez:session:restore</code>, restore only the fields your game understands, then acknowledge with <code>gamez:session:ready</code>. Send <code>gamez:session:save</code> after meaningful progress—not every frame.</p>
              <ul>
                <li>Hosted games must check the exact Gamez origin and reply to that origin.</li>
                <li>Uploaded ZIPs use an opaque sandbox; echo the supplied <code>bridgeToken</code> on bridge messages.</li>
                <li>Keep saves to game data. Never send emails, account IDs, passwords, or tokens.</li>
                <li>Guest saves remain on-device; signing into Gamez lets supported saves follow the player across devices.</li>
              </ul>
              <p className="developer-save-guide-note">Example: <code>{'{ level: 3, bestScore: 840 }'}</code>. Gamez also accepts optional non-negative score and played-time totals. Keep the state small and validate it before using it.</p>
              <a className="button button-quiet" href="/downloads/sticky-man-fights-gamez-sample.zip" download="sticky-man-fights-gamez-sample.zip"><FileArchive size={15} aria-hidden="true" /> Download the five-level Gamez save sample</a>
            </div>
            <pre aria-label="Hosted game save bridge example"><code>{`const gamezOrigin = "https://gamez-psi.vercel.app";
let gamezReady = false;

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== gamezOrigin) return;
  const message = event.data;
  if (message?.channel !== "gamez" ||
      message.type !== "gamez:session:restore" ||
      message.version !== 1) return;

  restoreProgress(message.state); // null means no prior checkpoint
  window.parent.postMessage({
    channel: "gamez", type: "gamez:session:ready"
  }, event.origin);
  gamezReady = true;
});

function saveCheckpoint(state, score) {
  if (!gamezReady) return;
  window.parent.postMessage({
    channel: "gamez", type: "gamez:session:save",
    state, score
  }, gamezOrigin);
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
            <Link className="button button-primary" href="/submit-game">Start a submission <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>
        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <Link className="brand footer-brand" href="/" aria-label="Gamez home">gamez<span className="brand-period">.</span></Link>
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/submit-game">SUBMIT A GAME <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
