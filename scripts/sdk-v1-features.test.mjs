import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261212045522_add_sdk_v1_save_reliability_and_game_features.sql");
const sdk = read("public/sdk/v1.js");
const frame = read("src/components/partner-game-frame.tsx");
const accounts = read("src/app/api/player/sessions/route.ts");
const achievements = read("src/app/api/player/achievements/route.ts");
const events = read("src/app/api/games/[slug]/events/route.ts");
const roomFrame = read("src/components/partner-game-multiplayer.tsx");
const rejoinApi = read("src/app/api/multiplayer/rooms/rejoin/route.ts");
const devGamesApi = read("src/app/api/developers/games/route.ts");
const devDashboard = read("src/components/developer-dashboard.tsx");
const docs = read("src/app/developers/docs/page.tsx");
const starter = read("examples/playthox-sdk-v1-starter/game.js");
const simulator = read("examples/playthox-sdk-v1-starter/simulator.js");
const simulatorServer = read("scripts/sdk-bridge-simulator.mjs");
const sdkPackage = read("packages/playthox-sdk/index.d.ts");
const packageSdk = read("packages/playthox-sdk/v1.js");
const packageEntry = read("packages/playthox-sdk/index.js");
const packageReadme = read("packages/playthox-sdk/README.md");
const bridgeProtocol = read("src/lib/playthox-sdk-bridge.ts");


test("save slots, versions, and acknowledgement APIs stay wired through the frame bridge", () => {
  assert.match(migration, /slot_key/);
  assert.match(migration, /state_version/);
  assert.match(migration, /slot_count >= 16/);
  assert.match(sdk, /saveAsync/);
  assert.match(sdk, /flush/);
  assert.match(sdk, /saveQueuesBySlot/);
  assert.match(frame, /saveRequestCacheRef/);
  assert.match(frame, /cached\.slot !== slot/);
  assert.match(sdk, /sessions: Object\.freeze\(/);
  assert.match(sdk, /migrations/);
  assert.match(frame, /loadSaveSlot/);
  assert.match(frame, /getSaveRequest\(requestId, slot, \(\) => saveSession\(/);
  assert.match(frame, /message\.playedSeconds as number \| undefined,\s*slot,\s*stateVersion,/);
  assert.match(accounts, /slot_key/);
  assert.match(accounts, /state_version/);
  assert.match(accounts, /requestHasSameOrigin/);
  assert.match(sdkPackage, /saveAsync/);
  assert.match(sdkPackage, /SaveSlot/);
  assert.equal(packageSdk, sdk, "the npm package browser runtime matches the versioned public SDK");
});

test("achievements and custom events accept bounded IDs without arbitrary player data", () => {
  assert.match(migration, /player_game_achievements/);
  assert.match(migration, /record_game_custom_event/);
  assert.match(migration, /get_developer_game_custom_event_aggregates/);
  assert.match(achievements, /requirePlayerAccount/);
  assert.match(achievements, /achievementId/);
  assert.match(events, /requestHasSameOrigin/);
  assert.match(events, /record_game_custom_event/);
  assert.match(sdk, /achievements: Object\.freeze/);
  assert.match(sdk, /analytics: Object\.freeze/);
  assert.match(devGamesApi, /get_developer_game_custom_event_aggregates/);
  assert.match(devDashboard, /customEvents/);
  assert.match(docs, /Do not send player identifiers, properties, or personal data/);
});

test("multiplayer reconnect is session-token-only and SQL/API expose a paired rejoin path", () => {
  const rejoinFunction = migration.match(/CREATE OR REPLACE FUNCTION public\.rejoin_game_multiplayer_member[\s\S]*?END;\s*\$\$;/i)?.[0] ?? "";
  assert.match(migration, /rejoin_game_multiplayer_member/);
  assert.match(rejoinFunction, /SELECT room\.\* INTO room_row/i);
  assert.match(rejoinFunction, /SELECT member\.player_id INTO member_player_id/i);
  assert.doesNotMatch(rejoinFunction, /INTO\s+room_row\s*,\s*member_player_id/i);
  assert.match(rejoinApi, /rejoin_game_multiplayer_member/);
  assert.match(rejoinApi, /requestHasSameOrigin/);
  assert.match(roomFrame, /\/api\/multiplayer\/rooms\/rejoin/);
  assert.match(roomFrame, /attachRealtimeHandlers/);
  assert.match(roomFrame, /stale-sequence/);
  assert.match(roomFrame, /visibility/);
  assert.match(docs, /not an authoritative game server/);
});

test("starter and local bridge simulator include every SDK asset and keep data on-device", () => {
  assert.match(starter, /saveAsync/);
  assert.match(starter, /achievements\.unlock/);
  assert.match(starter, /analytics\.track/);
  assert.match(simulator, /localStorage/);
  assert.match(simulator, /cloneSaveState/);
  assert.match(simulator, /48 \* 1024/);
  assert.match(simulator, /event\.source !== frame\.contentWindow/);
  assert.match(simulatorServer, /simulator\.css/);
  assert.match(simulatorServer, /game\.html/);
  assert.match(simulatorServer, /public\/sdk\/v1\.js/);
  assert.match(simulatorServer, /server\.listen\(port, "0\.0\.0\.0"/);
});

test("PlayThox branding is primary while the legacy Gamez v1 bridge remains supported", () => {
  assert.match(sdk, /global\.PlayThoxSDK = sdk/);
  assert.match(sdk, /global\.GamezSDK = sdk/);
  assert.match(sdk, /playthoxOrigin/);
  assert.match(sdk, /LEGACY_CHANNEL = "gamez"/);
  assert.match(frame, /PLAYTHOX_BRIDGE_CHANNEL/);
  assert.match(frame, /LEGACY_GAMEZ_BRIDGE_CHANNEL/);
  assert.match(frame, /normalizePlayThoxBridgeMessageType/);
  assert.match(roomFrame, /normalizePlayThoxBridgeMessageType/);
  assert.match(bridgeProtocol, /"playthox"/);
  assert.match(bridgeProtocol, /"gamez"/);
  assert.match(sdkPackage, /playthoxOrigin\?: string/);
  assert.match(sdkPackage, /GamezSDK\?: PlayThoxSDKGlobal/);
  assert.match(sdkPackage, /export declare const PlayThoxSDK/);
  assert.match(packageEntry, /export const PlayThoxSDK/);
  assert.match(packageEntry, /export const GamezSDK = PlayThoxSDK/);
  assert.match(packageReadme, /npm package has not been published/i);
  assert.match(docs, /window\.PlayThoxSDK/);
  assert.match(starter, /window\.PlayThoxSDK/);
});
