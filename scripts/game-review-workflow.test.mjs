import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/20261211012125_add_review_reopen_and_version_rollback_support.sql", import.meta.url), "utf8");
const rollbackRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/rollback/route.ts", import.meta.url), "utf8");
const reopenRoute = readFileSync(new URL("../src/app/api/developers/submissions/[id]/reopen/route.ts", import.meta.url), "utf8");
const developerGamesRoute = readFileSync(new URL("../src/app/api/developers/games/route.ts", import.meta.url), "utf8");
const adminSubmissionsRoute = readFileSync(new URL("../src/app/api/admin/submissions/route.ts", import.meta.url), "utf8");
const developerDashboard = readFileSync(new URL("../src/components/developer-dashboard.tsx", import.meta.url), "utf8");
const adminDashboard = readFileSync(new URL("../src/components/admin-dashboard.tsx", import.meta.url), "utf8");
const emailHelper = readFileSync(new URL("../src/lib/email-notifications.ts", import.meta.url), "utf8");
const newSubmissionRoute = readFileSync(new URL("../src/app/api/game-submissions/route.ts", import.meta.url), "utf8");
const versionSubmissionRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/route.ts", import.meta.url), "utf8");
const publishRoute = readFileSync(new URL("../src/app/api/admin/submissions/[id]/publish/route.ts", import.meta.url), "utf8");
const releaseVersionRoute = readFileSync(new URL("../src/app/api/admin/submissions/[id]/release-version/route.ts", import.meta.url), "utf8");

test("rollback review submissions reference a saved version and keep its private ZIP under a fresh path", () => {
  assert.match(migration, /rollback_target_version_number integer/i);
  assert.match(migration, /rollback_target_version_number >= 1/i);
  assert.match(migration, /rollback_target_version_number is null/i);
  assert.match(migration, /target_published_game_id is not null/i);
  assert.match(rollbackRoute, /requireApprovedDeveloperAccount/);
  assert.match(rollbackRoute, /requestHasSameOrigin/);
  assert.match(rollbackRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(rollbackRoute, /versionNumber >= game\.current_version_number/);
  assert.match(rollbackRoute, /\.eq\("game_id", game\.id\)[\s\S]*?\.eq\("version_number", versionNumber\)/);
  assert.match(rollbackRoute, /scanAndSanitizeGameArchive\(new Uint8Array\(await archive\.arrayBuffer\(\)\)\)/);
  assert.match(rollbackRoute, /scannedArchive\.findings\.length > 0/);
  assert.match(rollbackRoute, /Buffer\.from\(scannedArchive\.archiveBytes\)/);
  assert.match(rollbackRoute, /incoming\/\$\{randomUUID\(\)\}\.zip/);
  assert.match(rollbackRoute, /rollback_target_version_number: version\.version_number/);
  assert.match(rollbackRoute, /status: "pending"/);
  assert.match(rollbackRoute, /scheduleAdminNotice/);
  assert.match(rollbackRoute, /scheduleDeveloperNotice/);
});

test("developers can return their own final decision to pending for admin re-review without directly approving it", () => {
  assert.match(reopenRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(reopenRoute, /current\.status !== "approved" && current\.status !== "rejected"/);
  assert.match(reopenRoute, /\.update\(\{ status: "pending", reviewed_at: null \}\)/);
  assert.match(reopenRoute, /\.in\("status", \["approved", "rejected"\]\)/);
  assert.match(reopenRoute, /scheduleAdminNotice/);
  assert.match(reopenRoute, /scheduleDeveloperNotice/);
  assert.doesNotMatch(reopenRoute, /\.update\(\{ status: "approved"/);
  assert.match(developerGamesRoute, /rollback_target_version_number/);
  assert.match(developerDashboard, /Request rollback review/);
  assert.match(developerDashboard, /Request review again/);
});

test("admins can set any review state for released or published submissions", () => {
  assert.match(adminSubmissionsRoute, /new Set\(\["pending", "reviewing", "approved", "rejected"\]\)/);
  assert.match(adminSubmissionsRoute, /\.update\(\{[\s\S]*?status,[\s\S]*?reviewed_at: status === "pending" \|\| status === "reviewing" \? null/);
  assert.doesNotMatch(adminSubmissionsRoute, /\.in\("status", \["pending", "reviewing"\]\)/);
  assert.match(adminSubmissionsRoute, /scheduleDeveloperNotice\([\s\S]*?eventKey: `game-submission:/);
  assert.match(adminSubmissionsRoute, /rollback_target_version_number/);
  assert.match(adminDashboard, /Return to pending/);
  assert.match(adminDashboard, /Mark reviewing/);
  assert.match(adminDashboard, /submission\.rollback_target_version_number/);
  assert.match(adminDashboard, /public listing remains live until separately archived/i);
});

test("new submissions, version releases, and rollback copies sanitize recognized scripts and report successful removals", () => {
  for (const route of [newSubmissionRoute, versionSubmissionRoute, rollbackRoute, publishRoute, releaseVersionRoute]) {
    assert.match(route, /scanAndSanitizeGameArchive/);
    assert.match(route, /scannedArchive\.findings\.length > 0/);
  }
  assert.match(newSubmissionRoute, /removedAdScripts: removedAdScriptsCount/);
  assert.match(versionSubmissionRoute, /removedAdScripts: removedAdScriptsCount/);
  assert.match(rollbackRoute, /rollbackTargetVersionNumber: version\.version_number, removedAdScripts/);
  assert.match(publishRoute, /removedAdScripts\s*\}\);/);
  assert.match(releaseVersionRoute, /removedAdScripts\s*\}\);/);
  assert.match(rollbackRoute, /Buffer\.from\(scannedArchive\.archiveBytes\)/);
  assert.match(publishRoute, /uploadStaticGameBuild\(reviewer\.database, buildBucket, releasePrefix, scannedArchive\.files\)/);
  assert.match(releaseVersionRoute, /uploadStaticGameBuild\(reviewer\.database, buildBucket, releasePrefix, scannedArchive\.files\)/);
});

test("developer requests and admin status changes notify the appropriate parties", () => {
  for (const route of [newSubmissionRoute, versionSubmissionRoute]) {
    assert.match(route, /scheduleAdminNotice/);
    assert.match(route, /scheduleDeveloperNotice/);
  }
  assert.match(emailHelper, /getAdminEmails/);
  assert.match(emailHelper, /export function scheduleAdminNotice/);
  assert.match(emailHelper, /await Promise\.all\(recipients\.map/);
  assert.match(emailHelper, /RESEND_API_KEY/);
  assert.match(emailHelper, /GAMEZ_EMAIL_FROM/);
  assert.match(emailHelper, /Idempotency-Key/);
  assert.match(emailHelper, /escapeHtml/);
});
