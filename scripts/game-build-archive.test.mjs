import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { deflateRawSync } from "node:zlib";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourcePath = new URL("../src/lib/game-build-archive.ts", import.meta.url);
const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-archive-test-"));
const compiledPath = join(temporaryDirectory, "game-build-archive.cjs");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
writeFileSync(compiledPath, compiled.outputText);
const { extractGameBuild, GameBuildArchiveError } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  const centralOffsets = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const content = Buffer.from(entry.content ?? "", "utf8");
    const method = entry.method ?? 0;
    const flags = entry.flags ?? (0x0800 | (entry.descriptor ? 0x0008 : 0));
    const compressed = method === 8 ? deflateRawSync(content) : content;
    const checksum = entry.checksum ?? crc32(content);
    const uncompressedSize = entry.uncompressedSize ?? content.byteLength;
    const externalAttributes = entry.mode === undefined ? 0 : (entry.mode << 16) >>> 0;
    const descriptor = entry.descriptor ? Buffer.alloc(entry.descriptorSignature ? 16 : 12) : null;
    if (descriptor) {
      const descriptorStart = entry.descriptorSignature ? 4 : 0;
      if (entry.descriptorSignature) descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(checksum, descriptorStart);
      descriptor.writeUInt32LE(compressed.byteLength, descriptorStart + 4);
      descriptor.writeUInt32LE(content.byteLength, descriptorStart + 8);
    }
    const local = Buffer.alloc(30 + name.byteLength);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(entry.descriptor ? 0 : checksum, 14);
    local.writeUInt32LE(entry.descriptor ? 0 : compressed.byteLength, 18);
    local.writeUInt32LE(entry.descriptor ? 0 : content.byteLength, 22);
    local.writeUInt16LE(name.byteLength, 26);
    name.copy(local, 30);
    localParts.push(local, compressed);
    if (descriptor) localParts.push(descriptor);

    const central = Buffer.alloc(46 + name.byteLength);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.byteLength, 20);
    central.writeUInt32LE(uncompressedSize, 24);
    central.writeUInt16LE(name.byteLength, 28);
    central.writeUInt32LE(externalAttributes, 38);
    central.writeUInt32LE(localOffset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    localOffset += local.byteLength + compressed.byteLength + (descriptor?.byteLength ?? 0);
  }

  const centralDirectory = Buffer.concat(centralParts);
  let centralPosition = localOffset;
  for (const central of centralParts) {
    centralOffsets.push(centralPosition);
    centralPosition += central.byteLength;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.byteLength, 12);
  end.writeUInt32LE(localOffset, 16);
  return { buffer: Buffer.concat([...localParts, centralDirectory, end]), centralOffsets };
}

function assertArchiveError(action, message) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof GameBuildArchiveError);
    assert.match(error.message, message);
    return true;
  });
}

test("extracts root HTML and nested assets from stored and deflated entries", () => {
  const archive = makeZip([
    { name: "index.html", content: "<canvas id=game></canvas>", method: 8 },
    { name: "assets/game.js", content: "globalThis.started = true;", method: 8 },
    { name: "assets/sprite.svg", content: "<svg xmlns=\"http://www.w3.org/2000/svg\"/>", method: 0 },
  ]);
  const files = extractGameBuild(archive.buffer);
  const byPath = new Map(files.map((file) => [file.path, file]));

  assert.equal(byPath.get("index.html").contentType, "text/html; charset=utf-8");
  assert.equal(byPath.get("assets/game.js").contentType, "text/javascript; charset=utf-8");
  assert.equal(byPath.get("assets/sprite.svg").contentType, "image/svg+xml");
  assert.equal(byPath.get("assets/game.js").data.toString("utf8"), "globalThis.started = true;");
});

test("validates signed and unsigned ZIP data descriptors", () => {
  const archive = makeZip([
    { name: "index.html", content: "<main>ready</main>", method: 8, descriptor: true, descriptorSignature: true },
    { name: "assets/state.json", content: "{}", method: 8, descriptor: true },
  ]);
  const files = extractGameBuild(archive.buffer);
  assert.equal(files.length, 2);
  assert.equal(files[0].data.toString("utf8"), "<main>ready</main>");
  assert.equal(files[1].data.toString("utf8"), "{}");

  const corrupted = makeZip([{ name: "index.html", content: "bad descriptor", descriptor: true }]);
  const dataDescriptorOffset = 30 + Buffer.byteLength("index.html") + Buffer.byteLength("bad descriptor");
  corrupted.buffer.writeUInt32LE(1, dataDescriptorOffset);
  assertArchiveError(() => extractGameBuild(corrupted.buffer), /invalid data descriptor/);
});

test("rejects parent-directory traversal paths", () => {
  const archive = makeZip([
    { name: "index.html", content: "ok" },
    { name: "../outside.js", content: "bad" },
  ]);
  assertArchiveError(() => extractGameBuild(archive.buffer), /unsafe file path/);
});

test("rejects hidden files", () => {
  const archive = makeZip([
    { name: "index.html", content: "ok" },
    { name: ".env", content: "secret" },
  ]);
  assertArchiveError(() => extractGameBuild(archive.buffer), /hidden or unsafe file path/);
});

test("rejects Unix symbolic links and executable files", () => {
  const symlinkArchive = makeZip([
    { name: "index.html", content: "ok" },
    { name: "assets/shortcut", content: "target", mode: 0o120777 },
  ]);
  assertArchiveError(() => extractGameBuild(symlinkArchive.buffer), /symbolic link or executable/);

  const executableArchive = makeZip([
    { name: "index.html", content: "ok" },
    { name: "assets/game.js", content: "code", mode: 0o100755 },
  ]);
  assertArchiveError(() => extractGameBuild(executableArchive.buffer), /symbolic link or executable/);
});

test("requires index.html at the archive root", () => {
  const archive = makeZip([{ name: "game/index.html", content: "not at root" }]);
  assertArchiveError(() => extractGameBuild(archive.buffer), /index.html at its root/);
});

test("rejects corrupted file checksums", () => {
  const archive = makeZip([{ name: "index.html", content: "hello" }]);
  archive.buffer.writeUInt32LE(0, archive.centralOffsets[0] + 16);
  archive.buffer.writeUInt32LE(0, 14);
  assertArchiveError(() => extractGameBuild(archive.buffer), /invalid size or checksum/);
});

test("rejects duplicate paths independent of case", () => {
  const archive = makeZip([
    { name: "index.html", content: "first" },
    { name: "INDEX.HTML", content: "second" },
  ]);
  assertArchiveError(() => extractGameBuild(archive.buffer), /duplicate file paths/);
});

test("enforces per-file extraction limits before inflating data", () => {
  const archive = makeZip([
    { name: "index.html", content: "ok" },
    { name: "assets/too-large.data", content: "x", uncompressedSize: 33 * 1024 * 1024 },
  ]);
  assertArchiveError(() => extractGameBuild(archive.buffer), /Each uploaded file must be 32 MB or smaller/);
});
