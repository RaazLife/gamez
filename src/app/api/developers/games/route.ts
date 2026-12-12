import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { getGameArtworkReviewBucket } from "@/lib/supabase-admin";
import { safeGameLaunchUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RawEngagementSummary = {
  gameId?: string;
  ratingCount?: number;
  averageRating?: number;
  likes?: number;
  dislikes?: number;
  feedbackCount?: number;
  feedback?: Array<{ text?: string; updatedAt?: string }>;
};

type RawGameAnalytics = {
  gameId?: string;
  recordedStarts?: number;
  registeredPlayers?: number;
  activePlayers30d?: number;
  housePromotionImpressions?: number;
  housePromotionClicks?: number;
  housePromotionImpressions30d?: number;
  housePromotionClicks30d?: number;
};

type RawGameCustomEvent = { gameId?: string; eventName?: string; events30d?: number };
type RawVersion = { game_id: string; version_number: number; source_type: "hosted" | "uploaded"; launch_url: string; created_at: string };

function safeCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function shapeEngagement(value: RawEngagementSummary | undefined) {
  return {
    ratingCount: safeCount(value?.ratingCount),
    averageRating: safeCount(value?.averageRating),
    likes: safeCount(value?.likes),
    dislikes: safeCount(value?.dislikes),
    feedbackCount: safeCount(value?.feedbackCount),
    feedback: Array.isArray(value?.feedback)
      ? value.feedback.filter((item) => typeof item.text === "string" && item.text.trim()).map((item) => ({ text: item.text!.slice(0, 1000), updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "" }))
      : [],
  };
}

function shapeAnalytics(value: RawGameAnalytics | undefined) {
  return {
    recordedStarts: safeCount(value?.recordedStarts),
    registeredPlayers: safeCount(value?.registeredPlayers),
    activePlayers30d: safeCount(value?.activePlayers30d),
    housePromotionImpressions: safeCount(value?.housePromotionImpressions),
    housePromotionClicks: safeCount(value?.housePromotionClicks),
    housePromotionImpressions30d: safeCount(value?.housePromotionImpressions30d),
    housePromotionClicks30d: safeCount(value?.housePromotionClicks30d),
  };
}

export async function GET() {
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const [gamesResult, archivedGamesResult, submissionsResult, summariesResult, analyticsResult, customEventsResult] = await Promise.all([
    developer.database
      .from("published_games")
      .select("id,slug,title,cover_url,pending_cover_object_path,developer_ads_interest,source_type,current_version_number,created_at")
      .eq("developer_user_id", developer.user.id)
      .eq("is_published", true)
      .eq("license_status", "signed")
      .order("created_at", { ascending: false })
      .limit(100),
    developer.database
      .from("published_games")
      .select("id,slug,title,cover_url,archived_at,current_version_number")
      .eq("developer_user_id", developer.user.id)
      .eq("is_published", false)
      .not("archived_at", "is", null)
      .order("archived_at", { ascending: false })
      .limit(100),
    developer.database
      .from("game_submissions")
      .select("id,title,status,created_at,target_published_game_id,released_at,rollback_target_version_number")
      .eq("developer_user_id", developer.user.id)
      .order("created_at", { ascending: false })
      .limit(100),
    developer.database.rpc("get_developer_game_engagement_summaries", { p_developer_user_id: developer.user.id }),
    developer.database.rpc("get_developer_game_analytics", { p_developer_user_id: developer.user.id }),
    developer.database.rpc("get_developer_game_custom_event_aggregates", { p_developer_user_id: developer.user.id }),
  ]);

  if (gamesResult.error || archivedGamesResult.error || submissionsResult.error || summariesResult.error || analyticsResult.error || customEventsResult.error) {
    return developerJson({ error: "Could not load your developer dashboard. Apply the latest PlayThox migration and retry." }, 503);
  }

  const gameIds = [...(gamesResult.data ?? []), ...(archivedGamesResult.data ?? [])].map((game) => game.id);
  const [versionsResult, affiliatePermissionsResult] = await Promise.all([
    gameIds.length
      ? developer.database
        .from("published_game_versions")
        .select("game_id,version_number,source_type,launch_url,created_at")
        .in("game_id", gameIds)
        .order("version_number", { ascending: false })
      : Promise.resolve({ data: [] as RawVersion[], error: null }),
    gameIds.length
      ? developer.database
        .from("affiliate_game_permissions")
        .select("game_id,terms_signed_at,revoked_at")
        .in("game_id", gameIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (versionsResult.error) return developerJson({ error: "Could not load version history. Apply the latest PlayThox migration and retry." }, 503);
  if (affiliatePermissionsResult.error) return developerJson({ error: "Could not load title-specific affiliate permissions. Apply the latest PlayThox migration and retry." }, 503);
  const affiliatePermissionByGameId = new Map((affiliatePermissionsResult.data ?? []).map((permission) => [permission.game_id, permission]));

  const summaryRows = Array.isArray(summariesResult.data) ? summariesResult.data as RawEngagementSummary[] : [];
  const analyticsRows = Array.isArray(analyticsResult.data) ? analyticsResult.data as RawGameAnalytics[] : [];
  const customEventRows = Array.isArray(customEventsResult.data) ? customEventsResult.data as RawGameCustomEvent[] : [];
  const customEventsForGame = (gameId: string) => customEventRows
    .filter((event) => event.gameId === gameId && typeof event.eventName === "string")
    .map((event) => ({ name: event.eventName!.slice(0, 48), events30d: safeCount(event.events30d) }));
  const pendingArtworkBucket = getGameArtworkReviewBucket();
  const games = await Promise.all((gamesResult.data ?? []).map(async (game) => {
    const pendingPath = typeof game.pending_cover_object_path === "string" ? game.pending_cover_object_path : "";
    let pendingArtworkPreviewUrl: string | null = null;
    if (pendingPath) {
      const { data } = await developer.database.storage.from(pendingArtworkBucket).createSignedUrl(pendingPath, 5 * 60);
      pendingArtworkPreviewUrl = data?.signedUrl ?? null;
    }

    const versionHistory = ((versionsResult.data ?? []) as RawVersion[])
      .filter((version) => version.game_id === game.id)
      .map((version) => ({
        versionNumber: version.version_number,
        sourceType: version.source_type,
        releasedAt: version.created_at,
        launchUrl: safeGameLaunchUrl(version.launch_url, new URL(siteUrl).origin),
      }));
    const engagement = shapeEngagement(summaryRows.find((summary) => summary.gameId === game.id));
    const analytics = {
      ...shapeAnalytics(analyticsRows.find((summary) => summary.gameId === game.id)),
      customEvents: customEventsForGame(game.id),
    };
    const permission = affiliatePermissionByGameId.get(game.id);
    const affiliatePermission = permission
      ? { status: permission.revoked_at ? "revoked" as const : "active" as const, consentedAt: permission.terms_signed_at, revokedAt: permission.revoked_at }
      : { status: "not_enabled" as const, consentedAt: null, revokedAt: null };

    return {
      id: game.id,
      slug: game.slug,
      title: game.title,
      coverUrl: game.cover_url,
      developerAdsInterest: game.developer_ads_interest === true,
      affiliatePermission,
      sourceType: game.source_type,
      currentVersionNumber: game.current_version_number,
      hasPendingArtwork: Boolean(pendingPath),
      pendingArtworkPreviewUrl,
      versionHistory,
      engagement,
      analytics,
    };
  }));

  const archivedGames = (archivedGamesResult.data ?? []).map((game) => ({
    id: game.id,
    slug: game.slug,
    title: game.title,
    coverUrl: game.cover_url,
    archivedAt: game.archived_at,
    currentVersionNumber: game.current_version_number,
    engagement: shapeEngagement(summaryRows.find((summary) => summary.gameId === game.id)),
    analytics: {
      ...shapeAnalytics(analyticsRows.find((summary) => summary.gameId === game.id)),
      customEvents: customEventsForGame(game.id),
    },
    versionHistory: ((versionsResult.data ?? []) as RawVersion[])
      .filter((version) => version.game_id === game.id)
      .map((version) => ({
        versionNumber: version.version_number,
        sourceType: version.source_type,
        releasedAt: version.created_at,
        launchUrl: safeGameLaunchUrl(version.launch_url, new URL(siteUrl).origin),
      })),
  }));

  return developerJson({ games, archivedGames, submissions: submissionsResult.data ?? [] });
}
