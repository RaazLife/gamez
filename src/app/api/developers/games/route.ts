import { developerJson, requireDeveloperAccount } from "@/lib/developer-auth";
import { getGameArtworkReviewBucket } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const [gamesResult, submissionsResult] = await Promise.all([
    developer.database
      .from("published_games")
      .select("id,slug,title,cover_url,pending_cover_object_path,developer_ads_interest,created_at")
      .eq("developer_user_id", developer.user.id)
      .eq("is_published", true)
      .eq("license_status", "signed")
      .order("created_at", { ascending: false })
      .limit(100),
    developer.database
      .from("game_submissions")
      .select("id,title,status,created_at")
      .eq("developer_user_id", developer.user.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (gamesResult.error || submissionsResult.error) {
    return developerJson({ error: "Could not load your developer dashboard." }, 503);
  }

  const games = await Promise.all((gamesResult.data ?? []).map(async (game) => {
    const pendingPath = typeof game.pending_cover_object_path === "string" ? game.pending_cover_object_path : "";
    let pendingArtworkPreviewUrl: string | null = null;
    if (pendingPath) {
      const { data } = await developer.database.storage
        .from(getGameArtworkReviewBucket())
        .createSignedUrl(pendingPath, 5 * 60);
      pendingArtworkPreviewUrl = data?.signedUrl ?? null;
    }

    return {
      id: game.id,
      slug: game.slug,
      title: game.title,
      coverUrl: game.cover_url,
      developerAdsInterest: game.developer_ads_interest === true,
      hasPendingArtwork: Boolean(pendingPath),
      pendingArtworkPreviewUrl,
    };
  }));

  return developerJson({ games, submissions: submissionsResult.data ?? [] });
}
