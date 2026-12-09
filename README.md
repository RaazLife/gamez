# Gamez

A responsive browser-game arcade built with the Next.js App Router. The first release includes eight original game listings and four playable, self-contained mini-game modes. The partner-game pipeline supports hosted HTML5 games and ZIP builds; public submissions stay disabled until the backend and anti-bot verification are configured.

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

## Add a built-in game

Add a `Game` entry to `src/lib/games.ts`, create a matching cover illustration in `public/games/`, and select one of the built-in `GameMode` values (`lane`, `stack`, `memory`, or `bubble`). The home page, static game route, metadata, structured data, related-game links, sitemap, and category filters are generated from the catalogue.

## Partner games and review submissions

Partner entries use the same `Game` catalogue shape, with `mode: null` and a `source` of `hosted` or `uploaded`. Published partner records are read from the `published_games` table when Supabase is configured; the site falls back to its built-in catalogue if it is not.

The review workflow is deliberately closed by default. Production has the Gamez schema and buckets in place, but public intake remains closed until Turnstile is configured and verified. For a fresh environment, prepare the backend and follow these steps before opening submissions:

1. Apply `supabase/migrations/20261209010639_create_partner_game_catalog.sql` to that project.
2. Add the variables from `.env.example` to the local environment and Vercel. Keep `SUPABASE_SERVICE_ROLE_KEY` and `TURNSTILE_SECRET_KEY` server-only; never use a service-role key in browser code or commit it.
3. Configure a Cloudflare Turnstile site/secret key for the production domain and any preview domains you intend to use.
4. Set both `NEXT_PUBLIC_GAME_SUBMISSIONS_ENABLED` and `GAME_SUBMISSIONS_ENABLED` to `true` only after the bucket, migration, keys, and verification challenge have been tested.
5. Review every submission manually. A submitted game is not published automatically; a reviewer must separately verify the rights, build, launch URL, attribution, and commercial agreement before adding a record to `published_games` with `license_status = 'signed'` and `is_published = true`.

The form supports a hosted HTTPS game URL or a ZIP build (50 MiB maximum by default). ZIPs go to a private quarantine bucket through a short-lived signed upload and are not served as playable content. The public player accepts only HTTPS URLs on a different origin from Gamez. Games load only after the player explicitly clicks Play and run in a sandboxed iframe; top navigation and pop-ups are not granted. Uploaded builds use a stricter sandbox without same-origin privileges.

Do not serve unreviewed game files from the Gamez application origin. Inspect ZIP contents before extraction, reject path traversal, symlinks, oversized archives, and unexpected executables, and publish approved files only to an isolated HTTPS static origin. Set correct MIME types and test each title on desktop and mobile. Some games that depend on persistent storage, module CORS, or same-origin APIs may need changes to run in the stricter sandbox. A frame can also be blocked by its host; the player provides an external-site fallback.

The dedicated Gamez Supabase project is provisioned in `ap-south-1`, its schema migration is applied, and its environment variables are configured in Vercel. Public intake is still deliberately disabled until Cloudflare Turnstile keys are configured and the submission flags are enabled. See [`docs/partner-onboarding.md`](docs/partner-onboarding.md) for the review and licensing checklist.

## Monetization

No ad SDK is loaded and no ad slot is active yet. Choose and obtain approval from an ad provider before integrating its script, publisher/slot IDs, `ads.txt`, and consent requirements. Good initial placements are a clearly labelled unit below the game player and a low-distraction catalogue placement; avoid ads that imitate controls or interrupt play without the chosen network's supported format. Partner agreements must explicitly cover whether Gamez may monetize around or inside a game and any revenue share. Ad income depends on traffic, geography, viewability, fill, and provider terms—there is no guaranteed revenue.

## SEO foundations

- Server-rendered landing and game pages with individual titles, descriptions, canonicals, Open Graph/Twitter metadata, and game artwork.
- `VideoGame`, `CollectionPage`/`ItemList`, `WebSite`, `Organization`, and breadcrumb JSON-LD.
- Generated `sitemap.xml` and a permissive `robots.txt`.
- Published partner games enter the sitemap only after they satisfy the public catalogue policy.
- Semantic headings, descriptive internal links, accessible controls, responsive local artwork, and no heavy third-party ad script by default.
- Set `NEXT_PUBLIC_SITE_URL` to the public canonical origin before a production build. It defaults to `https://gamez-psi.vercel.app` for local previews.

SEO rankings depend on content quality, links, performance, competition, and ongoing publishing; technical SEO is a foundation, not a ranking guarantee.

## Deploy

The app is configured for Vercel. Use the repository root as the project root, the Next.js framework preset, and the default `npm run build` command. Set `NEXT_PUBLIC_SITE_URL` to the production domain so canonical URLs and structured data use the correct host.
