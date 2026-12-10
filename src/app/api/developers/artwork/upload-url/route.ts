import { randomUUID } from "node:crypto";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { MAX_GAME_ARTWORK_BYTES, rasterArtworkForMime } from "@/lib/game-artwork";
import { getGameArtworkReviewBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Choose a valid artwork file." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Choose a valid artwork file." }, 400);
  }

  const values = body as Record<string, unknown>;
  const gameId = typeof values.gameId === "string" ? values.gameId : "";
  const fileSize = values.fileSize;
  const artwork = rasterArtworkForMime(values.contentType);
  if (!uuidPattern.test(gameId)) {
    return developerJson({ error: "Choose a published game from your developer account." }, 400);
  }
  if (!artwork || typeof fileSize !== "number" || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > MAX_GAME_ARTWORK_BYTES) {
    return developerJson({ error: "Choose a JPEG, PNG, or WebP image no larger than 5 MiB." }, 400);
  }

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id")
    .eq("id", gameId)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .maybeSingle();
  if (gameError) return developerJson({ error: "Could not verify ownership of this game." }, 503);
  if (!game) return developerJson({ error: "This published game is not available in your developer account." }, 404);

  const path = `pending/${developer.user.id}/${gameId}/${randomUUID()}.${artwork.extension}`;
  const { data, error } = await developer.database.storage
    .from(getGameArtworkReviewBucket())
    .createSignedUploadUrl(path, { upsert: false });

  if (error || !data?.token) {
    return developerJson({ error: "A private artwork upload could not be prepared. Please retry." }, 503);
  }

  return developerJson({
    path,
    token: data.token,
    bucket: getGameArtworkReviewBucket(),
    contentType: artwork.contentType,
    maximumBytes: MAX_GAME_ARTWORK_BYTES,
  }, 201);
}
