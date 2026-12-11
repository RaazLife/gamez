import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Gamepad2, ShieldCheck, Sparkles } from "lucide-react";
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
            <div className="player-account-hero-copy">
              <span className="developer-eyebrow"><span /> PLAYER ACCOUNT · YOUR PERSONAL ARCADE</span>
              <h1>Your games.<br /><em>Your progress.</em></h1>
              <p>Pick up where you left off. Review your game history, manage cloud checkpoints, and keep your player details up to date.</p>
              <div className="player-account-hero-points" aria-label="Player account features">
                <span><Gamepad2 size={14} aria-hidden="true" /> Your play history</span>
                <span><ShieldCheck size={14} aria-hidden="true" /> Private to you</span>
                <span><Sparkles size={14} aria-hidden="true" /> Ready when you are</span>
              </div>
            </div>
            <div className="player-account-hero-art" aria-hidden="true">
              <span className="player-account-hero-orbit player-account-hero-orbit-one" />
              <span className="player-account-hero-orbit player-account-hero-orbit-two" />
              <span className="player-account-hero-joystick"><Gamepad2 size={39} /></span>
              <span className="player-account-hero-spark player-account-hero-spark-one">✳</span>
              <span className="player-account-hero-spark player-account-hero-spark-two">✦</span>
              <span className="player-account-hero-tag">PLAYER ONE <i>·</i> ONLINE</span>
            </div>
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
