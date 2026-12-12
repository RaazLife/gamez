import { randomBytes, randomUUID } from "node:crypto";
import { developerJson, requireApprovedDeveloperAccount, requireDeveloperAccount } from "@/lib/developer-auth";
import { hashGamePreviewToken } from "@/lib/game-preview-shares";
import { getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function cleanTitle(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

export async function GET() {
  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { data: previews, error } = await developer.database
    .from("game_preview_shares")
    .select("id,title,created_at,expires_at")
    .eq("developer_user_id", developer.user.id)
    .eq("status", "ready")
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return developerJson({ error: "Could not load your active preview links." }, 503);
  return developerJson({
    previews: (previews ?? []).map((preview) => ({
      id: preview.id,
      title: preview.title,
      createdAt: preview.created_at,
      expiresAt: preview.expires_at,
    })),
  });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Choose a valid game build to share." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Choose a valid game build to share." }, 400);
  }
  const values = body as Record<string, unknown>;
  const title = cleanTitle(values.title);
  const fileSize = values.fileSize;
  const fileName = typeof values.fileName === "string" ? values.fileName.trim() : "";
  const maximumBytes = getMaximumZipBytes();
  if (!title || !/^[\w .()-]{1,120}\.zip$/i.test(fileName) || typeof fileSize !== "number" || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maximumBytes) {
    return developerJson({ error: `Choose a game ZIP no larger than ${Math.floor(maximumBytes / (1024 * 1024))} MB.` }, 400);
  }

  const database = developer.database;
  const bucket = getSubmissionBucket();
  const now = new Date().toISOString();
  const { data: expired, error: expiredError } = await database
    .from("game_preview_shares")
    .select("id,object_path")
    .eq("developer_user_id", developer.user.id)
    .lte("expires_at", now)
    .limit(100);
  if (expiredError) return developerJson({ error: "Could not prepare a safe preview link." }, 503);
  if (expired?.length) {
    await database.storage.from(bucket).remove(expired.map((row) => row.object_path));
    await database.from("game_preview_shares").delete().in("id", expired.map((row) => row.id));
  }

  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashGamePreviewToken(token);
  if (!tokenHash) return developerJson({ error: "Could not create a secure preview link." }, 503);
  const objectPath = `previews/${id}.zip`;
  const { data: upload, error: uploadError } = await database.storage
    .from(bucket)
    .createSignedUploadUrl(objectPath, { upsert: false });
  if (uploadError || !upload?.token) return developerJson({ error: "A private preview upload could not be prepared." }, 503);

  const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const { error: insertError } = await database.from("game_preview_shares").insert({
    id,
    developer_user_id: developer.user.id,
    token_hash: tokenHash,
    object_path: objectPath,
    title,
    status: "pending_upload",
    expires_at: expiresAt,
  });
  if (insertError) {
    await database.storage.from(bucket).remove([objectPath]);
    return developerJson({ error: "A secure preview link could not be created." }, 503);
  }

  return developerJson({
    id,
    path: objectPath,
    token: upload.token,
    previewToken: token,
    bucket,
    maximumBytes,
  }, 201);
}
