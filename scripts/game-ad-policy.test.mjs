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

const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-ad-policy-test-"));
const sourceDirectory = new URL("../src/lib/", import.meta.url);

function compileTypeScript(source, fileName, replacements = []) {
  let normalizedSource = source;
  for (const [search, replacement] of replacements) normalizedSource = normalizedSource.replaceAll(search, replacement);
  const output = ts.transpileModule(normalizedSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const outputPath = join(temporaryDirectory, fileName);
  writeFileSync(outputPath, output.outputText);
  return outputPath;
}

const builderSource = readFileSync(new URL("game-builder.ts", sourceDirectory), "utf8");
const archiveSource = readFileSync(new URL("game-build-archive.ts", sourceDirectory), "utf8");
const policySource = readFileSync(new URL("game-ad-policy.ts", sourceDirectory), "utf8")
  .replace(/^import ["']server-only["'];\s*$/m, "");

const builderPath = compileTypeScript(builderSource, "game-builder.cjs");
compileTypeScript(archiveSource, "game-build-archive.cjs");
const policyPath = compileTypeScript(policySource, "game-ad-policy.cjs", [
  ["@/lib/game-build-archive", "./game-build-archive.cjs"],
  ["@/lib/game-builder", "./game-builder.cjs"],
]);
const { findThirdPartyAdCode, isAllowlistedPlayThoxSdkUrl, removeRecognizedExternalAdScripts } = require(builderPath);
const { scanAndSanitizeGameArchive } = require(policyPath);
const { strToU8, unzipSync, zipSync } = require("fflate");

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

const encode = (value) => new TextEncoder().encode(value);
const decode = (value) => new TextDecoder().decode(value);
const playThoxSdkUrl = "https://gamez-psi.vercel.app/sdk/v1.js";

function makeArchive(files) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, content]) => [path, strToU8(content)])));
}

test("allowlists only the canonical HTTPS PlayThox SDK v1 script URL", () => {
  assert.equal(isAllowlistedPlayThoxSdkUrl(playThoxSdkUrl), true);
  assert.equal(isAllowlistedPlayThoxSdkUrl(`${playThoxSdkUrl}?version=1`), false);
  assert.equal(isAllowlistedPlayThoxSdkUrl(`${playThoxSdkUrl}#fragment`), false);
  assert.equal(isAllowlistedPlayThoxSdkUrl("https://gamez-psi.vercel.app/sdk/v2.js"), false);
  assert.equal(isAllowlistedPlayThoxSdkUrl("https://gamez-psi.vercel.app.evil.example/sdk/v1.js"), false);
  assert.equal(isAllowlistedPlayThoxSdkUrl("http://gamez-psi.vercel.app/sdk/v1.js"), false);
});

