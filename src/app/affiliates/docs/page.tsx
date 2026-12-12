import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpenText, Code2, KeyRound, ShieldCheck, TriangleAlert } from "lucide-react";
import { AffiliateAuthProvider } from "@/components/player-auth";
import { SiteHeader } from "@/components/site-header";
import { siteUrl } from "@/lib/games";

export const metadata: Metadata = {
  title: "Affiliate API guide",
  description: "Authenticate server-side with a separate PlayThox affiliate key and request only games cleared for affiliate distribution and external embeds.",
  alternates: { canonical: "/affiliates/docs" },
};

export default function AffiliateApiGuidePage() {
  const playthoxOrigin = new URL(siteUrl).origin;

  return (
    <AffiliateAuthProvider>
      <SiteHeader />
      <main className="affiliate-page affiliate-docs-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/affiliates">For affiliates</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">API guide</span>
          </nav>

          <section className="affiliate-docs-hero">
            <span className="affiliate-eyebrow"><span /> READ-ONLY · SERVER-TO-SERVER</span>
            <h1>Affiliate API guide.</h1>
            <p>Use a dedicated affiliate account and API key to retrieve the current list of titles cleared for affiliate distribution and external embedding.</p>
            <div className="affiliate-docs-actions"><Link className="button button-primary" href="/affiliates">Open affiliate dashboard <ArrowRight size={15} aria-hidden="true" /></Link></div>
          </section>

          <div className="affiliate-docs-grid">
            <section className="affiliate-doc-card" aria-labelledby="affiliate-auth-title">
              <span className="affiliate-doc-icon"><KeyRound size={17} aria-hidden="true" /></span>
              <span className="article-index">01 · AUTHENTICATION</span>
              <h2 id="affiliate-auth-title">Keep the key on your server.</h2>
              <p>Create or revoke keys in your affiliate dashboard. A full key is shown once, stored only as a SHA-256 hash, and never returned by list requests.</p>
              <pre><code>{`curl \\
  -H "Authorization: Bearer $PLAYTHOX_AFFILIATE_API_KEY" \\
  "${playthoxOrigin}/api/v1/affiliates/games"`}</code></pre>
              <p>You may also send the key in <code>X-PlayThox-Affiliate-Key</code>. Requests from browsers are rejected: call from your backend, and never ship the secret in frontend JavaScript, an app bundle, or a public repository.</p>
            </section>

            <section className="affiliate-doc-card" aria-labelledby="affiliate-endpoint-title">
              <span className="affiliate-doc-icon"><Code2 size={17} aria-hidden="true" /></span>
              <span className="article-index">02 · ENDPOINT</span>
              <h2 id="affiliate-endpoint-title">List eligible games.</h2>
              <div className="affiliate-endpoint"><span>GET</span><code>/api/v1/affiliates/games</code></div>
              <p>Read-only JSON. The API returns public display metadata plus PlayThox play and embed URLs. It never returns game source/build URLs, credentials, player records, or save data.</p>
              <pre><code>{`{
  "data": [
    {
      "slug": "approved-game",
      "title": "Approved Game",
      "genre": "Puzzle",
      "description": "Public game description",
      "coverUrl": "https://…",
      "playUrl": "${playthoxOrigin}/games/approved-game",
      "embedUrl": "${playthoxOrigin}/embed/approved-game"
    }
  ],
  "meta": { "apiVersion": "1", "count": 1 }
}`}</code></pre>
              <p>Eligible titles are checked against live publication status and a private, active permission record for that specific game.</p>
            </section>

            <section className="affiliate-doc-card" aria-labelledby="affiliate-embed-title">
              <span className="affiliate-doc-icon"><BookOpenText size={17} aria-hidden="true" /></span>
              <span className="article-index">03 · EMBEDDING</span>
              <h2 id="affiliate-embed-title">Embed only approved titles.</h2>
              <p>Use an <code>embedUrl</code> returned by the API. The PlayThox embed route checks the game&apos;s signed permission again on each load and returns not found when permission is absent or revoked.</p>
              <pre><code>{`<iframe
  src="${playthoxOrigin}/embed/approved-game"
  title="Approved Game"
  width="960"
  height="600"
  loading="lazy"
  referrerpolicy="no-referrer"
  allow="autoplay; gamepad"
  allowfullscreen
></iframe>`}</code></pre>
              <p>The player must still choose to start a game. A game’s ordinary PlayThox publishing agreement does not imply affiliate or external-embed permission.</p>
            </section>

            <section className="affiliate-doc-card" aria-labelledby="affiliate-limits-title">
              <span className="affiliate-doc-icon"><ShieldCheck size={17} aria-hidden="true" /></span>
              <span className="article-index">04 · LIMITS & STATUS</span>
              <h2 id="affiliate-limits-title">Version 1 is catalog-only.</h2>
              <ul>
                <li>Up to 5 active keys per affiliate account.</li>
                <li>120 API requests per minute per affiliate account.</li>
                <li>Keys are server-only; there is no browser CORS access.</li>
                <li>No referral attribution, earnings estimates, commissions, balances, or payouts are active.</li>
                <li>Ad-network partnerships are separate and are not part of this API.</li>
              </ul>
            </section>
          </div>

          <aside className="affiliate-doc-warning"><TriangleAlert size={18} aria-hidden="true" /><p><strong>Revenue terms are not live.</strong> Percentage-based sharing is the intended model, but the rate, eligible revenue source, attribution window, currency, provider, minimum payout, and payout schedule are not finalized. No payable amounts are calculated or promised.</p></aside>
        </div>
      </main>
    </AffiliateAuthProvider>
  );
}
