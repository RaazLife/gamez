import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261211033648_add_public_game_discovery_stats.sql");
const catalogue = read("src/lib/catalog.ts");
const home = read("src/components/home-hub.tsx");
const card = read("src/components/game-card.tsx");
const header = read("src/components/site-header.tsx");
const notifications = read("src/app/api/games/notifications/route.ts");
const accountPage = read("src/app/account/page.tsx");
const accountComponent = read("src/components/player-account-page.tsx");
const globalStyles = read("src/app/globals.css");
const partnerStyles = read("src/app/partners.css");

test("public discovery RPC exposes only aggregate stats for live licensed games", () => {
  assert.match(migration, /create or replace function public\.get_public_game_discovery_stats\(\)/i);
  assert.match(migration, /returns jsonb/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /game\.is_published = true/i);
  assert.match(migration, /game\.archived_at is null/i);
  assert.match(migration, /game\.license_status = 'signed'/i);
  assert.match(migration, /sum\(activity\.play_count\)/i);
  assert.match(migration, /activity\.last_played_at >= pg_catalog\.now\(\) - interval '30 days'/i);
  assert.match(migration, /count\(engagement\.rating\)/i);
  assert.match(migration, /engagement\.reaction = 'like'/i);
  assert.match(migration, /'trendingScore'[\s\S]*recent_likes[\s\S]*recent_ratings/i);
  assert.match(migration, /'isNewlyLaunched'[\s\S]*game\.created_at >= pg_catalog\.now\(\) - interval '30 days'/i);
  assert.match(migration, /revoke all on function public\.get_public_game_discovery_stats\(\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.get_public_game_discovery_stats\(\) to anon, authenticated, service_role/i);
  assert.doesNotMatch(migration, /launch_url|user_id|auth\.users|ip_address/i);
});

test("catalogue validates public discovery RPC data and tolerates an unavailable database function", () => {
  assert.match(catalogue, /rpc\/get_public_game_discovery_stats/);
  assert.match(catalogue, /if \(!response\.ok\) return \[\]/);
  assert.match(catalogue, /Number\.isSafeInteger\(value\)/);
  assert.match(catalogue, /safeHttpsUrl\(text\(record\.coverUrl, 2048\)\)/);
  assert.match(catalogue, /isNewlyLaunched: record\.isNewlyLaunched === true/);
  assert.match(catalogue, /isRecentlyUpdated: record\.isRecentlyUpdated === true/);
});

test("homepage ranks several featured games from recent demand and recorded plays", () => {
  assert.match(home, /right\.stats\?\.trendingScore/);
  assert.match(home, /right\.stats\?\.playCount/);
  assert.match(home, /right\.stats\?\.playerCount/);
  assert.match(home, /const featuredGames = useMemo\(\(\) => rankedGames\.slice\(0, 3\)/);
  assert.match(home, /activeCollection === "trending"/);
  assert.match(home, /activeCollection === "new"/);
  assert.match(home, /mobile-collection-card/);
  assert.match(home, /chooseCollection\("trending"\)/);
  assert.match(home, /chooseCollection\("new"\)/);
  assert.match(home, /Newly launched/);
  assert.match(home, /FEATURED 0\$\{index \+ 1\}/);
  assert.match(home, /activePlayers30d/);
  assert.match(card, /discovery\.playCount/);
  assert.match(card, /discovery\.averageRating/);
  assert.match(home, /Play counts are aggregate signed-in starts; guest play stays private/);
});

test("new launch notifications are deduplicated, bounded, and use public release aggregates", () => {
  assert.match(notifications, /getPublicGameDiscoveryStats\(\)/);
  assert.match(notifications, /\.filter\(\(item\) => item\.isNewlyLaunched\)/);
  assert.match(notifications, /\.filter\(\(item\) => item\.isRecentlyUpdated && !included\.has\(item\.slug\)\)/);
  assert.match(notifications, /\.slice\(0, 4\)/);
  assert.match(notifications, /\.slice\(0, 3\)/);
  assert.match(notifications, /included\.add\(game\.slug\)/);
  assert.match(notifications, /Cache-Control.*s-maxage=300/);
  assert.match(header, /\/api\/games\/notifications/);
  assert.match(header, /role="dialog" aria-label="Arcade updates"/);
  assert.match(header, /Mark read/);
  assert.match(header, /gamez:read-notifications/);
  assert.match(header, /Just launched/);
});

test("player dashboard has a responsive workspace shell, account profile, and game history", () => {
  assert.match(accountPage, /PlayerDashboardFrame/);
  assert.doesNotMatch(accountPage, /breadcrumb/);
  assert.match(accountComponent, /Welcome back, \{greetingName\}/);
  assert.match(accountComponent, /player-self-game-art/);
  assert.match(accountComponent, /Saved checkpoints/);
  assert.match(partnerStyles, /\.player-dashboard-sidebar/);
  assert.match(partnerStyles, /\.player-self-account/);
  assert.match(partnerStyles, /@media \(max-width: 760px\)[\s\S]*player-dashboard-shell/);
  assert.match(partnerStyles, /@media \(max-width: 560px\)[\s\S]*player-dashboard-page/);
  assert.match(globalStyles, /@media \(max-width: 700px\)[\s\S]*featured-games-grid/);
});
