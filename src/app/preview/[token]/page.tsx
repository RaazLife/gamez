import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedGamePreview } from "@/components/shared-game-preview";
import { findReadyGamePreview } from "@/lib/game-preview-shares";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Shared game preview",
  description: "A sandboxed HTML5 game preview shared from the PlayThox builder.",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default async function SharedPreviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preview = await findReadyGamePreview(token);
  if (!preview) notFound();

  return <SharedGamePreview title={preview.title} token={token} expiresAt={preview.expires_at} />;
}
