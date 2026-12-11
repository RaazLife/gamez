import type { Metadata } from "next";
import { BrandLogo } from "@/components/brand-logo";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AdminDashboard } from "@/components/admin-dashboard";

export const metadata: Metadata = {
  title: "PlayThox admin console",
  description: "Private PlayThox game review, developer approval, and player account dashboards.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function AdminPage() {
  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="admin-topbar">
          <BrandLogo className="admin-brand" />
          <span className="admin-private-label"><ShieldCheck size={14} aria-hidden="true" /> PRIVATE REVIEW</span>
        </header>
        <section className="admin-intro" aria-labelledby="admin-title">
          <span className="developer-eyebrow"><span /> REVIEW CONSOLE</span>
          <h1 id="admin-title">PlayThox admin console</h1>
          <p>Review game submissions and developer applicants, and manage the player account directory.</p>
        </section>
        <AdminDashboard />
        <footer className="admin-footer">
          <Link href="/">Return to the PlayThox lobby</Link>
          <span>Only authorized reviewers can see submission details and private ZIPs.</span>
        </footer>
      </div>
    </main>
  );
}
