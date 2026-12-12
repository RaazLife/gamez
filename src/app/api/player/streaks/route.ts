import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { parsePlayerStreakSummary } from "@/lib/player-streaks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: playerResponseHeaders });
}

export async function GET() {
  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  const { data, error } = await player.database.rpc("get_player_streak_summary", { p_user_id: player.user.id });
  if (error) return json({ error: "Could not load your play streak. Apply the latest PlayThox database migration and retry." }, 503);

  const streak = parsePlayerStreakSummary(data);
  if (!streak) return json({ error: "Your play streak could not be verified." }, 503);
  return json({ streak });
}
