import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261213000000_add_affiliate_program.sql");
const accountTypes = read("src/lib/account-types.ts");
const accountRoles = read("src/lib/account-roles.ts");
const browserAuth = read("src/lib/supabase-browser.ts");
const serverAuth = read("src/lib/account-auth-server.ts");
const signup = read("src/lib/account-signup.ts");
const keyUtils = read("src/lib/affiliate-api-keys.ts");
const keyRoute = read("src/app/api/affiliates/keys/route.ts");
const versionedCatalog = read("src/app/api/v1/affiliates/games/route.ts");
const gamesHelper = read("src/lib/affiliate-games.ts");
const affiliateGamesRoute = read("src/app/api/affiliates/games/route.ts");
const embedPage = read("src/app/embed/[slug]/page.tsx");
const embedUi = read("src/components/affiliate-game-embed.tsx");
const playerSession = read("src/components/player-session.tsx");
const partnerFrame = read("src/components/partner-game-frame.tsx");
const dashboard = read("src/components/affiliate-dashboard.tsx");
const docs = read("src/app/affiliates/docs/page.tsx");

test("affiliate accounts and authentication are separate from player and developer accounts", () => {
  assert.match(accountTypes, /"admin" \| "developer" \| "affiliate" \| "player"/);
  assert.match(browserAuth, /affiliate: "gamez-affiliate-auth"/);
  assert.match(serverAuth, /affiliate: "gamez-affiliate-auth"/);
  assert.match(accountRoles, /role === "affiliate"/);
  assert.match(accountRoles, /Use the affiliate portal instead/);
  assert.match(accountRoles, /Create a separate affiliate account first/);
  assert.match(signup, /accountRole === "affiliate"[\s\S]*?affiliate_profiles/);
  assert.match(read("src/app/api/affiliates/signup/route.ts"), /signUpGamezAccount\(request, "affiliate"\)/);
});

test("affiliate keys are high-entropy, one-way hashed, separately prefixed, and capped", () => {
  assert.match(keyUtils, /randomBytes\(32\)/);
  assert.match(keyUtils, /ptx_aff_/);
  assert.match(keyUtils, /createHash\("sha256"\)/);
  assert.match(migration, /key_hash text not null unique/);
  assert.match(migration, /key_prefix text not null check \(key_prefix ~ '\^ptx_aff_/);
  assert.match(migration, /create or replace function public\.create_affiliate_api_key/);
  assert.match(migration, /active_key_count >= 5/);
  assert.match(keyRoute, /token: generatedKey\.token/);
  assert.match(keyRoute, /notice: "Copy this key now/);
});

test("permission records require private, explicit, active title-level embed and distribution consent", () => {
  assert.match(migration, /create table if not exists public\.affiliate_game_permissions/);
  assert.match(migration, /terms_reference text not null/);
  assert.match(migration, /terms_signed_at timestamptz not null/);
  assert.match(migration, /external_embed_allowed boolean not null/);
  assert.match(migration, /affiliate_distribution_allowed boolean not null/);
  assert.match(migration, /check \(external_embed_allowed and affiliate_distribution_allowed\)/);
  assert.match(migration, /game_id uuid primary key references public\.published_games \(id\) on delete cascade/);
  assert.match(migration, /developer_user_id uuid not null references auth\.users \(id\) on delete cascade/);
  assert.match(migration, /enforce_affiliate_game_permission_owner/);
  assert.match(migration, /game\.developer_user_id = new\.developer_user_id/);
  assert.match(migration, /revoke_affiliate_permissions_after_owner_change/);
  assert.match(migration, /revoke all on public\.affiliate_game_permissions from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.affiliate_game_permissions to service_role/i);
  assert.match(gamesHelper, /\.eq\("external_embed_allowed", true\)/);
  assert.match(gamesHelper, /\.eq\("affiliate_distribution_allowed", true\)/);
  assert.match(gamesHelper, /\.is\("revoked_at", null\)/);
  assert.match(gamesHelper, /\.eq\("is_published", true\)/);
  assert.match(gamesHelper, /\.eq\("license_status", "signed"\)/);
  assert.match(embedPage, /getAffiliateEmbedGame\(database, slug\)/);
  assert.match(affiliateGamesRoute, /only live titles with active, title-specific signed permission/i);
});

test("affiliate catalog responses are read-only, server-only, permission-filtered, and narrowly shaped", () => {
  assert.match(versionedCatalog, /request\.headers\.get\("origin"\)/);
  assert.match(versionedCatalog, /server-only\. Call this endpoint from your backend/);
  assert.match(versionedCatalog, /readAffiliateApiKey\(request\.headers\)/);
  assert.match(versionedCatalog, /\.eq\("key_hash", keyHash\)/);
  assert.match(versionedCatalog, /roleResult\.data\?\.role !== "affiliate"/);
  assert.match(versionedCatalog, /consume_affiliate_api_rate_limit/);
  assert.match(versionedCatalog, /X-RateLimit-Limit/);
  assert.match(versionedCatalog, /}, 429, \{/);
  assert.match(versionedCatalog, /"Cache-Control": "private, no-store/);
  assert.doesNotMatch(versionedCatalog, /Access-Control-Allow-Origin/i);

  const responseShaper = gamesHelper.slice(gamesHelper.indexOf("function shapeEligibleGame"), gamesHelper.indexOf("export async function getAffiliateEligibleGames"));
  assert.match(responseShaper, /playUrl:/);
  assert.match(responseShaper, /embedUrl:/);
  assert.doesNotMatch(responseShaper, /launch_url|source_url|build_url|developer_url|credential|player_data|save_data/i);
  assert.match(docs, /never returns game source\/build URLs, credentials, player records, or save data/);
});

test("embeds re-check permission and do not enable player account, saves, or house promotions", () => {
  assert.match(embedPage, /dynamic = "force-dynamic"/);
  assert.match(embedPage, /if \(!game\) notFound\(\)/);
  assert.match(embedUi, /playerFeaturesEnabled=\{false\}/);
  assert.match(embedUi, /showPlayerAccountPanel=\{false\}/);
  assert.match(embedUi, /showHousePromotion=\{false\}/);
  assert.match(playerSession, /if \(!playerFeaturesEnabled \|\| !authReady\) return/);
  assert.match(playerSession, /if \(!playerFeaturesEnabled \|\| !authReady \|\| !userId/);
  assert.match(partnerFrame, /if \(!playerFeaturesEnabled\) return "unavailable"/);
  assert.match(dashboard, /REVENUE SHARING/);
  assert.match(dashboard, /not track referrals, estimate commissions, show balances, or issue payouts/);
  assert.match(docs, /No referral attribution, earnings estimates, commissions, balances, or payouts are active/);
});
