import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { DeveloperDashboard } from "@/components/developer-dashboard";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Developer dashboard",
  description: "Manage your verified Gamez developer account, published games, and artwork requests.",
  alternates: { canonical: "/developers/dashboard" },
  robots: { index: false, follow: false },
};

export default function DeveloperDashboardPage() {
  return (
    <>
      <SiteHeader />
      <main className="developer-page developer-dashboard-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/developers">For developers</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Dashboard</span>
          </nav>

          <section className="developer-hero developer-dashboard-hero">
            <span className="developer-eyebrow"><span /> VERIFIED DEVELOPER ACCESS</span>
            <h1>Your games.<br /><em>Your account.</em></h1>
            <p>Use your Gamez account to follow submissions, request reviewed thumbnail changes for your published games, and register interest in future platform-managed ad placements.</p>
            <div className="developer-hero-points"><span><ShieldCheck size={14} aria-hidden="true" /> Review and publishing safeguards stay in place</span><span><ShieldCheck size={14} aria-hidden="true" /> Artwork remains private until approved</span></div>
          </section>

          <DeveloperDashboard />
        </div>
        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <Link className="brand footer-brand" href="/" aria-label="Gamez home">gamez<span className="brand-period">.</span></Link>
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/developers">PARTNER GUIDE <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
