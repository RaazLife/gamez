import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AffiliateGameEmbed } from "@/components/affiliate-game-embed";
import { getAffiliateEmbedGame } from "@/lib/affiliate-games";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Play a game on PlayThox",
  robots: { index: false, follow: false },
};

type AffiliateEmbedPageProps = { params: Promise<{ slug: string }> };

export default async function AffiliateEmbedPage({ params }: AffiliateEmbedPageProps) {
  const { slug } = await params;
  const database = getSupabaseAdmin();
  if (!database) notFound();

  const game = await getAffiliateEmbedGame(database, slug);
  if (!game) notFound();

  return <AffiliateGameEmbed game={game} />;
}
