import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AffiliateDashboard } from "@/components/affiliate-dashboard";
import { AffiliateAuthProvider } from "@/components/player-auth";
import { BrandLogo } from "@/components/brand-logo";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "PlayThox Affiliate Program",
  description: "Discover the read-only affiliate API and embed only PlayThox games whose developers have signed title-specific distribution and embedding terms.",
  alternates: { canonical: "/affiliates" },
};

export const dynamic = "force-dynamic";

export default function AffiliatesPage() {
  return (
    <AffiliateAuthProvider>
      <SiteHeader />
      <main className="affiliate-page">
        <div className="page-shell">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> The lobby</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">For affiliates</span>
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
