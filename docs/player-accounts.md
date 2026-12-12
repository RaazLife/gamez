# Player accounts, saved progress, and developer accounts

Players can always start games as guests. Guest checkpoints stay in the current browser; signing in with a PlayThox account syncs supported sessions through Supabase. The same verified PlayThox account can open `/developers/dashboard` to manage its own approved titles. Account email/password authentication is handled by Supabase Auth; PlayThox never receives or stores the password itself.

## Player dashboard, streaks, and leaderboard

`/account` is the player dashboard for profile details, authentication activity, game history, and cloud checkpoints. Its responsive sidebar links to the public `/leaderboard` and private `/streaks` pages, as well as activity, saved progress, profile settings, security, and sign-out.

A streak day is recorded when a confirmed player account launches a game. Guest play is not attached to an account and does not count. Days use the server-recorded UTC date, with one active day per account per UTC calendar day; current and best streaks are computed from those distinct dates. New daily tracking starts when `20261212032501_add_player_streaks_and_public_leaderboard.sql` is applied; older aggregate activity is not backfilled into invented daily history.

The public leaderboard ranks opted-in players by distinct tracked active days (ties share a rank). Visibility is off by default. A player must enable “Show me on the public leaderboard” and save the profile. Only the selected public handle, preset avatar, active-day total, and rank are returned; email, full name, country, phone, account ID, and sign-in metadata remain private. The board is an activity summary, not a verified competitive score or prize ranking.

## Supabase setup

1. Apply the migrations in `supabase/migrations/`, including the player-session and developer-artwork migrations.
2. Confirm the app has `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` set. These are public client credentials; never expose `SUPABASE_SERVICE_ROLE_KEY` in browser code.
3. In Supabase Auth, configure the production site URL and allowed redirect URLs. Keep email confirmation enabled for developer ownership; the current account UI does not yet provide a self-service password-recovery flow, so configure and test recovery links separately before inviting users.
4. Redeploy after changing environment variables. Players can still play as guests when Auth or cloud saves are not configured.

The `player_game_sessions` table is protected by row-level security: an authenticated player can read, write, and delete only rows whose `user_id` matches `auth.uid()`. Anonymous access is revoked. The app writes through the public/anon client, not a service-role key. State must be a JSON object no larger than 48 KiB in the client; the database has a 64 KiB limit.

## Developer account and ownership

- The developer dashboard uses the same PlayThox account as player saves. A confirmed email is required for developer APIs and new submissions.
- New submissions are associated with the authenticated user ID but remain private and pending. Reviewer approval, a signed agreement, and the separate publication action are still required.
- Older submissions can be linked only after signing into a confirmed account whose email exactly matches the contact email recorded on those submissions. A claim never takes ownership away from another account.
- A developer can request a new thumbnail only for a published game linked to their account. JPEG, PNG, and WebP files up to 5 MiB are uploaded to a private review bucket. The public thumbnail does not change until an allowlisted reviewer approves it. The current public artwork remains live while a change is pending.
- The developer dashboard reports per-game signed-in play starts, registered players, and 30-day active players. It also reports first-party PlayThox house-promotion impressions and clicks; the event records contain no player ID, IP address, or user-agent field and do not represent paid ads or revenue. Developers can register interest in future paid placements, but that signal does not activate a provider, slot, revenue share, or payout. The optional SDK ad-break API requests only PlayThox house promotions. A paid revenue split and payout path remains off until a compatible web provider is approved, title-specific terms are signed, and payment/compliance setup is approved.
- Project deletion in the dashboard is a reversible archive: it unpublishes the listing and stops PlayThox launches while retaining its static build, submission/review history, artwork, account checkpoints, and guest-device checkpoints. Admins can restore it; archive never purges saves. There is no permanent-removal action in this flow.

## Game state and saved sessions

First-party game modes checkpoint their state automatically. Hosted partner games and uploaded ZIP builds can save through the PlayThox message bridge below; the developer must implement it. Put game-specific data such as levels, coins, unlocked items, or campaign progress in the JSON `state` object. Optional non-negative score and played-time totals are stored separately. Save at meaningful checkpoints, not every animation frame.

PlayThox scopes each save to the published game's slug. A frame cannot select another game's record. Game state is untrusted game data: do not include personal data, credentials, payment data, or secrets. PlayThox never sends a player email, user ID, password, or Supabase token to a game frame. A player can resume or clear a save from the account panel.

### Recommended browser SDK

For a new game, load the versioned PlayThox SDK from your game HTML:

```html
<script src="https://gamez-psi.vercel.app/sdk/v1.js"></script>
<script src="./game.js" defer></script>
```

This exact first-party SDK URL is explicitly allowlisted and preserved by uploaded-build ad scanning. The exception is limited to this versioned PlayThox URL; third-party ad-network scripts remain disallowed. It provides optional checkpoint saves, cross-device multiplayer, and cooperative PlayThox house-promotion breaks.

Then connect after your game engine is ready. Replace `restoreProgress`, `level`, `coins`, `score`, and `playedSeconds` with your own game's functions and fields:

