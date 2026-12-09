import "server-only";

import { createClient } from "@supabase/supabase-js";

export function getSupabaseAdmin() {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !serviceKey) return null;

  return createClient(projectUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export function getSubmissionBucket() {
  return process.env.GAME_SUBMISSION_BUCKET || "game-submissions";
}

export function getGameBuildBucket() {
  return process.env.GAME_BUILD_BUCKET || "game-builds";
}

export function getGameArtworkBucket() {
  return "game-artwork";
}

export function getGameArtworkReviewBucket() {
  return "game-artwork-review";
}

export function getMaximumZipBytes() {
  const configured = Number(process.env.MAX_GAME_ZIP_BYTES);
  return Number.isSafeInteger(configured) && configured > 0 ? Math.min(configured, 50 * 1024 * 1024) : 50 * 1024 * 1024;
}

export function submissionsAreEnabled() {
  return process.env.GAME_SUBMISSIONS_ENABLED === "true";
}
