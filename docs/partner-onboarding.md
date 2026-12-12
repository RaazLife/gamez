# PlayThox partner onboarding checklist

This is an operational checklist, not legal advice or a publishing agreement. Ask qualified counsel to prepare/review the actual license and privacy/ad disclosures for the jurisdictions you serve.

## Before a developer submits

Ask for:

- A verified PlayThox account for the developer. New submissions are associated with the signed-in account; a confirmed account may claim older submissions only when its email matches the existing contact email.
- Developer or studio name, a contact email, developer website, game title, genre, short player-facing description, controls, age guidance, and original artwork or a cleared artwork URL.
- One of three game paths: the browser code studio, an imported ZIP/folder with `index.html` at its root, or a public HTTPS game URL that permits embedding.
- A list of third-party SDKs, analytics, ads, login or payment features, external network calls, and any personal data the game collects.
- Confirmation of who owns or controls the rights and proof of authority when requested.

A checkbox on the intake form is only a screening step; it is not the publication license.

## Written rights to verify

Before publishing, obtain written permission from the actual rights holder (or an authorized representative) that clearly covers:

- The specific game, version, title, logos, screenshots, music, fonts, characters, and other assets used in the listing or build.
- The right to host or embed the game, make it available to players, and promote it on PlayThox using the approved title and artwork.
- Whether PlayThox may place advertising around the game, whether in-game ads or SDKs are permitted, and who controls those placements.
- Commercial terms: any revenue share, calculation basis, reporting, payment schedule, taxes, currency, refunds/chargebacks, and thresholds.
- Territory, term, exclusivity (if any), updates, maintenance, support contacts, takedown process, and what happens to player data or analytics when the agreement ends.
- The developer's warranties about ownership/third-party licenses, age suitability, privacy disclosures, security, and compliance with the agreed markets.

Do not copy or rehost games from other portals without explicit permission. A game's presence on another site, a downloadable ZIP, or an embed URL is not proof that PlayThox may distribute or monetize it. Check the third-party terms and the rights to every bundled asset.

## Manual review and safe release

1. Keep new listings in `pending`; never render a submission directly from the intake table.
2. For URL submissions, verify HTTPS, embedding permission, the fallback link, mobile behavior, external services, and whether the game follows the agreed terms.
3. For ZIP submissions, keep the object private during review. Inspect before extraction; reject archive path traversal, symlinks, zip bombs, unexpected executables, malicious scripts, undisclosed trackers, and content outside the site's acceptance policy. The publisher repeats structural checks before extracting: a root `index.html` is required; unsafe/hidden paths, symlinks, executable files, nested archives, malformed data, over 300 entries, files over 32 MiB, and total extracted builds over 120 MiB are rejected. The ZIP upload itself is limited to 50 MiB.
4. Do not execute an unreviewed build on the PlayThox origin. After approval, uploaded ZIPs are extracted to a unique release path in the public `game-builds` bucket on Supabase's separate HTTPS storage origin. The submitted ZIP remains private in `game-submissions`. Supabase serves HTML objects as plain text, so the player fetches only the root `index.html`, creates a `text/html` Blob URL, and opens it in an opaque-origin sandbox; the injected base URL keeps relative assets pointed at that same release directory. Verify the generated preview works on desktop and mobile. Do not grant `allow-top-navigation`, pop-ups, or same-origin privileges to uploaded builds.
5. Confirm the separate signed agreement, attribution, license state, public launch URL or generated ZIP launch, description, age guidance, and final preview. Reviewer approval alone is not publication. For a public release, use the private admin dashboard's separate **Set up publishing** action on an approved submission; hosted submissions need a public HTTPS URL on a separate origin, while uploaded submissions use the generated static-host URL and need no developer-supplied launch URL. Record an internal agreement reference and signed date, complete the hosting review notes, and confirm both release safeguards. The server requires an approved submission, retains HTTPS/origin and ZIP-safety checks, and records the agreement/hosting audit details before setting `license_status = 'signed'` and `is_published = true`.
6. Keep a contact and takedown process. If a rights dispute or security issue is reported, disable the published row and remove/disable the build while investigating.

Verified developers may request thumbnail changes for their own published games in `/developers/dashboard`. New JPEG, PNG, and WebP art (up to 5 MiB) is held in the private `game-artwork-review` bucket; reviewers must approve it before the asset is copied to the public `game-artwork` bucket. The current cover stays live until approval. This is a manual content/rights check, not an automated malware or image-safety scan.

The initial schema provides a private submission queue and public table policy for licensed, published games. It does not replace a reviewer or automate malware/archive analysis. Supabase dashboard access should remain limited to trusted reviewers; never expose its service-role key.

## Cross-device browser multiplayer

