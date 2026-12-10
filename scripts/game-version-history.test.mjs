import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/20261210041204_add_developer_approval_and_version_counter_guard.sql", import.meta.url), "utf8");
const adminReleaseRoute = readFileSync(new URL("../src/app/api/admin/submissions/[id]/release-version/route.ts", import.meta.url), "utf8");
const adminDashboard = readFileSync(new URL("../src/components/admin-dashboard.tsx", import.meta.url), "utf8");
const latestBuildRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/latest-archive/route.ts", import.meta.url), "utf8");
const buildEditor = readFileSync(new URL("../src/components/developer-build-editor.tsx", import.meta.url), "utf8");

function functionSql(name) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `missing ${name} RPC`);
  const end = migration.indexOf("revoke all on function public.publish_published_game_version", start);
  assert.notEqual(end, -1, "missing publish RPC grant section");
  return migration.slice(start, end);
}

test("release counters are repaired from immutable published version history", () => {
  assert.match(migration, /max\(version_number\)::integer as version_number/i);
  assert.match(migration, /current_version_number = greatest\(game\.current_version_number, latest\.version_number\)/i);
});

test("every version release increments beyond both the cached counter and latest history row", () => {
  const release = functionSql("publish_published_game_version");
  assert.match(release, /max\(version\.version_number\)/i);
  assert.match(release, /v_next_version := greatest\(v_game\.current_version_number, v_latest_version\) \+ 1/i);
  assert.match(release, /current_version_number = v_next_version/i);
  assert.match(release, /insert into public\.published_game_versions/i);
  assert.match(release, /'versionNumber', v_next_version/i);
});

test("admin UI reports the version returned by the atomic release RPC", () => {
  assert.match(adminReleaseRoute, /rpc\("publish_published_game_version"/);
  assert.match(adminDashboard, /body\.publishedGame\?\.versionNumber/);
});

test("the developer editor loads the private ZIP for the latest uploaded release", () => {
  assert.match(latestBuildRoute, /requireApprovedDeveloperAccount/);
  assert.match(latestBuildRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(latestBuildRoute, /published_game_versions/);
  assert.match(latestBuildRoute, /\.storage[\s\S]*?\.download\(submission\.build_object_path\)/);
  assert.match(buildEditor, /versions\/latest-archive/);
  assert.match(buildEditor, /downloadBuildFiles\(/);
  assert.match(buildEditor, /return importGameZip\(new File\(\[body as ArrayBuffer\]/);
});

test("version editor restores saved drafts, previews them, and submits with bounded uploads", () => {
  assert.match(buildEditor, /kind=version_update&targetGameId=/);
  assert.match(buildEditor, /submission-drafts\/\$\{encodeURIComponent\(draft\.id\)\}\/archive/);
  assert.match(buildEditor, /saveVersionDraft/);
  assert.match(buildEditor, /uploadSignedArchiveWithTimeout/);
  assert.match(buildEditor, /draftId: draftId \|\| undefined/);
  assert.match(buildEditor, /Preview the build before submitting it/);
});
