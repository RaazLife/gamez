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
process.env.NODE_PATH = [process.env.NODE_PATH, modulePaths].filter(Boolean).join(":" );
_initPaths();
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-builder-test-"));
const compiledPath = join(temporaryDirectory, "game-builder.cjs");
const sourcePath = new URL("../src/lib/game-builder.ts", import.meta.url);
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
writeFileSync(compiledPath, compiled.outputText);
const builder = require(compiledPath);
const migration = readFileSync(new URL("../supabase/migrations/20261210020029_add_game_builder_previews_and_engagement.sql", import.meta.url), "utf8");
const previewListRoute = readFileSync(new URL("../src/app/api/developers/previews/route.ts", import.meta.url), "utf8");
const revokePreviewRoute = readFileSync(new URL("../src/app/api/developers/previews/[id]/route.ts", import.meta.url), "utf8");
const previewLookup = readFileSync(new URL("../src/lib/game-preview-shares.ts", import.meta.url), "utf8");
const sharedPreviewPage = readFileSync(new URL("../src/app/preview/[token]/page.tsx", import.meta.url), "utf8");
const archiveRoute = readFileSync(new URL("../src/app/api/game-previews/[token]/archive/route.ts", import.meta.url), "utf8");
const builderComponent = readFileSync(new URL("../src/components/html5-game-builder.tsx", import.meta.url), "utf8");

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

function asFile(name, bytes) {
  return {
    name,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

test("starter build includes a root HTML page and editable web source", () => {
  const files = builder.createStarterGameFiles();
  assert.ok(Object.hasOwn(files, "index.html"));
  assert.ok(Object.hasOwn(files, "styles.css"));
  assert.ok(Object.hasOwn(files, "game.js"));
  assert.match(new TextDecoder().decode(files["index.html"]), /<script src="game\.js" defer>/);
  assert.equal(builder.isEditableGameText("game.js", files["game.js"]), true);
});

test("build paths reject hidden files, traversal, and executable content", () => {
  assert.equal(builder.isSafeGameBuildPath("assets/ship.png"), true);
  assert.equal(builder.isSafeGameBuildPath("../outside.js"), false);
  assert.equal(builder.isSafeGameBuildPath(".env"), false);
  assert.equal(builder.isSafeGameBuildPath("scripts/run.sh"), false);
  assert.equal(builder.isSafeGameBuildPath("assets\\secret.js"), false);
});

test("ZIP export and import round-trip a starter HTML5 game", async () => {
  const original = builder.createStarterGameFiles();
  const archive = await builder.zipGameBuildFiles(original);
  const imported = await builder.importGameZip(asFile("game.zip", archive));
  assert.deepEqual(Object.keys(imported).sort(), Object.keys(original).sort());
  assert.equal(new TextDecoder().decode(imported["game.js"]), new TextDecoder().decode(original["game.js"]));
});

test("ZIP export requires a root index and rejects unsafe paths", async () => {
  await assert.rejects(() => builder.zipGameBuildFiles({ "game/index.html": new TextEncoder().encode("nested") }), /index\.html at its root/);
  await assert.rejects(() => builder.zipGameBuildFiles({ "index.html": new TextEncoder().encode("ok"), "../outside.js": new TextEncoder().encode("no") }), /unsafe path/);
});

test("ZIP import enforces the upload limit before reading the archive", async () => {
  const oversized = { name: "game.zip", size: builder.MAX_BUILDER_ZIP_BYTES + 1, arrayBuffer: async () => { throw new Error("must not read"); } };
  await assert.rejects(() => builder.importGameZip(oversized), /no larger than 50 MB/);
});

test("engagement persistence is unique per player and game with private table access", () => {
  assert.match(migration, /unique \(game_id, user_id\)/);
  assert.match(migration, /revoke all on public\.game_engagements from public, anon, authenticated/i);
  assert.match(migration, /get_public_game_engagement\(p_game_id uuid\)/);
  assert.match(migration, /get_developer_game_engagement_summaries\(p_developer_user_id uuid\)/);
  assert.match(migration, /grant execute on function public\.get_public_game_engagement\(uuid\) to anon, authenticated, service_role/i);
});

test("preview link records persist only a token hash and have expiry", () => {
  assert.match(migration, /token_hash text not null unique/);
  assert.match(migration, /expires_at timestamptz not null/);
  assert.match(migration, /revoked_at timestamptz/);
  assert.match(migration, /status in \('pending_upload', 'ready'\)/);
  assert.match(migration, /revoke all on public\.game_preview_shares from public, anon, authenticated/i);
});

test("developers can revoke only their own previews and public preview requests stop caching", () => {
  assert.match(previewListRoute, /export async function GET\(\)/);
  const previewListHandler = previewListRoute.slice(previewListRoute.indexOf("export async function GET"), previewListRoute.indexOf("export async function POST"));
  assert.match(previewListHandler, /requireDeveloperAccount\(\)/);
  assert.match(previewListHandler, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(previewListHandler, /\.select\("id,title,created_at,expires_at"\)/);
  assert.doesNotMatch(previewListHandler, /token_hash|previewToken|object_path/);
  assert.match(revokePreviewRoute, /requestHasSameOrigin\(request\)/);
  assert.match(revokePreviewRoute, /requireDeveloperAccount\(\)/);
  assert.match(revokePreviewRoute, /\.eq\("developer_user_id", developer\.user\.id\)/);
  assert.match(revokePreviewRoute, /\.update\(\{ revoked_at: now \}\)/);
  assert.match(previewLookup, /\.is\("revoked_at", null\)/);
  assert.match(sharedPreviewPage, /findReadyGamePreview\(token\)/);
  assert.match(archiveRoute, /findReadyGamePreview\(token\)/);
  assert.match(archiveRoute, /latestPreview = await findReadyGamePreview\(token\)/);
  assert.match(archiveRoute, /function json\(body: unknown, status: number\)[\s\S]*?headers: privateNoStoreHeaders/);
  assert.match(archiveRoute, /if \(error \|\| !archive\) return json\(/);
  assert.match(archiveRoute, /private, no-store, max-age=0/);
  assert.match(builderComponent, /method: "DELETE"/);
  assert.match(builderComponent, /Revoke link/);
  assert.match(builderComponent, /Active share links/);
});
