import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261210064452_add_self_service_account_details.sql");
const playerAccountApi = read("src/app/api/player/account/route.ts");
const playerPlaysApi = read("src/app/api/player/plays/route.ts");
const playerSessionsApi = read("src/app/api/player/sessions/route.ts");
const playerSession = read("src/components/player-session.tsx");
const partnerFrame = read("src/components/partner-game-frame.tsx");
const playerAccountPage = read("src/components/player-account-page.tsx");
const developerProfileApi = read("src/app/api/developers/profile/route.ts");
const developerAccountPage = read("src/components/developer-account-page.tsx");
const adminAccountApi = read("src/app/api/admin/account/route.ts");
const adminDeveloperApi = read("src/app/api/admin/developers/route.ts");
const adminDirectories = read("src/components/admin-directories.tsx");

test("player account details and progress are served only for the confirmed player session", () => {
  assert.match(playerAccountApi, /requirePlayerAccount\(\)/);
  assert.match(playerAccountApi, /\.eq\("user_id", player\.user\.id\)/);
  assert.match(playerAccountApi, /role: "player"/);
  assert.match(playerAccountApi, /player_game_sessions/);
  assert.match(playerAccountApi, /player_game_activity/);
  assert.match(playerAccountApi, /gamesPlayed: playedGames\.length/);
  assert.match(playerAccountPage, /\/api\/player\/account/);
  assert.match(playerAccountPage, /Saved checkpoints/);
  assert.match(playerAccountPage, /deletePlayerGameSession\(progress\.gameSlug, progress\.slot\)/);
  assert.match(playerAccountPage, /deleteLocalPlayerGameSession\(progress\.gameSlug, progress\.slot\)/);
  assert.match(playerSessionsApi, /\.eq\("user_id", player\.user\.id\)/);
});

test("authenticated game starts are tracked through a same-origin player-only endpoint", () => {
  assert.match(playerPlaysApi, /requestHasSameOrigin\(request\)/);
  assert.match(playerPlaysApi, /requirePlayerAccount\(\)/);
  assert.match(playerPlaysApi, /p_user_id: player\.user\.id/);
  assert.match(playerPlaysApi, /record_player_game_play/);
  assert.match(migration, /create table if not exists public\.player_game_activity/i);
  assert.match(migration, /revoke all on public\.player_game_activity from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.record_player_game_play\(uuid, text\) to service_role/i);
  assert.match(playerSession, /recordGamePlay\(\);[\s\S]+setResumeVersion\(\(version\) => version \+ 1\)/);
  assert.match(partnerFrame, /const startGame = useCallback\(async \(recordPlay = true\)/);
  assert.match(partnerFrame, /if \(recordPlay\) recordGamePlay\(\)/);
  assert.match(partnerFrame, /void startGame\(false\)/);
  assert.match(migration, /from public\.player_game_sessions/);
  assert.match(migration, /from public\.game_engagements/);
});

test("developer profile edits are private account requests and approval/rejection preserves the active profile", () => {
  assert.match(developerProfileApi, /requireDeveloperAccount\(\)/);
  assert.match(developerProfileApi, /developer_profile_change_requests/);
  assert.match(developerProfileApi, /status: "approved"/);
  assert.match(developerAccountPage, /Send profile changes for review/);
  assert.match(developerAccountPage, /current approved details remain active/);
  assert.match(adminDeveloperApi, /requireAdmin\(\)/);
  assert.match(adminDeveloperApi, /review_developer_profile_change/);
  assert.match(adminDeveloperApi, /kind === "profile_change"/);
  assert.match(adminDirectories, /Approve profile changes/);
  assert.match(adminDirectories, /their current approved details remain active/);
  assert.match(migration, /create table if not exists public\.developer_profile_change_requests/i);
  assert.match(migration, /developer_profile_change_requests_one_pending_per_user_uidx/i);
  assert.match(migration, /revoke all on public\.developer_profile_change_requests from public, anon, authenticated/i);
  assert.match(migration, /update public\.developer_profiles/);
  assert.match(migration, /p_decision = 'approved'/);
});

test("admin account details come only from the allowlisted admin session", () => {
  assert.match(adminAccountApi, /requireAdmin\(\)/);
  assert.match(adminAccountApi, /reviewer\.user\.id/);
  assert.match(adminAccountApi, /reviewer\.user\.email/);
  assert.match(adminAccountApi, /role: "admin"/);
});
