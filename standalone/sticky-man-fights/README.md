# Sticky Man Fights

A standalone HTML5 arcade brawler. The ZIP entry point is `index.html` at the archive root; no build step, framework, server, or third-party JavaScript package is required.

## Controls

- Move: **A / D** or **Left / Right Arrow**
- Jump: **W**, **Up Arrow**, or **Space**
- Punch: **J** (or click/tap the arena)
- Block: hold **K**
- Touch devices: use the on-screen controls

Win each round to unlock the next of five arenas. The fifth level is a boss fight. Beating a level saves the highest unlocked arena; the best score is saved when a run ends. Progress is always kept in this browser with `localStorage`.

A static **AD SPACE · SAMPLE ONLY** placeholder appears after a level clear, after defeat before retry/level select, and after campaign completion. These result-screen intermissions demonstrate possible placements for a future provider; they do not load ads, SDKs, scripts, or tracking.

## Checkpoints and PlayThox sync

When opened directly, this build is an offline-friendly local game: its checkpoint stays in the current browser and is not sent to a server. When the build is played inside its PlayThox game page, it also supports PlayThox's version 1 save bridge. The game restores the best unlocked level and score from PlayThox, then sends a checkpoint after a level unlock or new best score. Use **Send checkpoint to PlayThox** to request a sync manually.

For cross-device saves, sign in to PlayThox before starting the game. PlayThox stores the save against this game's slug; a guest's save remains on that device. The frame receives only the game's JSON state, score, and play time—not the player's email, account ID, password, or access token. The local browser copy remains available if the bridge or cloud save is unavailable.

The bridge accepts messages only from `https://gamez-psi.vercel.app`, checks the parent window and protocol version, and echoes PlayThox's per-frame token for uploaded ZIP builds. If you host a fork of PlayThox on another origin, update `ALLOWED_GAMEZ_ORIGINS` in `game.js` to that exact trusted origin; do not use a wildcard origin. The complete partner protocol is documented in `docs/player-accounts.md`.

The save contains only the unlocked level, highest completed level, and best score; it does not resume a mid-fight position. Local progress from a browser and a PlayThox checkpoint are merged by keeping the furthest unlocked level and highest score.

## Package contents

- `index.html` — root entry point, controls, and checkpoint-sync guide
- `styles.css` — responsive standalone presentation
- `game.js` — canvas gameplay, local progress, and PlayThox save bridge
- `assets/sticky-man-fights.svg` — original game-cover artwork

The game makes no external network requests and includes no active ads, analytics, sign-in form, payments, or third-party SDKs. The visible ad-space examples are static placeholders only. The optional PlayThox integration uses `postMessage` with the PlayThox game page; it does not make a separate network request.

## Suggested listing details

- **Title:** Sticky Man Fights
- **Genre:** Action
- **Tagline:** Five levels. One very determined stick figure.
- **Description:** Punch, jump, and block your way through five neon arenas. Earn points, unlock new levels, and take on the Stick Boss in a fast arcade brawler.
- **Controls:** A/D or arrow keys to move; W, Up, or Space to jump; J to punch; hold K to block. On-screen touch controls on mobile.

To submit, choose the HTML5 ZIP option and upload this archive. Add your own developer/studio name, contact email, and website. Only submit if you have authority to submit the game and its artwork; an upload is for review and is not itself a publishing license or public listing.
