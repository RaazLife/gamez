import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PlayerAccountPage } from "@/components/player-account-page";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Player account",
  description: "View your Gamez player information, game activity, and saved progress.",
  alternates: { canonical: "/account" },
  robots: { index: false, follow: false },
};

export default function PlayerAccountRoute() {
  return (
    <>
      <SiteHeader />
      <main className="developer-page player-account-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Player account</span>
          </nav>
          <section className="developer-hero player-account-hero">
            <span className="developer-eyebrow"><span /> PLAYER ACCOUNT</span>
            <h1>Your games.<br /><em>Your progress.</em></h1>
            <p>See the games you have started, the checkpoints you have saved, and the verified information attached to your player account.</p>
          </section>
          <PlayerAccountPage />
        </div>
        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <Link className="brand footer-brand" href="/" aria-label="Gamez home">gamez<span className="brand-period">.</span></Link>
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made" href="/#explore">BACK TO THE LOBBY <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
