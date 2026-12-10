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

const tempDirectory = mkdtempSync(join(tmpdir(), "gamez-upload-flow-test-"));
const uploadSource = readFileSync(new URL("../src/lib/upload-signed-archive.ts", import.meta.url), "utf8");
const uploadCompiled = ts.transpileModule(uploadSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
writeFileSync(join(tempDirectory, "upload-signed-archive.cjs"), uploadCompiled);
const { uploadSignedArchiveWithTimeout } = require(join(tempDirectory, "upload-signed-archive.cjs"));
const form = readFileSync(new URL("../src/components/game-submission-form.tsx", import.meta.url), "utf8");
const builder = readFileSync(new URL("../src/components/html5-game-builder.tsx", import.meta.url), "utf8");
const uploadTicketRoute = readFileSync(new URL("../src/app/api/game-submissions/upload-url/route.ts", import.meta.url), "utf8");
const submissionRoute = readFileSync(new URL("../src/app/api/game-submissions/route.ts", import.meta.url), "utf8");
const timeoutFetch = readFileSync(new URL("../src/lib/fetch-json-with-timeout.ts", import.meta.url), "utf8");

after(() => rmSync(tempDirectory, { recursive: true, force: true }));

test("the signed Supabase Storage upload helper performs a real SDK signed-upload request", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestMethod;
  try {
    globalThis.fetch = async (input, init = {}) => {
      requestUrl = new URL(typeof input === "string" ? input : input.toString());
      requestMethod = init.method;
      return new Response(JSON.stringify({ Key: "game-submissions/incoming/11111111-1111-4111-8111-111111111111.zip" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    await uploadSignedArchiveWithTimeout({
      supabaseUrl: "https://storage-test.example",
      supabaseAnonKey: "test-anon-key",
      bucket: "game-submissions",
      path: "incoming/11111111-1111-4111-8111-111111111111.zip",
      token: "test-signed-upload-token",
      archive: new Blob(["fake zip bytes"], { type: "application/zip" }),
      timeoutMs: 1_000,
    });

    assert.equal(requestMethod, "PUT");
    assert.match(requestUrl.pathname, /\/storage\/v1\/object\/upload\/sign\/game-submissions\/incoming\/11111111-1111-4111-8111-111111111111\.zip$/);
    assert.equal(requestUrl.searchParams.get("token"), "test-signed-upload-token");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a stalled signed upload aborts and surfaces a bounded timeout error", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_input, init = {}) => new Promise((_, reject) => {
      const signal = init.signal;
      if (signal?.aborted) {
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
        return;
      }
      signal?.addEventListener("abort", () => reject(signal.reason ?? new DOMException("Aborted", "AbortError")), { once: true });
    });

    await assert.rejects(
      uploadSignedArchiveWithTimeout({
        supabaseUrl: "https://storage-test.example",
        supabaseAnonKey: "test-anon-key",
        bucket: "game-submissions",
        path: "incoming/11111111-1111-4111-8111-111111111111.zip",
        token: "test-signed-upload-token",
        archive: new Blob(["fake zip bytes"], { type: "application/zip" }),
        timeoutMs: 30,
      }),
      /took too long/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("approval, ticket, signed upload, and submission are bounded and sequenced", () => {
  assert.match(form, /fetchJsonWithTimeout\(\s*"\/api\/game-submissions\/upload-url"/);
  assert.match(form, /setSubmitStep\("ticket"\)[\s\S]*?setSubmitStep\("uploading"\)[\s\S]*?uploadSignedArchiveWithTimeout[\s\S]*?setSubmitStep\("submitting"\)/);
  assert.match(form, /fetchJsonWithTimeout\(\s*"\/api\/game-submissions"/);
  assert.match(form, /timeoutMs: 12_000[\s\S]*?timeoutMessage: "The developer approval service took too long/);
  assert.match(uploadTicketRoute, /verifyTurnstileToken\(token\)/);
  assert.match(uploadTicketRoute, /createSignedUploadUrl\(objectPath/);
  assert.match(submissionRoute, /upload_tickets/);
  assert.match(submissionRoute, /storage\.from\(bucket\)\.list\(folder/);
  assert.match(submissionRoute, /update\(\{ used_at: now \}\)/);
  assert.match(timeoutFetch, /controller\.abort\(\)/);
});

test("browser ZIP previews use bounded ticket, signed-upload, and finalization requests", () => {
  assert.match(builder, /fetchJsonWithTimeout\(\s*"\/api\/developers\/previews"/);
  assert.match(builder, /uploadSignedArchiveWithTimeout\(/);
  assert.match(builder, /fetchJsonWithTimeout\(\s*`\/api\/developers\/previews/);
});
