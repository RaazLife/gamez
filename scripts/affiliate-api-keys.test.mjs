import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourcePath = new URL("../src/lib/affiliate-api-keys.ts", import.meta.url);
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-affiliate-key-test-"));
const compiledPath = join(temporaryDirectory, "affiliate-api-keys.cjs");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
writeFileSync(compiledPath, compiled.outputText);
const { createAffiliateApiKey, hashAffiliateApiKey, normalizeAffiliateApiKeyName, readAffiliateApiKey } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

test("affiliate API keys use an independent namespace and store only a SHA-256 hash", () => {
  const generated = createAffiliateApiKey();
  assert.match(generated.token, /^ptx_aff_[A-Za-z0-9_-]{43}$/);
  assert.equal(generated.keyPrefix, generated.token.slice(0, 16));
  assert.equal(generated.keyHash, createHash("sha256").update(generated.token).digest("hex"));
  assert.equal(hashAffiliateApiKey(generated.token), generated.keyHash);
  assert.notEqual(generated.token, generated.keyHash);
});

test("affiliate key parsing rejects malformed, conflicting, or non-Bearer credentials", () => {
  const first = createAffiliateApiKey().token;
  const second = createAffiliateApiKey().token;
  assert.equal(hashAffiliateApiKey("ptx_sec_" + "x".repeat(43)), null);
  assert.equal(readAffiliateApiKey(new Headers({ authorization: `Bearer ${first}` })), first);
  assert.equal(readAffiliateApiKey(new Headers({ "x-playthox-affiliate-key": first })), first);
  assert.equal(readAffiliateApiKey(new Headers({ authorization: `Bearer ${first}`, "x-playthox-affiliate-key": second })), null);
  assert.equal(readAffiliateApiKey(new Headers({ authorization: `Basic ${first}` })), null);
});

test("affiliate API key labels are normalized and bounded", () => {
  assert.equal(normalizeAffiliateApiKeyName("  Main   site  "), "Main site");
  assert.equal(normalizeAffiliateApiKeyName("x"), null);
  assert.equal(normalizeAffiliateApiKeyName("a".repeat(61)), null);
  assert.equal(normalizeAffiliateApiKeyName(42), null);
});
