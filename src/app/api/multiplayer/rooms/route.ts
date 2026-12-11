import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  gameMultiplayerLimits,
  gameMultiplayerInviteCodePattern,
  normalizeGameMultiplayerDisplayName,
  normalizeGameMultiplayerMaxPlayers,
} from "@/lib/game-multiplayer";
import { hashGameMultiplayerToken } from "@/lib/game-multiplayer-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const gameSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const inviteCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const responseHeaders = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

type RoomRpcResult = {
  roomId?: unknown;
  channelTopic?: unknown;
  maxPlayers?: unknown;
  expiresAt?: unknown;
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

function createInviteCode() {
  return Array.from({ length: 8 }, () => inviteCodeAlphabet[randomInt(inviteCodeAlphabet.length)]).join("");
}

function isRoomRpcResult(value: unknown): value is RoomRpcResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as RoomRpcResult;
  return typeof row.roomId === "string"
    && typeof row.channelTopic === "string"
    && typeof row.maxPlayers === "number"
    && Number.isInteger(row.maxPlayers)
    && typeof row.expiresAt === "string";
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a valid multiplayer room request." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Send a valid multiplayer room request." }, 400);
  }

  const values = body as Record<string, unknown>;
  const action = values.action;
  const gameSlug = values.gameSlug;
  if (
    (action !== "create" && action !== "join")
    || typeof gameSlug !== "string"
    || gameSlug.length > 120
    || !gameSlugPattern.test(gameSlug)
    || (values.displayName !== undefined && typeof values.displayName !== "string")
  ) {
    return json({ error: "Check the game and room details, then try again." }, 400);
  }

  const displayName = normalizeGameMultiplayerDisplayName(values.displayName);
  const maxPlayers = action === "create" ? normalizeGameMultiplayerMaxPlayers(values.maxPlayers) : gameMultiplayerLimits.defaultMaxPlayers;
  const inviteCode = action === "join" && typeof values.code === "string" ? values.code.trim().toUpperCase() : "";
  if (action === "create" && maxPlayers === null) {
    return json({ error: `Choose a room size from ${gameMultiplayerLimits.minPlayers} to ${gameMultiplayerLimits.maxPlayers} players.` }, 400);
  }
  if (action === "join" && !gameMultiplayerInviteCodePattern.test(inviteCode)) {
    return json({ error: "Enter the eight-character room code." }, 400);
  }

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "Online rooms are temporarily unavailable." }, 503);

  const { data: game, error: gameError } = await database
    .from("published_games")
    .select("id")
    .eq("slug", gameSlug)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (gameError) return json({ error: "Could not open a multiplayer room right now." }, 503);
  if (!game) return json({ error: "This game is not available for online rooms." }, 404);

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashGameMultiplayerToken(token);
  if (!tokenHash) return json({ error: "Could not create a secure room session." }, 503);
  const playerId = randomUUID();

  if (action === "create") {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = createInviteCode();
      const { data, error } = await database.rpc("create_game_multiplayer_room", {
        p_game_id: game.id,
        p_room_id: randomUUID(),
        p_invite_code: code,
        p_channel_topic: `playthox:game-room:${randomBytes(32).toString("hex")}`,
        p_player_id: playerId,
        p_player_token_hash: tokenHash,
        p_max_players: maxPlayers,
      });
      if (error) {
        if (error.code === "23505" && attempt < 2) continue;
        return json({ error: "Could not create a room right now." }, 503);
      }
      if (!isRoomRpcResult(data)) return json({ error: "Could not create a room right now." }, 503);
      return json({
        token,
        room: {
          id: data.roomId,
          code,
          channelTopic: data.channelTopic,
          playerId,
          displayName,
          maxPlayers: data.maxPlayers,
          expiresAt: data.expiresAt,
        },
      }, 201);
    }
    return json({ error: "Could not reserve a unique room code. Try again." }, 503);
  }

  const { data, error } = await database.rpc("join_game_multiplayer_room", {
    p_game_id: game.id,
    p_invite_code: inviteCode,
    p_player_id: playerId,
    p_player_token_hash: tokenHash,
  });
  if (error) {
    if (error.message.includes("ROOM_FULL")) return json({ error: "That room is full." }, 409);
    if (error.message.includes("ROOM_NOT_AVAILABLE")) return json({ error: "That room is unavailable or belongs to another game." }, 404);
    return json({ error: "Could not join that room right now." }, 503);
  }
  if (!isRoomRpcResult(data)) return json({ error: "Could not join that room right now." }, 503);

  return json({
    token,
    room: {
      id: data.roomId,
      code: inviteCode,
      channelTopic: data.channelTopic,
      playerId,
      displayName,
      maxPlayers: data.maxPlayers,
      expiresAt: data.expiresAt,
    },
  });
}
