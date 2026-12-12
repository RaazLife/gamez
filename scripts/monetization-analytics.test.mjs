import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261211052621_add_promotion_analytics.sql");
const eventRoute = read("src/app/api/house-promotions/events/route.ts");
const developerGamesRoute = read("src/app/api/developers/games/route.ts");
const adminSubmissionsRoute = read("src/app/api/admin/submissions/route.ts");
const promotionComponent = read("src/components/house-promotion.tsx");
const eventTracker = read("src/lib/track-house-promotion.ts");
const developerDashboard = read("src/components/developer-dashboard.tsx");
const adminDashboard = read("src/components/admin-dashboard.tsx");
const developerDocs = read("src/app/developers/docs/page.tsx");

test("house-promotion telemetry is private, first-party, deduplicated, and contains no player identifiers", () => {
  assert.match(migration, /create table if not exists public\.house_promotion_events/i);
  assert.match(migration, /event_id uuid primary key/i);
  assert.match(migration, /placement in \([\s\S]*'after-frame'[\s\S]*'sidebar'[\s\S]*'in-frame-level-end'/i);
  assert.match(migration, /event_type in \('impression', 'click'\)/i);
  assert.match(migration, /alter table public\.house_promotion_events enable row level security/i);
  assert.match(migration, /revoke all on public\.house_promotion_events from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.house_promotion_events to service_role/i);
  assert.doesNotMatch(migration, /\b(ip_address|user_agent|auth\.users|player_id)\b/i);
  assert.match(migration, /on conflict \(event_id\) do nothing/i);
  assert.match(migration, /game\.is_published = true[\s\S]*game\.archived_at is null[\s\S]*game\.license_status = 'signed'/i);
});

test("public event intake enforces same-origin, schema, placement and live-game checks before recording", () => {
  assert.match(eventRoute, /requestHasSameOrigin\(request\)/);
  assert.match(eventRoute, /uuidPattern\.test\(eventId\)/);
  assert.match(eventRoute, /isHousePromotionPlacement\(placement\)/);
  assert.match(eventRoute, /eventType !== "impression" && eventType !== "click"/);
  assert.match(eventRoute, /\.eq\("is_published", true\)/);
  assert.match(eventRoute, /\.eq\("license_status", "signed"\)/);
  assert.match(eventRoute, /\.is\("archived_at", null\)/);
  assert.match(eventRoute, /rpc\("record_house_promotion_event"/);
  assert.match(eventTracker, /window\.crypto\.randomUUID\(\)/);
  assert.match(eventTracker, /keepalive: true/);
  assert.doesNotMatch(eventTracker, /localStorage|sessionStorage|navigator\.userAgent|navigator\.sendBeacon/);
});

test("developer analytics aggregate signed-in play starts and house-promotion exposure per owned game", () => {
  assert.match(migration, /get_developer_game_analytics\(p_developer_user_id uuid\)/);
  assert.match(migration, /game\.developer_user_id = p_developer_user_id/);
  assert.match(migration, /sum\(activity\.play_count\)/);
  assert.match(migration, /activity\.last_played_at >= pg_catalog\.now\(\) - interval '30 days'/);
  assert.match(migration, /'housePromotionImpressions'/);
  assert.match(migration, /'housePromotionClicks30d'/);
  assert.match(migration, /grant execute on function public\.get_developer_game_analytics\(uuid\) to service_role/i);
  assert.match(developerGamesRoute, /requireApprovedDeveloperAccount/);
  assert.match(developerGamesRoute, /rpc\("get_developer_game_analytics"/);
  assert.match(developerGamesRoute, /\.\.\.shapeAnalytics\(/);
  assert.match(developerGamesRoute, /customEvents: customEventsForGame\(/);
  assert.match(developerDashboard, /game\.analytics\.recordedStarts/);
  assert.match(developerDashboard, /game\.analytics\.activePlayers30d/);
  assert.match(developerDashboard, /House-promotion performance/);
  assert.match(developerDashboard, /never represent revenue, earnings, or a payout/);
});

test("impressions require a visible placement; house-promotion clicks are measured separately", () => {
  assert.match(promotionComponent, /entry\.intersectionRatio >= 0\.5/);
  assert.match(promotionComponent, /window\.setTimeout\([\s\S]*1000/);
  assert.match(promotionComponent, /trackHousePromotionEvent\(game\.slug, placement, "impression"\)/);
  assert.match(promotionComponent, /trackHousePromotionEvent\(game\.slug, placement, "click"\)/);
  assert.match(promotionComponent, /trackHousePromotionEvent\(game\.slug, analyticsPlacement, "impression"\)/);
});

test("admin reporting and docs keep internal house promotions separate from actual paid revenue and payouts", () => {
  assert.match(adminSubmissionsRoute, /requireAdmin/);
  assert.match(adminSubmissionsRoute, /rpc\("get_admin_house_promotion_summary"\)/);
  assert.match(adminDashboard, /House-promotion reporting/);
  assert.match(adminDashboard, /do not produce revenue or earnings/);
  assert.match(adminDashboard, /no paid web ad provider is connected/i);
  assert.match(developerDashboard, /No earnings, revenue share, or payout balance is available/);
  assert.match(developerDocs, /approved compatible web provider/);
  assert.match(developerDocs, /signed title-specific split terms/);
  assert.match(developerDocs, /no estimated earnings, revenue balances, or payout details collected/);
});
