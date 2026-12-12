# PlayThox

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

The review workflow is gated and submissions are never published automatically. Production has the PlayThox schema and buckets in place. For a fresh environment, prepare the backend and follow these steps before opening submissions:

1. Apply every migration in `supabase/migrations/` in timestamp order, including the player-session, publishing, and developer-artwork changes.
2. Add the variables from `.env.example` to the local environment and Vercel. Keep `SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, and `RESEND_API_KEY` server-only; never use a service-role key in browser code or commit a secret.
3. Configure a Cloudflare Turnstile site/secret key for the production domain and any preview domains you intend to use.
4. Configure a verified Resend sender (`GAMEZ_EMAIL_FROM`) and `RESEND_API_KEY` in production, and set `GAMEZ_ADMIN_EMAILS` to the admin recipient allowlist. Supabase Auth continues to send address-confirmation emails; PlayThox lifecycle notices cover developer-application receipts/decisions, profile changes, new game and version submissions, rollback and re-review requests, every admin review-status change, and publication/release outcomes. Email delivery is skipped until both Resend settings are present.
5. Set both `NEXT_PUBLIC_GAME_SUBMISSIONS_ENABLED` and `GAME_SUBMISSIONS_ENABLED` to `true` only after the bucket, migration, keys, and verification challenge have been tested.
6. Review every submission manually. A submitted game is not published automatically; a reviewer must separately verify rights, the build or hosted URL, attribution, and the commercial agreement before recording the signed release in `published_games`.

The submission studio supports three paths: build in the browser code editor, import an HTML5 ZIP/folder into the editor, or submit a hosted HTTPS URL. Editor and imported builds are privately packaged (ZIP upload limit 50 MiB; extracted limit 120 MiB; 300 files maximum) and linked to a verified PlayThox account while pending. Submitted ZIPs are not served as playable content during review. On publication, the server validates an approved ZIP and deploys its extracted files to the public `game-builds` static bucket on a separate Supabase HTTPS origin; no developer-supplied launch URL is required for uploaded builds. Hosted submissions continue to use their developer-supplied HTTPS URL. Games load only after the player explicitly clicks Play and run in a sandboxed iframe; top navigation and pop-ups are not granted. Uploaded builds use a stricter sandbox without same-origin privileges.

Supabase Storage deliberately returns HTML objects as plain text. For an uploaded game, the player fetches the validated root `index.html` as text, creates a `text/html` Blob URL and loads it in the sandbox, and sets the build directory as its base URL so relative assets still load from the separate static bucket. The original ZIP remains private; only approved extracted files are public. Inspect ZIP contents before extraction, reject path traversal, symlinks, oversized archives, and unexpected executables, and publish approved files only after the review gates pass. Test each title on desktop and mobile. Some games that depend on persistent storage, module CORS, or same-origin APIs may need changes to run in the stricter sandbox. Hosted and uploaded games can integrate the versioned progress SDK at `/sdk/v1.js`; it validates the PlayThox parent origin and handles the opaque sandbox token without exposing account credentials. The player provides an external-site fallback for developer-hosted games that block embedding. See the public [developer integration handbook](/developers/docs) for submission, save-sync, and monetization guidance.

Verified developers can use `/developers/dashboard` to follow submissions, claim older submissions tied to their confirmed contact email, request thumbnail changes, and review per-game performance. Reports include signed-in play starts, registered players, 30-day active players, and first-party house-promotion impressions/clicks. House-promotion metrics are not paid-ad metrics or revenue; the paid-placement interest toggle does not activate an ad or constitute a monetization agreement.

## Optional player accounts

Guest play remains available. Supported local game modes save a resumable checkpoint in the browser; players can optionally sign in to sync supported sessions with Supabase. Hosted games and uploaded builds can use the PlayThox SDK or implement the version 1 message protocol directly; uploaded builds remain in an opaque-origin sandbox and receive only the current game's progress state, never account credentials. The player dashboard at `/account` also includes game history, saved checkpoints, and profile/security settings; `/streaks` tracks private consecutive UTC play days, and `/leaderboard` ranks players who explicitly opt in by active days (handle and avatar only). Apply the migrations in `supabase/migrations/` before enabling cloud saves, streak tracking, the leaderboard, or developer tools. See [`docs/player-accounts.md`](docs/player-accounts.md) for account privacy, Auth configuration, row-level security, streak/leaderboard behavior, developer ownership, artwork review, and the bridge details.

## Real-time multiplayer rooms

Published, signed browser games can use SDK v1 to create or join cross-device rooms with eight-character invite codes, live player presence, and transient game-message broadcasts. Rooms support desktop/mobile browsers and installed PWAs, hold 2–8 players (four by default), and expire after two hours without a live member. Each player can send JSON-object messages up to 4 KiB at a maximum of 20 per second. Messages are not saved or replayed, and PlayThox does not provide authoritative simulation, anti-cheat, guaranteed delivery, or conflict resolution; validate events and make game state recoverable in your own game. Never send credentials, personal data, or trusted decisions in client messages. Native iOS/Android clients are deferred. Apply [`20261211060940_add_game_multiplayer_rooms.sql`](supabase/migrations/20261211060940_add_game_multiplayer_rooms.sql) before enabling this feature; see the [developer integration handbook](/developers/docs) for the SDK methods and browser integration example.

The dedicated PlayThox Supabase project is provisioned in `ap-south-1`; the catalogue, player-session, safe-publishing, developer-artwork, house-promotion analytics, and multiplayer-room migrations are applied, and the app's environment is configured in Vercel. Submission intake remains protected by Cloudflare Turnstile plus separate public/server flags; verify the challenge and credentials before relying on production intake. SDK v1's optional request-break integration for first-party house promotions was updated previously and remains available alongside multiplayer; it is not paid advertising. See [`docs/partner-onboarding.md`](docs/partner-onboarding.md) for the review and licensing checklist.

## Monetization

PlayThox first-party house promotions appear in a labelled strip at the bottom of the game player (including fullscreen), in the sticky desktop sidebar, and at optional SDK-requested breaks. Partner games show these placements only after an ad-free review and developer confirmation; otherwise house promotions stay off. Visible impressions and clicks are reported as separate, best-effort first-party metrics without player IDs; they are not paid-ad inventory or developer revenue. Uploaded HTML5 builds are scanned for recognized third-party ad-network markers. PlayThox removes only recognized standalone external provider script tags from HTML, reports the removal count, then scans the remaining files; ambiguous, inline, bundled, or dynamic ad code is not rewritten and still blocks submission or release. The exact first-party SDK URL `https://gamez-psi.vercel.app/sdk/v1.js` is explicitly allowlisted and preserved so developers can use checkpoint saves, multiplayer, and PlayThox house-promotion breaks; this exception does not allow third-party ad SDKs. This static scan is heuristic, and hosted URLs are not fetched, so hosted games require developer attestation and manual review. No paid ad provider, paid placement, or third-party ad script is active. The dashboard's paid-placement interest toggle is not an activation or a monetization agreement. A paid revenue-splitting and payout flow remains unavailable until a compatible web provider is approved and connected, per-game share terms are signed, and privacy/consent, payment, and compliance requirements are approved. No earnings, revenue balances, or payout details are shown or collected meanwhile. Do not inject arbitrary developer scripts into PlayThox pages.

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
