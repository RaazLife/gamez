import { NextResponse } from "next/server";
import { getPublicGameDiscoveryStats } from "@/lib/catalog";
import type { GameDiscoveryStats } from "@/lib/games";

type GameNotification = GameDiscoveryStats & { kind: "launch" | "update" | "trending"; id: string };

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function timestamp(value: string | null) {
  return value ? Date.parse(value) || 0 : 0;
}

export async function GET() {
  const stats = await getPublicGameDiscoveryStats();
  const newestFirst = (left: GameDiscoveryStats, right: GameDiscoveryStats) =>
    timestamp(right.releasedAt ?? right.publishedAt) - timestamp(left.releasedAt ?? left.publishedAt);
  const announcements: GameNotification[] = [];
  const included = new Set<string>();

  for (const game of [...stats].filter((item) => item.isNewlyLaunched).sort(newestFirst).slice(0, 4)) {
    announcements.push({ ...game, kind: "launch", id: `launch:${game.slug}:${game.versionNumber}` });
    included.add(game.slug);
  }
  for (const game of [...stats].filter((item) => item.isRecentlyUpdated && !included.has(item.slug)).sort(newestFirst).slice(0, 3)) {
    announcements.push({ ...game, kind: "update", id: `update:${game.slug}:${game.versionNumber}` });
    included.add(game.slug);
  }
  for (const game of [...stats]
    .filter((item) => item.trendingScore > 0 && !included.has(item.slug))
    .sort((left, right) => right.trendingScore - left.trendingScore || right.playCount - left.playCount || newestFirst(left, right))
    .slice(0, 3)) {
    announcements.push({ ...game, kind: "trending", id: `trending:${game.slug}` });
  }

  return NextResponse.json({ announcements }, {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=600" },
  });
}
