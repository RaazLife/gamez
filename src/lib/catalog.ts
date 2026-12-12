import type { Game, GameDiscoveryStats, GameReleaseInfo } from "@/lib/games";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";

const revalidateSeconds = 300;
const partnerGameColumns = [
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

type Row = Record<string, unknown>;

function text(value: unknown, maxLength: number, fallback = "") {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim().slice(0, maxLength)
    : fallback;
}

function parsePartnerGame(value: unknown): Game | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Row;
  const slug = text(row.slug, 80);
  const title = text(row.title, 80);
  const sourceType = row.source_type;
  const launchUrl = safeGameLaunchUrl(text(row.launch_url, 2048), new URL(siteUrl).origin);
  const developerName = text(row.developer_name, 100);

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !title || !launchUrl || !developerName) return null;
  if (sourceType !== "hosted" && sourceType !== "uploaded") return null;

  const accent = text(row.accent, 7, "#8fb887");
  const developerUrl = safeHttpsUrl(text(row.developer_url, 2048));
  const cover = safeHttpsUrl(text(row.cover_url, 2048)) ?? "/games/partner-placeholder.svg";

  return {
    slug,
    title,
    genre: text(row.genre, 40, "Casual"),
    kicker: text(row.kicker, 110, "A new game from the PlayThox community."),
    description: text(row.description, 240, `Play ${title} free in your browser on PlayThox.`),
    longDescription: text(row.long_description, 1_200, text(row.description, 240, `Play ${title} free in your browser on PlayThox.`)),
    mode: null,
    source: { type: sourceType, url: launchUrl, developerName, ...(developerUrl ? { developerUrl } : {}) },
    cover,
    accent: /^#[\da-f]{6}$/i.test(accent) ? accent : "#8fb887",
    badge: text(row.badge, 32, "PARTNER GAME"),
    playTime: text(row.play_time, 32, "Quick play"),
    controls: text(row.controls, 120, "Use the controls shown in the game."),
    difficulty: text(row.difficulty, 32, "Varies by game"),
    emoji: text(row.emoji, 8, "🎮"),
  };
}

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://gamez-psi.vercel.app";

export async function getPublishedGamesResult(): Promise<{ ok: true; games: Game[] } | { ok: false }> {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !publicKey) return { ok: false };

  try {
    const url = new URL(`${projectUrl}/rest/v1/published_games`);
    url.searchParams.set("select", partnerGameColumns);
    url.searchParams.set("is_published", "eq.true");
    url.searchParams.set("license_status", "eq.signed");
    url.searchParams.set("archived_at", "is.null");
    url.searchParams.set("order", "created_at.desc");

    const response = await fetch(url, {
      headers: { apikey: publicKey, Authorization: `Bearer ${publicKey}` },
      next: { revalidate: revalidateSeconds, tags: ["published-games"] },
    });
    if (!response.ok) return { ok: false };

    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return { ok: false };

    return {
      ok: true,
      games: rows
        .map(parsePartnerGame)
        .filter((game): game is Game => game !== null),
    };
  } catch {
    return { ok: false };
  }
}

export async function getPublishedGames(): Promise<Game[]> {
  const result = await getPublishedGamesResult();
  return result.ok ? result.games : [];
}

export async function getPublicGameReleaseInfo(slug: string): Promise<GameReleaseInfo | null> {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !publicKey) return null;

  try {
    const response = await fetch(`${projectUrl}/rest/v1/rpc/get_public_game_release_info`, {
      method: "POST",
      headers: {
        apikey: publicKey,
        Authorization: `Bearer ${publicKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ p_game_slug: slug }),
      next: { revalidate: revalidateSeconds, tags: [`published-game-release:${slug}`] },
    });
    if (!response.ok) return null;

    const result: unknown = await response.json();
    const payload = Array.isArray(result) ? result[0] : result;
    if (!payload || typeof payload !== "object") return null;
    const record = payload as Record<string, unknown>;
    const versionNumber = record.versionNumber;
    const releasedAt = record.releasedAt;
    if (typeof versionNumber !== "number" || !Number.isInteger(versionNumber) || versionNumber < 1) return null;
    return {
      versionNumber,
      releasedAt: typeof releasedAt === "string" && !Number.isNaN(Date.parse(releasedAt)) ? releasedAt : null,
    };
  } catch {
    return null;
  }
}

function publicDate(value: unknown) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function publicCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export async function getPublicGameDiscoveryStats(): Promise<GameDiscoveryStats[]> {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !publicKey) return [];

  try {
    const response = await fetch(`${projectUrl}/rest/v1/rpc/get_public_game_discovery_stats`, {
      method: "POST",
      headers: {
        apikey: publicKey,
        Authorization: `Bearer ${publicKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
      next: { revalidate: revalidateSeconds, tags: ["published-game-discovery"] },
    });
    if (!response.ok) return [];

    const result: unknown = await response.json();
    if (!Array.isArray(result)) return [];

    return result.flatMap((value): GameDiscoveryStats[] => {
      if (!value || typeof value !== "object") return [];
      const record = value as Record<string, unknown>;
      const slug = text(record.slug, 80);
      const title = text(record.title, 80);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !title) return [];
      const averageRating = typeof record.averageRating === "number" && Number.isFinite(record.averageRating)
        ? Math.max(0, Math.min(5, record.averageRating))
        : 0;
      return [{
        slug,
        title,
        genre: text(record.genre, 40, "Casual"),
        coverUrl: safeHttpsUrl(text(record.coverUrl, 2048)),
        versionNumber: Math.max(1, publicCount(record.versionNumber)),
        publishedAt: publicDate(record.publishedAt),
        releasedAt: publicDate(record.releasedAt),
        playCount: publicCount(record.playCount),
        playerCount: publicCount(record.playerCount),
        activePlayers30d: publicCount(record.activePlayers30d),
        ratingCount: publicCount(record.ratingCount),
        averageRating,
        likes: publicCount(record.likes),
        trendingScore: publicCount(record.trendingScore),
        isNewlyLaunched: record.isNewlyLaunched === true,
        isRecentlyUpdated: record.isRecentlyUpdated === true,
      }];
    });
  } catch {
    return [];
  }
}
