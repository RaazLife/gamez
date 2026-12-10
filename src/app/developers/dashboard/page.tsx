import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { DeveloperDashboard } from "@/components/developer-dashboard";
import { DeveloperAuthProvider } from "@/components/player-auth";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Developer dashboard",
  description: "Manage published Gamez projects, preview version updates, request reviewed artwork changes, and archive listings safely.",
  alternates: { canonical: "/developers/dashboard" },
  robots: { index: false, follow: false },
};

export default function DeveloperDashboardPage() {
  return (
    <>
      <SiteHeader />
      <DeveloperAuthProvider>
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
            <p>Apply with a complete developer profile and verified email. Once a Gamez admin approves your account, you can follow submissions, edit and preview released builds, submit version updates, request artwork changes, and manage public listings.</p>
            <div className="developer-hero-points"><span><ShieldCheck size={14} aria-hidden="true" /> Admin approval before game submissions</span><span><ShieldCheck size={14} aria-hidden="true" /> Review and publishing safeguards stay in place</span></div>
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
      </DeveloperAuthProvider>
    </>
  );
}
