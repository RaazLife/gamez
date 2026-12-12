import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { parsePublishedPartnerGame } from "@/lib/catalog";
import type { Game } from "@/lib/games";
import { siteUrl } from "@/lib/games";
import { safeHttpsUrl } from "@/lib/game-source";

const eligibleGameListFields = "id,slug,title,genre,description,cover_url,developer_user_id";
const affiliateEmbedGameFields = [
  "id",
  "slug",
  "title",
  "genre",
  "kicker",
  "description",
  "long_description",
  "source_type",
  "launch_url",
  "developer_name",
  "developer_url",
  "cover_url",
  "accent",
  "badge",
  "play_time",
  "controls",
  "difficulty",
  "emoji",
].join(",");

export type AffiliateEligibleGame = {
  slug: string;
  title: string;
  genre: string;
  description: string;
  coverUrl: string | null;
  playUrl: string;
  embedUrl: string;
};

function canonicalOrigin() {
  return new URL(siteUrl).origin;
}

function shapeEligibleGame(value: unknown, origin: string): AffiliateEligibleGame | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const slug = typeof row.slug === "string" ? row.slug.trim() : "";
  const title = typeof row.title === "string" ? row.title.trim().slice(0, 80) : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !title) return null;

  const encodedSlug = encodeURIComponent(slug);
  const coverUrl = typeof row.cover_url === "string" ? safeHttpsUrl(row.cover_url) : null;
  return {
    slug,
    title,
    genre: typeof row.genre === "string" ? row.genre.trim().slice(0, 40) : "Casual",
    description: typeof row.description === "string" ? row.description.trim().slice(0, 240) : `Play ${title} free in your browser.`,
    coverUrl,
    playUrl: new URL(`/games/${encodedSlug}`, origin).toString(),
    embedUrl: new URL(`/embed/${encodedSlug}`, origin).toString(),
  };
}

export async function getAffiliateEligibleGames(database: SupabaseClient) {
  let origin: string;
  try {
    origin = canonicalOrigin();
  } catch {
    return { ok: false as const };
  }

  const { data: permissions, error: permissionError } = await database
    .from("affiliate_game_permissions")
    .select("game_id,developer_user_id")
    .eq("external_embed_allowed", true)
    .eq("affiliate_distribution_allowed", true)
    .is("revoked_at", null)
    .limit(500);
  if (permissionError) return { ok: false as const };

  const permissionOwnerByGameId = new Map((permissions ?? [])
    .filter((permission) => typeof permission.game_id === "string" && typeof permission.developer_user_id === "string")
    .map((permission) => [permission.game_id, permission.developer_user_id]));
  const gameIds = Array.from(permissionOwnerByGameId.keys());
  if (gameIds.length === 0) return { ok: true as const, games: [] as AffiliateEligibleGame[] };

  const { data: rows, error } = await database
    .from("published_games")
    .select(eligibleGameListFields)
    .in("id", gameIds)
    .eq("is_published", true)
    .is("archived_at", null)
    .eq("license_status", "signed")
    .order("title", { ascending: true })
    .limit(500);
  if (error) return { ok: false as const };

  const developerUserIds = Array.from(new Set((rows ?? [])
    .filter((row) => permissionOwnerByGameId.get(row.id) === row.developer_user_id)
    .map((row) => row.developer_user_id)
    .filter((id): id is string => typeof id === "string")));
  if (developerUserIds.length === 0) return { ok: true as const, games: [] as AffiliateEligibleGame[] };

  const { data: approvedDevelopers, error: developerError } = await database
    .from("developer_profiles")
    .select("user_id")
    .in("user_id", developerUserIds)
    .eq("status", "approved");
  if (developerError) return { ok: false as const };
  const approvedDeveloperIds = new Set((approvedDevelopers ?? []).map((profile) => profile.user_id));

  return {
    ok: true as const,
    games: (rows ?? [])
      .filter((row) => permissionOwnerByGameId.get(row.id) === row.developer_user_id && approvedDeveloperIds.has(row.developer_user_id))
      .map((row) => shapeEligibleGame(row, origin))
      .filter((game): game is AffiliateEligibleGame => game !== null),
  };
}

export async function getAffiliateEmbedGame(database: SupabaseClient, slug: string): Promise<Game | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;

  const { data: row, error: gameError } = await database
    .from("published_games")
    .select(`${affiliateEmbedGameFields},developer_user_id`)
    .eq("slug", slug)
    .eq("is_published", true)
    .is("archived_at", null)
    .eq("license_status", "signed")
    .maybeSingle();
  const gameRecord = row as unknown as Record<string, unknown> | null;
  if (gameError || !gameRecord || typeof gameRecord.id !== "string") return null;

  const { data: permission, error: permissionError } = await database
    .from("affiliate_game_permissions")
    .select("game_id,developer_user_id")
    .eq("game_id", gameRecord.id)
    .eq("external_embed_allowed", true)
    .eq("affiliate_distribution_allowed", true)
    .is("revoked_at", null)
    .maybeSingle();
  if (
    permissionError || !permission ||
    typeof gameRecord.developer_user_id !== "string" ||
    permission.developer_user_id !== gameRecord.developer_user_id
  ) return null;

  const { data: developerProfile, error: developerProfileError } = await database
    .from("developer_profiles")
    .select("user_id")
    .eq("user_id", gameRecord.developer_user_id)
    .eq("status", "approved")
    .maybeSingle();
  if (developerProfileError || !developerProfile) return null;

  return parsePublishedPartnerGame(gameRecord);
}
