import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const promotion = read("src/components/house-promotion.tsx");
const gamePage = read("src/app/games/[slug]/page.tsx");
const mobileExperience = read("src/components/game-mobile-experience.tsx");
const arcade = read("src/components/arcade-game.tsx");
const partnerFrame = read("src/components/partner-game-frame.tsx");
const sdk = read("public/sdk/v1.js");
const docs = read("src/app/developers/docs/page.tsx");
const developerDashboard = read("src/components/developer-dashboard.tsx");
const developerPage = read("src/app/developers/page.tsx");
const partnerStyles = read("src/app/partners.css");
const adminDashboard = read("src/components/admin-dashboard.tsx");
const adminPublishRoute = read("src/app/api/admin/submissions/[id]/publish/route.ts");
const adminGameRoute = read("src/app/api/admin/games/[id]/route.ts");
const submissionForm = read("src/components/game-submission-form.tsx");
const defaultPromotionsMigration = read("supabase/migrations/20261212015106_enable_default_first_party_house_promotions.sql");

function extractFunction(source, functionName, nextMarker) {
  const start = source.indexOf(functionName);
  assert.notEqual(start, -1, `Expected to find ${functionName}`);
  const end = source.indexOf(nextMarker, start);
  assert.notEqual(end, -1, `Expected to find ${nextMarker} after ${functionName}`);
  return source.slice(start, end);
}

test("signed public game pages show labelled first-party promotions after the player and in the desktop rail", () => {
  assert.match(gamePage, /const related = getRelatedGames\(game\.slug, 3, catalogue\)/);
  assert.match(gamePage, /const playerPromotion = related\[0\] \?\? null/);
  assert.match(gamePage, /const afterFramePromotion = related\[1\] \?\? related\[0\] \?\? null/);
  assert.match(gamePage, /const sidebarPromotion = related\[2\] \?\? related\[1\] \?\? related\[0\] \?\? null/);
  assert.doesNotMatch(gamePage, /isHousePromotionEligible|house_promotion_eligible/);
  assert.match(gamePage, /<GameMobileExperience game=\{game\} promotedGame=\{playerPromotion\} \/>/);
  assert.match(gamePage, /<HousePromotion game=\{afterFramePromotion\} placement="after-frame" \/>/);
  assert.match(gamePage, /<HousePromotion game=\{sidebarPromotion\} placement="sidebar" \/>/);
  assert.match(mobileExperience, /<ArcadeGame game=\{game\} autoStart=\{playerActive\} promotedGame=\{promotedGame\} \/>/);
  assert.match(promotion, /data-ad-provider="playthox-house"/);
  assert.match(promotion, /PLAYTHOX PROMOTION/);
  assert.match(partnerStyles, /\.playthox-house-promo-sidebar \{ position: sticky; top: 92px; \}/);
  assert.match(partnerStyles, /@media \(max-width: 820px\)[\s\S]*\.playthox-house-promo-sidebar \{ display: none; \}/);
  assert.doesNotMatch(partnerStyles, /@media \(max-width: 1040px\)[\s\S]*\.playthox-house-promo-sidebar \{ display: none; \}/);
});

test("house promotions are the default for signed listings, with no per-title consent or review gate", () => {
  assert.match(defaultPromotionsMigration, /drop constraint if exists published_games_house_promotion_eligibility_review_check/);
  assert.match(defaultPromotionsMigration, /alter column house_promotion_eligible set default true/);
  assert.match(defaultPromotionsMigration, /set house_promotion_eligible = \(license_status = 'signed'\)/);
  assert.match(defaultPromotionsMigration, /house_promotion_eligible,\s*house_promotion_eligibility_reviewed_at,\s*house_promotion_eligibility_reviewed_by,\s*house_promotion_eligibility_review_notes,\s*updated_at\s*\) values \([\s\S]*?true,\s*null,\s*null,\s*null,/);
  assert.match(defaultPromotionsMigration, /'housePromotionEligible', true/);

  const createFunction = extractFunction(defaultPromotionsMigration, "create or replace function public.create_published_game_with_version", "create or replace function public.publish_published_game_version");
  assert.doesNotMatch(createFunction, /if\s+v_house_promotion_eligible|house_promotion_eligibility_reviewed_by is null/);
  const releaseFunction = extractFunction(defaultPromotionsMigration, "create or replace function public.publish_published_game_version", "create or replace function public.record_house_promotion_event");
  assert.match(releaseFunction, /house_promotion_eligible = true/);
  assert.doesNotMatch(releaseFunction, /v_house_promotion_eligible\s*:=/);

  const eventFunction = extractFunction(defaultPromotionsMigration, "create or replace function public.record_house_promotion_event", "revoke all on function public.record_house_promotion_event");
  assert.match(eventFunction, /game\.is_published = true/);
  assert.match(eventFunction, /game\.license_status = 'signed'/);
  assert.doesNotMatch(eventFunction, /house_promotion_eligible/);

  assert.doesNotMatch(adminPublishRoute, /housePromotionConfirmed|house_promotion_eligibility/);
  assert.doesNotMatch(adminDashboard, /housePromotionConfirmed|reviewHousePromotionEligibility|house_promotion_eligible/);
  assert.doesNotMatch(adminGameRoute, /export async function PATCH/);
  assert.match(adminDashboard, /house promotions are active by default/i);
});

test("SDK-requested breaks display a safe, fullscreen-capable first-party promotion", () => {
  assert.match(sdk, /ads: Object\.freeze\(\{ requestBreak: requestAdBreak \}\)/);
  assert.match(sdk, /playthox:ads:request/);
  assert.match(sdk, /playthox:ads:result/);
  assert.match(arcade, /<HouseAdBreak game=\{promotedGame\} placement=\{activeHouseBreak\.placement\}/);
  assert.match(arcade, /HOUSE_PROMOTION_COOLDOWN_MS = 60_000/);
  assert.match(arcade, /if \(!promotedGame \|\| activeHouseBreakRef\.current/);
  assert.doesNotMatch(arcade, /housePromotionsAllowed|isHousePromotionEligible/);
  assert.match(partnerFrame, /isGameAdBreakPlacement\(message\.placement\)/);
  assert.match(partnerFrame, /sourceType === "hosted" \? expectedOrigin : "\*"/);
  assert.match(promotion, /role="dialog"[\s\S]*aria-modal="true"/);
  assert.match(docs, /playthox\.ads\.requestBreak/);
});

test("first-party SDK remains the only allowed SDK exception; paid third-party ads stay disallowed", () => {
  const sdkUrl = "https://gamez-psi.vercel.app/sdk/v1.js";
  assert.match(submissionForm, new RegExp(sdkUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(submissionForm, /no third-party ad-network code or ad SDKs/);
  assert.match(docs, /It is the only first-party SDK URL exception; third-party ad SDKs remain disallowed/);
  assert.match(docs, /Third-party ad networks and SDKs remain disallowed/);
  assert.match(developerDashboard, /House-promotion impressions and clicks are reported separately and never count as revenue/);
  assert.match(developerPage, /house promotions do not generate developer revenue/);
});
