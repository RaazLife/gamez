import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261212081213_add_affiliate_approval_and_developer_consent.sql");
const affiliateMigration = read("supabase/migrations/20261212074406_add_affiliate_program.sql");
const signup = read("src/lib/account-signup.ts");
const auth = read("src/lib/affiliate-auth.ts");
const statusRoute = read("src/app/api/affiliates/status/route.ts");
const adminRoute = read("src/app/api/admin/affiliates/route.ts");
const adminUi = read("src/components/admin-affiliate-applications.tsx");
const adminDashboard = read("src/components/admin-dashboard.tsx");
const developerRoute = read("src/app/api/developers/games/[id]/affiliate-permission/route.ts");
const developerGamesRoute = read("src/app/api/developers/games/route.ts");
const developerUi = read("src/components/developer-dashboard.tsx");
const affiliateDashboard = read("src/components/affiliate-dashboard.tsx");
const gamesHelper = read("src/lib/affiliate-games.ts");
const sessionCatalogRoute = read("src/app/api/affiliates/games/route.ts");
const keyRoute = read("src/app/api/affiliates/keys/route.ts");
const versionedCatalogRoute = read("src/app/api/v1/affiliates/games/route.ts");

test("new affiliate signups submit a reviewed application and remain pending by default", () => {
  assert.match(signup, /organizationName/);
  assert.match(signup, /websiteUrl/);
  assert.match(signup, /intendedUse/);
  assert.match(signup, /status: "pending"/);
  assert.match(signup, /contact_email:/);
  assert.match(migration, /alter column status set default 'pending'/);
  assert.match(migration, /where status = 'active'/);
  assert.match(migration, /check \(status in \('pending', 'reviewing', 'active', 'rejected', 'suspended'\)\)/);
});

test("affiliate dashboard identity can read review state, while all operational access requires active approval", () => {
  assert.match(auth, /export async function requireAffiliateIdentity/);
  assert.match(auth, /profile: \{ status: AffiliateAccountStatus; reviewerNotes: string \| null; createdAt: string \}/);
  assert.match(auth, /export async function requireAffiliateAccount/);
  assert.match(auth, /affiliate\.profile\.status !== "active"/);
  assert.match(statusRoute, /requireAffiliateIdentity\(\)/);
  assert.match(sessionCatalogRoute, /requireAffiliateAccount\(\)/);
  assert.match(keyRoute, /requireAffiliateAccount\(\)/);
  assert.match(versionedCatalogRoute, /profileResult\.data\?\.status !== "active"/);
  assert.match(affiliateDashboard, /fetch\("\/api\/affiliates\/status"/);
  assert.ok(affiliateDashboard.indexOf("fetch(\"/api/affiliates/status\"") < affiliateDashboard.indexOf("fetch(\"/api/affiliates/games\""));
  assert.match(affiliateDashboard, /accountBody\.status !== "active"/);
  assert.match(affiliateDashboard, /reviewerNotes/);
});

test("admin affiliate review is allowlisted, email-verified for approval, and records reviewed decisions", () => {
  assert.match(adminRoute, /requireAdmin\(\)/);
  assert.match(adminRoute, /requestHasSameOrigin\(request\)/);
  assert.match(adminRoute, /authUser\?\.email_confirmed_at/);
  assert.match(adminRoute, /decision === "rejected" \|\| decision === "suspended"/);
  assert.match(adminRoute, /reviewed_by: reviewIsOpen \? null : reviewer\.user\.id/);
  assert.match(adminRoute, /\.eq\("status", profile\.status\)/);
  assert.match(adminUi, /Affiliate applications/);
  assert.match(adminUi, /Approve affiliate/);
  assert.match(adminUi, /Suspend access/);
  assert.match(adminDashboard, /<AdminAffiliateApplications/);
});

test("per-game affiliate consent checks developer ownership, publication, license, and explicit terms before enabling", () => {
  assert.match(developerRoute, /requireApprovedDeveloperAccount\(\)/);
  assert.match(developerRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(developerRoute, /\.eq\("is_published", true\)/);
  assert.match(developerRoute, /\.is\("archived_at", null\)/);
  assert.match(developerRoute, /\.eq\("license_status", "signed"\)/);
  assert.match(developerRoute, /values\.rightsConfirmed !== true/);
  assert.match(developerRoute, /values\.termsAccepted !== true/);
  assert.match(developerRoute, /external_embed_allowed: true/);
  assert.match(developerRoute, /affiliate_distribution_allowed: true/);
  assert.match(developerRoute, /\.upsert\(/);
  assert.match(developerRoute, /export async function DELETE/);
  assert.match(developerRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(developerUi, /title-specific PlayThox Affiliate Distribution and External Embedding Terms v1/);
  assert.match(developerUi, /Revoke affiliate permission/);
  assert.match(developerGamesRoute, /affiliatePermission/);
});

test("consent is revoked on ownership, developer-approval, unpublishing, or license changes", () => {
  assert.match(migration, /add column if not exists revoked_by_user_id/);
  assert.match(migration, /create or replace function public\.enforce_affiliate_game_permission_owner/);
  assert.match(migration, /game\.is_published = true/);
  assert.match(migration, /game\.archived_at is null/);
  assert.match(migration, /game\.license_status = 'signed'/);
  assert.match(migration, /new\.archived_at is not null/);
  assert.match(migration, /developer\.status = 'approved'/);
  assert.match(affiliateMigration, /create trigger revoke_affiliate_permissions_after_owner_change/);
  assert.match(migration, /create trigger revoke_affiliate_permissions_after_developer_status_change/);
  assert.match(migration, /create trigger revoke_affiliate_permission_after_game_unpublish/);
});

test("affiliate catalog and embeds fail closed unless permission, current ownership, publication, signed license, and developer approval all match", () => {
  assert.match(gamesHelper, /\.eq\("external_embed_allowed", true\)/);
  assert.match(gamesHelper, /\.eq\("affiliate_distribution_allowed", true\)/);
  assert.match(gamesHelper, /\.is\("revoked_at", null\)/);
  assert.match(gamesHelper, /permissionOwnerByGameId\.get\(row\.id\) === row\.developer_user_id/);
  assert.match(gamesHelper, /\.eq\("status", "approved"\)/);
  assert.match(gamesHelper, /permission\.developer_user_id !== gameRecord\.developer_user_id/);
  assert.match(gamesHelper, /if \(developerProfileError \|\| !developerProfile\) return null/);
});
