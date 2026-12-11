import assert from "node:assert/strict";
import { createRequire, _initPaths } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const modulePaths = fileURLToPath(new URL("../node_modules", import.meta.url));
process.env.NODE_PATH = [process.env.NODE_PATH, modulePaths].filter(Boolean).join(":");
_initPaths();

const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-html5-builder-test-"));
const compiledPath = join(temporaryDirectory, "game-builder.cjs");
const source = readFileSync(new URL("../src/lib/game-builder.ts", import.meta.url), "utf8");
const component = readFileSync(new URL("../src/components/html5-game-builder.tsx", import.meta.url), "utf8");
const docs = readFileSync(new URL("../src/app/developers/docs/page.tsx", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});
writeFileSync(compiledPath, compiled.outputText);
const {
  addGameImageAssets,
  deleteGameBuildFile,
  rasterGameImageExtension,
  renameGameBuildFile,
  validateGameBuild,
} = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

const encode = (value) => new TextEncoder().encode(value);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test("the file manager safely renames and deletes text and binary build files", () => {
  const files = {
    "index.html": encode("<main>Game</main>"),
    "scripts/old.js": encode("startGame();"),
    "assets/logo.png": png,
  };

  const renamedScript = renameGameBuildFile(files, "scripts/old.js", "scripts/game.mjs");
  assert.equal(new TextDecoder().decode(renamedScript["scripts/game.mjs"]), "startGame();");
  assert.equal(Object.hasOwn(renamedScript, "scripts/old.js"), false);
  assert.throws(() => renameGameBuildFile(files, "scripts/old.js", "assets/logo.png"), /already exists/i);
  assert.throws(() => renameGameBuildFile(files, "assets/logo.png", "assets/logo.txt"), /Keep the file extension/i);
  assert.throws(() => renameGameBuildFile(files, "scripts/old.js", "../outside.js"), /safe relative file path/i);

  const deleted = deleteGameBuildFile(renamedScript, "assets/logo.png");
  assert.equal(Object.hasOwn(deleted, "assets/logo.png"), false);
  assert.equal(Object.hasOwn(deleted, "index.html"), true);
});

test("image assets are identified from their bytes, added under a safe folder, and get collision-free names", () => {
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
  const webp = new TextEncoder().encode("RIFFxxxxWEBP");
  assert.equal(rasterGameImageExtension(png), "png");
  assert.equal(rasterGameImageExtension(jpg), "jpg");
  assert.equal(rasterGameImageExtension(webp), "webp");
  assert.equal(rasterGameImageExtension(encode("not an image")), null);

  const baseFiles = { "index.html": encode("<main>Game</main>") };
  const added = addGameImageAssets(baseFiles, "assets/photos", [
    { name: "Sunset photo.png", bytes: png },
    { name: "Sunset photo.png", bytes: png },
  ]);
  assert.deepEqual(added.paths, ["assets/photos/Sunset-photo.png", "assets/photos/Sunset-photo-2.png"]);
  assert.equal(Object.hasOwn(baseFiles, added.paths[0]), false);
  assert.notEqual(added.files[added.paths[0]], png);
  assert.throws(() => addGameImageAssets(baseFiles, "../unsafe", [{ name: "photo.png", bytes: png }]), /safe asset folder/i);
  assert.throws(() => addGameImageAssets(baseFiles, "assets", [{ name: "vector.svg", bytes: encode("<svg/>") }]), /supported JPG, PNG, or WebP/i);
});

test("build checks distinguish required HTML5 output from optional README and package files", () => {
  const html = `<!doctype html><html lang="en"><head><title>Photo Game</title><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="styles/main.css"></head><body><img src="assets/photo.png"><script src="/scripts/game.js"></script><script src="scripts/missing.js"></script></body></html>`;
  const files = {
    "index.html": encode(html),
    "styles/main.css": encode(".hero { background-image: url(\"../assets/photo.png\"); } .broken { background: url(\"missing.png\"); }") ,
    "scripts/game.js": encode("window.gameLoaded = true;"),
    "assets/photo.png": png,
  };
  const checks = validateGameBuild(files);
  const checkIds = checks.map((check) => check.id);

  assert.ok(checkIds.some((id) => id.startsWith("image-alt:index.html:")));
  assert.ok(checkIds.includes("missing-reference:index.html:scripts/missing.js"));
  assert.ok(checkIds.includes("missing-reference:styles/main.css:missing.png"));
  assert.ok(checkIds.includes("root-relative-reference:index.html:/scripts/game.js"));
  assert.ok(checkIds.includes("readme-recommended"));
  assert.ok(checkIds.includes("package-optional"));
  assert.ok(checkIds.includes("static-check-limits"));
  assert.equal(checkIds.some((id) => id.includes("assets/photo.png")), false);

  const missingEntry = validateGameBuild({ "Index.html": encode("game") });
  assert.equal(missingEntry.find((check) => check.id === "root-index-missing")?.severity, "error");
  assert.match(missingEntry.find((check) => check.id === "root-index-missing")?.message ?? "", /Rename Index.html/i);
});

test("the editor and handbook expose file actions, build checks, image linking, and static-output guidance", () => {
  assert.match(component, /Rename \$\{path\}/);
  assert.match(component, /Delete \$\{path\}/);
  assert.match(component, /Upload images/);
  assert.match(component, /Copy HTML snippet/);
  assert.match(component, /validateGameBuild\(files\)/);
  assert.match(component, /Check build/);
  assert.match(docs, /README\.md is optional/);
  assert.match(docs, /PlayThox does not run npm scripts/);
});