test("keeps the exact PlayThox SDK URL while removing standalone third-party ad scripts", () => {
  const html = [
    "<!doctype html><html><head><title>Game</title>",
    `<script src="${playThoxSdkUrl}"></script>`,
    '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>',
    '<script src="/assets/game.js"></script>',
    "</head><body><main>Play</main></body></html>",
  ].join("\n");
  const gameScript = [
    "const playthox = window.PlayThoxSDK?.connect({ onRestore({ state }) { if (state) game.restoreProgress(state); } });",
    "playthox?.save({ level: 3, coins: 125 });",
    "playthox?.multiplayer?.createRoom({ displayName: 'Player' });",
    "playthox?.ads?.requestBreak({ placement: 'level-end' });",
  ].join("\n");
  const source = {
    "index.html": encode(html),
    "assets/game.js": encode(gameScript),
  };

  const sanitized = removeRecognizedExternalAdScripts(source);
  const outputHtml = decode(sanitized.files["index.html"]);
  const outputGameScript = decode(sanitized.files["assets/game.js"]);

  assert.equal(sanitized.removed.length, 1);
  assert.equal(sanitized.removed[0].path, "index.html");
  assert.match(sanitized.removed[0].provider, /Google/i);
  assert.ok(outputHtml.includes(`<script src="${playThoxSdkUrl}"></script>`));
  assert.doesNotMatch(outputHtml, /pagead2\.googlesyndication\.com/i);
  assert.match(outputHtml, /<script src="\/assets\/game\.js"><\/script>/i);
  assert.equal(outputGameScript, gameScript);
  assert.match(outputGameScript, /PlayThoxSDK/);
  assert.match(outputGameScript, /\.save\(/);
  assert.match(outputGameScript, /\.multiplayer/);
  assert.match(outputGameScript, /\.ads\?\.requestBreak/);
  assert.deepEqual(findThirdPartyAdCode(sanitized.files), []);
});

test("does not sanitize provider-like tags inside an unclosed HTML comment", () => {
  const html = '<main>Game</main><!-- <script src="https://googlesyndication.com/ads.js"></script>';
  const sanitized = removeRecognizedExternalAdScripts({ "index.html": encode(html) });

  assert.equal(sanitized.removed.length, 0);
  assert.equal(decode(sanitized.files["index.html"]), html);
});

test("does not mistake data-src or script tags with inline bodies for removable external scripts", () => {
  const html = [
    '<script data-src="https://googlesyndication.com/ads.js">gameCode();</script>',
    '<script src="https://googlesyndication.com/ads.js">customInlineCode();</script>',
    '<script data-note=" src=https://googlesyndication.com/ads.js">gameCode();</script>',
    '<textarea><script src="https://googlesyndication.com/ads.js"></script></textarea>',
    '<template><script src="https://googlesyndication.com/ads.js"></script></template>',
    '<script src="https://cdn.example.test/game.js">googletag.pubads();</script>',
  ].join("\n");
  const files = { "index.html": encode(html) };

  const sanitized = removeRecognizedExternalAdScripts(files);
  const findings = findThirdPartyAdCode(sanitized.files);

  assert.equal(sanitized.removed.length, 0);
  assert.equal(decode(sanitized.files["index.html"]), html);
  assert.ok(findings.some((finding) => finding.path === "index.html" && /Google/i.test(finding.message)));
});

test("repackages a sanitized archive while retaining the SDK and its supported game integrations", async () => {
  const archiveGameScript = [
    "const playthox = window.PlayThoxSDK.connect({ onRestore({ state }) { if (state) game.restoreProgress(state); } });",
    "playthox.save({ level: 3 });",
    "playthox.multiplayer.createRoom({ displayName: 'Player' });",
    "playthox.ads.requestBreak({ placement: 'level-end' });",
  ].join("\n");
  const originalArchive = makeArchive({
    "index.html": `<main>Game</main><script src="${playThoxSdkUrl}"></script><script src="https://www.google-analytics.com/analytics.js"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>`,
    "assets/game.js": archiveGameScript,
    "assets/note.txt": "keep this file",
  });

  const scanned = await scanAndSanitizeGameArchive(originalArchive);
  const sanitizedFiles = unzipSync(scanned.archiveBytes);
  const outputHtml = decode(sanitizedFiles["index.html"]);

  assert.equal(scanned.removedScripts.length, 1);
  assert.match(scanned.removedScripts[0].provider, /Google/i);
  assert.deepEqual(scanned.findings, []);
  assert.match(outputHtml, /<script src="https:\/\/gamez-psi\.vercel\.app\/sdk\/v1\.js"><\/script>/i);
  assert.doesNotMatch(outputHtml, /securepubads\.g\.doubleclick\.net/i);
  assert.match(outputHtml, /google-analytics\.com\/analytics\.js/i);
  assert.equal(decode(sanitizedFiles["assets/game.js"]), archiveGameScript);
  assert.match(archiveGameScript, /PlayThoxSDK/);
  assert.match(archiveGameScript, /playthox\.save/);
  assert.match(archiveGameScript, /playthox\.multiplayer/);
  assert.match(archiveGameScript, /playthox\.ads\.requestBreak/);
  assert.equal(decode(sanitizedFiles["assets/note.txt"]), "keep this file");
  assert.notDeepEqual([...scanned.archiveBytes], [...originalArchive]);
});

test("keeps residual bundled or inline ad findings after removable tags are stripped", async () => {
  const originalArchive = makeArchive({
    "index.html": `<main>Game</main><script src="${playThoxSdkUrl}"></script><script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>`,
    "assets/game.js": "googletag.pubads().defineSlot('/123/example', [], 'slot');",
  });

  const scanned = await scanAndSanitizeGameArchive(originalArchive);

  assert.equal(scanned.removedScripts.length, 1);
  assert.ok(scanned.findings.some((finding) => finding.path === "assets/game.js" && /Google/i.test(finding.message)));
  const sanitizedIndex = decode(scanned.files.find((file) => file.path === "index.html").data);
  assert.ok(sanitizedIndex.includes(`<script src="${playThoxSdkUrl}"></script>`));
  assert.doesNotMatch(sanitizedIndex, /googlesyndication\.com/i);
});
