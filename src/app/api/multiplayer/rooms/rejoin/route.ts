import { NextResponse } from "next/server";
import { normalizeGameMultiplayerDisplayName } from "@/lib/game-multiplayer";
import { hashGameMultiplayerToken } from "@/lib/game-multiplayer-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const responseHeaders = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

type RejoinRpcResult = {
  roomId?: unknown;
  code?: unknown;
  channelTopic?: unknown;
  playerId?: unknown;
  maxPlayers?: unknown;
  expiresAt?: unknown;
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

function isRejoinResult(value: unknown): value is RejoinRpcResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const room = value as RejoinRpcResult;
  return typeof room.roomId === "string"
    && typeof room.code === "string"
    && typeof room.channelTopic === "string"
    && typeof room.playerId === "string"
    && typeof room.maxPlayers === "number"
    && Number.isInteger(room.maxPlayers)
    && typeof room.expiresAt === "string";
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid multiplayer rejoin request." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid multiplayer rejoin request." }, 400);
  }

  const values = body as Record<string, unknown>;
  if (typeof values.token !== "string" || !tokenPattern.test(values.token)
    || (values.displayName !== undefined && typeof values.displayName !== "string")) {
    return json({ error: "The multiplayer rejoin details are invalid." }, 400);
  }
  const tokenHash = hashGameMultiplayerToken(values.token);
  if (!tokenHash) return json({ error: "The multiplayer rejoin token is invalid." }, 400);

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "Online rooms are temporarily unavailable." }, 503);
  const { data, error } = await database.rpc("rejoin_game_multiplayer_member", { p_player_token_hash: tokenHash });
  if (error) return json({ error: "Could not rejoin this room right now." }, 503);
  if (!isRejoinResult(data)) return json({ error: "This multiplayer room has expired." }, 410);

  return json({
    token: values.token,
    room: {
      id: data.roomId,
      code: data.code,
      channelTopic: data.channelTopic,
      playerId: data.playerId,
      displayName: normalizeGameMultiplayerDisplayName(values.displayName),
      maxPlayers: data.maxPlayers,
      expiresAt: data.expiresAt,
    },
  });
}
