import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourcePath = new URL("../src/lib/game-artwork.ts", import.meta.url);
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-artwork-test-"));
const compiledPath = join(temporaryDirectory, "game-artwork.cjs");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
writeFileSync(compiledPath, compiled.outputText);
const { inspectRasterArtwork, isDeveloperArtworkPath, rasterArtworkForMime } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

test("accepts only the JPEG, PNG, and WebP upload MIME types", () => {
  assert.deepEqual(rasterArtworkForMime("image/jpeg"), { extension: "jpg", contentType: "image/jpeg" });
  assert.deepEqual(rasterArtworkForMime("image/png"), { extension: "png", contentType: "image/png" });
  assert.deepEqual(rasterArtworkForMime("image/webp"), { extension: "webp", contentType: "image/webp" });
  assert.equal(rasterArtworkForMime("image/svg+xml"), null);
  assert.equal(rasterArtworkForMime("text/html"), null);
});

test("checks raster image signatures instead of trusting the claimed content type", () => {
  assert.deepEqual(inspectRasterArtwork(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), {
    extension: "png",
    contentType: "image/png",
  });
  assert.deepEqual(inspectRasterArtwork(Buffer.from([0xff, 0xd8, 0xff, 0x00])), {
    extension: "jpg",
    contentType: "image/jpeg",
  });
  assert.deepEqual(inspectRasterArtwork(Buffer.from("RIFF0000WEBP")), {
    extension: "webp",
    contentType: "image/webp",
  });
  assert.equal(inspectRasterArtwork(Buffer.from("<svg></svg>")), null);
});

test("scopes private artwork paths to the owning verified account and game", () => {
  const userId = "e3bf82d9-07b4-4f87-9d2c-e693ed3f0779";
  const gameId = "63a7c111-4fbb-4f7d-b081-3cbbdcfc9533";
  const path = `pending/${userId}/${gameId}/ea067b13-e279-47c9-8bbf-22eb502ce935.webp`;
  assert.equal(isDeveloperArtworkPath(path, userId, gameId), true);
  assert.equal(isDeveloperArtworkPath(path, userId, "5a252fc1-02ee-4b14-b29c-2c6dde8de61d"), false);
  assert.equal(isDeveloperArtworkPath(path, "a36701a5-fc61-45db-8d6f-96f2e6eae126", gameId), false);
  assert.equal(isDeveloperArtworkPath(path.replace(".webp", ".svg"), userId, gameId), false);
  assert.equal(isDeveloperArtworkPath(path.replace("ea067b13-e279-47c9-8bbf-22eb502ce935", "../other"), userId, gameId), false);
  assert.equal(isDeveloperArtworkPath(`pending/${userId}/ea067b13-e279-47c9-8bbf-22eb502ce935.webp`, userId, gameId), false);
});
