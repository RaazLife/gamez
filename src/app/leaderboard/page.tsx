import type { Metadata } from "next";
import { PlayerLeaderboardPage } from "@/components/player-leaderboard-page";

export const metadata: Metadata = {
  title: "Player leaderboard",
  description: "A privacy-first PlayThox player leaderboard, ranked by active play days.",
  alternates: { canonical: "/leaderboard" },
  robots: { index: false, follow: false },
};

export default function PlayerLeaderboardRoute() {
  return <PlayerLeaderboardPage />;
}
