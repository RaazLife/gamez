import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen, Check, Cloud, Code2, ExternalLink, FileArchive, Globe, Megaphone, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Independent Developer Handbook",
  description: "Build, upload, or host an HTML5 game on PlayThox and add optional player checkpoint sync with the versioned PlayThox SDK.",
  alternates: { canonical: "/developers/docs" },
};

const sdkExample = `// Load the SDK first in index.html:
// <script src="https://gamez-psi.vercel.app/sdk/v1.js"></script>

const gamez = window.GamezSDK?.connect({
  gamezOrigin: "https://gamez-psi.vercel.app",
  onRestore({ state }) {
    if (state) {
      // Validate it and restore only fields your game recognizes.
      game.restoreProgress(state);
    }
  },
});

// Call at a checkpoint, level end, or other meaningful save point.
function saveCheckpoint() {
  gamez?.save(
    { level: game.level, coins: game.coins, unlocked: game.unlocked },
    { score: game.score, playedSeconds: game.playedSeconds }
  );
}`;

export default function DeveloperDocsPage() {
  return (
    <>
      <SiteHeader />
      <main className="developer-page developer-docs-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/developers">For developers</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Integration handbook</span>
          </nav>

          <section className="developer-hero developer-guide-hero">
            <span className="developer-eyebrow"><span /> INDEPENDENT DEVELOPER HANDBOOK</span>
            <h1>Build it. Bring it.<br /><em>Keep players going.</em></h1>
            <p>Choose the creation path that fits your game, understand the private review and release steps, and use the optional PlayThox SDK to sync player checkpoints. PlayThox publishing is reviewed; ads are not active today.</p>
            <div className="developer-hero-actions">
              <Link className="button button-primary" href="/submit-game">Start a submission <ArrowRight size={16} aria-hidden="true" /></Link>
              <a className="button button-quiet" href="/sdk/v1.js" target="_blank" rel="noopener noreferrer"><Code2 size={15} aria-hidden="true" /> View SDK v1</a>
              <span><ShieldCheck size={15} aria-hidden="true" /> Review and written rights are required</span>
            </div>
          </section>

          <nav className="developer-docs-toc" aria-label="Handbook sections">
            <a href="#build-paths">Build paths</a>
            <a href="#review-release">Review and release</a>
            <a href="#save-sync">Save and sync</a>
            <a href="#ads">Advertising</a>
          </nav>

          <section id="build-paths" className="developer-doc-section" aria-labelledby="build-paths-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">01 / CHOOSE A PATH</span>
              <h2 id="build-paths-title">Build in PlayThox, bring a ZIP, or host it yourself.</h2>
              <p>All three paths enter the same private review queue. There is no automatic publication.</p>
            </div>
            <div className="developer-doc-pathways">
              <article className="developer-doc-card">
                <span className="developer-doc-card-icon"><Code2 size={18} aria-hidden="true" /></span>
                <h3>Build in the browser</h3>
                <p>Start from the playable HTML/CSS/JavaScript starter, or import a ZIP/folder and edit supported text files in the code studio. Rename or remove files from the file list, or add JPG, PNG, and WebP images into an asset folder and copy an HTML snippet to link them.</p>
                <ul>
                  <li>Use Check build to inspect the root entry point, common HTML/CSS asset links, mobile metadata, and image alt text. These static checks do not execute JavaScript; preview the game to test runtime behavior.</li>
                  <li>README.md is optional but useful for controls, build notes, and asset credits. package.json is not required and PlayThox does not run npm scripts; build locally and include the final static output.</li>
                  <li>The form packages and privately uploads the build for review; no manual ZIP export is needed. You can also share an expiring preview link with a collaborator.</li>
                </ul>
              </article>
              <article className="developer-doc-card">
                <span className="developer-doc-card-icon"><FileArchive size={18} aria-hidden="true" /></span>
                <h3>Upload a ZIP</h3>
                <p>Choose an HTML5 ZIP to open it in the same editor. Make changes, add source files, preview it, then submit the private build.</p>
                <ul>
                  <li>Put a non-empty <code>index.html</code> at the ZIP root.</li>
                  <li>Upload limit: 50 MiB; extracted build limit: 120 MiB; 300 files maximum.</li>
                  <li>Each file is limited to 32 MiB; text editing is limited to 2 MiB per file.</li>
                </ul>
              </article>
              <article className="developer-doc-card">
                <span className="developer-doc-card-icon"><Globe size={18} aria-hidden="true" /></span>
                <h3>Host the game yourself</h3>
                <p>Submit a public HTTPS URL on a separate host. You control deployments and assets; PlayThox embeds the approved URL after the player starts the game.</p>
                <ul>
                  <li>Allow embedding from the PlayThox site and test mobile behavior.</li>
                  <li>Do not require an account wall to reach the submitted game.</li>
                  <li>Keep the site live and tell PlayThox when the approved build changes.</li>
                </ul>
              </article>
            </div>
            <div className="developer-doc-callout"><ShieldCheck size={16} aria-hidden="true" /><p>Only submit games and assets you own or are authorized to distribute. Tell reviewers about third-party scripts, network calls, analytics, logins, payment features, ads, and personal data collection.</p></div>
          </section>

          <section id="review-release" className="developer-doc-section" aria-labelledby="review-release-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">02 / REVIEW & RELEASE</span>
              <h2 id="review-release-title">Submission is not publication.</h2>
              <p>Review, rights, and the public release are intentionally separate steps.</p>
            </div>
            <ol className="developer-doc-steps">
              <li><strong>Sign in with a confirmed PlayThox account.</strong><span>Your submission and developer dashboard are linked to that account.</span></li>
              <li><strong>Submit the build or hosted URL and game details.</strong><span>Submissions stay private while reviewers inspect the game, artwork, disclosures, and rights.</span></li>
              <li><strong>Complete the written publishing agreement.</strong><span>The agreement should cover the specific game and assets, hosting or embedding, attribution, term, takedowns, and any allowed monetization.</span></li>
              <li><strong>Wait for a separate release decision.</strong><span>Review approval does not publish. A reviewer records the signed agreement and hosting checks before a public listing is created.</span></li>
            </ol>
            <p className="developer-doc-muted">After publication, use the developer dashboard to review player feedback, request thumbnail changes, submit a version update for review, and inspect released version history. New thumbnails stay private until an admin approves them; the current approved image remains live.</p>
            <div className="developer-doc-actions"><Link className="button button-quiet" href="/developers">Read the partner review guide <ArrowRight size={14} aria-hidden="true" /></Link><a className="button button-quiet" href="/submit-game"><BookOpen size={14} aria-hidden="true" /> Open the submission form</a></div>
          </section>

          <section id="save-sync" className="developer-doc-section" aria-labelledby="save-sync-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">03 / OPTIONAL PLAYER PROGRESS</span>
              <h2 id="save-sync-title">Use the PlayThox SDK for checkpoint saves.</h2>
              <p>The SDK is a small browser script for the existing version 1 message bridge. It does not add a backend dependency to your game; its public <code>GamezSDK</code> JavaScript global remains unchanged for compatibility.</p>
            </div>
            <div className="developer-doc-sdk-layout">
              <div className="developer-doc-copy">
                <h3>What players get</h3>
                <ul>
                  <li>Guests save on the current device/browser.</li>
                  <li>Players signed into PlayThox can sync supported checkpoints to their PlayThox account and resume on another device.</li>
                  <li>If cloud saving is temporarily unavailable, PlayThox falls back to an on-device save when possible.</li>
                  <li>PlayThox passes game state only—not a player email, account ID, password, or Supabase token.</li>
                </ul>
                <h3>What your game implements</h3>
                <p>Restore only fields your game understands, then save a small JSON object at meaningful checkpoints. PlayThox scopes the save to the published game&apos;s slug. Keep your own game save if useful; the PlayThox checkpoint is an optional sync copy.</p>
                <ul>
                  <li>Top-level state must be a JSON object of at most 48 KiB.</li>
                  <li>Optional score and played-time metrics are normalized to non-negative whole numbers.</li>
                  <li>Save after level completion, important unlocks, or pause—not every frame. The parent rate-limits bridge messages to roughly one per second.</li>
                  <li>A missing checkpoint arrives as <code>state: null</code>. Validate any restored values before applying them.</li>
                </ul>
              </div>
              <div className="developer-doc-example">
                <div className="developer-doc-example-heading"><span><Code2 size={13} aria-hidden="true" /> HTML5 game integration</span><a href="/sdk/v1.js" target="_blank" rel="noopener noreferrer">SDK source <ExternalLink size={12} aria-hidden="true" /></a></div>
                <pre aria-label="PlayThox SDK save and restore example"><code>{sdkExample}</code></pre>
                <p>The SDK accepts messages only from the configured exact PlayThox origin. For uploaded builds, it automatically echoes the per-frame bridge token while the iframe stays opaque-origin sandboxed. Do not add <code>allow-same-origin</code>.</p>
              </div>
            </div>
            <div className="developer-doc-callout developer-doc-callout-soft"><Cloud size={16} aria-hidden="true" /><p><strong>Handshake behavior:</strong> <code>onRestore</code> can return a promise; SDK v1 sends <code>gamez:session:ready</code> after your restore finishes. The save method returns <code>true</code> when a message is posted to the PlayThox parent—not a guarantee of cloud persistence. If you disable automatic ready with <code>autoReady: false</code>, call <code>gamez.ready()</code> after restoring.</p></div>
          </section>

          <section className="developer-doc-section developer-doc-sdk-api" aria-labelledby="sdk-api-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">SDK V1 / QUICK REFERENCE</span>
              <h2 id="sdk-api-title">Small API, predictable boundary.</h2>
            </div>
            <div className="developer-doc-api-grid">
              <article><code>GamezSDK.connect(options)</code><p>Configure the exact PlayThox origin and optional <code>onRestore({"{ state, updatedAt, gameSlug }"})</code> callback. The callback may be async.</p></article>
              <article><code>gamez.save(state, metrics?)</code><p>Send a JSON object and optional <code>{"{ score, playedSeconds }"}</code>. Returns false before restore, outside an iframe, after destroy, or during the one-second throttle.</p></article>
              <article><code>gamez.requestRestore()</code><p>Ask the parent to resend the current checkpoint after the initial restore handshake.</p></article>
              <article><code>gamez.ready()</code><p>Use this when <code>autoReady: false</code>; it tells PlayThox that your game has applied the restored state.</p></article>
            </div>
            <p className="developer-doc-muted">The production script is <a href="/sdk/v1.js" target="_blank" rel="noopener noreferrer">/sdk/v1.js</a>. Pin that versioned URL in your game. Local PlayThox development can use an exact localhost origin; hosted games must set the production PlayThox origin.</p>
          </section>

          <section id="ads" className="developer-doc-section" aria-labelledby="ads-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">04 / ADS & MONETIZATION</span>
              <h2 id="ads-title">Ads through PlayThox are not live yet.</h2>
              <p>There is no PlayThox ad SDK, provider script, active placement, or guaranteed revenue share today.</p>
            </div>
            <div className="developer-doc-ad-status">
              <span className="developer-doc-card-icon"><Megaphone size={18} aria-hidden="true" /></span>
              <div>
                <strong>The dashboard toggle records interest only.</strong>
                <p>It does not turn on ads or grant permission to add an ad network to your game. PlayThox must first select and approve a provider, configure consent and reporting, and agree written monetization terms with each rights holder.</p>
                <p>If PlayThox-managed placements become available, they will be implemented outside the game frame unless a separate written agreement explicitly permits an in-game provider SDK. Do not add ad code, trackers, or third-party SDKs without reviewer approval.</p>
              </div>
            </div>
          </section>

          <section className="developer-bottom-cta">
            <div><span className="article-index">READY TO TEST YOUR INTEGRATION?</span><h2>Build, preview, then submit.</h2></div>
            <Link className="button button-primary" href="/submit-game">Open the submission studio <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
          <p className="developer-doc-footer-note"><Check size={14} aria-hidden="true" /> Technical documentation does not replace the publishing agreement, privacy notice, or legal review.</p>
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
