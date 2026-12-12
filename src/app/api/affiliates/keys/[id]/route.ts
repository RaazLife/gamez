import { affiliateJson, requireAffiliateAccount } from "@/lib/affiliate-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return affiliateJson({ error: "Request origin could not be verified." }, 403);

  const affiliate = await requireAffiliateAccount();
  if (!affiliate.ok) return affiliateJson({ error: affiliate.error }, affiliate.status);

  const { id } = await context.params;
  if (!idPattern.test(id)) return affiliateJson({ error: "API key not found." }, 404);

  const revokedAt = new Date().toISOString();
  const { data, error } = await affiliate.database
    .from("affiliate_api_keys")
    .update({ revoked_at: revokedAt })
    .eq("id", id)
    .eq("affiliate_user_id", affiliate.user.id)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (error) return affiliateJson({ error: "Could not revoke this API key. Please retry." }, 503);
  if (!data) return affiliateJson({ error: "API key not found or already revoked." }, 404);

  return affiliateJson({ ok: true, revokedAt });
}
