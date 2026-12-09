import { inflateRawSync } from "node:zlib";

export const MAX_GAME_BUILD_ENTRIES = 300;
export const MAX_GAME_BUILD_UNPACKED_BYTES = 120 * 1024 * 1024;
export const MAX_GAME_BUILD_FILE_BYTES = 32 * 1024 * 1024;

const ZIP_END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const ZIP_CENTRAL_FILE_HEADER = 0x02014b50;
const ZIP_LOCAL_FILE_HEADER = 0x04034b50;
const MAX_ZIP_COMMENT_BYTES = 0xffff;
const MAX_ZIP_PATH_BYTES = 1_024;
const maxZipInputBytes = 50 * 1024 * 1024;
const allowedGeneralPurposeFlags = 0x0006 | 0x0008 | 0x0800;
const forbiddenExecutableExtensions = /\.(?:exe|com|dll|so|dylib|bat|cmd|ps1|sh|bash|php\d*|cgi|py|rb|pl|jar|war|ear|class|msi|msix|appx|apk|ipa|app|dmg|pkg|scr|sys|pif|hta|vbs|vbe|deb|rpm|zip|zipx|7z|rar|tar|tgz|tbz2|txz|gz|bz2|xz|zst|lzma|lz4|cab|iso)$/i;

export type ExtractedGameFile = {
  path: string;
  data: Buffer;
  contentType: string;
};

type CentralEntry = {
  path: string;
  isDirectory: boolean;
  method: number;
  flags: number;
  checksum: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

export class GameBuildArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameBuildArchiveError";
  }
}

function fail(message: string): never {
  throw new GameBuildArchiveError(message);
}

function asBuffer(value: Uint8Array) {
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
}

const crcTable = new Uint32Array(256);
for (let value = 0; value < crcTable.length; value += 1) {
  let remainder = value;
  for (let bit = 0; bit < 8; bit += 1) {
    remainder = (remainder >>> 1) ^ ((remainder & 1) ? 0xedb88320 : 0);
  }
  crcTable[value] = remainder >>> 0;
}

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function findEndOfCentralDirectory(data: Buffer, view: DataView) {
  const minimum = Math.max(0, data.length - 22 - MAX_ZIP_COMMENT_BYTES);
  for (let offset = data.length - 22; offset >= minimum; offset -= 1) {
    if (view.getUint32(offset, true) !== ZIP_END_OF_CENTRAL_DIRECTORY) continue;
    const commentLength = view.getUint16(offset + 20, true);
    if (offset + 22 + commentLength === data.length) return offset;
  }
  return fail("The ZIP archive is incomplete or has an unsupported format.");
}

