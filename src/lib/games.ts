export type GameMode = "lane" | "stack" | "memory" | "bubble";

export type GameSource = {
  type: "hosted" | "uploaded";
  url: string;
  developerName: string;
  developerUrl?: string;
};

export type GameReleaseInfo = { versionNumber: number; releasedAt: string | null };

export type Game = {
  slug: string;
  title: string;
  genre: string;
  kicker: string;
  description: string;
  longDescription: string;
  mode: GameMode | null;
  source?: GameSource;
  cover: string;
  accent: string;
  badge: string;
  playTime: string;
  controls: string;
  difficulty: string;
  emoji: string;
};

export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://gamez-psi.vercel.app";

export function getGame(slug: string, catalogue: readonly Game[]) {
  return catalogue.find((game) => game.slug === slug);
}

export function getRelatedGames(currentSlug: string, count: number, catalogue: readonly Game[]) {
  return catalogue.filter((game) => game.slug !== currentSlug).slice(0, count);
}
