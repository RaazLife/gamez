import type { MetadataRoute } from "next";
import { getPublishedGames } from "@/lib/catalog";
import { siteUrl } from "@/lib/games";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalogue = await getPublishedGames();
  const lastModified = new Date("2026-12-09T00:00:00.000Z");
  return [
    { url: siteUrl, lastModified, changeFrequency: "daily", priority: 1 },
    ...catalogue.map((game) => ({
      url: `${siteUrl}/games/${game.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: game.slug === "neon-drift" ? 0.9 : 0.8,
    })),
  ];
}
