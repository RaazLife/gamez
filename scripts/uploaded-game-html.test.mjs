import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourcePath = new URL("../src/lib/uploaded-game-html.ts", import.meta.url);
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-player-test-"));
const compiledPath = join(temporaryDirectory, "uploaded-game-html.cjs");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
writeFileSync(compiledPath, compiled.outputText);
const { addUploadedGameBaseHref, readUploadedGameHtml } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

test("turns a plain-text storage response into an HTML document with the build asset base", async () => {
  const response = new Response(
    '<!doctype html><html><head><title>Sample game</title></head><body><script src="game.js"></script></body></html>',
    { headers: { "content-type": "text/plain; charset=utf-8" } },
  );
  const source = await readUploadedGameHtml(response);
  const document = addUploadedGameBaseHref(
    source,
    "https://project.supabase.co/storage/v1/object/public/game-builds/releases/123/index.html",
  );
  const htmlBlob = new Blob([document], { type: "text/html;charset=utf-8" });

  assert.match(document, /<head><base href="https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/game-builds\/releases\/123\/">/);
  assert.match(document, /<script src="game\.js"><\/script>/);
  assert.equal(htmlBlob.type, "text/html;charset=utf-8");
});

test("prepares the Moonbeam Courier HTML5 sample without damaging its inline game", () => {
  const html = readFileSync(new URL("../samples/moonbeam-courier/index.html", import.meta.url), "utf8");
  const document = addUploadedGameBaseHref(
    html,
    "https://project.supabase.co/storage/v1/object/public/game-builds/releases/sample/index.html",
  );
  const htmlBlob = new Blob([document], { type: "text/html;charset=utf-8" });

  assert.match(document, /<title>Moonbeam Courier/);
  assert.match(document, /<canvas id="gameCanvas"/);
  assert.match(document, /startButton\.addEventListener\("click"/);
  assert.match(document, /<base href="https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/game-builds\/releases\/sample\/">/);
  assert.equal(htmlBlob.type, "text/html;charset=utf-8");
});

test("replaces supplied base elements so relative assets stay in this build", () => {
  const document = addUploadedGameBaseHref(
    '<html><head><base href="https://attacker.example/"><title>Game</title></head><body></body></html>',
    "https://project.supabase.co/storage/v1/object/public/game-builds/releases/123/index.html?cache=1",
  );

  assert.equal((document.match(/<base\b/gi) ?? []).length, 1);
  assert.match(document, /<base href="https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/game-builds\/releases\/123\/">/);
  assert.doesNotMatch(document, /attacker\.example/);
});

test("adds a head and base when the uploaded document omits them", () => {
  const document = addUploadedGameBaseHref(
    "<main><canvas></canvas></main>",
    "https://project.supabase.co/storage/v1/object/public/game-builds/releases/123/index.html",
  );

  assert.match(document, /^<!doctype html><html><head><base href=/);
  assert.match(document, /<body><main><canvas><\/canvas><\/main><\/body><\/html>$/);
});

test("rejects oversized and empty entry documents", async () => {
  await assert.rejects(
    readUploadedGameHtml(new Response("123456", { headers: { "content-length": "6" } }), 5),
    /too large/,
  );
  await assert.rejects(readUploadedGameHtml(new Response("")), /empty/);
});

test("rejects a non-HTTPS URL for the inserted asset base", () => {
  assert.throws(
    () => addUploadedGameBaseHref("<html><head></head></html>", "http://project.supabase.co/index.html"),
    /not safe/,
  );
});
