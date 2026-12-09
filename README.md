# Gamez

A responsive browser-game arcade built with the Next.js App Router. The first release includes eight game pages and four playable, self-contained mini-game modes—no game embeds, downloads, accounts, or third-party image services required.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The project targets Next.js 16 and React 19.

## Checks

```bash
npm run typecheck
npm run lint
npm run build
```

## Add a game

Add a `Game` entry to `src/lib/games.ts`, create a matching cover illustration in `public/games/`, and select one of the built-in `GameMode` values (`lane`, `stack`, `memory`, or `bubble`). The home page, static game route, metadata, structured data, related-game links, sitemap, and category filter are generated from that catalogue.

## SEO foundations

- Server-rendered landing and game pages with individual titles, descriptions, canonicals, Open Graph/Twitter metadata, and game artwork.
- `VideoGame`, `CollectionPage`/`ItemList`, `WebSite`, `Organization`, and breadcrumb JSON-LD.
- Generated `sitemap.xml` and a permissive `robots.txt`.
- Semantic headings, descriptive internal links, accessible controls, responsive local artwork, and no heavy third-party script in the initial page.
- Set `NEXT_PUBLIC_SITE_URL` to the public canonical origin before a production build. It defaults to `https://gamez-raazlifes-projects.vercel.app` for local previews.

SEO rankings depend on content quality, links, performance, competition, and ongoing publishing; technical SEO is a foundation, not a ranking guarantee.

## Deploy

The app is configured for Vercel. Use the repository root as the project root, the Next.js framework preset, and the default `npm run build` command. Set `NEXT_PUBLIC_SITE_URL` to the production domain so canonical URLs and structured data use the correct host.
