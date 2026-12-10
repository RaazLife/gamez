import { NextResponse } from "next/server";
import { findReadyGamePreview } from "@/lib/game-preview-shares";
import { getSubmissionBucket, getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const preview = await findReadyGamePreview(token);
  if (!preview) return NextResponse.json({ error: "This game preview link is invalid or has expired." }, { status: 404 });

  const database = getSupabaseAdmin();
  if (!database) return NextResponse.json({ error: "The preview service is temporarily unavailable." }, { status: 503 });
  const { data: archive, error } = await database.storage.from(getSubmissionBucket()).download(preview.object_path);
  if (error || !archive) return NextResponse.json({ error: "This preview build is no longer available." }, { status: 404 });

  return new Response(archive.stream(), {
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Length": String(archive.size),
      "Content-Type": "application/zip",
      "Content-Disposition": "attachment; filename=game-preview.zip",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
