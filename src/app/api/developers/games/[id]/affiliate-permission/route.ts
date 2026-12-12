import { revalidateTag } from "next/cache";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const affiliateGameTermsVersion = "PlayThox Affiliate Distribution and External Embedding Terms v1";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Confirm the title-specific affiliate permission before continuing." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Confirm the title-specific affiliate permission before continuing." }, 400);
  }
  const values = body as Record<string, unknown>;
  if (
    values.rightsConfirmed !== true || values.termsAccepted !== true ||
    values.externalEmbedAllowed !== true || values.affiliateDistributionAllowed !== true
  ) {
    return developerJson({ error: "Confirm that you control the game rights and accept both external embedding and affiliate distribution." }, 400);
  }

  const { data: game, error: gameError } = await developer.database
    .from("published_games")
    .select("id,title")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .eq("is_published", true)
    .is("archived_at", null)
    .eq("license_status", "signed")
    .maybeSingle();
  if (gameError) return developerJson({ error: "Could not verify ownership and publication status for this game." }, 503);
  if (!game) return developerJson({ error: "Only your currently published, licensed games can be enabled for affiliate distribution." }, 404);

  const signedAt = new Date().toISOString();
  const termsReference = `${affiliateGameTermsVersion}:${game.id}`;
  const { data: permission, error: permissionError } = await developer.database
    .from("affiliate_game_permissions")
    .upsert({
      game_id: game.id,
      developer_user_id: developer.user.id,
      terms_reference: termsReference,
      terms_signed_at: signedAt,
      external_embed_allowed: true,
      affiliate_distribution_allowed: true,
      revoked_at: null,
      revoked_by_user_id: null,
      updated_at: signedAt,
    }, { onConflict: "game_id" })
    .select("game_id,terms_signed_at,revoked_at")
    .maybeSingle();
  if (permissionError || !permission) {
    return developerJson({ error: "Could not record this title-specific permission. Apply the latest PlayThox database migration and retry." }, 503);
  }

  revalidateTag("published-games", { expire: 0 });
  return developerJson({
    ok: true,
    permission: {
      status: "active",
      consentedAt: permission.terms_signed_at,
      revokedAt: permission.revoked_at,
      termsVersion: affiliateGameTermsVersion,
    },
    message: "This published game is now eligible to appear in the approved affiliate catalog. You can revoke its permission at any time.",
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid game reference." }, 400);

  const revokedAt = new Date().toISOString();
  const { data, error } = await developer.database
    .from("affiliate_game_permissions")
    .update({ revoked_at: revokedAt, revoked_by_user_id: developer.user.id, updated_at: revokedAt })
    .eq("game_id", id)
    .eq("developer_user_id", developer.user.id)
    .is("revoked_at", null)
    .select("game_id")
    .maybeSingle();
  if (error) return developerJson({ error: "Could not revoke affiliate distribution for this title. Please retry." }, 503);
  if (!data) return developerJson({ error: "No active affiliate permission was found for this game." }, 404);

  revalidateTag("published-games", { expire: 0 });
  return developerJson({ ok: true, revokedAt });
}
