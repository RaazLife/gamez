import type { Metadata } from "next";
import { PlayerAccountPage } from "@/components/player-account-page";
import { PlayerDashboardFrame } from "@/components/player-dashboard-frame";

export const metadata: Metadata = {
  title: "Player account",
  description: "Manage your PlayThox player profile, game activity, streaks, and saved progress.",
  alternates: { canonical: "/account" },
  robots: { index: false, follow: false },
};

export default function PlayerAccountRoute() {
  return (
    <PlayerDashboardFrame
      active="overview"
      eyebrow="PLAYER ACCOUNT · YOUR PERSONAL ARCADE"
      title="Your arcade, in one place."
      description="Pick up where you left off, keep track of your runs, and make your player space yours."
    >
      <PlayerAccountPage />
    </PlayerDashboardFrame>
  );
}
