import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen, Check, Cloud, Code2, ExternalLink, FileArchive, Globe, Megaphone, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Independent Developer Handbook",
  description: "Build, upload, or host a browser game on PlayThox with optional player saves, cross-device multiplayer rooms, and cooperative house-promotion breaks.",
  alternates: { canonical: "/developers/docs" },
};

const sdkExample = `// Load /sdk/v1.js before your game code.
const playthox = window.PlayThoxSDK?.connect({
  playthoxOrigin: "https://gamez-psi.vercel.app",
  stateVersion: 2,
  migrations: {
    1: (oldState) => ({ ...oldState, unlocked: oldState.unlocked ?? [] }),
  },
  onRestore({ state, slot, stateVersion }) {
    if (state) game.restoreProgress(state, { slot, stateVersion });
  },
});

async function saveCheckpoint(slot = "default") {
  const result = await playthox?.saveAsync(
    { level: game.level, coins: game.coins, unlocked: game.unlocked },
    { score: game.score, playedSeconds: game.playedSeconds, slot, stateVersion: 2 },
  );
  if (result?.status === "queued") await playthox?.flush();
}

// Optional, private achievement and aggregate event: no player data/properties.
await playthox?.achievements.unlock("first-victory");
await playthox?.analytics.track("level-complete");

// Optional: pause at a natural break, then request a first-party house promotion.
async function showBreakAtLevelEnd() {
  game.pause();
  await playthox?.ads?.requestBreak({ placement: "level-end" });
  game.resume();
}`;

