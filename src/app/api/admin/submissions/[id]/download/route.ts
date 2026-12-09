import { NextResponse } from "next/server";
import { adminJson, adminResponseHeaders, requireAdmin } from "@/lib/admin-auth";
import { getSubmissionBucket } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f-]{36}\.zip$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid submission reference." }, 400);

  const { data: submission, error } = await reviewer.database
    .from("game_submissions")
    .select("source_type,build_object_path,uploaded_file_name")
    .eq("id", id)
    .maybeSingle();

  if (error) return adminJson({ error: "Could not load this submission." }, 503);
  if (!submission || submission.source_type !== "uploaded" || !submission.build_object_path) {
    return adminJson({ error: "No uploaded ZIP is attached to this submission." }, 404);
  }
  if (!incomingZipPattern.test(submission.build_object_path)) {
    return adminJson({ error: "The stored build path is invalid." }, 400);
  }

  const requestedName = typeof submission.uploaded_file_name === "string" ? submission.uploaded_file_name : "game-build.zip";
  const downloadName = requestedName.replace(/[^\w .()-]/g, "_").slice(0, 120);
  const { data: signedFile, error: signedUrlError } = await reviewer.database.storage
    .from(getSubmissionBucket())
    .createSignedUrl(submission.build_object_path, 60, { download: downloadName || "game-build.zip" });

  if (signedUrlError || !signedFile?.signedUrl) {
    return adminJson({ error: "Could not create a temporary private download." }, 503);
  }

  const response = NextResponse.redirect(signedFile.signedUrl, 302);
  for (const [name, value] of Object.entries(adminResponseHeaders)) response.headers.set(name, value);
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
