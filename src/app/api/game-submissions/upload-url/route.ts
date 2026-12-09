import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getMaximumZipBytes, getSubmissionBucket, getSupabaseAdmin, submissionsAreEnabled } from "@/lib/supabase-admin";
import { requestHasSameOrigin, verifyTurnstileToken } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }
  if (!submissionsAreEnabled()) {
    return NextResponse.json({ error: "Game submissions are not open yet." }, { status: 503 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase || !process.env.TURNSTILE_SECRET_KEY) {
    return NextResponse.json({ error: "The secure submission service is not configured yet." }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Please send a valid submission request." }, { status: 400 });
  }

  if (typeof body.website === "string" && body.website.trim()) {
    return NextResponse.json({ error: "Please check the form and try again." }, { status: 400 });
  }

  const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
  const fileSize = typeof body.fileSize === "number" ? body.fileSize : 0;
  const token = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  const maximumBytes = getMaximumZipBytes();

  if (!/^[\w .()-]{1,120}\.zip$/i.test(fileName) || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maximumBytes) {
    return NextResponse.json({ error: `Choose a ZIP build no larger than ${Math.floor(maximumBytes / (1024 * 1024))} MB.` }, { status: 400 });
  }
  if (!(await verifyTurnstileToken(token))) {
    return NextResponse.json({ error: "Please complete the verification challenge and try again." }, { status: 400 });
  }

  const bucket = getSubmissionBucket();
  const objectPath = `incoming/${randomUUID()}.zip`;
  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(objectPath, { upsert: false });
  if (error || !data?.token) {
    return NextResponse.json({ error: "A secure upload could not be prepared. Please try again later." }, { status: 503 });
  }

  const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const { error: ticketError } = await supabase
    .from("game_submission_upload_tickets")
    .insert({ object_path: objectPath, original_file_name: fileName, expires_at: expiresAt });

  if (ticketError) {
    return NextResponse.json({ error: "A secure upload could not be prepared. Please try again later." }, { status: 503 });
  }

  return NextResponse.json({ path: objectPath, token: data.token, bucket, maximumBytes }, { status: 201 });
}
