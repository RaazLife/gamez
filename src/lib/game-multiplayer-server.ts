import "server-only";

import { createHash } from "node:crypto";

const playerTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function hashGameMultiplayerToken(value: unknown) {
  if (typeof value !== "string" || !playerTokenPattern.test(value)) return null;
  return createHash("sha256").update(value).digest("hex");
}