const multiplayerExample = `async function hostRoom() {
  const result = await playthox?.multiplayer?.createRoom({
    displayName: "Ada",
    maxPlayers: 4,
  });
  if (result?.status !== "ready") return showSoloMode();

  showInviteCode(result.room.code);
  playthox.multiplayer.onPlayersChanged((players) => renderPlayers(players));
  playthox.multiplayer.onMessage(({ playerId, type, payload }) => {
    if (type === "player-move" && isValidMove(payload)) {
      applyRemoteMove(playerId, payload);
    }
  });
}

async function joinRoom(code) {
  const result = await playthox?.multiplayer?.joinRoom({
    code,
    displayName: "Lin",
  });
  if (result?.status !== "ready") return showSoloMode();
  showInviteCode(result.room.code);
}

async function sendMove(move) {
  const result = await playthox?.multiplayer?.send("player-move", move);
  if (result?.status !== "sent") queueOrRetryMove(move);
}

async function exitRoom() {
  await playthox?.multiplayer?.leaveRoom();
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
            <p>Choose a creation path, understand review and release, and use the optional PlayThox SDK for checkpoints and safe house-promotion breaks. PlayThox house promos are active; paid ads and revenue sharing are not.</p>
            <div className="developer-hero-actions">
              <Link className="button button-primary" href="/submit-game">Start a submission <ArrowRight size={16} aria-hidden="true" /></Link>
              <a className="button button-quiet" href="/sdk/v1.js" target="_blank" rel="noopener noreferrer"><Code2 size={15} aria-hidden="true" /> View SDK v1</a>
              <span><ShieldCheck size={15} aria-hidden="true" /> Review and written rights are required</span>
            </div>
          </section>

          <nav className="developer-docs-toc" aria-label="Handbook sections">
            <a href="#build-paths">Build paths</a>
            <a href="#review-release">Review and release</a>
            <a href="#save-sync">Save, slots, and SDK</a>
            <a href="#multiplayer">Multiplayer</a>
            <a href="#analytics">Custom analytics</a>
            <a href="#partner-api">Partner catalog API</a>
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
              <p>The SDK is a small browser script for the version 1 message bridge. The exact first-party URL <code>https://gamez-psi.vercel.app/sdk/v1.js</code> is allowlisted and preserved during uploaded-build scanning, so checkpoint saves, cross-device multiplayer, and PlayThox house-promotion requests keep working. It is the only first-party SDK URL exception; third-party ad SDKs remain disallowed.</p>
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
                  <li>Top-level state must be a JSON object of at most 48 KiB. Account saves support up to 16 named slots (for example, <code>default</code>, <code>campaign</code>, or <code>ironman</code>); each game&apos;s slots stay scoped to that player.</li>
                  <li>Optional score and played-time metrics are normalized to non-negative whole numbers. Save responses acknowledge persistence, distinguish local/device saves from cloud saves, and can be retried with <code>saveAsync()</code> or drained with <code>flush()</code>.</li>
                  <li>When your save format changes, set a <code>stateVersion</code> and provide pure migrations from older versions. A failed or unsupported migration leaves the original checkpoint untouched; always validate migrated and restored data.</li>
                  <li>Save after level completion, important unlocks, or pause—not every frame. The parent rate-limits bridge messages to roughly one per second.</li>
                  <li>At an optional natural break, pause your game and await <code>playthox.ads.requestBreak({"{ placement: 'level-end' }"})</code>. The request may show a PlayThox house promotion in the player, including fullscreen; continue/resume after the promise resolves.</li>
                  <li>A missing checkpoint arrives as <code>state: null</code>. Validate any restored values before applying them. Guests use local browser storage; signed-in players can sync private saves to their player account.</li>
                </ul>
              </div>
              <div className="developer-doc-example">
                <div className="developer-doc-example-heading"><span><Code2 size={13} aria-hidden="true" /> HTML5 game integration</span><a href="/sdk/v1.js" target="_blank" rel="noopener noreferrer">SDK source <ExternalLink size={12} aria-hidden="true" /></a></div>
                <pre aria-label="PlayThox SDK save and restore example"><code>{sdkExample}</code></pre>
                <p>The SDK accepts messages only from the configured exact PlayThox origin. For uploaded builds, it automatically echoes the per-frame bridge token while the iframe stays opaque-origin sandboxed. Do not add <code>allow-same-origin</code>.</p>
              </div>
            </div>
            <div className="developer-doc-callout developer-doc-callout-soft"><Cloud size={16} aria-hidden="true" /><p><strong>Handshake behavior:</strong> <code>onRestore</code> can return a promise; SDK v1 sends <code>playthox:session:ready</code> after your restore finishes. For durable-write status use <code>saveAsync()</code>; a successful call reports the acknowledged storage result. <code>flush()</code> waits for queued save requests. If you disable automatic ready with <code>autoReady: false</code>, call <code>playthox.ready()</code> after restoring.</p></div>
            <p className="developer-doc-muted">The repository also contains a typed package source at <code>packages/playthox-sdk/</code>, a complete starter at <code>examples/playthox-sdk-v1-starter/</code>, and an isolated bridge simulator. Run <code>npm run sdk:simulator</code> in the repository to test saves, private achievements, and aggregate events entirely in local browser storage; the simulator does not contact PlayThox services. Loading the browser script is sufficient; the optional typed npm package is not published yet.</p>
          </section>

          <section className="developer-doc-section developer-doc-sdk-api" aria-labelledby="sdk-api-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">SDK V1 / QUICK REFERENCE</span>
              <h2 id="sdk-api-title">Small API, predictable boundary.</h2>
            </div>
            <div className="developer-doc-api-grid">
              <article><code>PlayThoxSDK.connect(options)</code><p>Configure the exact PlayThox origin and optional async <code>onRestore({"{ state, updatedAt, gameSlug, slot, stateVersion, migratedFrom }"})</code> callback. The SDK applies your registered migrations before calling it.</p></article>
              <article><code>playthox.save(state, metrics?)</code><p>Queue a checkpoint and return whether it was accepted locally. Options include <code>{"{ slot, stateVersion }"}</code>; the slot is a short game-chosen name, and the state version enables your migrations.</p></article>
              <article><code>playthox.saveAsync(state, options?)</code><p>Resolve with the parent&apos;s save acknowledgement, including <code>saved</code>/<code>queued</code>/<code>unavailable</code> status and device/cloud storage. Failed writes remain retryable.</p></article>
              <article><code>playthox.flush()</code><p>Wait for pending save acknowledgements; useful before leaving a checkpoint or changing pages.</p></article>
              <article><code>playthox.sessions.load(slot)</code><p>Load another named checkpoint and receive its state, slot, version, score, play time, and update time.</p></article>
              <article><code>playthox.requestRestore()</code><p>Ask the parent to resend the current checkpoint after the initial restore handshake.</p></article>
              <article><code>playthox.achievements.unlock(id)</code><p>Unlock an opaque game-defined achievement ID. Player achievements are private and are not a public leaderboard.</p></article>
              <article><code>playthox.analytics.track(eventName)</code><p>Record a bounded aggregate event name only. Do not send player identifiers, properties, or personal data.</p></article>
              <article><code>playthox.ready()</code><p>Use this when <code>autoReady: false</code>; it tells PlayThox that your game has applied the restored state.</p></article>
              <article><code>playthox.ads.requestBreak({"{ placement }"})</code><p>Optional placements are <code>level-end</code>, <code>pause</code>, or <code>user-requested</code>. Pause first; await a result of <code>{"{ status: \"shown\" | \"unavailable\" }"}</code> before resuming. The PlayThox house-promotion break integration was already updated in the prior SDK release and remains available; it is not paid advertising.</p></article>
              <article><code>playthox.multiplayer.createRoom(options)</code><p>Create a temporary room and share its eight-character invite code. Room sizes are 2–8 (default 4); the caller gets a room summary with a random player ID and current players.</p></article>
              <article><code>playthox.multiplayer.joinRoom({"{ code, displayName }"})</code><p>Join a room for the current published game using its invite code. A full, expired, or different-game room is rejected.</p></article>
              <article><code>playthox.multiplayer.send(type, payload)</code><p>Broadcast a JSON object (up to 4 KiB) to room peers. Use message types of 1–48 letters, numbers, dots, underscores, or hyphens; limit traffic to 20 messages/second per player.</p></article>
              <article><code>playthox.multiplayer.onMessage(callback)</code><p>Subscribe to transient peer messages with <code>{"{ playerId, type, payload, sequence, sequenceGap }"}</code>. Sequence gaps are a signal to request your own state resync; delivery and game-state agreement are not guaranteed.</p></article>
              <article><code>playthox.multiplayer.onResyncRequired(callback)</code><p>Receive the sender, expected sequence, and sequence observed when a gap is detected. Implement game-specific recovery; the SDK does not replay missing messages.</p></article>
              <article><code>playthox.multiplayer.onPlayersChanged(callback)</code><p>Subscribe to live room presence. <code>onConnectionChanged(callback)</code> reports connected/reconnecting/disconnected transitions; <code>onLifecycle(callback)</code> reports when the parent page becomes visible or hidden.</p></article>
              <article><code>playthox.multiplayer.leaveRoom()</code><p>Leave the current room and release the temporary player session. The SDK also asks the parent to clean up on destroy/frame close.</p></article>
            </div>
            <p className="developer-doc-muted">The production script is <a href="/sdk/v1.js" target="_blank" rel="noopener noreferrer">/sdk/v1.js</a>. Pin that versioned URL in your game. Local PlayThox development can use an exact localhost origin; hosted games must set the production PlayThox origin.</p>
          </section>

          <section id="multiplayer" className="developer-doc-section" aria-labelledby="multiplayer-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">04 / CROSS-DEVICE MULTIPLAYER</span>
              <h2 id="multiplayer-title">Invite a friend into the same live game room.</h2>
              <p>SDK v1 rooms work in desktop and mobile browsers, including installed PWAs. One player creates a room and shares its eight-character code; friends enter that code from another device to join the same published game.</p>
            </div>
            <div className="developer-doc-sdk-layout">
              <div className="developer-doc-copy">
                <h3>Room flow</h3>
                <ul>
                  <li>Load <code>/sdk/v1.js</code> and call <code>PlayThoxSDK.connect()</code> as usual. The room API becomes available after the player has started the game and the restore handshake is complete.</li>
                  <li>Create a room with <code>createRoom({"{ displayName, maxPlayers }"})</code>, show <code>result.room.code</code>, and let the game UI collect the code for <code>joinRoom({"{ code, displayName }"})</code>. Invite codes are case-insensitive; show a solo/offline path if a room is unavailable.</li>
                  <li>Room capacity is 2–8 players (four by default). Presence updates arrive through <code>onPlayersChanged</code>; connection transitions arrive through <code>onConnectionChanged</code>. Rooms are temporary and expire after two hours without a live member.</li>
                  <li>Use <code>send(type, payload)</code> and <code>onMessage(callback)</code> for real-time game events. Messages are transient, JSON-object payloads capped at 4 KiB and 20 per second per player. The service does not save or replay game state.</li>
                  <li>Validate every incoming event against your game rules. SDK v1 adds per-sender message sequences, duplicate/stale rejection, and gap notifications through <code>onResyncRequired</code>; it does not replay messages or reconcile game state. It is not an authoritative game server or anti-cheat system. The parent attempts capability-scoped room rejoin after transient network loss and reports <code>reconnecting</code>. Handle <code>onLifecycle</code> visibility changes and implement your own acknowledgements and resynchronization.</li>
                </ul>
                <h3>Privacy and platform</h3>
                <p>Room sessions use random temporary player IDs and optional display names. The bearer credential and Realtime topic stay in the PlayThox parent; game code receives only its public room summary and player messages. Do not put account credentials, personal information, secrets, or trusted game decisions in client messages: every player can inspect and modify their own client.</p>
                <p>Only currently published games with a signed publishing agreement can open rooms. Browser/PWA support is in scope; native iOS and Android SDKs are not included in this release. Test invite entry, reconnects, orientation changes, and mobile background/resume behavior on the devices you support.</p>
              </div>
              <div className="developer-doc-example">
                <div className="developer-doc-example-heading"><span><Code2 size={13} aria-hidden="true" /> Cross-device room integration</span><a href="/sdk/v1.js" target="_blank" rel="noopener noreferrer">SDK source <ExternalLink size={12} aria-hidden="true" /></a></div>
                <pre aria-label="PlayThox SDK multiplayer room example"><code>{multiplayerExample}</code></pre>
                <p>A successful <code>send()</code> means the realtime service accepted the broadcast, not that every peer processed it. Keep critical game state recoverable and handle <code>unavailable</code> results without blocking solo play.</p>
              </div>
            </div>
          </section>

          <section id="analytics" className="developer-doc-section" aria-labelledby="analytics-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">05 / FIRST-PARTY CUSTOM ANALYTICS</span>
              <h2 id="analytics-title">Measure game events without collecting player profiles.</h2>
              <p>The optional <code>analytics.track(eventName)</code> API records event counts, not event payloads.</p>
            </div>
            <div className="developer-doc-callout developer-doc-callout-soft"><Cloud size={16} aria-hidden="true" /><p>Use a short, stable event name such as <code>level-complete</code> or <code>daily-challenge-start</code>. Event keys are bounded; arbitrary properties, user IDs, emails, device IDs, and free-form payloads are not accepted. The SDK allows up to 10 calls per frame per minute; the server caps each game at 32 event names/day and 10,000 occurrences/name/day. Developer dashboards show 30-day aggregate counts only after a name reaches 10 occurrences. Old aggregates are pruned after 90 days during subsequent writes. Do not use these events for advertising, sensitive profiling, or competitive score verification.</p></div>
          </section>

          <section id="partner-api" className="developer-doc-section" aria-labelledby="partner-api-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">06 / PARTNER CATALOG API</span>
              <h2 id="partner-api-title">Show PlayThox games on your website.</h2>
              <p>The read-only Partner Catalog API returns public metadata and PlayThox game links. It does not expose private builds, source URLs, player data, account credentials, or save data.</p>
            </div>
            <div className="developer-doc-sdk-layout">
              <div className="developer-doc-copy">
                <h3>Endpoint and access</h3>
                <p>Send a <code>GET</code> request to <code>https://gamez-psi.vercel.app/api/v1/games</code> with a Bearer key created from the approved developer workspace. Only published games with signed release terms and no archive marker are returned. Each game includes a <code>playUrl</code> back to PlayThox.</p>
                <ul>
                  <li>Register your website&apos;s exact HTTPS origin in the integration form. Wildcards and URL paths are not accepted; localhost is allowed for testing.</li>
                  <li>The publishable <code>ptx_pub_</code> key is visible to visitors and limited to this public catalog. Browser Origin checks are not strong client identity because non-browser callers can spoof them; never use this key for private data.</li>
                  <li>Keep the <code>ptx_sec_</code> server secret in your backend only. Never bundle it in a browser or mobile app; have mobile clients call your own backend.</li>
                  <li>Full keys are shown once, stored only as hashes, and can be rotated or revoked. The current limit is 120 requests per minute per integration.</li>
                  <li>Revenue share and payouts are not active in this API release. This catalog endpoint does not report earnings.</li>
                </ul>
                <Link className="button button-primary" href="/developers/integrations">Manage partner API integrations <ArrowRight size={15} aria-hidden="true" /></Link>
              </div>
              <div className="developer-doc-example">
                <div className="developer-doc-example-heading"><span><Code2 size={13} aria-hidden="true" /> Browser catalog request</span><Link href="/developers/integrations">Manage keys <ArrowRight size={12} aria-hidden="true" /></Link></div>
                <pre aria-label="PlayThox partner catalog API request example"><code>{`const response = await fetch("https://gamez-psi.vercel.app/api/v1/games", {
  headers: { Authorization: "Bearer ptx_pub_YOUR_KEY" },
});
const { data } = await response.json();

