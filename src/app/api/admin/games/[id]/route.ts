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

export async function PATCH(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) return adminJson({ error: "Request origin could not be verified." }, 403);
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid game reference." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send a valid house-promotion qualification review." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send a valid house-promotion qualification review." }, 400);
  }

  const values = body as Record<string, unknown>;
  const eligible = values.housePromotionEligible;
  const confirmedNoThirdPartyAds = values.confirmedNoThirdPartyAds;
  const reviewNotes = typeof values.reviewNotes === "string" ? values.reviewNotes.trim() : "";
  if (typeof eligible !== "boolean" || reviewNotes.length < 20 || reviewNotes.length > 1000) {
    return adminJson({ error: "Choose whether the game qualifies and record 20–1,000 characters of review notes." }, 400);
  }
  if (eligible && confirmedNoThirdPartyAds !== true) {
    return adminJson({ error: "Confirm that this game's current release contains no third-party ads before enabling PlayThox house promotions." }, 400);
  }

  const { data: currentGame, error: currentGameError } = await reviewer.database
    .from("published_games")
    .select("current_version_number,current_release_ads_policy_confirmed")
    .eq("id", id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .maybeSingle();
  if (currentGameError) return adminJson({ error: "Could not verify the current game release for house-promotion review. Apply the latest PlayThox migration and retry." }, 503);
  if (!currentGame) return adminJson({ error: "Only a live, signed game can be qualified for house promotions." }, 409);
  if (eligible && currentGame.current_release_ads_policy_confirmed !== true) {
    return adminJson({ error: "The developer must confirm the ad-free policy for the current release before PlayThox house promotions can be enabled." }, 409);
  }

  const { data: game, error: updateError } = await reviewer.database
    .from("published_games")
    .update({
      house_promotion_eligible: eligible,
      house_promotion_eligibility_reviewed_at: new Date().toISOString(),
      house_promotion_eligibility_reviewed_by: reviewer.user.id,
      house_promotion_eligibility_review_notes: reviewNotes,
    })
    .eq("id", id)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .is("archived_at", null)
    .eq("current_version_number", currentGame.current_version_number)
    .eq("current_release_ads_policy_confirmed", eligible ? true : currentGame.current_release_ads_policy_confirmed)
    .select("id,slug,title,house_promotion_eligible,house_promotion_eligibility_reviewed_at")
    .maybeSingle();
  if (updateError) return adminJson({ error: "Could not save this house-promotion qualification review. Apply the latest PlayThox migration and retry." }, 503);
  if (!game) return adminJson({ error: "The current game release changed during review. Refresh and review the latest version before qualifying it." }, 409);

  revalidateTag("published-games", { expire: 0 });
  return adminJson({ ok: true, ...game });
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
