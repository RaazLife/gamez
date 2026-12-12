import type { Metadata } from "next";
import { DeveloperDashboard } from "@/components/developer-dashboard";
import { DeveloperAuthProvider } from "@/components/player-auth";
import { parseDeveloperSection } from "@/lib/developer-navigation";

export const metadata: Metadata = {
  title: "Independent developer control panel",
  description: "Manage PlayThox game submissions, published projects, analytics, and developer profile.",
  alternates: { canonical: "/developers/dashboard" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type DeveloperDashboardPageProps = {
  searchParams: Promise<{ section?: string | string[] }>;
};

export default async function DeveloperDashboardPage({ searchParams }: DeveloperDashboardPageProps) {
  const params = await searchParams;
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  return (
    <DeveloperAuthProvider>
      <main className="developer-page developer-dashboard-page developer-control-panel-route">
        <DeveloperDashboard initialSection={parseDeveloperSection(requestedSection)} />
      </main>
    </DeveloperAuthProvider>
  );
}