function decodePath(data: Buffer) {
  if (data.length === 0 || data.length > MAX_ZIP_PATH_BYTES) {
    return fail("The ZIP contains an empty or excessively long file path.");
  }
  let path: string;
  try {
    path = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return fail("The ZIP must use valid UTF-8 file names.");
  }

  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    /[\u0000-\u001f\u007f%?#:]/.test(path) ||
    !/^[A-Za-z0-9._ /()+,!$&;=@~'-]+$/.test(path)
  ) {
    return fail("The ZIP contains a path with unsupported or unsafe characters.");
  }

  const isDirectory = path.endsWith("/");
  const segments = (isDirectory ? path.slice(0, -1) : path).split("/");
  if (
    segments.length === 0 ||
    segments.some((segment) => !segment || segment === "." || segment === ".." || segment.startsWith("."))
  ) {
    return fail("The ZIP contains a hidden or unsafe file path.");
  }
  if (isDirectory && segments.join("/").toLowerCase() === "index.html") {
    return fail("The ZIP root index.html must be a file.");
  }
  if (!isDirectory && forbiddenExecutableExtensions.test(path)) {
    return fail("The ZIP contains an executable or nested archive, which is not accepted.");
  }

  return { path: isDirectory ? segments.join("/") : path, isDirectory };
}

function validateExtraFields(data: Buffer, start: number, length: number) {
  let offset = start;
  const end = start + length;
  while (offset < end) {
    if (offset + 4 > end) fail("The ZIP contains a malformed file header.");
    const fieldId = data.readUInt16LE(offset);
    const fieldLength = data.readUInt16LE(offset + 2);
    offset += 4;
    if (offset + fieldLength > end) fail("The ZIP contains a malformed file header.");
    if (fieldId === 0x0001) fail("ZIP64 archives are not supported.");
    offset += fieldLength;
  }
}

function parseCentralDirectory(data: Buffer, view: DataView) {
  const endOffset = findEndOfCentralDirectory(data, view);
  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDirectoryDisk = view.getUint16(endOffset + 6, true);
  const diskEntryCount = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const centralDirectorySize = view.getUint32(endOffset + 12, true);
  const centralDirectoryOffset = view.getUint32(endOffset + 16, true);

  if (
    diskNumber !== 0 || centralDirectoryDisk !== 0 || diskEntryCount !== entryCount ||
    entryCount === 0 || entryCount === 0xffff || centralDirectorySize === 0xffffffff ||
    centralDirectoryOffset === 0xffffffff
  ) {
    return fail("Multi-disk, empty, and ZIP64 archives are not supported.");
  }
  if (entryCount > MAX_GAME_BUILD_ENTRIES) {
    return fail(`The ZIP may contain at most ${MAX_GAME_BUILD_ENTRIES} entries.`);
  }
  if (centralDirectoryOffset + centralDirectorySize !== endOffset) {
    return fail("The ZIP contains an invalid central directory.");
  }

  const entries: CentralEntry[] = [];
  const names = new Set<string>();
  const localOffsets = new Set<number>();
  let totalUnpackedBytes = 0;
  let offset = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > endOffset || view.getUint32(offset, true) !== ZIP_CENTRAL_FILE_HEADER) {
      return fail("The ZIP contains a malformed central directory entry.");
    }

    const creatorPlatform = view.getUint16(offset + 4, true) >>> 8;
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const checksum = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const fileNameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const startDisk = view.getUint16(offset + 34, true);
    const externalAttributes = view.getUint32(offset + 38, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const recordLength = 46 + fileNameLength + extraLength + commentLength;

    if (offset + recordLength > endOffset) return fail("The ZIP contains a truncated file entry.");
    if (startDisk !== 0 || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      return fail("Multi-disk and ZIP64 file entries are not supported.");
    }
    if ((flags & ~allowedGeneralPurposeFlags) !== 0 || (flags & 0x0001) !== 0) {
      return fail("The ZIP uses encryption or unsupported compression flags.");
    }
    if (method !== 0 && method !== 8) return fail("The ZIP uses an unsupported compression method.");
    if (method === 0 && (flags & 0x0006) !== 0) return fail("The ZIP uses unsupported stored-file flags.");

    const rawPath = data.subarray(offset + 46, offset + 46 + fileNameLength);
    const decoded = decodePath(rawPath);
    const duplicateKey = decoded.path.toLowerCase();
    if (names.has(duplicateKey)) return fail("The ZIP contains duplicate file paths.");
    names.add(duplicateKey);
    if (localOffsets.has(localHeaderOffset)) return fail("The ZIP reuses a local file header.");
    localOffsets.add(localHeaderOffset);

    validateExtraFields(data, offset + 46 + fileNameLength, extraLength);

    if (creatorPlatform === 3) {
      const unixMode = externalAttributes >>> 16;
      const fileType = unixMode & 0o170000;
      const isSymlink = fileType === 0o120000;
      const isSpecialFile = fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000;
      if (isSymlink || isSpecialFile || (unixMode & 0o111) !== 0) {
        return fail("The ZIP contains a symbolic link or executable file.");
      }
      if (decoded.isDirectory && fileType !== 0 && fileType !== 0o040000) {
        return fail("The ZIP contains an invalid directory entry.");
      }
      if (!decoded.isDirectory && fileType === 0o040000) {
        return fail("The ZIP contains an invalid file entry.");
      }
    }

    if (decoded.isDirectory) {
      if (compressedSize !== 0 || uncompressedSize !== 0 || checksum !== 0) {
        return fail("The ZIP contains a non-empty or invalid directory entry.");
      }
    } else {
      if (uncompressedSize > MAX_GAME_BUILD_FILE_BYTES) {
        return fail(`Each uploaded file must be ${Math.floor(MAX_GAME_BUILD_FILE_BYTES / (1024 * 1024))} MB or smaller.`);
      }
      if (compressedSize === 0 && uncompressedSize !== 0) return fail("The ZIP contains an invalid compressed file.");
      totalUnpackedBytes += uncompressedSize;
      if (totalUnpackedBytes > MAX_GAME_BUILD_UNPACKED_BYTES) {
        return fail(`The extracted game must be ${Math.floor(MAX_GAME_BUILD_UNPACKED_BYTES / (1024 * 1024))} MB or smaller.`);
      }
      if (method === 0 && compressedSize !== uncompressedSize) return fail("The ZIP contains an invalid stored file.");
    }

    entries.push({
      path: decoded.path,
      isDirectory: decoded.isDirectory,
      method,
      flags,
      checksum,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset += recordLength;
  }

  if (offset !== endOffset) return fail("The ZIP contains unexpected central directory data.");
  const rootIndex = entries.find((entry) => !entry.isDirectory && entry.path === "index.html");
  if (!rootIndex || rootIndex.uncompressedSize === 0) {
    return fail("The ZIP must contain a non-empty index.html at its root.");
  }
  return { entries, centralDirectoryOffset };
}

function verifyLocalEntry(data: Buffer, view: DataView, entry: CentralEntry, centralDirectoryOffset: number) {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > centralDirectoryOffset || view.getUint32(offset, true) !== ZIP_LOCAL_FILE_HEADER) {
    return fail("The ZIP contains an invalid local file header.");
  }
  const flags = view.getUint16(offset + 6, true);
  const method = view.getUint16(offset + 8, true);
  const localChecksum = view.getUint32(offset + 14, true);
  const localCompressedSize = view.getUint32(offset + 18, true);
  const localUncompressedSize = view.getUint32(offset + 22, true);
  const fileNameLength = view.getUint16(offset + 26, true);
  const extraLength = view.getUint16(offset + 28, true);
  const headerEnd = offset + 30 + fileNameLength + extraLength;
  if (headerEnd > centralDirectoryOffset || flags !== entry.flags || method !== entry.method) {
    return fail("The ZIP has mismatched local and central file headers.");
  }
  const usesDataDescriptor = (entry.flags & 0x0008) !== 0;
  if (usesDataDescriptor) {
    if (
      (localChecksum !== 0 && localChecksum !== entry.checksum) ||
      (localCompressedSize !== 0 && localCompressedSize !== entry.compressedSize) ||
      (localUncompressedSize !== 0 && localUncompressedSize !== entry.uncompressedSize)
    ) {
      return fail("The ZIP has mismatched local and central file sizes.");
    }
  } else if (
    localChecksum !== entry.checksum ||
    localCompressedSize !== entry.compressedSize ||
    localUncompressedSize !== entry.uncompressedSize
  ) {
    return fail("The ZIP has mismatched local and central file sizes.");
  }

  const localPath = decodePath(data.subarray(offset + 30, offset + 30 + fileNameLength));
  if (localPath.path !== entry.path || localPath.isDirectory !== entry.isDirectory) {
    return fail("The ZIP has mismatched local and central file paths.");
  }
  validateExtraFields(data, offset + 30 + fileNameLength, extraLength);
  const dataStart = headerEnd;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > centralDirectoryOffset) return fail("The ZIP file data overlaps its central directory.");

  let recordEnd = dataEnd;
  if (usesDataDescriptor) {
    const descriptorMatches = (descriptorOffset: number) =>
      descriptorOffset + 12 <= centralDirectoryOffset &&
      view.getUint32(descriptorOffset, true) === entry.checksum &&
      view.getUint32(descriptorOffset + 4, true) === entry.compressedSize &&
      view.getUint32(descriptorOffset + 8, true) === entry.uncompressedSize;
    const hasSignature = dataEnd + 4 <= centralDirectoryOffset && view.getUint32(dataEnd, true) === 0x08074b50;

    if (hasSignature && dataEnd + 16 <= centralDirectoryOffset && descriptorMatches(dataEnd + 4)) {
      recordEnd = dataEnd + 16;
    } else if (descriptorMatches(dataEnd)) {
      recordEnd = dataEnd + 12;
    } else {
      return fail("The ZIP contains an invalid data descriptor.");
    }
  }

  return { dataStart, dataEnd, recordEnd };
}

