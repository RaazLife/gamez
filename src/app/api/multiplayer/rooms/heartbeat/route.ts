import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { hashGameMultiplayerToken } from "@/lib/game-multiplayer-server";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const responseHeaders = { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache", Expires: "0" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid room session." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send a valid room session." }, 400);

  const token = (body as Record<string, unknown>).token;
  const tokenHash = hashGameMultiplayerToken(token);
  if (!tokenHash) return json({ error: "This room session is no longer valid." }, 401);

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "Online rooms are temporarily unavailable." }, 503);

  const { data: active, error } = await database.rpc("touch_game_multiplayer_member", { p_player_token_hash: tokenHash });
  if (error) return json({ error: "Could not refresh this room session." }, 503);
  if (active !== true) return json({ error: "This room session has expired." }, 410);
  return json({ ok: true });
}
