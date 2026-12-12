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
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-player-community-test-"));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const compiled = ts.transpileModule(read("src/lib/player-streaks.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
writeFileSync(join(temporaryDirectory, "player-streaks.cjs"), compiled);
const { parsePlayerStreakSummary } = require(join(temporaryDirectory, "player-streaks.cjs"));
const migration = read("supabase/migrations/20261212032501_add_player_streaks_and_public_leaderboard.sql");
const accountApi = read("src/app/api/player/account/route.ts");
const streakApi = read("src/app/api/player/streaks/route.ts");
const leaderboardApi = read("src/app/api/player/leaderboard/route.ts");
const dashboard = read("src/components/player-dashboard-frame.tsx");
const leaderboardPage = read("src/components/player-leaderboard-page.tsx");
const streakPage = read("src/components/player-streaks-page.tsx");

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

function validStreakSummary() {
  return {
    currentStreak: 2,
    bestStreak: 3,
    activeDays: 4,
    lastActiveDate: "2026-12-09",
    todayPlayed: true,
    utcToday: "2026-12-09",
    recentDays: [
      { date: "2026-12-08", played: true },
      { date: "2026-12-09", played: true },
    ],
  };
}

test("player streak summaries validate UTC dates, counts, and recent-day ordering", () => {
  const parsed = parsePlayerStreakSummary(validStreakSummary());
  assert.equal(parsed.currentStreak, 2);
  assert.equal(parsed.todayPlayed, true);
  assert.equal(parsePlayerStreakSummary({ ...validStreakSummary(), utcToday: "2026-02-30" }), null);
  assert.equal(parsePlayerStreakSummary({ ...validStreakSummary(), bestStreak: 1 }), null);
  assert.equal(parsePlayerStreakSummary({ ...validStreakSummary(), todayPlayed: false }), null);
  assert.equal(parsePlayerStreakSummary({
    ...validStreakSummary(),
    recentDays: [{ date: "2026-12-09", played: true }, { date: "2026-12-08", played: true }],
  }), null);
  assert.equal(parsePlayerStreakSummary({ ...validStreakSummary(), activeDays: Number.MAX_SAFE_INTEGER + 1 }), null);
});

test("streaks are recorded once per server-derived UTC date and private day rows stay inaccessible", () => {
  assert.match(migration, /create table if not exists public\.player_play_days/i);
  assert.match(migration, /primary key \(user_id, play_date\)/i);
  assert.match(migration, /revoke all on public\.player_play_days from public, anon, authenticated/i);
  assert.match(migration, /insert into public\.player_play_days[\s\S]*?\(v_now at time zone 'UTC'\)::date/i);
  assert.match(migration, /on conflict \(user_id, play_date\) do nothing/i);
  assert.match(migration, /create or replace function public\.get_player_streak_summary\(p_user_id uuid\)/i);
  assert.match(migration, /pg_catalog\.generate_series\(settings\.today - 27, settings\.today/i);
  assert.match(migration, /streaks\.end_date >= settings\.today - 1/i);
  assert.match(streakApi, /requirePlayerAccount\(\)/);
  assert.match(streakApi, /get_player_streak_summary/);
  assert.match(accountApi, /get_player_streak_summary/);
  assert.match(accountApi, /parsePlayerStreakSummary/);
});

test("public leaderboard returns only opt-in handles, preset avatars, and active-day counts", () => {
  const publicRpc = migration.slice(migration.indexOf("create or replace function public.get_public_player_leaderboard"));
  assert.match(publicRpc, /security definer[\s\S]*set search_path = ''/i);
  assert.match(publicRpc, /profile\.leaderboard_opt_in = true/i);
  assert.match(publicRpc, /pg_catalog\.rank\(\) over \(order by eligible_players\.active_days desc\)/i);
  assert.match(publicRpc, /limit 100/i);
  const outputObject = publicRpc.match(/pg_catalog\.jsonb_build_object\(([\s\S]*?)\n      \)/)?.[1] ?? "";
  assert.match(outputObject, /'rank'/i);
  assert.match(outputObject, /'username', top_players\.username/i);
  assert.match(outputObject, /'avatarId', top_players\.avatar_id/i);
  assert.match(outputObject, /'activeDays', top_players\.active_days/i);
  assert.doesNotMatch(outputObject, /user_id|email|full_name|country|phone|user-agent/i);
  assert.match(publicRpc, /grant execute on function public\.get_public_player_leaderboard\(\) to anon, authenticated, service_role/i);
  assert.match(leaderboardApi, /get_public_player_leaderboard/);
  assert.match(leaderboardApi, /isPlayerAvatarId\(entry\.avatarId\)/);
  assert.doesNotMatch(leaderboardApi, /requirePlayerAccount\(\)/);
  assert.match(leaderboardPage, /Manage visibility/);
  assert.match(leaderboardPage, /This is a community activity board/);
});

test("player dashboard navigation exposes the account, leaderboard, streaks, saved progress, and sign-out actions", () => {
  for (const href of ["/account", "/leaderboard", "/streaks", "/account#player-game-activity", "/account#player-saved-progress", "/account#player-profile-editor", "/account#player-account-security"]) {
    assert.ok(dashboard.includes(href), `dashboard should link to ${href}`);
  }
  assert.match(dashboard, /Sign out/);
  assert.match(dashboard, /signOut\(\)/);
  assert.match(dashboard, /item.id === "account" && active === "overview"/);
  assert.match(streakPage, /UTC calendar days/);
  assert.match(streakPage, /guest launches do not count/i);
  assert.match(streakPage, /Recent 28-day play calendar/);
});
