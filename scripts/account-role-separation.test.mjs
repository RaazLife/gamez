import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261210054210_add_role_separated_accounts.sql");
const roleService = read("src/lib/account-roles.ts");
const adminAuth = read("src/lib/admin-auth.ts");
const developerAuth = read("src/lib/developer-auth.ts");
const playerAuth = read("src/lib/player-auth-server.ts");
const browserAuth = read("src/lib/supabase-browser.ts");
const serverAuth = read("src/lib/account-auth-server.ts");
const playerSessionsApi = read("src/app/api/player/sessions/route.ts");
const playerProgress = read("src/lib/player-progress.ts");
const playerSession = read("src/components/player-session.tsx");
const engagementApi = read("src/app/api/games/[slug]/engagement/route.ts");
const developerDashboard = read("src/components/developer-dashboard.tsx");
const developerDashboardPage = read("src/app/developers/dashboard/page.tsx");
const submissionForm = read("src/components/game-submission-form.tsx");
const submitGamePage = read("src/app/submit-game/page.tsx");
const adminPlayersApi = read("src/app/api/admin/players/route.ts");

test("role records are private, exclusive, and backfilled without weakening email verification", () => {
  assert.match(migration, /create table if not exists public\.account_roles/i);
  assert.match(migration, /role in \('player', 'developer', 'admin'\)/i);
  assert.match(migration, /left join public\.developer_profiles/i);
  assert.match(migration, /revoke all on public\.account_roles from public, anon, authenticated/i);
  assert.match(migration, /revoke all on public\.player_game_sessions from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.player_game_sessions to service_role/i);
  assert.match(roleService, /if \(isAdminEmail\(email\)\)/);
  assert.match(roleService, /if \(role !== expectedRole\)/);
  assert.doesNotMatch(roleService, /allowUnassignedSelfServiceRole/);
  assert.doesNotMatch(roleService, /createRoleIfMissing\(database, user\.id, expectedRole\)/);
  assert.match(roleService, /upsert\(\{ user_id: user\.id, role: "admin"/);
  assert.match(adminAuth, /ensureAccountRole\(database, data\.user, "admin"\)/);
  assert.match(developerAuth, /ensureAccountRole\(database, data\.user, "developer"\)/);
  assert.match(playerAuth, /ensureAccountRole\(database, data\.user, "player"\)/);
});

test("player and developer sessions use distinct cookies and their own role-checked sign-in UI", () => {
  assert.match(browserAuth, /player: "gamez-player-auth"/);
  assert.match(browserAuth, /developer: "gamez-developer-auth"/);
  assert.match(browserAuth, /isSingleton: false/);
  assert.match(serverAuth, /player: "gamez-player-auth"/);
  assert.match(serverAuth, /developer: "gamez-developer-auth"/);
  assert.match(developerAuth, /createAccountAuthClient\("developer"\)/);
  assert.match(playerAuth, /createAccountAuthClient\("player"\)/);
  assert.match(developerDashboard, /useDeveloperAuth\(\)/);
  assert.match(developerDashboardPage, /<DeveloperAuthProvider>/);
  assert.match(submissionForm, /useDeveloperAuth\(\)/);
  assert.match(submitGamePage, /<DeveloperAuthProvider>/);
});

test("player saves go through the player-role API and cannot be accessed directly with an authenticated browser key", () => {
  assert.match(playerSessionsApi, /requirePlayerAccount\(\)/);
  assert.match(playerSessionsApi, /\.eq\("user_id", player\.user\.id\)/);
  assert.match(playerProgress, /fetch\(\s*`\/api\/player\/sessions\?gameSlug=.*&slot=/);
  assert.doesNotMatch(playerProgress, /\.from\(PLAYER_PROGRESS_TABLE\)/);
  assert.match(playerSession, /loadPlayerGameSession\(gameSlug\)/);
});

test("player feedback is player-only and the admin directory lists only player-role accounts", () => {
  assert.match(engagementApi, /requirePlayerAccount/);
  assert.doesNotMatch(engagementApi, /requireDeveloperAccount/);
  assert.match(adminPlayersApi, /account_roles/);
  assert.match(adminPlayersApi, /roleByUserId\.get\(user\.id\) === "player"/);
});