for (const game of data) {
  addGameCard(game.title, game.playUrl);
}`}</code></pre>
                <p>For service-to-service requests, use the server-only key from your backend. The API returns public game metadata and a PlayThox URL; it does not provide private game-file downloads.</p>
              </div>
            </div>
          </section>

          <section id="ads" className="developer-doc-section" aria-labelledby="ads-title">
            <div className="developer-doc-section-heading">
              <span className="article-index">07 / ADS & MONETIZATION</span>
              <h2 id="ads-title">House promotions are live; paid ads are not.</h2>
              <p>PlayThox can promote published games below the player, in the large-screen sidebar, and at optional SDK-requested breaks.</p>
            </div>
            <div className="developer-doc-ad-status">
              <span className="developer-doc-card-icon"><Megaphone size={18} aria-hidden="true" /></span>
              <div>
                <strong>House promotions do not create developer revenue.</strong>
                <p>They are first-party PlayThox game recommendations. The dashboard reports signed-in play starts, registered players, and 30-day active players, plus house-promotion impressions and clicks for your titles. These first-party metrics do not identify individual players and are not paid-ad impressions or earnings.</p>
                <p>Paid revenue sharing and payouts are deliberately inactive. They require an approved compatible web provider, signed title-specific split terms, and an approved payout/compliance path; until then there are no estimated earnings, revenue balances, or payout details collected. Uploaded builds are scanned for recognized ad-network code: PlayThox removes only standalone external provider script tags from HTML and reports the count, while remaining inline, bundled, dynamic, or ambiguous integrations still block review. Hosted URLs are not fetched and require manual review. All signed public game listings may show clearly labelled first-party PlayThox recommendations after the player and in the large-screen sidebar; games can also request an optional house-promotion break through SDK v1. These promotions are not paid ads or developer revenue. Third-party ad networks and SDKs remain disallowed.</p>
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
