import { revalidateTag } from "next/cache";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { inspectRasterArtwork, isDeveloperArtworkPath, MAX_GAME_ARTWORK_BYTES } from "@/lib/game-artwork";
import { getGameArtworkReviewBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Send a valid developer update." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Send a valid developer update." }, 400);
  }

  const values = body as Record<string, unknown>;
  const artworkPath = typeof values.artworkPath === "string" ? values.artworkPath : "";
  const hasArtworkChange = Boolean(artworkPath);
  const hasAdsChange = typeof values.developerAdsInterest === "boolean";
  if ((!hasArtworkChange && !hasAdsChange) || (values.artworkPath !== undefined && !hasArtworkChange)) {
    return developerJson({ error: "Choose a valid artwork or ad-interest update." }, 400);
  }
  if (hasArtworkChange && values.artworkRightsConfirmed !== true) {
    return developerJson({ error: "Confirm that you own or have permission to use this artwork." }, 400);
  }

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id,slug,pending_cover_object_path,cover_object_path")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .maybeSingle();

  if (gameError) return developerJson({ error: "Could not verify ownership of this game." }, 503);
  if (!game) return developerJson({ error: "This published game is not available in your developer account." }, 404);

  const update: Record<string, unknown> = {};
  let oldPendingPath: string | null = null;
  if (hasArtworkChange) {
    if (!isDeveloperArtworkPath(artworkPath, developer.user.id, id)) {
      return developerJson({ error: "This artwork upload does not belong to your verified account." }, 400);
    }

    const { data: artworkBlob, error: artworkError } = await developer.database.storage
      .from(getGameArtworkReviewBucket())
      .download(artworkPath);
    if (artworkError || !artworkBlob) return developerJson({ error: "The private artwork upload is missing or expired. Upload it again." }, 400);
    if (artworkBlob.size < 1 || artworkBlob.size > MAX_GAME_ARTWORK_BYTES) {
      return developerJson({ error: "Choose an image no larger than 5 MiB." }, 400);
    }

    const artworkType = inspectRasterArtwork(new Uint8Array(await artworkBlob.arrayBuffer()));
    const extension = artworkPath.slice(artworkPath.lastIndexOf(".") + 1).toLowerCase();
    if (!artworkType || artworkType.extension !== extension) {
      return developerJson({ error: "The file is not a supported JPEG, PNG, or WebP image." }, 400);
    }

    oldPendingPath = typeof game.pending_cover_object_path === "string" ? game.pending_cover_object_path : null;
    update.pending_cover_object_path = artworkPath;
    update.pending_cover_requested_at = new Date().toISOString();
  }

  if (hasAdsChange) {
    update.developer_ads_interest = values.developerAdsInterest;
    update.developer_ads_interest_updated_at = values.developerAdsInterest ? new Date().toISOString() : null;
  }

  const { data: updatedGame, error: updateError } = await developer.database
    .from("published_games")
    .update(update)
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .select("id")
    .maybeSingle();

  if (updateError) return developerJson({ error: "Could not save this developer update. Apply the latest PlayThox migration and retry." }, 503);
  if (!updatedGame) return developerJson({ error: "This game is no longer available in your developer account." }, 409);

  if (oldPendingPath && oldPendingPath !== artworkPath && hasArtworkChange) {
    await developer.database.storage.from(getGameArtworkReviewBucket()).remove([oldPendingPath]);
  }
  if (hasArtworkChange) revalidateTag("published-games", { expire: 0 });

  return developerJson({ ok: true, artworkReview: hasArtworkChange ? "pending" : undefined });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  const { data, error } = await developer.database.rpc("archive_published_game", {
    p_game_id: id,
    p_developer_user_id: developer.user.id,
    p_archived_by_user_id: developer.user.id,
  });
  if (error) return developerJson({ error: "Could not remove this project from the public lobby. Apply the latest PlayThox migration and retry." }, 503);
  if (!data || typeof data !== "object" || typeof data.slug !== "string") {
    return developerJson({ error: "This published game is not available in your developer account." }, 404);
  }

  revalidateTag("published-games", { expire: 0 });
  return developerJson({ ok: true, slug: data.slug });
}
