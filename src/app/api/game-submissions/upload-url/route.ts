import { randomUUID } from "node:crypto";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { getMaximumZipBytes, getSubmissionBucket, submissionsAreEnabled } from "@/lib/supabase-admin";
import { requestHasSameOrigin, verifyTurnstileToken } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }
  if (!submissionsAreEnabled()) {
    return developerJson({ error: "Game submissions are not open yet." }, 503);
  }

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);
  if (!process.env.TURNSTILE_SECRET_KEY) {
    return developerJson({ error: "The secure submission service is not configured yet." }, 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return developerJson({ error: "Please send a valid submission request." }, 400);
  }
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return developerJson({ error: "Please send a valid submission request." }, 400);
  }
  const body = rawBody as Record<string, unknown>;

  if (typeof body.website === "string" && body.website.trim()) {
    return developerJson({ error: "Please check the form and try again." }, 400);
  }

  const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
  const fileSize = typeof body.fileSize === "number" ? body.fileSize : 0;
  const token = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  const maximumBytes = getMaximumZipBytes();

  if (!/^[\w .()-]{1,120}\.zip$/i.test(fileName) || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maximumBytes) {
    return developerJson({ error: `Choose a ZIP build no larger than ${Math.floor(maximumBytes / (1024 * 1024))} MB.` }, 400);
  }
  if (!(await verifyTurnstileToken(token))) {
    return developerJson({ error: "Please complete the verification challenge and try again." }, 400);
  }

  const bucket = getSubmissionBucket();
  const objectPath = `incoming/${randomUUID()}.zip`;
  const { data, error } = await developer.database.storage.from(bucket).createSignedUploadUrl(objectPath, { upsert: false });
  if (error || !data?.token) {
    return developerJson({ error: "A secure upload could not be prepared. Please try again later." }, 503);
  }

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
    return developerJson({ error: "A secure upload could not be prepared. Please try again later." }, 503);
  }

  return developerJson({ path: objectPath, token: data.token, bucket, maximumBytes }, 201);
}