The PlayThox SDK v1 multiplayer API supports browser and PWA rooms across desktop and mobile devices. Native iOS/Android SDKs are deferred. Only a currently published game with a signed agreement can create or join a room. Rooms use an eight-character invite code, support 2–8 players, track presence through Supabase Realtime, and relay transient game messages (4 KiB maximum, 20 per second per player). They are temporary and expire after two hours without a live member.

The server stores room/member capability records behind service-role-only database access and hashes bearer tokens at rest. A random high-entropy Realtime topic remains inside the PlayThox parent frame; the game receives only its public room summary and the messages it sends/receives. Uploaded games remain in the opaque-origin sandbox and use the existing per-frame bridge token. Room names are optional and limited to 24 characters. Do not add player emails, account IDs, credentials, or other personal data to display names or game messages.

This API is a transport and presence layer, not a trusted or authoritative game server. It does not implement matchmaking, persistent message history, guaranteed delivery, host authority, anti-cheat, or conflict resolution. Developers must validate every incoming message, rate-limit their own game logic as needed, and design reconnect/state-resynchronization behavior. Test a hosted and uploaded game on desktop and mobile, join from separate devices, verify full/expired/wrong-game failures, leave/rejoin, and test browser background/resume. Do not grant uploaded frames same-origin privileges.

Before enabling the feature, apply `supabase/migrations/20261211060940_add_game_multiplayer_rooms.sql`, verify the Realtime service is healthy, and confirm the anonymous Realtime role has only the room-topic policies introduced by this migration (no direct reads of room/member tables). SDK v1's first-party house-promotion `ads.requestBreak()` integration was updated in the prior release and remains available; multiplayer does not activate paid ads, revenue share, or payouts.

## House promotions, paid ads, and monetization

PlayThox first-party house promotions appear in a labelled strip at the bottom of each game player (including fullscreen), in a sticky large-screen sidebar, and through optional SDK-requested breaks. They promote other PlayThox games; first-party impressions and clicks are reported separately from paid advertising, and they never create developer revenue. Each event stores only a random deduplication ID, promoted game, placement, event kind, and timestamp—never a player ID, IP address, or user-agent string.

Uploaded HTML5 ZIPs are statically scanned for recognized third-party ad-network signatures in HTML, JavaScript, CSS, and configuration files before a new submission, version update, rollback copy, or release. PlayThox removes only standalone external `<script src="…">` tags whose URLs match a recognized ad-provider host, reports the count, and scans the sanitized files again. The exact first-party SDK URL `https://gamez-psi.vercel.app/sdk/v1.js` is explicitly allowlisted and preserved through every uploaded-build sanitization step; this one versioned URL supports checkpoint saves, cross-device multiplayer, and cooperative PlayThox house-promotion breaks. The exception does not allow third-party ad SDKs. Script tags with inline bodies, bundled SDKs, inline ad code, dynamic loaders, and ambiguous integrations are not rewritten; remaining findings block submission or release and must be removed by the developer. The static signature scan is a useful filter, not a guarantee against custom, obfuscated, or dynamically loaded ads. Hosted URLs are not downloaded or scanned; developers must confirm that external ad scripts are removed, and reviewers must manually inspect the hosted experience. House promotions remain disabled for partner games until an admin has manually reviewed the ad-free release and the developer has confirmed the policy. For a cooperative PlayThox house-promotion break, developers can call `gamez.ads.requestBreak()` at a natural pause, pause their own game first, and resume after the promise settles.

No third-party paid-ad provider, paid inventory, or provider script is active. Start.io's compatibility with these browser placements remains unverified; house inventory must never be labelled or reported as Start.io. AdSense remains a possible future option only after publisher approval. Before enabling any paid provider:

- Verify that the provider officially supports this web/PWA format, games, placements, consent flow, and target regions; complete publisher approval and obtain approved site/slot identifiers.
- Review its game-content policies, publish `ads.txt` if required, and configure privacy/consent and reporting for the applicable regions.
- Keep placements visibly labelled and separate from game controls. Use fullscreen breaks only with explicit game cooperation and a provider-supported web implementation.
- Sign title-specific terms covering placement rights, the agreed revenue-split percentage and calculation basis, reporting, currency, payment schedule, thresholds, tax, refunds/chargebacks, and takedowns.
- Select and approve a compliant payout method and the required developer payment/tax onboarding. Reconcile provider statements against the signed per-game split before recording payable balances or marking a payout paid.
- Test the provider, consent, performance, mobile layout, reporting, and payout reconciliation before enabling traffic.

Until those gates are complete, do not show estimated earnings or payout balances, collect payout details, or claim that house promotions generate income. Revenue is not guaranteed and depends on provider statements, consent, demand, and the signed terms.
