import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const gameSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: playerResponseHeaders });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid game play event." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid game play event." }, 400);
  }

  const gameSlug = (body as Record<string, unknown>).gameSlug;
  if (typeof gameSlug !== "string" || gameSlug.length > 120 || !gameSlugPattern.test(gameSlug)) {
    return json({ error: "Choose a valid game." }, 400);
  }

  const { error } = await player.database.rpc("record_player_game_play", {
    p_user_id: player.user.id,
    p_game_slug: gameSlug,
  });
  if (error) return json({ error: "Could not update your game activity. Apply the latest PlayThox migration and retry." }, 503);
  return json({ ok: true });
}
