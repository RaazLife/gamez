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
const adminGameRoute = read("src/app/api/admin/games/[id]/route.ts");
const adminSubmissionsRoute = read("src/app/api/admin/submissions/route.ts");
const promotionQualificationMigration = read("supabase/migrations/20261211072800_add_ad_free_house_promotion_qualification.sql");

test("first-party game promotions render in the player and sticky rail only for qualified titles", () => {
  assert.match(gamePage, /const eligiblePromotionTargets = related\.filter\(isHousePromotionEligible\)/);
  assert.match(gamePage, /const currentGameSupportsHousePromotions = isHousePromotionEligible\(game\)/);
  assert.match(gamePage, /const playerPromotion = currentGameSupportsHousePromotions \? eligiblePromotionTargets\[0\] \?\? null : null/);
  assert.match(gamePage, /const sidebarPromotion = currentGameSupportsHousePromotions \? eligiblePromotionTargets\[1\] \?\? eligiblePromotionTargets\[0\] \?\? null : null/);
  assert.match(gamePage, /<GameMobileExperience game=\{game\} promotedGame=\{playerPromotion\} \/>/);
  assert.match(gamePage, /<HousePromotion game=\{sidebarPromotion\} placement="sidebar" \/>/);
  assert.match(mobileExperience, /<ArcadeGame game=\{game\} autoStart=\{playerActive\} promotedGame=\{promotedGame\} \/>/);
  assert.match(arcade, /housePromotionsAllowed && <PlayerHousePromotion game=\{promotedGame\} \/>/);
  assert.match(promotion, /data-ad-provider="playthox-house"/);
  assert.match(promotion, /PLAYTHOX PROMOTION/);
  assert.match(partnerStyles, /\.playthox-house-promo-sidebar \{ position: sticky; top: 92px; \}/);
  assert.match(partnerStyles, /@media \(max-width: 1040px\)[\s\S]*\.playthox-house-promo-sidebar \{ display: none; \}/);
});

test("house-promotion qualification requires current-release developer consent plus admin review", () => {
  assert.match(promotionQualificationMigration, /current_release_ads_policy_confirmed boolean not null default false/);
  assert.match(promotionQualificationMigration, /version\.version_number = game\.current_version_number/);
  assert.match(promotionQualificationMigration, /current_release_ads_policy_confirmed = v_submission\.ads_policy_confirmed/);
  assert.match(promotionQualificationMigration, /current_release_ads_policy_confirmed = true[\s\S]*house_promotion_eligibility_reviewed_at is not null/);
  assert.match(adminGameRoute, /current_release_ads_policy_confirmed !== true/);
  assert.match(adminGameRoute, /\.eq\("current_release_ads_policy_confirmed", eligible \? true : currentGame\.current_release_ads_policy_confirmed\)/);
  assert.match(adminSubmissionsRoute, /current_release_ads_policy_confirmed: game\.current_release_ads_policy_confirmed/);
  assert.match(adminDashboard, /Await developer confirmation/);
});

test("developers can request a safe fullscreen-capable promotion break through the versioned SDK", () => {
  assert.match(sdk, /ads: Object\.freeze\(\{ requestBreak: requestAdBreak \}\)/);
  assert.match(sdk, /gamez:ads:request/);
  assert.match(sdk, /gamez:ads:result/);
  assert.match(arcade, /<HouseAdBreak game=\{promotedGame\} placement=\{activeHouseBreak\.placement\}/);
  assert.match(arcade, /HOUSE_PROMOTION_COOLDOWN_MS = 60_000/);
  assert.match(partnerFrame, /isGameAdBreakPlacement\(message\.placement\)/);
  assert.match(partnerFrame, /sourceType === "hosted" \? expectedOrigin : "\*"/);
  assert.match(promotion, /role="dialog"[\s\S]*aria-modal="true"/);
  assert.match(docs, /gamez\.ads\.requestBreak/);
});

test("monetization copy is honest that house promos do not pay developers yet", () => {
  assert.match(docs, /House promotions are live; paid ads are not/);
  assert.match(docs, /do not create developer revenue/);
  assert.match(developerDashboard, /House-promotion impressions and clicks are reported separately and never count as revenue/);
  assert.match(developerPage, /house promotions do not generate developer revenue/);
  assert.match(developerDashboard, /visibleGames\.map\(\(game\)/, "the dashboard keeps separate per-game management for multiple titles");
});
