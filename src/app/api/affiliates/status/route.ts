import { affiliateJson, requireAffiliateIdentity } from "@/lib/affiliate-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const affiliate = await requireAffiliateIdentity();
  if (!affiliate.ok) return affiliateJson({ error: affiliate.error }, affiliate.status);

  return affiliateJson({
    status: affiliate.profile.status,
    reviewerNotes: affiliate.profile.reviewerNotes,
    submittedAt: affiliate.profile.createdAt,
  });
}
