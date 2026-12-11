import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DeveloperAccountPage } from "@/components/developer-account-page";
import { DeveloperAuthProvider } from "@/components/player-auth";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Developer account",
  description: "View and manage your private PlayThox developer account details and profile.",
  alternates: { canonical: "/developers/account" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function DeveloperAccountRoute() {
  return (
    <DeveloperAuthProvider>
      <SiteHeader />
      <main className="developer-page developer-account-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/developers/dashboard">Developer dashboard</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Account details</span>
          </nav>
          <section className="developer-hero developer-account-hero">
            <span className="developer-eyebrow"><span /> DEVELOPER ACCOUNT</span>
            <h1>Your profile.<br /><em>Your work.</em></h1>
            <p>Keep your studio details, public links, and bio up to date. Approved profile changes are reviewed by PlayThox admins before they replace your current approved information.</p>
          </section>
          <DeveloperAccountPage />
        </div>
        <footer className="site-footer game-footer">
          <div className="footer-inner">
            <BrandLogo className="footer-brand" />
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/developers/dashboard">DEVELOPER DASHBOARD <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </DeveloperAuthProvider>
  );
}
