import { affiliateJson, requireAffiliateAccount } from "@/lib/affiliate-auth";
import { getAffiliateEligibleGames } from "@/lib/affiliate-games";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const affiliate = await requireAffiliateAccount();
  if (!affiliate.ok) return affiliateJson({ error: affiliate.error }, affiliate.status);

  const result = await getAffiliateEligibleGames(affiliate.database);
  if (!result.ok) {
    return affiliateJson({ error: "Eligible game records are unavailable. Apply the latest PlayThox migration and retry." }, 503);
  }

  return affiliateJson({
    games: result.games,
    note: "Only live titles with active, title-specific signed permission for affiliate distribution and external embedding are listed.",
  });
}