export function inferGameContentType(path: string) {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const contentTypes: Record<string, string> = {
    html: "text/html; charset=utf-8",
    htm: "text/html; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    mjs: "text/javascript; charset=utf-8",
    css: "text/css; charset=utf-8",
    json: "application/json; charset=utf-8",
    webmanifest: "application/manifest+json; charset=utf-8",
    xml: "application/xml; charset=utf-8",
    txt: "text/plain; charset=utf-8",
    md: "text/markdown; charset=utf-8",
    markdown: "text/markdown; charset=utf-8",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    mp4: "video/mp4",
    webm: "video/webm",
    wasm: "application/wasm",
    unityweb: "application/octet-stream",
    pck: "application/octet-stream",
    csv: "text/csv; charset=utf-8",
    fnt: "text/plain; charset=utf-8",
    atlas: "text/plain; charset=utf-8",
    data: "application/octet-stream",
    bin: "application/octet-stream",
    map: "application/json; charset=utf-8",
    glb: "model/gltf-binary",
    gltf: "model/gltf+json; charset=utf-8",
    obj: "text/plain; charset=utf-8",
  };
  return contentTypes[extension] ?? "application/octet-stream";
}

export function extractGameBuild(data: Uint8Array): ExtractedGameFile[] {
  if (!(data instanceof Uint8Array) || data.byteLength === 0 || data.byteLength > maxZipInputBytes) {
    return fail("The ZIP is empty or exceeds the 50 MB upload limit.");
  }

  const archive = asBuffer(data);
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const { entries, centralDirectoryOffset } = parseCentralDirectory(archive, view);
  const ranges: Array<{ start: number; end: number }> = [];
  const files: ExtractedGameFile[] = [];

  for (const entry of entries) {
    const { dataStart, dataEnd, recordEnd } = verifyLocalEntry(archive, view, entry, centralDirectoryOffset);
    ranges.push({ start: entry.localHeaderOffset, end: recordEnd });
    if (entry.isDirectory) continue;

    const compressed = archive.subarray(dataStart, dataEnd);
    let extracted: Buffer;
    try {
      extracted = entry.method === 0
        ? Buffer.from(compressed)
        : inflateRawSync(compressed, { maxOutputLength: MAX_GAME_BUILD_FILE_BYTES });
    } catch {
      return fail("The ZIP contains a corrupted or oversized compressed file.");
    }
    if (extracted.byteLength !== entry.uncompressedSize || crc32(extracted) !== entry.checksum) {
      return fail("The ZIP contains a file with an invalid size or checksum.");
    }
    files.push({ path: entry.path, data: extracted, contentType: inferGameContentType(entry.path) });
  }

  ranges.sort((a, b) => a.start - b.start);
  for (let index = 1; index < ranges.length; index += 1) {
    if (ranges[index].start < ranges[index - 1].end) return fail("The ZIP contains overlapping file data.");
  }
  return files;
}
