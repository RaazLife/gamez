import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire, _initPaths } from "node:module";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const modulePaths = fileURLToPath(new URL("../node_modules", import.meta.url));
process.env.NODE_PATH = [process.env.NODE_PATH, modulePaths].filter(Boolean).join(":");
_initPaths();
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-developer-profile-test-"));
const gameSource = readFileSync(new URL("../src/lib/game-source.ts", import.meta.url), "utf8");
const profileSource = readFileSync(new URL("../src/lib/developer-profile.ts", import.meta.url), "utf8");
const gameSourceCompiled = ts.transpileModule(gameSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const profileCompiled = ts.transpileModule(profileSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText.replace('require("@/lib/game-source")', 'require("./game-source.cjs")');
writeFileSync(join(temporaryDirectory, "game-source.cjs"), gameSourceCompiled);
writeFileSync(join(temporaryDirectory, "developer-profile.cjs"), profileCompiled);
const profileLib = require(join(temporaryDirectory, "developer-profile.cjs"));
const migration = readFileSync(new URL("../supabase/migrations/20261210041204_add_developer_approval_and_version_counter_guard.sql", import.meta.url), "utf8");
const developerAuth = readFileSync(new URL("../src/lib/developer-auth.ts", import.meta.url), "utf8");
const profileRoute = readFileSync(new URL("../src/app/api/developers/profile/route.ts", import.meta.url), "utf8");
const submissionRoute = readFileSync(new URL("../src/app/api/game-submissions/route.ts", import.meta.url), "utf8");
const uploadTicketRoute = readFileSync(new URL("../src/app/api/game-submissions/upload-url/route.ts", import.meta.url), "utf8");
const versionRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/route.ts", import.meta.url), "utf8");
const versionUploadRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/upload-url/route.ts", import.meta.url), "utf8");
const developerGamesRoute = readFileSync(new URL("../src/app/api/developers/games/route.ts", import.meta.url), "utf8");
const claimRoute = readFileSync(new URL("../src/app/api/developers/claim/route.ts", import.meta.url), "utf8");
const developerGameRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/route.ts", import.meta.url), "utf8");
const artworkUploadRoute = readFileSync(new URL("../src/app/api/developers/artwork/upload-url/route.ts", import.meta.url), "utf8");
const previewsRoute = readFileSync(new URL("../src/app/api/developers/previews/route.ts", import.meta.url), "utf8");
const finalizePreviewRoute = readFileSync(new URL("../src/app/api/developers/previews/[id]/finalize/route.ts", import.meta.url), "utf8");
const latestArchiveRoute = readFileSync(new URL("../src/app/api/developers/games/[id]/versions/latest-archive/route.ts", import.meta.url), "utf8");
const adminDevelopersRoute = readFileSync(new URL("../src/app/api/admin/developers/route.ts", import.meta.url), "utf8");
const adminPlayersRoute = readFileSync(new URL("../src/app/api/admin/players/route.ts", import.meta.url), "utf8");

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

const validProfile = {
  displayName: "North Star Studio",
  socialUrl: "https://social.example.dev/northstar",
  websiteUrl: "https://northstar.example.dev",
  bio: "We are an independent team making thoughtful, accessible arcade and puzzle games for browser players.",
};

test("developer profile requires a verified-format email, public HTTPS links, and a complete bio", () => {
  const result = profileLib.validateDeveloperProfile(validProfile, "DEV@example.com");
  assert.equal(result.ok, true);
  assert.equal(result.profile.contactEmail, "dev@example.com");
  assert.equal(result.profile.displayName, "North Star Studio");
  assert.match(result.profile.socialUrl, /^https:\/\//);
  assert.equal(result.profile.websiteUrl, "https://northstar.example.dev/");

  assert.match(profileLib.validateDeveloperProfile(validProfile, "not-an-email").error, /confirmed email/i);
  assert.match(profileLib.validateDeveloperProfile({ ...validProfile, socialUrl: "http://social.example.dev/me" }, "dev@example.com").error, /HTTPS social/i);
  assert.match(profileLib.validateDeveloperProfile({ ...validProfile, socialUrl: "https://127.0.0.1/profile" }, "dev@example.com").error, /HTTPS social/i);
  assert.match(profileLib.validateDeveloperProfile({ ...validProfile, bio: "I make games." }, "dev@example.com").error, /bio between/i);
  assert.match(profileLib.validateDeveloperProfile({ ...validProfile, websiteUrl: "file:///etc/passwd" }, "dev@example.com").error, /website/i);
});

test("an approved profile must still match the account's verified email and required details", () => {
  const row = {
    contact_email: "dev@example.com",
    display_name: "North Star Studio",
    social_url: "https://social.example.dev/northstar",
    website_url: "https://northstar.example.dev/",
    bio: validProfile.bio,
  };
  assert.equal(profileLib.isCompleteDeveloperProfile(row, "dev@example.com"), true);
  assert.equal(profileLib.isCompleteDeveloperProfile(row, "changed@example.com"), false);
  assert.equal(profileLib.isCompleteDeveloperProfile({ ...row, social_url: "http://social.example.dev" }, "dev@example.com"), false);
  assert.equal(profileLib.isCompleteDeveloperProfile({ ...row, bio: "short" }, "dev@example.com"), false);
});

test("developer profile records are private and have explicit review states", () => {
  assert.match(migration, /create table if not exists public\.developer_profiles/i);
  assert.match(migration, /status in \('pending', 'approved', 'rejected'\)/i);
  assert.match(migration, /email_confirmed_at timestamptz not null/i);
  assert.match(migration, /social_url text not null/i);
  assert.match(migration, /bio text not null/i);
  assert.match(migration, /alter table public\.developer_profiles enable row level security/i);
  assert.match(migration, /revoke all on public\.developer_profiles from public, anon, authenticated/i);
});

test("profile application and admin decisions are server-authorized", () => {
  assert.match(profileRoute, /requireDeveloperAccount/);
  assert.match(profileRoute, /validateDeveloperProfile/);
  assert.match(profileRoute, /isCompleteDeveloperProfile/);
  assert.match(developerAuth, /export async function requireApprovedDeveloperAccount/);
  assert.match(developerAuth, /profile\.status !== "approved"/);
  assert.match(adminDevelopersRoute, /requireAdmin/);
  assert.match(adminDevelopersRoute, /status: decision/);
  assert.match(adminDevelopersRoute, /auth\.admin\.getUserById/);
  assert.match(adminPlayersRoute, /requireAdmin/);
  assert.match(adminPlayersRoute, /auth\.admin\.listUsers/);
});

test("all developer game access, submission, version, artwork, and preview endpoints require approval", () => {
  for (const route of [
    submissionRoute,
    uploadTicketRoute,
    developerGamesRoute,
    claimRoute,
    developerGameRoute,
    versionRoute,
    versionUploadRoute,
    artworkUploadRoute,
    previewsRoute,
    finalizePreviewRoute,
    latestArchiveRoute,
  ]) {
    assert.match(route, /requireApprovedDeveloperAccount/);
  }
});
