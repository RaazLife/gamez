import type { Metadata } from "next";
import { HomeHub } from "@/components/home-hub";
import { games, siteUrl } from "@/lib/games";

export const metadata: Metadata = {
  title: "Free Online Games — Play in Your Browser",
  description:
    "Explore free online arcade, puzzle, racing and casual games on Gamez. Pick a game, play on any screen, and skip the downloads.",
  alternates: { canonical: "/" },
};

const homeStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: siteUrl,
      name: "Gamez",
      description: "A little arcade for the in-between: free browser games for quick breaks.",
      inLanguage: "en",
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      name: "Gamez",
      url: siteUrl,
      logo: `${siteUrl}/brand-mark.svg`,
    },
    {
      "@type": "CollectionPage",
      "@id": `${siteUrl}/#arcade`,
      name: "Free online games on Gamez",
      url: siteUrl,
      isPartOf: { "@id": `${siteUrl}/#website` },
      mainEntity: {
        "@type": "ItemList",
        itemListOrder: "https://schema.org/ItemListOrderAscending",
        numberOfItems: games.length,
        itemListElement: games.map((game, index) => ({
          "@type": "ListItem",
          position: index + 1,
          item: {
            "@type": "VideoGame",
            name: game.title,
            url: `${siteUrl}/games/${game.slug}`,
            image: `${siteUrl}${game.cover}`,
            genre: game.genre,
            gamePlatform: "Web browser",
          },
        })),
      },
    },
  ],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homeStructuredData).replace(/</g, "\\u003c") }}
      />
      <HomeHub />
    </>
  );
}
