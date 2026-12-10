import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/20261210005729_add_game_archiving_and_version_updates.sql", import.meta.url), "utf8");
const developerDashboard = readFileSync(new URL("../src/components/developer-dashboard.tsx", import.meta.url), "utf8");
const playerProgress = readFileSync(new URL("../src/lib/player-progress.ts", import.meta.url), "utf8");

function functionSql(name, nextName) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `missing ${name} RPC`);
  const end = migration.indexOf(`create or replace function public.${nextName}`, start);
  assert.notEqual(end, -1, `missing function boundary after ${name}`);
  return migration.slice(start, end);
}

test("reversible archive hides the listing without deleting or revising player saves", () => {
  const archive = functionSql("archive_published_game", "restore_published_game");
  assert.match(archive, /set is_published\s*=\s*false/i);
  assert.match(archive, /archived_at\s*=\s*clock_timestamp\(\)/i);
  assert.doesNotMatch(archive, /player_game_sessions|player_save_revision/i);
  assert.doesNotMatch(archive, /\bdelete\s+from\b/i);
});

test("only one unreleased version update can be open for a project at a time", () => {
  const versionIndex = migration.slice(
    migration.indexOf("create unique index if not exists game_submissions_one_open_version_per_game_uidx"),
    migration.indexOf("create table if not exists public.published_game_versions"),
  );
  assert.match(versionIndex, /status in \('pending', 'reviewing', 'approved'\)/i);
  assert.match(versionIndex, /released_at is null/i);
});

test("restore clears archive state so the live game can be managed again", () => {
  const restore = functionSql("restore_published_game", "create_published_game_with_version");
  assert.match(restore, /set is_published\s*=\s*true/i);
  assert.match(restore, /archived_at\s*=\s*null/i);
  assert.match(restore, /archived_by_user_id\s*=\s*null/i);
  assert.doesNotMatch(restore, /player_game_sessions|player_save_revision/i);
});

test("the developer archive action preserves guest and account save flows", () => {
  const archiveStart = developerDashboard.indexOf("async function archiveGame(");
  const signOutStart = developerDashboard.indexOf("async function handleSignOut()", archiveStart);
  assert.notEqual(archiveStart, -1);
  assert.notEqual(signOutStart, -1);
  const archiveAction = developerDashboard.slice(archiveStart, signOutStart);
  assert.doesNotMatch(archiveAction, /localStorage\.removeItem/);
  assert.match(archiveAction, /player checkpoints are retained/i);
  assert.doesNotMatch(playerProgress, /purgeArchivedGuestSaves|save-revisions/i);
});
