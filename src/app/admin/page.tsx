import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AdminDashboard } from "@/components/admin-dashboard";

export const metadata: Metadata = {
  title: "Gamez admin console",
  description: "Private Gamez game review, developer approval, and player account dashboards.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function AdminPage() {
  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="admin-topbar">
          <Link className="brand admin-brand" href="/" aria-label="Gamez home">
            gamez<span className="brand-period">.</span>
          </Link>
          <span className="admin-private-label"><ShieldCheck size={14} aria-hidden="true" /> PRIVATE REVIEW</span>
        </header>
        <section className="admin-intro" aria-labelledby="admin-title">
          <span className="developer-eyebrow"><span /> REVIEW CONSOLE</span>
          <h1 id="admin-title">Gamez admin console</h1>
          <p>Review game submissions and developer applicants, and manage the player account directory.</p>
        </section>
        <AdminDashboard />
        <footer className="admin-footer">
          <Link href="/">Return to the Gamez lobby</Link>
          <span>Only authorized reviewers can see submission details and private ZIPs.</span>
        </footer>
      </div>
    </main>
  );
}
