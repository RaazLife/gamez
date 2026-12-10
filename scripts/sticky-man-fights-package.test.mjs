import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const archiveSource = readFileSync(new URL("../src/lib/game-build-archive.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(archiveSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-sample-zip-test-"));
const compiledPath = join(temporaryDirectory, "game-build-archive.cjs");
writeFileSync(compiledPath, compiled.outputText);
const { extractGameBuild } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

test("the downloadable Sticky Man Fights ZIP is valid at the root entry point", () => {
  const bytes = readFileSync(new URL("../public/downloads/sticky-man-fights-gamez-sample.zip", import.meta.url));
  const files = extractGameBuild(new Uint8Array(bytes));
  const paths = files.map((file) => file.path);
  assert.deepEqual(paths.sort(), [
    "README.md",
    "assets/sticky-man-fights.svg",
    "game.js",
    "index.html",
    "styles.css",
  ].sort());
  const entry = files.find((file) => file.path === "index.html");
  assert.ok(entry);
  assert.match(entry.data.toString("utf8"), /Sticky Man Fights/);
});
