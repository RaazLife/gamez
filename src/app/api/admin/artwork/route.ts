import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { inspectRasterArtwork, MAX_GAME_ARTWORK_BYTES } from "@/lib/game-artwork";
import { getGameArtworkBucket, getGameArtworkReviewBucket } from "@/lib/supabase-admin";
import { safeHttpsUrl } from "@/lib/game-source";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }

  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send an artwork review decision." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send an artwork review decision." }, 400);
  }

  const values = body as Record<string, unknown>;
  const id = typeof values.id === "string" ? values.id : "";
  const decision = values.decision;
  if (!uuidPattern.test(id) || (decision !== "approve" && decision !== "reject")) {
    return adminJson({ error: "Choose a valid artwork request and decision." }, 400);
  }

  const { data: game, error: gameError } = await reviewer.database
    .from("published_games")
    .select("id,slug,title,cover_object_path,pending_cover_object_path,is_published,license_status")
    .eq("id", id)
    .not("pending_cover_object_path", "is", null)
    .maybeSingle();

  if (gameError) return adminJson({ error: "Could not load the artwork request." }, 503);
  if (!game || typeof game.pending_cover_object_path !== "string") {
    return adminJson({ error: "This artwork request is no longer pending. Refresh the reviewer dashboard." }, 409);
  }

  const pendingPath = game.pending_cover_object_path;
  if (decision === "reject") {
    const { data, error } = await reviewer.database
      .from("published_games")
      .update({ pending_cover_object_path: null, pending_cover_requested_at: null })
      .eq("id", id)
      .eq("pending_cover_object_path", pendingPath)
      .select("id")
      .maybeSingle();

    if (error) return adminJson({ error: "Could not reject this artwork request." }, 503);
    if (!data) return adminJson({ error: "This artwork request changed while it was being reviewed. Refresh and retry." }, 409);
    await reviewer.database.storage.from(getGameArtworkReviewBucket()).remove([pendingPath]);
    return adminJson({ result: "rejected", title: game.title });
  }

  if (game.is_published !== true || game.license_status !== "signed") {
    return adminJson({ error: "Artwork can be approved only while the game remains published under a signed license. Reject the pending request instead." }, 409);
  }

  const { data: reviewBucket, error: reviewBucketError } = await reviewer.database.storage.getBucket(getGameArtworkReviewBucket());
  const { data: publicBucket, error: publicBucketError } = await reviewer.database.storage.getBucket(getGameArtworkBucket());
  if (reviewBucketError || !reviewBucket || reviewBucket.public || publicBucketError || !publicBucket?.public) {
    return adminJson({ error: "Private review storage and public approved-art storage are not configured safely." }, 503);
  }

  const { data: imageBlob, error: downloadError } = await reviewer.database.storage
    .from(getGameArtworkReviewBucket())
    .download(pendingPath);
  if (downloadError || !imageBlob || imageBlob.size < 1 || imageBlob.size > MAX_GAME_ARTWORK_BYTES) {
    return adminJson({ error: "The private artwork could not be verified. Reject it or ask the developer to upload it again." }, 503);
  }

  const imageBytes = new Uint8Array(await imageBlob.arrayBuffer());
  const imageType = inspectRasterArtwork(imageBytes);
  const extension = pendingPath.slice(pendingPath.lastIndexOf(".") + 1).toLowerCase();
  if (!imageType || imageType.extension !== extension) {
    return adminJson({ error: "The artwork file is not a valid JPEG, PNG, or WebP image." }, 400);
  }

  const approvedPath = `covers/${game.slug}/${randomUUID()}.${imageType.extension}`;
  const { error: uploadError } = await reviewer.database.storage
    .from(getGameArtworkBucket())
    .upload(approvedPath, imageBytes, {
      cacheControl: "31536000",
      contentType: imageType.contentType,
      upsert: false,
    });

  if (uploadError) return adminJson({ error: "Could not move approved artwork into public game storage." }, 503);

  const publicUrl = safeHttpsUrl(
    reviewer.database.storage.from(getGameArtworkBucket()).getPublicUrl(approvedPath).data.publicUrl,
  );
  if (!publicUrl) {
    await reviewer.database.storage.from(getGameArtworkBucket()).remove([approvedPath]);
    return adminJson({ error: "The approved artwork URL could not be verified as safe HTTPS." }, 503);
  }

  const { data: updatedGame, error: updateError } = await reviewer.database
    .from("published_games")
    .update({
      cover_url: publicUrl,
      cover_object_path: approvedPath,
      pending_cover_object_path: null,
      pending_cover_requested_at: null,
    })
    .eq("id", id)
    .eq("pending_cover_object_path", pendingPath)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .select("id,title,slug")
    .maybeSingle();

  if (updateError || !updatedGame) {
    await reviewer.database.storage.from(getGameArtworkBucket()).remove([approvedPath]);
    return adminJson({ error: "The artwork request changed while it was being reviewed. Refresh the queue and retry." }, updateError ? 503 : 409);
  }

  await reviewer.database.storage.from(getGameArtworkReviewBucket()).remove([pendingPath]);
  const oldPublicPath = typeof game.cover_object_path === "string" ? game.cover_object_path : "";
  if (oldPublicPath && oldPublicPath !== approvedPath) {
    await reviewer.database.storage.from(getGameArtworkBucket()).remove([oldPublicPath]);
  }
  revalidateTag("published-games", { expire: 0 });
  return adminJson({ result: "approved", title: updatedGame.title, slug: updatedGame.slug });
}
