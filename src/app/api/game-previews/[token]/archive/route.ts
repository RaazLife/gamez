import { NextResponse } from "next/server";
import { findReadyGamePreview } from "@/lib/game-preview-shares";
import { getSubmissionBucket, getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: privateNoStoreHeaders });
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const preview = await findReadyGamePreview(token);
  if (!preview) return json({ error: "This game preview link is invalid or has expired." }, 404);

  const database = getSupabaseAdmin();
  if (!database) return json({ error: "The preview service is temporarily unavailable." }, 503);
  const { data: archive, error } = await database.storage.from(getSubmissionBucket()).download(preview.object_path);
  if (error || !archive) return json({ error: "This preview build is no longer available." }, 404);

  const latestPreview = await findReadyGamePreview(token);
  if (!latestPreview || latestPreview.id !== preview.id) {
    return json({ error: "This game preview link is invalid or has expired." }, 404);
  }

  return new Response(archive.stream(), {
    headers: {
      ...privateNoStoreHeaders,
      "Content-Length": String(archive.size),
      "Content-Type": "application/zip",
      "Content-Disposition": "attachment; filename=game-preview.zip",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
