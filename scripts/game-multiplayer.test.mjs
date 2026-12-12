import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261211060940_add_game_multiplayer_rooms.sql");
const sharedLimits = read("src/lib/game-multiplayer.ts");
const tokenHelper = read("src/lib/game-multiplayer-server.ts");
const roomRoute = read("src/app/api/multiplayer/rooms/route.ts");
const heartbeatRoute = read("src/app/api/multiplayer/rooms/heartbeat/route.ts");
const leaveRoute = read("src/app/api/multiplayer/rooms/leave/route.ts");
const bridge = read("src/components/partner-game-multiplayer.tsx");
const gameFrame = read("src/components/partner-game-frame.tsx");
const sdk = read("public/sdk/v1.js");
const handbook = read("src/app/developers/docs/page.tsx");
const onboarding = read("docs/partner-onboarding.md");


test("room storage and RPCs keep credentials private, enforce room limits, and expire idle rooms", () => {
  assert.match(migration, /create table if not exists public\.game_multiplayer_rooms/i);
  assert.match(migration, /create table if not exists public\.game_multiplayer_members/i);
  assert.match(migration, /token_hash text not null unique check \(token_hash ~ '\^\[a-f0-9\]\{64\}\$'\)/i);
  assert.match(migration, /alter table public\.game_multiplayer_rooms enable row level security/i);
  assert.match(migration, /alter table public\.game_multiplayer_members enable row level security/i);
  assert.match(migration, /revoke all on public\.game_multiplayer_rooms from public, anon, authenticated/i);
  assert.match(migration, /revoke all on public\.game_multiplayer_members from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.game_multiplayer_rooms to service_role/i);
  assert.match(migration, /grant all on public\.game_multiplayer_members to service_role/i);
  assert.match(migration, /create_game_multiplayer_room[\s\S]*p_max_players < 2 or p_max_players > 8/i);
  assert.match(migration, /join_game_multiplayer_room[\s\S]*room\.expires_at > pg_catalog\.now\(\)/i);
  assert.match(migration, /last_seen_at < pg_catalog\.now\(\) - interval '2 minutes'/i);
  assert.match(migration, /pg_catalog\.now\(\) \+ interval '2 hours'/i);
  assert.match(migration, /create or replace function public\.create_game_multiplayer_room/i);
  assert.match(migration, /create or replace function public\.join_game_multiplayer_room/i);
  assert.match(migration, /create or replace function public\.touch_game_multiplayer_member/i);
  assert.match(migration, /create or replace function public\.leave_game_multiplayer_member/i);
  assert.match(migration, /create or replace function public\.can_access_game_multiplayer_channel/i);
  assert.doesNotMatch(migration, /host_player_id|player_email|auth\.users/i);
});


test("Realtime policies allow only valid open-room topics and never expose room tables to browser roles", () => {
  assert.match(migration, /grant execute on function public\.can_access_game_multiplayer_channel\(text\) to anon, authenticated, service_role/i);
  assert.match(migration, /using \(public\.can_access_game_multiplayer_channel\(realtime\.topic\(\)\)\)/i);
  assert.match(migration, /with check \(public\.can_access_game_multiplayer_channel\(realtime\.topic\(\)\)\)/i);
  assert.match(migration, /room\.status = 'open'[\s\S]*room\.expires_at > pg_catalog\.now\(\)/i);
  assert.match(migration, /channel_topic text not null unique check \(channel_topic ~ '\^playthox:game-room:/i);
});


test("room API uses same-origin checks, published-game authorization, random invite/topic material, and hashed bearer tokens", () => {
  assert.match(roomRoute, /requestHasSameOrigin\(request\)/);
  assert.match(roomRoute, /\.eq\("is_published", true\)/);
  assert.match(roomRoute, /\.eq\("license_status", "signed"\)/);
  assert.match(roomRoute, /\.is\("archived_at", null\)/);
  assert.match(roomRoute, /randomBytes\(32\)\.toString\("base64url"\)/);
  assert.match(roomRoute, /randomBytes\(32\)\.toString\("hex"\)/);
  assert.match(roomRoute, /hashGameMultiplayerToken\(token\)/);
  assert.match(roomRoute, /rpc\("create_game_multiplayer_room"/);
  assert.match(roomRoute, /rpc\("join_game_multiplayer_room"/);
  assert.match(tokenHelper, /createHash\("sha256"\)/);
  assert.match(tokenHelper, /\^\[A-Za-z0-9_-\]\{43\}\$/);
  assert.match(heartbeatRoute, /requestHasSameOrigin\(request\)/);
  assert.match(heartbeatRoute, /rpc\("touch_game_multiplayer_member"/);
  assert.match(leaveRoute, /requestHasSameOrigin\(request\)/);
  assert.match(leaveRoute, /rpc\("leave_game_multiplayer_member"/);
});


test("SDK bridge is integrated with partner frames and validates iframe identity, opaque token, payload size, and rates", () => {
  assert.match(gameFrame, /usePartnerGameMultiplayerBridge\(/);
  assert.match(gameFrame, /client,\n\s+frameRef,/);
  assert.match(sharedLimits, /maxMessageBytes: 4096/);
  assert.match(sharedLimits, /messagesPerSecond: 20/);
  assert.match(sharedLimits, /maxPlayers: 8/);
  assert.match(sharedLimits, /maxDisplayNameLength: 24/);
  assert.match(bridge, /event\.source !== frameRef\.current\?\.contentWindow/);
  assert.match(bridge, /event\.origin !== expectedOrigin/);
  assert.match(bridge, /event\.data\.bridgeToken !== bridgeTokenRef\.current/);
  assert.match(bridge, /private: true/);
  assert.match(bridge, /presence: \{ key: ticket\.playerId, enabled: true \}/);
  assert.match(bridge, /event: "game-message"/);
  assert.match(bridge, /heartbeatIntervalMs/);
  assert.match(sdk, /createRoom: createMultiplayerRoom/);
  assert.match(sdk, /joinRoom: joinMultiplayerRoom/);
  assert.match(sdk, /onMessage: function onMessage/);
  assert.match(sdk, /onPlayersChanged: function onPlayersChanged/);
  assert.match(sdk, /onConnectionChanged: function onConnectionChanged/);
  assert.match(sdk, /leaveRoom: function leaveRoom/);
  assert.match(sdk, /MULTIPLAYER_MAX_MESSAGE_BYTES = 4096/);
  assert.match(sdk, /MULTIPLAYER_MESSAGES_PER_SECOND = 20/);
});


test("developer docs explain browser/PWA scope, limits, trust boundaries, and previously updated house breaks", () => {
  assert.match(handbook, /CROSS-DEVICE MULTIPLAYER/);
  assert.match(handbook, /desktop and mobile browsers, including installed PWAs/);
  assert.match(handbook, /native iOS and Android SDKs are not included/);
  assert.match(handbook, /It is not an authoritative game server or anti-cheat system/);
  assert.match(handbook, /onResyncRequired/);
  assert.match(handbook, /reconnecting/);
  assert.match(handbook, /4 KiB/);
  assert.match(handbook, /20 messages\/second per player/);
  assert.match(handbook, /house-promotion break integration was already updated/);
  assert.match(onboarding, /Cross-device browser multiplayer/);
  assert.match(onboarding, /does not implement matchmaking, persistent message history, guaranteed delivery/);
});