```js
const gamez = window.GamezSDK?.connect({
  gamezOrigin: "https://gamez-psi.vercel.app",
  onRestore({ state }) {
    if (state) game.restoreProgress(state);
  },
});

function saveCheckpoint() {
  gamez?.save(
    { level: game.level, coins: game.coins },
    { score: game.score, playedSeconds: game.playedSeconds }
  );
}

async function offerHouseBreakAtLevelEnd() {
  game.pause();
  await gamez?.ads?.requestBreak({ placement: "level-end" });
  game.resume();
}
```

The ad-break request is optional and cooperative: pause only at a natural stopping point and resume after the promise settles. Supported placements are `level-end`, `pause`, and `user-requested`; the result is `{ status: "shown" | "unavailable" }`. Today it can show only a first-party PlayThox game promotion, auto-closes after 12 seconds, and does not create paid impressions or developer earnings.

`onRestore` receives `state: null` when no checkpoint exists. It may return a promise; SDK v1 sends the ready acknowledgement after the restore completes. Call `save` at meaningful checkpoints, not every frame. A return value of `true` means the message was posted to the PlayThox parent, not that a cloud write was confirmed. The SDK checks the configured exact PlayThox origin and carries the uploaded build's per-frame token internally. It does not add `allow-same-origin`, expose credentials, or replace the direct protocol below. The public walkthrough is at `/developers/docs` and the script is served at `/sdk/v1.js`.

### Hosted-game message protocol, version 1

For hosted games, the parent accepts messages only from that game's configured frame window and exact HTTPS origin. The iframe receives a `gamez:session:restore` message after it loads and again when a player explicitly resumes a checkpoint. Use the production PlayThox origin (and explicitly allow a separate test origin when testing); never use `"*"` as the hosted game's reply target.

```js
const allowedGamezOrigin = "https://gamez-psi.vercel.app";
let gamezOrigin = "";

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== allowedGamezOrigin) return;
  const message = event.data;
  if (!message || message.channel !== "gamez") return;
  if (message.type !== "gamez:session:restore" || message.version !== 1) return;

  gamezOrigin = event.origin;
  const savedState = message.state; // null when there is no prior save
  // Restore only state fields your game recognizes.
  window.parent.postMessage(
    { channel: "gamez", type: "gamez:session:ready" },
    gamezOrigin,
  );
});

function requestSavedSession() {
  if (!gamezOrigin) return;
  window.parent.postMessage(
    { channel: "gamez", type: "gamez:session:request" },
    gamezOrigin,
  );
}

function saveGamezSession(state, score, playedSeconds) {
  if (!gamezOrigin) return;
  window.parent.postMessage(
    { channel: "gamez", type: "gamez:session:save", state, score, playedSeconds },
    gamezOrigin,
  );
}

// Example game-specific state:
saveGamezSession({ level: 4, coins: 125, unlockedItems: ["blue-key"] }, 980, 420);
```

### Uploaded ZIP bridge

Uploaded builds retain the stricter sandbox: no `allow-same-origin`, top-navigation, or popup privileges are added. That gives the child an opaque origin, serialized as `"null"`; there is no safe exact `targetOrigin` string for a parent-to-child message. PlayThox therefore sends restore messages with `"*"` **only to the exact uploaded iframe window**, and includes a random token that is unique to that player frame. The parent accepts a save only when all of these match: the exact iframe `WindowProxy`, `event.origin === "null"`, a prior restore was sent, and the frame repeats its token. The bridge is limited to the current game's progress and is rate-limited.

The child still sees the real PlayThox origin on messages it receives from the parent. Check that origin against the production PlayThox origin before accepting the restore. Echo the token with each uploaded-game bridge message, but do not store it or send it to another origin.

```js
const allowedGamezOrigin = "https://gamez-psi.vercel.app";
let gamezOrigin = "";
let bridgeToken = "";

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== allowedGamezOrigin) return;
  const message = event.data;
  if (!message || message.channel !== "gamez") return;
  if (message.type !== "gamez:session:restore" || message.version !== 1) return;
  if (typeof message.bridgeToken !== "string" || message.bridgeToken.length < 32) return;

  gamezOrigin = event.origin;
  bridgeToken = message.bridgeToken;
  const savedState = message.state; // null when there is no prior save
  // Validate and restore level, currency, inventory, etc. before acknowledging.
  window.parent.postMessage(
    { channel: "gamez", type: "gamez:session:ready", bridgeToken },
    gamezOrigin,
  );
});

function saveUploadedGamezSession(state, score, playedSeconds) {
  if (!gamezOrigin || !bridgeToken) return;
  window.parent.postMessage(
    { channel: "gamez", type: "gamez:session:save", bridgeToken, state, score, playedSeconds },
    gamezOrigin,
  );
}
```

The iframe does not need same-origin access to the PlayThox page. Keep the existing sandbox restrictions; do not add `allow-same-origin` to make the save bridge work. Uploaded builds that do not implement this protocol remain playable but will not save PlayThox progress.
