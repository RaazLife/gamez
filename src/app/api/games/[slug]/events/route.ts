import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const eventNamePattern = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const responseHeaders = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const { slug } = await context.params;
  if (slug.length > 120 || !slugPattern.test(slug)) return json({ error: "Invalid game reference." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid aggregate event name." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid aggregate event name." }, 400);
  }
  const eventName = (body as Record<string, unknown>).eventName;
  if (typeof eventName !== "string" || !eventNamePattern.test(eventName)) {
    return json({ error: "Event names use 1–48 lowercase letters, numbers, dots, underscores, or hyphens." }, 400);
  }

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "Game analytics are temporarily unavailable." }, 503);
  const { data: game, error: gameError } = await database
    .from("published_games")
    .select("id")
    .eq("slug", slug)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (gameError) return json({ error: "Could not verify this game." }, 503);
  if (!game) return json({ error: "This game is not available for aggregate events." }, 404);

  const { data, error } = await database.rpc("record_game_custom_event", {
    p_game_id: game.id,
    p_event_key: eventName,
  });
  if (error) return json({ error: "Could not record this aggregate event." }, 503);
  return json({ status: data === true ? "recorded" : "limit-reached" }, data === true ? 202 : 429);
}
