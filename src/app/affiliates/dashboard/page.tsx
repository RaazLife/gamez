import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AffiliateDashboard } from "@/components/affiliate-dashboard";
import { AffiliateAuthProvider } from "@/components/player-auth";
import { BrandLogo } from "@/components/brand-logo";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Affiliate dashboard",
  description: "Manage your separate PlayThox affiliate API keys and discover games cleared for external embedding.",
  alternates: { canonical: "/affiliates/dashboard" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function AffiliateDashboardPage() {
  return (
    <AffiliateAuthProvider>
      <SiteHeader />
      <main className="affiliate-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <Link href="/affiliates">For affiliates</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Dashboard</span>
          </nav>
          <AffiliateDashboard />
        </div>
        <footer className="site-footer">
          <div className="footer-inner">
            <BrandLogo className="footer-brand" />
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made footer-developer-link" href="/affiliates/docs">AFFILIATE API GUIDE <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </AffiliateAuthProvider>
  );
}
