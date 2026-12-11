import { revalidateTag } from "next/cache";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid game reference." }, 400);

  const { data, error } = await reviewer.database.rpc("archive_published_game", {
    p_game_id: id,
    p_developer_user_id: null,
    p_archived_by_user_id: reviewer.user.id,
  });
  if (error) return adminJson({ error: "Could not archive this project. Apply the latest PlayThox migration and retry." }, 503);
  if (!data || typeof data !== "object" || typeof data.slug !== "string") {
    return adminJson({ error: "This project is not currently published or is no longer available." }, 409);
  }

  revalidateTag("published-games", { expire: 0 });
  return adminJson({ ok: true, slug: data.slug });
}

export async function POST(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid game reference." }, 400);

  const { data, error } = await reviewer.database.rpc("restore_published_game", { p_game_id: id });
  if (error) return adminJson({ error: "Could not restore this project. Check that its signed release and approved submission are still available." }, 503);
  if (!data || typeof data !== "object" || typeof data.slug !== "string") {
    return adminJson({ error: "This archived project is not eligible to restore." }, 409);
  }

  revalidateTag("published-games", { expire: 0 });
  return adminJson({ ok: true, ...data });
}
