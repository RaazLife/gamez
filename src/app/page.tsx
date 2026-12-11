import type { Metadata } from "next";
import { HomeHub } from "@/components/home-hub";
import { getPublicGameDiscoveryStats, getPublishedGames } from "@/lib/catalog";
import { siteUrl } from "@/lib/games";

export const metadata: Metadata = {
  title: "Free Online Games — Play in Your Browser",
  description:
    "Explore free online arcade, puzzle, racing and casual games on PlayThox. Pick a game, play on any screen, and skip the downloads.",
  alternates: { canonical: "/" },
};

export const revalidate = 300;

export default async function HomePage() {
  const [catalogue, discoveryStats] = await Promise.all([getPublishedGames(), getPublicGameDiscoveryStats()]);
  const homeStructuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: "PlayThox",
        description: "A little arcade for the in-between: free browser games for quick breaks.",
        inLanguage: "en",
      },
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "PlayThox",
        url: siteUrl,
        logo: `${siteUrl}/brand-mark.svg`,
      },
      {
        "@type": "CollectionPage",
        "@id": `${siteUrl}/#arcade`,
        name: "Free online games on PlayThox",
        url: siteUrl,
        isPartOf: { "@id": `${siteUrl}/#website` },
        mainEntity: {
          "@type": "ItemList",
          itemListOrder: "https://schema.org/ItemListOrderAscending",
          numberOfItems: catalogue.length,
          itemListElement: catalogue.map((game, index) => ({
            "@type": "ListItem",
            position: index + 1,
            item: {
              "@type": "VideoGame",
              name: game.title,
              url: `${siteUrl}/games/${game.slug}`,
              image: new URL(game.cover, siteUrl).toString(),
              genre: game.genre,
              gamePlatform: "Web browser",
              ...(game.source ? { author: { "@type": "Organization", name: game.source.developerName } } : {}),
            },
          })),
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homeStructuredData).replace(/</g, "\\u003c") }}
      />
      <HomeHub catalogue={catalogue} discoveryStats={discoveryStats} />
    </>
  );
}
