import { createHash, randomBytes } from "node:crypto";
import type { Game } from "@/lib/games";

export type DeveloperApiKeyType = "publishable" | "secret";

const partnerApiTokenPattern = /^ptx_(?:pub|sec)_[A-Za-z0-9_-]{43}$/;
const allowedOriginLimit = 10;

export function createDeveloperApiKey(type: DeveloperApiKeyType) {
  const keyPrefix = type === "publishable" ? "ptx_pub" : "ptx_sec";
  const token = `${keyPrefix}_${randomBytes(32).toString("base64url")}`;
  return {
    token,
    keyType: type,
    keyHash: createHash("sha256").update(token).digest("hex"),
    keyPrefix: token.slice(0, keyPrefix.length + 1 + 8),
  };
}

export function hashDeveloperApiKey(token: string) {
  if (!partnerApiTokenPattern.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

export function getDeveloperApiKeyType(token: string): DeveloperApiKeyType | null {
  if (!partnerApiTokenPattern.test(token)) return null;
  return token.startsWith("ptx_pub_") ? "publishable" : "secret";
}

export function readDeveloperApiKey(headers: Headers) {
  const authorization = headers.get("authorization")?.trim() ?? "";
  const headerKey = headers.get("x-playthox-key")?.trim() ?? "";
  const bearerMatch = /^Bearer\s+(\S+)$/i.exec(authorization);
  const bearerKey = bearerMatch?.[1] ?? "";
  if (authorization && !bearerMatch) return null;
  if (bearerKey && headerKey && bearerKey !== headerKey) return null;
  const token = bearerKey || headerKey;
  return getDeveloperApiKeyType(token) ? token : null;
}

export type NormalizedAllowedOrigins =
  | { ok: true; origins: string[] }
  | { ok: false; error: string };

export function normalizeDeveloperApiOrigins(value: unknown): NormalizedAllowedOrigins {
  if (!Array.isArray(value) || value.length > allowedOriginLimit) {
    return { ok: false, error: `Add up to ${allowedOriginLimit} website origins.` };
  }
  if (value.length === 0) return { ok: true, origins: [] };

  const origins = new Set<string>();
  for (const rawOrigin of value) {
    if (typeof rawOrigin !== "string" || rawOrigin.trim() !== rawOrigin || rawOrigin.length > 300) {
      return { ok: false, error: "Each origin must be a valid HTTPS origin, such as https://studio.example." };
    }

    let url: URL;
    try {
      url = new URL(rawOrigin);
    } catch {
      return { ok: false, error: "Each origin must be a valid HTTPS origin, such as https://studio.example." };
    }

    const isLocalHttpOrigin = url.protocol === "http:"
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname.toLowerCase());
    if ((url.protocol !== "https:" && !isLocalHttpOrigin)
      || url.username
      || url.password
      || rawOrigin.includes("*")
      || url.pathname !== "/"
      || url.search
      || url.hash) {
      return { ok: false, error: "Use HTTPS website origins without paths, queries, credentials, or wildcards. HTTP is allowed only for localhost development." };
    }

    origins.add(url.origin);
  }

  if (origins.size < 1 || origins.size > allowedOriginLimit) {
    return { ok: false, error: `Add between 1 and ${allowedOriginLimit} unique website origins.` };
  }
  return { ok: true, origins: [...origins].sort() };
}

export function isDeveloperApiOriginAllowed(origin: string | null, allowedOrigins: readonly string[]) {
  if (!origin) return false;
  try {
    const normalized = new URL(origin);
    return normalized.origin === origin && allowedOrigins.includes(normalized.origin);
  } catch {
    return false;
  }
}

export function normalizeDeveloperIntegrationName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name.length >= 2 && name.length <= 80 ? name : null;
}

export function shapePublicCatalogGame(game: Game, canonicalOrigin: string) {
  return {
    slug: game.slug,
    title: game.title,
    genre: game.genre,
    description: game.description,
    longDescription: game.longDescription,
    coverUrl: new URL(game.cover, canonicalOrigin).toString(),
    accent: game.accent,
    badge: game.badge,
    playTime: game.playTime,
    controls: game.controls,
    difficulty: game.difficulty,
    emoji: game.emoji,
    playUrl: new URL(`/games/${encodeURIComponent(game.slug)}`, canonicalOrigin).toString(),
  };
}
