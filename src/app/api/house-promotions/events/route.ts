import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { isHousePromotionPlacement } from "@/lib/house-promotion-analytics";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const responseHeaders = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid promotion event." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid promotion event." }, 400);
  }

  const values = body as Record<string, unknown>;
  const gameSlug = values.gameSlug;
  const eventId = values.eventId;
  const placement = values.placement;
  const eventType = values.eventType;
  if (
    typeof gameSlug !== "string" || gameSlug.length > 120 || !slugPattern.test(gameSlug)
    || typeof eventId !== "string" || !uuidPattern.test(eventId)
    || !isHousePromotionPlacement(placement)
    || (eventType !== "impression" && eventType !== "click")
  ) {
    return json({ error: "Check the promotion event fields and try again." }, 400);
  }

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "Promotion reporting is not configured yet." }, 503);

  const { data: game, error: gameError } = await database
    .from("published_games")
    .select("id")
    .eq("slug", gameSlug)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (gameError) return json({ error: "Could not record this promotion event." }, 503);
  if (!game) return json({ error: "This promoted game is not available." }, 404);

  const { data: accepted, error: eventError } = await database.rpc("record_house_promotion_event", {
    p_event_id: eventId,
    p_game_id: game.id,
    p_placement: placement,
    p_event_type: eventType,
  });
  if (eventError) return json({ error: "Could not record this promotion event. Apply the latest PlayThox migration and retry." }, 503);
  if (accepted !== true) return json({ error: "This promoted game is not available." }, 404);

  return json({ ok: true });
}
