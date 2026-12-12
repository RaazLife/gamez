import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { isPlayerAvatarId } from "@/lib/player-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const publicHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: publicHeaders });
}

type LeaderboardEntry = {
  rank: number;
  username: string;
  avatarId: string;
  activeDays: number;
};

function shapeLeaderboard(value: unknown): LeaderboardEntry[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const entries: LeaderboardEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.rank !== "number" || !Number.isSafeInteger(entry.rank) || entry.rank < 1
      || typeof entry.username !== "string" || !/^[a-z0-9_]{3,20}$/.test(entry.username)
      || !isPlayerAvatarId(entry.avatarId)
      || typeof entry.activeDays !== "number" || !Number.isSafeInteger(entry.activeDays) || entry.activeDays < 1
    ) return null;
    entries.push({ rank: entry.rank, username: entry.username, avatarId: entry.avatarId, activeDays: entry.activeDays });
  }
  return entries;
}

export async function GET() {
  const database = getSupabaseAdmin();
  if (!database) return json({ error: "The player leaderboard is not configured yet." }, 503);

  const { data, error } = await database.rpc("get_public_player_leaderboard");
  if (error) return json({ error: "The player leaderboard is temporarily unavailable." }, 503);

  const entries = shapeLeaderboard(data);
  if (!entries) return json({ error: "The player leaderboard returned data that could not be verified." }, 503);
  return json({ entries });
}
