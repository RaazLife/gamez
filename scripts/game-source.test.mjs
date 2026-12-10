import assert from "node:assert/strict";
import { readFileSync, rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-source-test-"));
const compiledPath = join(temporaryDirectory, "game-source.cjs");
const sourcePath = new URL("../src/lib/game-source.ts", import.meta.url);
const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
writeFileSync(compiledPath, compiled.outputText);
const { isGamezOrigin, safeGameLaunchUrl } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

test("rejects the Gamez site and its nested hosts as hosted game origins", () => {
  const knownOrigins = ["https://gamez.example.com", "https://preview.gamez.app"];
  assert.equal(isGamezOrigin("https://gamez.example.com/games/a", knownOrigins), true);
  assert.equal(isGamezOrigin("https://cdn.gamez.example.com/game/index.html", knownOrigins), true);
  assert.equal(isGamezOrigin("https://build.preview.gamez.app/index.html", knownOrigins), true);
  assert.equal(isGamezOrigin("https://independent-games.example.net/", knownOrigins), false);
});

test("treats malformed URLs as unsafe and permits a separate public HTTPS host", () => {
  const knownOrigins = ["https://gamez.example.com"];
  assert.equal(isGamezOrigin("not a url", knownOrigins), true);
  assert.equal(safeGameLaunchUrl("https://game.example.net/build/", "https://gamez.example.com"), "https://game.example.net/build/");
  assert.equal(safeGameLaunchUrl("https://gamez.example.com/game/", "https://gamez.example.com"), null);
});
