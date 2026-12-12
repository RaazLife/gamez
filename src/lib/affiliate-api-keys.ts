import { createHash, randomBytes } from "node:crypto";

const affiliateApiKeyPattern = /^ptx_aff_[A-Za-z0-9_-]{43}$/;
const affiliateApiKeyPrefix = "ptx_aff_";

export type CreatedAffiliateApiKey = {
  token: string;
  keyHash: string;
  keyPrefix: string;
};

export function normalizeAffiliateApiKeyName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name.length >= 2 && name.length <= 60 ? name : null;
}

export function createAffiliateApiKey(): CreatedAffiliateApiKey {
  const token = `${affiliateApiKeyPrefix}${randomBytes(32).toString("base64url")}`;
  return {
    token,
    keyHash: createHash("sha256").update(token).digest("hex"),
    keyPrefix: token.slice(0, affiliateApiKeyPrefix.length + 8),
  };
}

export function hashAffiliateApiKey(token: string) {
  if (!affiliateApiKeyPattern.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

export function readAffiliateApiKey(headers: Headers) {
  const authorization = headers.get("authorization")?.trim() ?? "";
  const headerKey = headers.get("x-playthox-affiliate-key")?.trim() ?? "";
  const bearerMatch = /^Bearer\s+(\S+)$/i.exec(authorization);
  const bearerKey = bearerMatch?.[1] ?? "";
  if (authorization && !bearerMatch) return null;
  if (bearerKey && headerKey && bearerKey !== headerKey) return null;
  const token = bearerKey || headerKey;
  return affiliateApiKeyPattern.test(token) ? token : null;
}
