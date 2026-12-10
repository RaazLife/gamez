import { randomUUID } from "node:crypto";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fileNamePattern = /^[\w .()-]{1,120}\.zip$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .maybeSingle();
  if (gameError) return developerJson({ error: "Could not verify ownership of this published game." }, 503);
  if (!game) return developerJson({ error: "Choose a live game from your verified developer account." }, 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Choose a ZIP build for the version update." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Choose a ZIP build for the version update." }, 400);
  }
  const values = body as Record<string, unknown>;
  const fileName = typeof values.fileName === "string" ? values.fileName.trim() : "";
  const fileSize = values.fileSize;
  const maximumBytes = getMaximumZipBytes();
  if (!fileNamePattern.test(fileName) || typeof fileSize !== "number" || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maximumBytes) {
    return developerJson({ error: `Choose a ZIP build no larger than ${Math.floor(maximumBytes / (1024 * 1024))} MB.` }, 400);
  }

  const bucket = getSubmissionBucket();
  const objectPath = `incoming/${randomUUID()}.zip`;
  const { data, error } = await developer.database.storage
    .from(bucket)
    .createSignedUploadUrl(objectPath, { upsert: false });
  if (error || !data?.token) return developerJson({ error: "A private version upload could not be prepared. Please retry." }, 503);

  const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const { error: ticketError } = await developer.database
    .from("game_submission_upload_tickets")
    .insert({
      object_path: objectPath,
      original_file_name: fileName,
      developer_user_id: developer.user.id,
      expires_at: expiresAt,
    });
  if (ticketError) {
    await developer.database.storage.from(bucket).remove([objectPath]);
    return developerJson({ error: "A private version upload could not be prepared. Please retry." }, 503);
  }

  return developerJson({ path: objectPath, token: data.token, bucket, maximumBytes }, 201);
}
