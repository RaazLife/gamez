import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire, _initPaths } from "node:module";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const modulePaths = fileURLToPath(new URL("../node_modules", import.meta.url));
process.env.NODE_PATH = [process.env.NODE_PATH, modulePaths].filter(Boolean).join(":");
_initPaths();
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-account-profile-activity-test-"));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

for (const [sourcePath, outputName] of [
  ["src/lib/account-profile-types.ts", "account-profile-types.cjs"],
  ["src/lib/account-profile.ts", "account-profile.cjs"],
  ["src/lib/player-profile.ts", "player-profile.cjs"],
  ["src/lib/account-activity-parser.ts", "account-activity-parser.cjs"],
]) {
  const output = ts.transpileModule(read(sourcePath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const compiled = output.replace('require("@/lib/account-profile-types")', 'require("./account-profile-types.cjs")');
  writeFileSync(join(temporaryDirectory, outputName), compiled);
}

const { ACCOUNT_GENDER_OPTIONS } = require(join(temporaryDirectory, "account-profile-types.cjs"));
const { validateAccountProfile } = require(join(temporaryDirectory, "account-profile.cjs"));
const { DEFAULT_PLAYER_PROFILE, createDefaultPlayerUsername, shapePlayerProfile, validatePlayerProfile } = require(join(temporaryDirectory, "player-profile.cjs"));
const { captureAccountRequestDetails } = require(join(temporaryDirectory, "account-activity-parser.cjs"));
const migration = read("supabase/migrations/20261211021037_add_account_profiles_and_auth_activity.sql");
const playerProfileMigration = read("supabase/migrations/20261212021634_add_player_profile_identity.sql");
const playerStreakMigration = read("supabase/migrations/20261212032501_add_player_streaks_and_public_leaderboard.sql");
const privateGenderMigration = read("supabase/migrations/20261212035732_add_private_account_gender.sql");
const signup = read("src/lib/account-signup.ts");
const activityApi = read("src/app/api/account/activity/route.ts");
const playerProfileApi = read("src/app/api/account/profile/route.ts");
const developerProfileApi = read("src/app/api/developers/account-details/route.ts");
const playerAccountApi = read("src/app/api/player/account/route.ts");
const developerAccountApi = read("src/app/api/developers/profile/route.ts");
const adminPlayerApi = read("src/app/api/admin/players/route.ts");
const adminDeveloperApi = read("src/app/api/admin/developers/accounts/route.ts");
const playerPage = read("src/components/player-account-page.tsx");
const playerRoute = read("src/app/account/page.tsx");
const playerDashboard = read("src/components/player-dashboard-frame.tsx");
const developerPage = read("src/components/developer-account-page.tsx");
const adminDirectories = read("src/components/admin-directories.tsx");
const authProvider = read("src/components/player-auth.tsx");

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

test("account profile validation normalizes names and validates optional developer contact details", () => {
  const result = validateAccountProfile({ fullName: "  Ada   Lovelace  ", country: "  India ", phone: "+91 (98765) 43210", gender: "woman" });
  assert.equal(result.ok, true);
  assert.deepEqual(result.profile, { fullName: "Ada Lovelace", country: "India", phone: "+91 (98765) 43210", gender: "woman" });
  assert.equal(validateAccountProfile({ fullName: "Ada Lovelace", gender: "" }).profile.gender, null);
  assert.match(validateAccountProfile({ fullName: "Ada Lovelace", gender: "custom" }).error, /gender options/i);
  assert.match(validateAccountProfile({ fullName: "A", country: "India", phone: "9876543" }).error, /full name/i);
  assert.match(validateAccountProfile({ fullName: "Ada Lovelace", country: "India", phone: "abc12345" }).error, /phone number/i);
  assert.match(validateAccountProfile({ fullName: "Ada Lovelace", country: "x".repeat(101), phone: "" }).error, /country/i);
  assert.match(validateAccountProfile({ fullName: "Ada Lovelace", country: "x", phone: "" }).error, /country/i);
});

test("player profile handles are normalized, validated, and backed by fixed avatar and cover presets", () => {
  assert.equal(DEFAULT_PLAYER_PROFILE.avatarId, "spark");
  assert.equal(DEFAULT_PLAYER_PROFILE.coverId, "aurora");
  assert.equal(DEFAULT_PLAYER_PROFILE.showOnLeaderboard, false);
  assert.equal(DEFAULT_PLAYER_PROFILE.gender, null);
  assert.match(createDefaultPlayerUsername("A12b3456-c789-4abc-a123-123456789012"), /^player_[a-f0-9]{12}$/);

  const result = validatePlayerProfile({
    username: "  @Arcade_Fox ",
    fullName: "  Ada   Lovelace ",
    country: " India ",
    phone: "+91 (98765) 43210",
    gender: "non_binary",
    avatarId: "fox",
    coverId: "sunset",
    showOnLeaderboard: true,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.profile, {
    fullName: "Ada Lovelace",
    country: "India",
    phone: "+91 (98765) 43210",
    gender: "non_binary",
    username: "arcade_fox",
    avatarId: "fox",
    coverId: "sunset",
    showOnLeaderboard: true,
  });
  assert.equal(validatePlayerProfile({ username: "valid_handle", avatarId: "fox", coverId: "sunset" }).profile.showOnLeaderboard, false);
  assert.equal(validatePlayerProfile({ username: "valid_handle", avatarId: "fox", coverId: "sunset", gender: "" }).profile.gender, null);
  assert.match(validatePlayerProfile({ username: "valid_handle", avatarId: "fox", coverId: "sunset", gender: "custom" }).error, /gender options/i);
  assert.match(validatePlayerProfile({ username: "valid_handle", avatarId: "fox", coverId: "sunset", showOnLeaderboard: "yes" }).error, /public leaderboard/i);
  assert.match(validatePlayerProfile({ username: "ab", avatarId: "fox", coverId: "sunset" }).error, /3–20/i);
  assert.match(validatePlayerProfile({ username: "player one", avatarId: "fox", coverId: "sunset" }).error, /3–20/i);
  assert.match(validatePlayerProfile({ username: "valid_handle", avatarId: "external-url", coverId: "sunset" }).error, /avatars/i);
  assert.match(validatePlayerProfile({ username: "valid_handle", avatarId: "fox", coverId: "custom-image" }).error, /covers/i);

  assert.deepEqual(shapePlayerProfile({ username: "PLAYER_ABC123", avatar_id: "unknown", cover_id: null }, "abc123"), {
    fullName: null,
    country: null,
    phone: null,
    gender: null,
    username: "player_abc123",
    avatarId: "spark",
    coverId: "aurora",
    showOnLeaderboard: false,
  });
});

test("player profile schema backfills unique handles and restricts editable preset identities", () => {
  assert.match(playerProfileMigration, /add column if not exists username text/i);
  assert.match(playerProfileMigration, /avatar_id text not null default 'spark'/i);
  assert.match(playerProfileMigration, /cover_id text not null default 'aurora'/i);
  assert.match(playerProfileMigration, /where role = 'player'[\s\S]*?username is null/i);
  assert.match(playerProfileMigration, /account_profiles_player_username_lower_uidx/i);
  assert.match(playerProfileMigration, /unique index[\s\S]*?lower\(username\)/i);
  assert.ok(playerProfileMigration.includes("username ~ '^[a-z0-9_]{3,20}$'"));
  assert.match(playerProfileMigration, /role = 'player' and \(username is null or/i);
  assert.match(playerProfileMigration, /role = 'developer' and username is null/i);
  assert.match(playerProfileMigration, /'spark', 'fox', 'owl', 'bot', 'cat', 'trophy', 'rocket', 'gamepad'/i);
  assert.match(playerProfileMigration, /'aurora', 'sunset', 'summit', 'arcade', 'forest', 'moonlit'/i);
});

test("gender is optional, restricted to inclusive choices, and excluded from public leaderboard data", () => {
  assert.deepEqual(ACCOUNT_GENDER_OPTIONS.map((option) => option.label), ["Woman", "Man", "Non-binary", "Another identity", "Prefer not to say"]);
  assert.equal(validateAccountProfile({ fullName: "Ada Lovelace", gender: "another_identity" }).profile.gender, "another_identity");
  assert.equal(validateAccountProfile({ fullName: "Ada Lovelace", gender: "prefer_not_to_say" }).profile.gender, "prefer_not_to_say");
  assert.match(privateGenderMigration, /add column if not exists gender text/i);
  assert.match(privateGenderMigration, /gender is null[\s\S]*?'woman', 'man', 'non_binary', 'another_identity', 'prefer_not_to_say'/i);
  assert.match(privateGenderMigration, /never include this field in public profile or leaderboard responses/i);
  assert.match(migration, /revoke all on public\.account_profiles from public, anon, authenticated/i);
  const publicLeaderboard = playerStreakMigration.slice(playerStreakMigration.indexOf("create or replace function public.get_public_player_leaderboard"));
  assert.doesNotMatch(publicLeaderboard, /gender/i);
  assert.match(playerAccountApi, /full_name,country,phone,gender,username,avatar_id,cover_id,leaderboard_opt_in/);
  assert.match(playerProfileApi, /gender: validation\.profile\.gender/);
  assert.match(developerProfileApi, /full_name,country,phone,gender/);
  assert.match(developerProfileApi, /gender: row\.gender/);
  assert.match(developerAccountApi, /gender: profile\.gender/);
  assert.match(playerPage, /Private to your account; never shown on profiles or leaderboards/);
  assert.match(developerPage, /gender selection is never displayed publicly/);
  assert.doesNotMatch(adminPlayerApi, /gender/);
  assert.doesNotMatch(adminDeveloperApi, /gender/);
});

test("public leaderboard visibility is opt-in and streak activity days stay private", () => {
  assert.match(playerStreakMigration, /leaderboard_opt_in boolean not null default false/i);
  assert.match(playerStreakMigration, /create table if not exists public\.player_play_days/i);
  assert.match(playerStreakMigration, /revoke all on public\.player_play_days from public, anon, authenticated/i);
  assert.match(playerStreakMigration, /activity\.play_date - pg_catalog\.row_number\(\) over/i);
  assert.match(playerStreakMigration, /at time zone 'UTC'/i);
  assert.match(playerStreakMigration, /profile\.leaderboard_opt_in = true/i);
  assert.match(playerStreakMigration, /'username', top_players\.username/i);
  assert.match(playerStreakMigration, /'avatarId', top_players\.avatar_id/i);
  assert.match(playerStreakMigration, /'activeDays', top_players\.active_days/i);
  assert.match(playerStreakMigration, /grant execute on function public\.get_public_player_leaderboard\(\) to anon, authenticated, service_role/i);
  assert.match(playerStreakMigration, /grant execute on function public\.get_player_streak_summary\(uuid\) to service_role/i);
  assert.match(playerStreakMigration, /on conflict \(user_id, play_date\) do nothing/i);
});

test("request metadata parser stores validated network and browser details without trusting an arbitrary forwarded prefix", () => {
  const headers = new Headers({
    "x-forwarded-for": "203.0.113.99, 198.51.100.17",
    "x-vercel-ip-country": "in",
    "x-vercel-ip-country-region": "MH",
    "x-vercel-ip-city": "Mumbai%20City",
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
  });
  assert.deepEqual(captureAccountRequestDetails(headers), {
    ipAddress: "198.51.100.17",
    country: "IN",
    region: "MH",
    city: "Mumbai City",
    browserName: "Microsoft Edge",
    browserVersion: "124.0.0.0",
    operatingSystem: "Windows",
    deviceType: "Desktop",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
  });

  const invalid = captureAccountRequestDetails({
    get(name) {
      return {
        "x-real-ip": "not-an-ip",
        "x-forwarded-for": "fake, 999.999.999.999",
        "x-vercel-ip-country": "<script>bad</script>",
        "user-agent": "Mozilla/5.0\nChrome/120.0",
      }[name] ?? null;
    },
  });
  assert.equal(invalid.ipAddress, null);
  assert.equal(invalid.country, "<script>bad</script>");
  assert.equal(invalid.userAgent, "Mozilla/5.0 Chrome/120.0");
});

test("profile and authentication activity storage is private and backfills legacy account timestamps without guessed metadata", () => {
  assert.match(migration, /create table if not exists public\.account_profiles/i);
  assert.match(migration, /role in \('player', 'developer'\)/i);
  assert.match(migration, /revoke all on public\.account_profiles from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.account_profiles to service_role/i);
  assert.match(migration, /create table if not exists public\.account_auth_activity/i);
  assert.match(migration, /ip_address inet/i);
  assert.match(migration, /primary key \(user_id, event_type\)/i);
  assert.match(migration, /revoke all on public\.account_auth_activity from public, anon, authenticated/i);
  assert.match(migration, /account\.created_at/);
  assert.match(migration, /account\.last_sign_in_at/);
  assert.match(migration, /Their IP and browser fields remain\s+-- null until the next successful sign-in/);
});

test("signup and explicit successful logins capture server-derived request details for self-service accounts", () => {
  assert.match(signup, /recordAccountAuthActivity\(database, request, data\.user\.id, accountRole, "signup"/);
  assert.match(signup, /from\("account_profiles"\)/);
  assert.match(signup, /createDefaultPlayerUsername\(data\.user\.id\)/);
  assert.match(activityApi, /requestHasSameOrigin\(request\)/);
  assert.match(activityApi, /requirePlayerAccount\(\)/);
  assert.match(activityApi, /requireDeveloperAccount\(\)/);
  assert.match(activityApi, /account\.user\.last_sign_in_at \?\? null/);
  assert.match(activityApi, /ageMs > 15 \* 60_000/);
  assert.match(activityApi, /"login",\s+lastSignInAt \?\? new Date\(\)\.toISOString\(\)/);
  assert.match(authProvider, /fetch\("\/api\/account\/activity"/);
  assert.match(authProvider, /recordAccountLogin\(role\)/);
});

test("players and developers can edit account profiles and see their own authentication activity", () => {
  assert.match(playerProfileApi, /requirePlayerAccount\(\)/);
  assert.match(playerProfileApi, /validatePlayerProfile\(body\)/);
  assert.match(playerProfileApi, /role: "player"/);
  assert.match(playerProfileApi, /username: validation\.profile\.username/);
  assert.match(playerProfileApi, /avatar_id: validation\.profile\.avatarId/);
  assert.match(playerProfileApi, /cover_id: validation\.profile\.coverId/);
  assert.match(playerProfileApi, /leaderboard_opt_in: validation\.profile\.showOnLeaderboard/);
  assert.match(playerProfileApi, /leaderboard_opt_in"\)/);
  assert.match(developerProfileApi, /requireDeveloperAccount\(\)/);
  assert.match(developerProfileApi, /validateAccountProfile\(body\)/);
  assert.match(developerProfileApi, /role: "developer"/);
  assert.match(playerAccountApi, /account_auth_activity/);
  assert.match(playerAccountApi, /shapePlayerProfile/);
  assert.match(playerAccountApi, /username,avatar_id,cover_id/);
  assert.match(developerAccountApi, /account_auth_activity/);
  assert.match(playerPage, /Full name/);
  assert.match(playerPage, /Username/);
  assert.match(playerPage, /Choose your avatar/);
  assert.match(playerPage, /Choose a profile cover/);
  assert.match(playerPage, /Show me on the public leaderboard/);
  assert.match(playerPage, /\/api\/account\/profile/);
  assert.match(playerDashboard, /player-dashboard-nav/);
  assert.match(playerDashboard, /\/leaderboard/);
  assert.match(playerDashboard, /\/streaks/);
  assert.match(playerDashboard, /\/account#player-profile-editor/);
  assert.match(playerDashboard, /signOut\(\)/);
  assert.match(playerRoute, /PlayerDashboardFrame/);
  assert.doesNotMatch(playerRoute, /breadcrumb/);
  assert.match(developerPage, /Country/);
  assert.match(developerPage, /Phone number/);
  assert.match(developerPage, /\/api\/developers\/account-details/);
  assert.match(developerPage, /developer-account-menu/);
  assert.match(developerPage, /developer-profile-status/);
  assert.match(playerPage, /<AccountAuthActivity activity=/);
  assert.match(developerPage, /<AccountAuthActivity activity=/);
});

test("only admin APIs expose account profile and signup/login origin details in the directories", () => {
  assert.match(adminPlayerApi, /requireAdmin\(\)/);
  assert.match(adminPlayerApi, /account_auth_activity/);
  assert.match(adminPlayerApi, /shapeAccountAuthActivity/);
  assert.match(adminPlayerApi, /username,avatar_id/);
  assert.match(adminDirectories, /data-label="Signup\/login origin"/);
  assert.match(adminDirectories, /@\{player\.username\}/);
  assert.match(adminDeveloperApi, /requireAdmin\(\)/);
  assert.match(adminDeveloperApi, /account_auth_activity/);
  assert.match(adminDeveloperApi, /shapeAccountAuthActivity/);
  assert.match(adminDirectories, /Signup\/login origin/);
  assert.match(adminDirectories, /<AccountAuthActivity activity=\{player\.authActivity\}/);
  assert.match(adminDirectories, /<AccountAuthActivity activity=\{developer\.authActivity\}/);
});
