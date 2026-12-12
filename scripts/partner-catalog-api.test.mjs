import assert from "node:assert/strict";
import { createRequire, _initPaths } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
process.env.NODE_PATH = [process.env.NODE_PATH, fileURLToPath(new URL("../node_modules", import.meta.url))].filter(Boolean).join(":");
_initPaths();

const temporaryDirectory = mkdtempSync(join(tmpdir(), "playthox-partner-api-test-"));
after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

const helperSource = readFileSync(new URL("../src/lib/developer-api-keys.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(helperSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});
const helperPath = join(temporaryDirectory, "developer-api-keys.cjs");
writeFileSync(helperPath, compiled.outputText);
const {
  createDeveloperApiKey,
  getDeveloperApiKeyType,
  hashDeveloperApiKey,
  isDeveloperApiOriginAllowed,
  normalizeDeveloperApiOrigins,
  normalizeDeveloperIntegrationName,
  readDeveloperApiKey,
  shapePublicCatalogGame,
} = require(helperPath);

const migration = readFileSync(new URL("../supabase/migrations/20261212064557_add_partner_catalog_api_access.sql", import.meta.url), "utf8");
const backendOnlyMigration = readFileSync(new URL("../supabase/migrations/20261212064730_allow_server_only_partner_integrations.sql", import.meta.url), "utf8");
const archiveMigration = readFileSync(new URL("../supabase/migrations/20261210005729_add_game_archiving_and_version_updates.sql", import.meta.url), "utf8");
const apiRoute = readFileSync(new URL("../src/app/api/v1/games/route.ts", import.meta.url), "utf8");
const catalogSource = readFileSync(new URL("../src/lib/catalog.ts", import.meta.url), "utf8");

test("generates independent, high-entropy publishable and server API credentials and hashes", () => {
  const publishable = createDeveloperApiKey("publishable");
  const secret = createDeveloperApiKey("secret");

  assert.match(publishable.token, /^ptx_pub_[A-Za-z0-9_-]{43}$/);
  assert.match(secret.token, /^ptx_sec_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(publishable.token, secret.token);
  assert.equal(publishable.keyType, "publishable");
  assert.equal(secret.keyType, "secret");
  assert.equal(publishable.keyPrefix, publishable.token.slice(0, 16));
  assert.equal(secret.keyPrefix, secret.token.slice(0, 16));
  assert.match(publishable.keyHash, /^[a-f0-9]{64}$/);
  assert.equal(hashDeveloperApiKey(publishable.token), publishable.keyHash);
  assert.equal(getDeveloperApiKeyType(secret.token), "secret");
  assert.equal(getDeveloperApiKeyType("ptx_pub_short"), null);
  assert.equal(hashDeveloperApiKey("not-a-key"), null);
});

test("normalizes exact HTTPS website origins and local development origins only", () => {
  assert.deepEqual(normalizeDeveloperApiOrigins([
    "https://STUDIO.example",
    "https://studio.example/",
    "http://localhost:3000",
  ]), { ok: true, origins: ["http://localhost:3000", "https://studio.example"] });
  assert.deepEqual(normalizeDeveloperApiOrigins(["https://example.com/path"]), {
    ok: false,
    error: "Use HTTPS website origins without paths, queries, credentials, or wildcards. HTTP is allowed only for localhost development.",
  });
  assert.equal(normalizeDeveloperApiOrigins(["http://example.com"]).ok, false);
  assert.equal(normalizeDeveloperApiOrigins(["https://*.example.com"]).ok, false);
  assert.equal(normalizeDeveloperApiOrigins(["https://user:pass@example.com"]).ok, false);
  assert.deepEqual(normalizeDeveloperApiOrigins([]), { ok: true, origins: [] });
  assert.equal(normalizeDeveloperApiOrigins(Array.from({ length: 11 }, (_, index) => `https://site-${index}.example`)).ok, false);
});

test("normalizes integration names and requires exact allowed request origins", () => {
  assert.equal(normalizeDeveloperIntegrationName("  My   game portal  "), "My game portal");
  assert.equal(normalizeDeveloperIntegrationName("x"), null);
  assert.equal(normalizeDeveloperIntegrationName(" ".repeat(8)), null);
  const allowed = ["https://games.example", "http://localhost:3000"];
  assert.equal(isDeveloperApiOriginAllowed("https://games.example", allowed), true);
  assert.equal(isDeveloperApiOriginAllowed("https://games.example.evil", allowed), false);
  assert.equal(isDeveloperApiOriginAllowed("https://games.example/", allowed), false);
  assert.equal(isDeveloperApiOriginAllowed("null", allowed), false);
  assert.equal(isDeveloperApiOriginAllowed(null, allowed), false);
});

test("reads credentials only from Bearer or X-PlayThox-Key headers", () => {
  const key = createDeveloperApiKey("publishable").token;
  assert.equal(readDeveloperApiKey(new Headers({ authorization: `Bearer ${key}` })), key);
  assert.equal(readDeveloperApiKey(new Headers({ "x-playthox-key": key })), key);
  assert.equal(readDeveloperApiKey(new Headers({ authorization: `Bearer ${key}`, "x-playthox-key": key })), key);
  assert.equal(readDeveloperApiKey(new Headers({ authorization: "Basic abc" })), null);
  assert.equal(readDeveloperApiKey(new Headers({ authorization: `Bearer ${key}`, "x-playthox-key": "ptx_sec_other" })), null);
  assert.equal(readDeveloperApiKey(new Headers()), null);
});

test("catalog shaping exposes public PlayThox links, not underlying game launch URLs", () => {
  const publicGame = shapePublicCatalogGame({
    slug: "example-game",
    title: "Example Game",
    genre: "Puzzle",
    kicker: "A short kickoff",
    description: "Public game description.",
    longDescription: "Longer public description.",
    mode: null,
    source: { type: "uploaded", url: "https://private-bucket.example/build/index.html?token=secret", developerName: "Studio", developerUrl: "https://studio.example" },
    cover: "/cover.webp",
    accent: "#abcdef",
    badge: "PARTNER GAME",
    playTime: "Quick play",
    controls: "Tap to play",
    difficulty: "Easy",
    emoji: "🎮",
  }, "https://gamez-psi.vercel.app");

  assert.equal(publicGame.playUrl, "https://gamez-psi.vercel.app/games/example-game");
  assert.equal(publicGame.coverUrl, "https://gamez-psi.vercel.app/cover.webp");
  assert.equal("source" in publicGame, false);
  assert.equal("developerUrl" in publicGame, false);
  assert.equal(JSON.stringify(publicGame).includes("private-bucket"), false);
});

test("allows backend-only integrations while keeping browser keys unusable without a registered origin", () => {
  assert.match(backendOnlyMigration, /cardinality\(allowed_origins\) between 0 and 10/i);
  assert.match(helperSource, /if \(value\.length === 0\) return \{ ok: true, origins: \[\] \}/);
  assert.match(apiRoute, /isDeveloperApiOriginAllowed\(requestOrigin, integration\.allowed_origins/);
});

test("migration locks key material behind service_role and provides atomic rotation and per-integration throttling", () => {
  for (const table of ["developer_api_integrations", "developer_api_keys", "developer_api_rate_limits"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
    assert.match(migration, new RegExp(`revoke all on public\\.${table} from public, anon, authenticated`, "i"));
  }
  assert.match(migration, /key_hash text not null unique check \(key_hash ~ '\^\[a-f0-9\]\{64\}\$'\)/i);
  assert.match(migration, /function public\.rotate_developer_api_key/i);
  assert.match(migration, /function public\.consume_developer_api_rate_limit/i);
  assert.match(migration, /grant execute on function public\.rotate_developer_api_key[\s\S]*?to service_role/i);
  assert.match(migration, /grant execute on function public\.consume_developer_api_rate_limit[\s\S]*?to service_role/i);
});

test("published catalog uses public-readable filters while archival unpublishes games", () => {
  assert.match(catalogSource, /url\.searchParams\.set\("is_published", "eq\.true"\)/);
  assert.match(catalogSource, /url\.searchParams\.set\("license_status", "eq\.signed"\)/);
  assert.doesNotMatch(catalogSource, /archived_at/);
  assert.match(archiveMigration, /set is_published = false,\s*archived_at = clock_timestamp\(\)/i);
});

test("public catalog endpoint requires an API key, scopes browser keys by Origin, and rejects secrets from clients", () => {
  assert.match(apiRoute, /readDeveloperApiKey\(request\.headers\)/);
  assert.match(apiRoute, /\.eq\("status", "active"\)/);
  assert.match(apiRoute, /profile\.status !== "approved"/);
  assert.match(apiRoute, /isDeveloperApiOriginAllowed\(requestOrigin, integration\.allowed_origins/);
  assert.match(apiRoute, /keyType === "secret" && requestOrigin/);
  assert.match(apiRoute, /consume_developer_api_rate_limit/);
  assert.match(apiRoute, /shapePublicCatalogGame\(game, canonicalOrigin\)/);
  assert.match(apiRoute, /Access-Control-Allow-Origin/);
});
