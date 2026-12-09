export type GameMode = "lane" | "stack" | "memory" | "bubble";

export type GameSource = {
  type: "hosted" | "uploaded";
  url: string;
  developerName: string;
  developerUrl?: string;
};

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

export const games: Game[] = [
  {
    slug: "neon-drift",
    title: "Neon Drift",
    genre: "Racing",
    kicker: "One more lap. One less crash.",
    description: "Thread the traffic and chase the glow in a tiny, fast-paced night drive.",
    longDescription: "The city is still awake, the road is all yours, and the traffic has other plans. Slide between lanes, keep your eyes up, and see how long you can hold the line. Neon Drift is a quick arcade driving game made for a two-minute break that somehow becomes five.",
    mode: "lane",
    cover: "/games/neon-drift.svg",
    accent: "#ff745e",
    badge: "TODAY'S PICK",
    playTime: "2–5 min",
    controls: "← → or A / D · touch controls",
    difficulty: "Easy to start",
    emoji: "🏎️",
  },
  {
    slug: "sundae-stack",
    title: "Sundae Stack",
    genre: "Casual",
    kicker: "A little more sprinkles, please.",
    description: "Drop each scoop just right and build a sundae taller than your lunch break.",
    longDescription: "A scoop here, a scoop there — suddenly you are running a very wobbly ice-cream tower. Time your drops, keep each layer balanced, and make room for one last cherry on top. Sundae Stack is all about finding a steady rhythm and not overthinking the next tap.",
    mode: "stack",
    cover: "/games/sundae-stack.svg",
    accent: "#f3a66c",
    badge: "QUICK PLAY",
    playTime: "1–3 min",
    controls: "Space or tap to drop",
    difficulty: "Easy to start",
    emoji: "🍨",
  },
  {
    slug: "miso-match",
    title: "Miso Match",
    genre: "Puzzle",
    kicker: "Pairs well with a quiet moment.",
    description: "Turn over the tiles, remember the little details, and find every tasty pair.",
    longDescription: "Take a breath, flip two tiles, and see what is hiding underneath. Miso Match is a cosy little memory game with a table full of familiar favourites. Find all six pairs in as few moves as you can — no timer, no pressure, just a satisfying click when things line up.",
    mode: "memory",
    cover: "/games/miso-match.svg",
    accent: "#e9b665",
    badge: "COZY PICK",
    playTime: "2–4 min",
    controls: "Tap or click to flip",
    difficulty: "Gentle",
    emoji: "🍙",
  },
  {
    slug: "bubble-garden",
    title: "Bubble Garden",
    genre: "Arcade",
    kicker: "Pop, breathe, repeat.",
    description: "A bright little burst of colour. Tap the bubbles before the garden drifts away.",
    longDescription: "The garden is full of floating colour and every bubble is yours to pop. Catch as many as you can before the last seconds run out, then jump right back in and beat your best. Bubble Garden plays beautifully with a mouse, a thumb, or a quick tap between things.",
    mode: "bubble",
    cover: "/games/bubble-garden.svg",
    accent: "#85c9ae",
    badge: "FAN FAVOURITE",
    playTime: "30 sec",
    controls: "Tap or click the bubbles",
    difficulty: "Gentle",
    emoji: "🫧",
  },
  {
    slug: "moonshot-run",
    title: "Moonshot Run",
    genre: "Arcade",
    kicker: "The moon is closer than it looks.",
    description: "Make a clean escape through a field of drifting space junk.",
    longDescription: "A little ship, three lanes, and a very large amount of space junk. Make quick, clean moves to stay in the race and find out how far your moonshot can go. The controls are easy to learn; the high score is a different story.",
    mode: "lane",
    cover: "/games/moonshot-run.svg",
    accent: "#8d8ae8",
    badge: "ARCADE CLASSIC",
    playTime: "2–5 min",
    controls: "← → or A / D · touch controls",
    difficulty: "Getting quicker",
    emoji: "🚀",
  },
  {
    slug: "noodle-dash",
    title: "Noodle Dash",
    genre: "Arcade",
    kicker: "Slurp first. Ask questions later.",
    description: "Zip between market stalls and keep your late-night noodle run alive.",
    longDescription: "The noodle shop is closing and the shortest route home is through a very busy night market. Dodge, weave, and keep your bowl safe for as long as possible. Noodle Dash is a quick reflex game with the comforting certainty that noodles are worth the effort.",
    mode: "lane",
    cover: "/games/noodle-dash.svg",
    accent: "#ef9171",
    badge: "NIGHT SHIFT",
    playTime: "2–5 min",
    controls: "← → or A / D · touch controls",
    difficulty: "Getting quicker",
    emoji: "🍜",
  },
  {
    slug: "orbit-pop",
    title: "Orbit Pop",
    genre: "Casual",
    kicker: "A tiny universe, a lot of bubbles.",
    description: "Catch the colourful little planets as they drift around your orbit.",
    longDescription: "A small solar system is passing through, one bright planet at a time. Tap the orbiting colour before it slips away and see how many you can catch in half a minute. Orbit Pop is a cheerful, low-stakes test of timing for any screen size.",
    mode: "bubble",
    cover: "/games/orbit-pop.svg",
    accent: "#8cc9f4",
    badge: "30-SECOND BREAK",
    playTime: "30 sec",
    controls: "Tap or click the planets",
    difficulty: "Gentle",
    emoji: "🪐",
  },
  {
    slug: "tiny-treasures",
    title: "Tiny Treasures",
    genre: "Puzzle",
    kicker: "Little things are easy to miss.",
    description: "Turn over the keepsakes and see how quickly you can remember where they are.",
    longDescription: "Someone left a box of tiny treasures on the table. Open two lids at a time, remember what you saw, and reunite every matching pair. There is no clock ticking, so take your time — or challenge yourself to finish in fewer turns next time.",
    mode: "memory",
    cover: "/games/tiny-treasures.svg",
    accent: "#8fb887",
    badge: "SLOW DOWN",
    playTime: "2–4 min",
    controls: "Tap or click to flip",
    difficulty: "Gentle",
    emoji: "🔎",
  },
];

export const genres = ["All games", "Arcade", "Puzzle", "Racing", "Casual"] as const;

export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://gamez-psi.vercel.app";

export function getGame(slug: string, catalogue: Game[] = games) {
  return catalogue.find((game) => game.slug === slug);
}

export function getRelatedGames(currentSlug: string, count = 3, catalogue: Game[] = games) {
  return catalogue.filter((game) => game.slug !== currentSlug).slice(0, count);
}
