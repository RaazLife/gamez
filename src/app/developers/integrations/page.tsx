import type { Metadata } from "next";
import { DeveloperDashboard } from "@/components/developer-dashboard";
import { DeveloperAuthProvider } from "@/components/player-auth";

export const metadata: Metadata = {
  title: "Partner API access",
  description: "Manage approved PlayThox partner integrations and public game catalog API keys.",
  alternates: { canonical: "/developers/integrations" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function DeveloperIntegrationsPage() {
  return (
    <DeveloperAuthProvider>
      <main className="developer-page developer-dashboard-page developer-control-panel-route">
        <DeveloperDashboard initialSection="api-access" />
      </main>
    </DeveloperAuthProvider>
  );
}
