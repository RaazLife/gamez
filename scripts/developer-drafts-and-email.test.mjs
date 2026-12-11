import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/20261210134120_add_developer_game_drafts.sql", import.meta.url), "utf8");
const draftPathFixMigration = readFileSync(new URL("../supabase/migrations/20261210141140_fix_developer_game_draft_build_path_check.sql", import.meta.url), "utf8");
const draftsRoute = readFileSync(new URL("../src/app/api/developers/submission-drafts/route.ts", import.meta.url), "utf8");
const draftUploadRoute = readFileSync(new URL("../src/app/api/developers/submission-drafts/upload-url/route.ts", import.meta.url), "utf8");
const draftArchiveRoute = readFileSync(new URL("../src/app/api/developers/submission-drafts/[id]/archive/route.ts", import.meta.url), "utf8");
const draftDeleteRoute = readFileSync(new URL("../src/app/api/developers/submission-drafts/[id]/route.ts", import.meta.url), "utf8");
const submissionForm = readFileSync(new URL("../src/components/game-submission-form.tsx", import.meta.url), "utf8");
const developerDashboard = readFileSync(new URL("../src/components/developer-dashboard.tsx", import.meta.url), "utf8");
const submissionRoute = readFileSync(new URL("../src/app/api/game-submissions/route.ts", import.meta.url), "utf8");
const versionEditor = readFileSync(new URL("../src/components/developer-build-editor.tsx", import.meta.url), "utf8");
const versionRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/route.ts", import.meta.url), "utf8");
const profileRoute = readFileSync(new URL("../src/app/api/developers/profile/route.ts", import.meta.url), "utf8");
const adminDevelopersRoute = readFileSync(new URL("../src/app/api/admin/developers/route.ts", import.meta.url), "utf8");
const adminSubmissionsRoute = readFileSync(new URL("../src/app/api/admin/submissions/route.ts", import.meta.url), "utf8");
const publishRoute = readFileSync(new URL("../src/app/api/admin/submissions/[id]/publish/route.ts", import.meta.url), "utf8");
const releaseRoute = readFileSync(new URL("../src/app/api/admin/submissions/[id]/release-version/route.ts", import.meta.url), "utf8");
const emailHelper = readFileSync(new URL("../src/lib/email-notifications.ts", import.meta.url), "utf8");

test("developer drafts are private, owned, bounded, and unique per version project", () => {
  assert.match(migration, /create table if not exists public\.developer_game_drafts/i);
  assert.match(migration, /kind in \('submission', 'version_update'\)/i);
  assert.match(migration, /developer_game_drafts_one_version_per_game_uidx/i);
  assert.match(migration, /alter table public\.developer_game_drafts enable row level security/i);
  assert.match(migration, /revoke all on public\.developer_game_drafts from public, anon, authenticated/i);
  assert.match(draftsRoute, /requireApprovedDeveloperAccount/);
  assert.match(draftsRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(draftUploadRoute, /createSignedUploadUrl/);
  assert.match(draftArchiveRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(draftArchiveRoute, /extractGameBuild/);
  assert.match(draftDeleteRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(draftDeleteRoute, /storage\.from\(getSubmissionBucket\(\)\)\.remove/);
  assert.match(draftsRoute, /\(count \?\? 0\) >= 50/);
  assert.match(submissionForm, /async function deleteSavedDraft\(/);
  assert.match(submissionForm, /Delete draft/);
  assert.match(draftPathFixMigration, /drop constraint if exists developer_game_drafts_build_object_path_check/i);
  assert.match(draftPathFixMigration, /\[\.\]zip\$/);
});

test("approved dashboard sessions keep the current editor mounted during auth refresh", () => {
  assert.match(developerDashboard, /profileLoadedUserId === userId/);
  assert.match(developerDashboard, /if \(!authReady && !hasApprovedProfileSnapshot\)/);
  assert.match(developerDashboard, /Your developer session is refreshing[\s\S]*?imported build will stay open/);
});

test("new-game drafts restore and preview code, then are consumed only after submission succeeds", () => {
  assert.match(submissionForm, /async function saveDraft\(/);
  assert.match(submissionForm, /async function loadSavedDraft/);
  assert.match(submissionForm, /importGameZip\(archive\)/);
  assert.match(submissionForm, /<Html5GameBuilder/);
  assert.match(submissionForm, /<HostedGamePreview/);
  assert.match(submissionForm, /draftId: draftId \|\| undefined/);
  assert.match(submissionRoute, /savedDraft/);
  assert.match(submissionRoute, /\.delete\(\)[\s\S]*?\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(submissionRoute, /insert\(\{[\s\S]*?status: "pending"/);
});

test("published-game version changes can be saved, resumed, previewed, and submitted from drafts", () => {
  assert.match(versionEditor, /kind=version_update&targetGameId=/);
  assert.match(versionEditor, /async function saveVersionDraft\(/);
  assert.match(versionEditor, /submission-drafts\/\$\{encodeURIComponent\(draft\.id\)\}\/archive/);
  assert.match(versionEditor, /uploadSignedArchiveWithTimeout/);
  assert.match(versionRoute, /draftId/);
  assert.match(versionRoute, /target_published_game_id !== game\.id/);
  assert.match(versionRoute, /developer_game_drafts/);
});

test("developer lifecycle notices cover account decisions, review outcomes, and publication", () => {
  for (const route of [profileRoute, adminDevelopersRoute, submissionRoute, adminSubmissionsRoute, versionRoute, publishRoute, releaseRoute]) {
    assert.match(route, /scheduleDeveloperNotice/);
  }
  assert.match(adminDevelopersRoute, /decision === "approved"\s*\? "Your PlayThox developer account is approved"/);
  assert.match(adminDevelopersRoute, /"Your PlayThox developer application is under review"/);
  assert.match(adminDevelopersRoute, /decision === "pending"\s*\? "Your PlayThox developer application was returned to pending review"/);
  assert.match(adminDevelopersRoute, /detail: decision === "rejected" \? reviewerNotes/);
  assert.match(adminSubmissionsRoute, /const editableStatuses = new Set\(\["pending", "reviewing", "approved", "rejected"\]\)/);
  assert.match(adminSubmissionsRoute, /reviewed_at: status === "pending" \|\| status === "reviewing"/);
  assert.match(adminSubmissionsRoute, /scheduleDeveloperNotice/);
  assert.match(publishRoute, /game-submission:\$\{submission\.id\}:published/);
  assert.match(releaseRoute, /game-version:\$\{submission\.id\}:published/);
  assert.match(emailHelper, /RESEND_API_KEY/);
  assert.match(emailHelper, /GAMEZ_EMAIL_FROM/);
  assert.match(emailHelper, /Idempotency-Key/);
  assert.match(emailHelper, /escapeHtml/);
  assert.match(emailHelper, /after\(async/);
});
