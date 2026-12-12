import type { Metadata } from "next";
import { PlayerStreaksPage } from "@/components/player-streaks-page";

export const metadata: Metadata = {
  title: "Play streaks",
  description: "See your private PlayThox play streak, personal best, and recent active days.",
  alternates: { canonical: "/streaks" },
  robots: { index: false, follow: false },
};

export default function PlayerStreaksRoute() {
  return <PlayerStreaksPage />;
}
