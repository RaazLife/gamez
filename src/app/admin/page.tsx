import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin-dashboard";
import { parseAdminSection } from "@/lib/admin-navigation";

export const metadata: Metadata = {
  title: "PlayThox admin control panel",
  description: "Private PlayThox game review, developer approval, and player account dashboards.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type AdminPageProps = {
  searchParams: Promise<{ section?: string | string[] }>;
};

export default async function AdminPage({ searchParams }: AdminPageProps) {
  const params = await searchParams;
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  return (
    <main className="admin-page">
      <AdminDashboard initialSection={parseAdminSection(requestedSection)} />
    </main>
  );
}
