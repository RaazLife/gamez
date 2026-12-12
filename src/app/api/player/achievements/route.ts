import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const gameSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const achievementIdPattern = /^[a-z0-9][a-z0-9._-]{0,47}$/;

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
    return json({ error: "Send a valid achievement identifier." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid achievement identifier." }, 400);
  }

  const values = body as Record<string, unknown>;
  if (
    typeof values.gameSlug !== "string" || values.gameSlug.length > 120 || !gameSlugPattern.test(values.gameSlug)
    || typeof values.achievementId !== "string" || !achievementIdPattern.test(values.achievementId)
  ) return json({ error: "Choose a valid game and achievement identifier." }, 400);

  const { data: game, error: gameError } = await player.database
    .from("published_games")
    .select("id")
    .eq("slug", values.gameSlug)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (gameError) return json({ error: "Could not verify this game achievement." }, 503);
  if (!game) return json({ error: "This game is not available for achievements." }, 404);

  const { error } = await player.database
    .from("player_game_achievements")
    .insert({
      user_id: player.user.id,
      game_slug: values.gameSlug,
      achievement_key: values.achievementId,
    });
  if (error?.code === "23505") return json({ status: "already-unlocked" });
  if (error) return json({ error: "Could not save this private achievement." }, 503);
  return json({ status: "unlocked" }, 201);
}
