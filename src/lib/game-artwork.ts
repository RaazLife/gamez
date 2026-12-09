export const MAX_GAME_ARTWORK_BYTES = 5 * 1024 * 1024;

export type RasterArtwork = {
  extension: "jpg" | "png" | "webp";
  contentType: "image/jpeg" | "image/png" | "image/webp";
};

export function rasterArtworkForMime(value: unknown): RasterArtwork | null {
  if (value === "image/jpeg") return { extension: "jpg", contentType: "image/jpeg" };
  if (value === "image/png") return { extension: "png", contentType: "image/png" };
  if (value === "image/webp") return { extension: "webp", contentType: "image/webp" };
  return null;
}

export function inspectRasterArtwork(value: Uint8Array): RasterArtwork | null {
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (
    bytes.byteLength >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return { extension: "png", contentType: "image/png" };
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  ) return { extension: "jpg", contentType: "image/jpeg" };
  if (
    bytes.byteLength >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) return { extension: "webp", contentType: "image/webp" };
  return null;
}

export function isDeveloperArtworkPath(path: string, userId: string, gameId: string) {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^pending/${escape(userId)}/${escape(gameId)}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(?:jpg|png|webp)$`, "i").test(path);
}
