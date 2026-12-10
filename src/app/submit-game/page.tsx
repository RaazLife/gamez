import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Download, ShieldCheck } from "lucide-react";
import { GameSubmissionForm } from "@/components/game-submission-form";
import { DeveloperAuthProvider } from "@/components/player-auth";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Submit an HTML5 Game",
  description: "Share an original browser game with the Gamez arcade. Partner submissions are reviewed before publication.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function SubmitGamePage() {
  const enabled = process.env.NEXT_PUBLIC_GAME_SUBMISSIONS_ENABLED === "true"
    && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)
    && Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    && Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

  return (
    <>
      <DeveloperAuthProvider>
      <SiteHeader />
      <main className="developer-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/developers">For developers</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Submit a game</span>
          </nav>

          <section className="developer-hero">
            <span className="developer-eyebrow"><span /> PARTNER WITH GAMEZ</span>
            <h1>Bring your game<br /><em>to the lobby.</em></h1>
            <p>We&apos;re building a thoughtful home for independent HTML5 games. Build in the browser, import a ZIP or folder, or share a hosted game link. Every submission stays private until it passes review and the separate publishing steps.</p>
            <div className="developer-hero-points">
              <span><Check size={15} aria-hidden="true" /> Manual review before listing</span>
              <span><ShieldCheck size={15} aria-hidden="true" /> Private ZIP review uploads</span>
              <span><Check size={15} aria-hidden="true" /> Clear rights and monetization terms</span>
            </div>
          </section>

          <div className="developer-submit-layout">
            <section className="submission-panel" aria-labelledby="submit-title">
              <div className="developer-section-heading">
                <span className="article-index">01 / GAME DETAILS</span>
                <h2 id="submit-title">Tell us what you&apos;ve made.</h2>
                <p>Include a working HTTPS build, a short description, and accurate developer details.</p>
                <p className="submission-example-note">
                  Need a format example?{" "}
                  <a href="/downloads/moonbeam-courier-sample.zip" download="moonbeam-courier-sample.zip">
                    <Download size={13} aria-hidden="true" /> Download the basic HTML5 sample
                  </a>
                  {" "}Or{" "}
                  <a href="/downloads/sticky-man-fights-gamez-sample.zip" download="sticky-man-fights-gamez-sample.zip">
                    <Download size={13} aria-hidden="true" /> try the five-level sample with local and Gamez checkpoint saves
                  </a>
                  {" "}Both ZIPs include <code>index.html</code> at the archive root. See the <Link href="/developers/docs">developer integration handbook</Link> for browser builds, hosted URLs, progress sync, and the ads status.
                </p>
              </div>
              <GameSubmissionForm enabled={enabled} />
            </section>

            <aside className="submission-sidebar">
              <div className="submission-sidebar-card">
                <span className="submission-sidebar-mark">g<span>.</span></span>
                <span className="article-index">BEFORE YOU SEND</span>
                <h2>Good games, clear rights.</h2>
                <p>Only submit games you own or are explicitly authorized to distribute. A submitted game stays private until reviewed and licensed.</p>
                <ul>
                  <li>Have permission for the game, logo, screenshots, music, fonts, and other bundled assets.</li>
                  <li>Tell us about third-party SDKs, ads, analytics, logins, or external services.</li>
                  <li>Be ready to agree written terms for hosting, promotion, ad placement, attribution, and any revenue share.</li>
                </ul>
                <Link className="submission-guide-link" href="/developers">Read the partner review guide <ArrowRight size={15} aria-hidden="true" /></Link>
              </div>
            </aside>
          </div>

          <div className="developer-submission-footnote">
            <ShieldCheck size={16} aria-hidden="true" />
            <p>Submitting a game is not a license or a promise of publication. Gamez will not list, host publicly, or monetize a partner game without a separate written agreement.</p>
          </div>
        </div>

        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <Link className="brand footer-brand" href="/" aria-label="Gamez home">gamez<span className="brand-period">.</span></Link>
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/developers">FOR DEVELOPERS <span>✳</span></Link>
          </div>
        </footer>
      </main>
      </DeveloperAuthProvider>
    </>
  );
}
