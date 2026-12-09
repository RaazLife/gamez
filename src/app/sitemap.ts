import type { MetadataRoute } from "next";
import { games, siteUrl } from "@/lib/games";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-09T00:00:00.000Z");
  return [
    { url: siteUrl, lastModified, changeFrequency: "daily", priority: 1 },
    ...games.map((game) => ({
      url: `${siteUrl}/games/${game.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: game.slug === "neon-drift" ? 0.9 : 0.8,
    })),
  ];
}
