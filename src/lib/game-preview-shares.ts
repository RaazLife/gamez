import "server-only";

import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const PREVIEW_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function hashGamePreviewToken(token: string) {
  if (!PREVIEW_TOKEN_PATTERN.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

export async function findReadyGamePreview(token: string) {
  const tokenHash = hashGamePreviewToken(token);
  const database = getSupabaseAdmin();
  if (!tokenHash || !database) return null;

  const { data, error } = await database
    .from("game_preview_shares")
    .select("id,title,object_path,expires_at")
    .eq("token_hash", tokenHash)
    .eq("status", "ready")
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !data) return null;
  return data;
}
