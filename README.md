# Gamez

A responsive browser-game arcade built with the Next.js App Router. The public lobby is populated only by partner games that have completed review, safe hosting, a signed publishing agreement, and an explicit publication step. If none are published, the catalogue stays empty rather than showing built-in demos. The partner-game pipeline supports hosted HTML5 games and ZIP builds.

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

## Game rendering modes

The client player includes a few self-contained modes (`lane`, `stack`, `memory`, and `bubble`) for first-party development and testing. They are not added to the public catalogue automatically. Public game routes, metadata, related-game links, category filters, and sitemap entries are derived only from live published partner records.

## Partner games and review submissions

Partner records are read only from the `published_games` table when Supabase is configured and must have both `is_published = true` and `license_status = 'signed'`. There is no built-in catalogue fallback; missing configuration or an empty publication table produces an empty lobby.

The review workflow is deliberately closed by default. Production has the Gamez schema and buckets in place, but public intake remains closed until Turnstile is configured and verified. For a fresh environment, prepare the backend and follow these steps before opening submissions:

1. Apply `supabase/migrations/20261209010639_create_partner_game_catalog.sql` to that project.
2. Add the variables from `.env.example` to the local environment and Vercel. Keep `SUPABASE_SERVICE_ROLE_KEY` and `TURNSTILE_SECRET_KEY` server-only; never use a service-role key in browser code or commit it.
3. Configure a Cloudflare Turnstile site/secret key for the production domain and any preview domains you intend to use.
4. Set both `NEXT_PUBLIC_GAME_SUBMISSIONS_ENABLED` and `GAME_SUBMISSIONS_ENABLED` to `true` only after the bucket, migration, keys, and verification challenge have been tested.
5. Review every submission manually. A submitted game is not published automatically; a reviewer must separately verify rights, the build or hosted URL, attribution, and the commercial agreement before recording the signed release in `published_games`.

The form supports a hosted HTTPS game URL or an HTML5 ZIP build (50 MiB maximum by default). ZIPs go to a private quarantine bucket through a short-lived signed upload and are not served as playable content during review. On publication, the server validates an approved ZIP and deploys its extracted files to the public `game-builds` static bucket on a separate Supabase HTTPS origin; no developer-supplied launch URL is required for uploaded builds. Hosted submissions continue to use their developer-supplied HTTPS URL. Games load only after the player explicitly clicks Play and run in a sandboxed iframe; top navigation and pop-ups are not granted. Uploaded builds use a stricter sandbox without same-origin privileges.

Supabase Storage deliberately returns HTML objects as plain text. For an uploaded game, the player fetches the validated root `index.html` as text, creates a `text/html` Blob URL and loads it in the sandbox, and sets the build directory as its base URL so relative assets still load from the separate static bucket. The original ZIP remains private; only approved extracted files are public. Inspect ZIP contents before extraction, reject path traversal, symlinks, oversized archives, and unexpected executables, and publish approved files only after the review gates pass. Test each title on desktop and mobile. Some games that depend on persistent storage, module CORS, or same-origin APIs may need changes to run in the stricter sandbox. The player provides an external-site fallback for developer-hosted games that block embedding.

## Optional player accounts

Guest play remains available. Supported local game modes save a resumable checkpoint in the browser; players can optionally sign in to sync supported sessions with Supabase. Hosted games may implement the Gamez save bridge, while uploaded builds stay in an opaque-origin sandbox and do not receive account state. Apply the player-session migrations in `supabase/migrations/` before enabling cloud saves. See [`docs/player-accounts.md`](docs/player-accounts.md) for Auth configuration, row-level security, and the hosted-game message protocol.

The dedicated Gamez Supabase project is provisioned in `ap-south-1`, its catalogue/review schema migration is applied, and its environment variables are configured in Vercel. Public intake is still deliberately disabled until Cloudflare Turnstile keys are configured and the submission flags are enabled. See [`docs/partner-onboarding.md`](docs/partner-onboarding.md) for the review and licensing checklist.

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
