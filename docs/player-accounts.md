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

The `player_game_sessions` table is protected by row-level security and is not directly accessible to browser roles. Server routes first verify the separate player session and then scope every read, write, and delete to that player's user ID; only the trusted server uses its service-role client. State must be a JSON object no larger than 48 KiB in the browser SDK; the database has a 64 KiB limit. Apply the migrations in order before enabling new SDK features.

## Developer account and ownership

- The developer dashboard uses the same PlayThox account as player saves. A confirmed email is required for developer APIs and new submissions.
- New submissions are associated with the authenticated user ID but remain private and pending. Reviewer approval, a signed agreement, and the separate publication action are still required.
- Older submissions can be linked only after signing into a confirmed account whose email exactly matches the contact email recorded on those submissions. A claim never takes ownership away from another account.
- A developer can request a new thumbnail only for a published game linked to their account. JPEG, PNG, and WebP files up to 5 MiB are uploaded to a private review bucket. The public thumbnail does not change until an allowlisted reviewer approves it. The current public artwork remains live while a change is pending.
- The developer dashboard reports per-game signed-in play starts, registered players, and 30-day active players. It also reports first-party PlayThox house-promotion impressions and clicks, plus custom game-event aggregates that store only bounded event names and daily counts (not player IDs or event payloads); the event records contain no player ID, IP address, or user-agent field and do not represent paid ads or revenue. Developers can register interest in future paid placements, but that signal does not activate a provider, slot, revenue share, or payout. The optional SDK ad-break API requests only PlayThox house promotions. A paid revenue split and payout path remains off until a compatible web provider is approved, title-specific terms are signed, and payment/compliance setup is approved.
- Project deletion in the dashboard is a reversible archive: it unpublishes the listing and stops PlayThox launches while retaining its static build, submission/review history, artwork, account checkpoints, and guest-device checkpoints. Admins can restore it; archive never purges saves. There is no permanent-removal action in this flow.

## Game state and saved sessions

First-party game modes checkpoint their state automatically. Hosted partner games and uploaded ZIP builds can save through the PlayThox message bridge below; the developer must implement it. Put game-specific data such as levels, coins, unlocked items, or campaign progress in the JSON `state` object. Optional non-negative score and played-time totals are stored separately. Save at meaningful checkpoints, not every animation frame.

PlayThox scopes every slot to the published game's slug and signed-in player; a frame cannot select another game's record. SDK v1 supports up to 16 named slots per player/game. The default slot preserves existing SDK calls, while short game-chosen names such as `campaign` or `ironman` can hold alternate checkpoints. Cloud and local-device copies use the same slot names.

Game state is untrusted game data: do not include personal data, credentials, payment data, or secrets. PlayThox never sends a player email, user ID, password, or Supabase token to a game frame. A player can resume or clear a save from the account panel. The account page lists and deletes each cloud slot separately.

### Recommended browser SDK

For a new game, load the versioned PlayThox SDK from your game HTML:

```html
<script src="https://gamez-psi.vercel.app/sdk/v1.js"></script>
<script src="./game.js" defer></script>
```

This exact first-party SDK URL is explicitly allowlisted and preserved by uploaded-build ad scanning. The exception is limited to this versioned PlayThox URL; third-party ad-network scripts remain disallowed. It provides optional checkpoint saves, cross-device multiplayer, and cooperative PlayThox house-promotion breaks. Loading the browser script is sufficient; installing the optional typed npm package is not required.

Then connect after your game engine is ready. Replace `restoreProgress`, `level`, `coins`, `score`, and `playedSeconds` with your own game's functions and fields:

```js
const playthox = window.PlayThoxSDK?.connect({
  playthoxOrigin: "https://gamez-psi.vercel.app",
  stateVersion: 2,
  migrations: {
    1: (oldState) => ({ ...oldState, unlocked: oldState.unlocked ?? [] }),
  },
  onRestore({ state, slot, stateVersion }) {
    if (state) game.restoreProgress(state, { slot, stateVersion });
  },
});

async function saveCheckpoint(slot = "default") {
  const result = await playthox?.saveAsync(
    { level: game.level, coins: game.coins },
    { score: game.score, playedSeconds: game.playedSeconds, slot, stateVersion: 2 }
  );
  if (result?.status === "queued") await playthox?.flush();
}

async function offerHouseBreakAtLevelEnd() {
  game.pause();
  await playthox?.ads?.requestBreak({ placement: "level-end" });
  game.resume();
}
```

The ad-break request is optional and cooperative: pause only at a natural stopping point and resume after the promise settles. Supported placements are `level-end`, `pause`, and `user-requested`; the result is `{ status: "shown" | "unavailable" }`. Today it can show only a first-party PlayThox game promotion, auto-closes after 12 seconds, and does not create paid impressions or developer earnings.

`onRestore` receives `state: null` when no checkpoint exists. It may return a promise; SDK v1 sends the ready acknowledgement after the restore completes. Call `save` or `saveAsync` at meaningful checkpoints, not every frame. `save` returns whether the SDK accepted the request locally; `saveAsync` resolves with a cloud/device persistence acknowledgement or a queued/unavailable result, and `flush` waits for pending retries. A migration runs before `onRestore`; validate state in your game as well. The SDK checks the configured exact PlayThox origin and carries the uploaded build's per-frame token internally. It does not add `allow-same-origin`, expose credentials, or replace the direct protocol below. The public walkthrough is at `/developers/docs` and the script is served at `/sdk/v1.js`.

### Named slots, migrations, achievements, and aggregate events

- `sessions.load({ slot: "campaign" })` loads another slot through the parent bridge. It returns a typed `loaded`, `not-found`, or `unavailable` result; a successful load applies the same migration chain as the initial restore.
- Set `stateVersion` to the current positive integer schema version and define one migration function for each older version it must upgrade. A v1-to-v3 game needs both `migrations[1]` and `migrations[2]`. Migrations should be deterministic and non-destructive; if a step is missing, throws, or produces invalid/oversized JSON, the SDK refuses to acknowledge restore and leaves the stored checkpoint unchanged.
- `achievements.unlock(id)` stores a private opaque ID and timestamp for a signed-in player, or a device-only copy when no account/cloud write is available. There are no public achievement profiles or competitive score claims.
- `analytics.track(eventName)` records one short lowercase event name only. It accepts no player ID, event properties, email, device ID, or free-form payload. The SDK limits calls to 10 per frame per minute; the server stores daily counts, permits at most 32 names per game/day and 10,000 occurrences per name/day, prunes data older than 90 days during new event writes, and shows 30-day dashboard totals only after a name reaches 10 occurrences.
- Multiplayer reconnects can rejoin a temporary room using a parent-held bearer token. The SDK reports `connected`, `reconnecting`, and `disconnected`, forwards monotonically increasing message sequence numbers, and can notify `onResyncRequired` about observed gaps. Reconnect and sequence checks are best-effort transport aids—not authoritative simulation, guaranteed delivery, conflict resolution, or anti-cheat.
- The repository includes a local starter at `examples/playthox-sdk-v1-starter/` and an isolated simulator (`npm run sdk:simulator`). The simulator uses local browser storage and does not authenticate or contact PlayThox services. The typed package source is under `packages/playthox-sdk/`; this change does not publish it to npm.

### Hosted-game message protocol, version 1

For hosted games, the parent accepts messages only from that game's configured frame window and exact HTTPS origin. The iframe receives a `playthox:session:restore` message after it loads and again when a player explicitly resumes a checkpoint. Use the production PlayThox origin (and explicitly allow a separate test origin when testing); never use `"*"` as the hosted game's reply target. New integrations use the `playthox` channel and `playthox:` message types. During the v1 compatibility period, the platform sends restore envelopes for both the new protocol and the former `gamez` channel/message prefix so existing game builds keep working, and it accepts either protocol for replies. The current browser SDK selects the channel from its first valid restore and ignores the other envelope; manual integrations should listen for only one channel.

```js
const allowedPlayThoxOrigin = "https://gamez-psi.vercel.app";
let playthoxOrigin = "";
let nextSaveId = 0;
const pendingSaves = new Map();

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== allowedPlayThoxOrigin) return;
  const message = event.data;
  if (!message || message.channel !== "playthox" || message.version !== 1) return;

  if (message.type === "playthox:session:restore") {
    playthoxOrigin = event.origin;
    const savedState = message.state; // null when there is no prior save
    const slot = message.slot ?? "default";
    const stateVersion = message.stateVersion ?? 1;
    // Restore only state fields your game recognizes and migrate before ready.
    applyGameState(savedState, { slot, stateVersion });
    window.parent.postMessage(
      { channel: "playthox", type: "playthox:session:ready", version: 1 },
      playthoxOrigin,
    );
    return;
  }

  if (message.type === "playthox:session:save-result") {
    const pending = pendingSaves.get(message.requestId);
    if (!pending) return;
    if (message.status === "retry") {
      window.setTimeout(() => postSave(message.requestId), Math.max(250, message.retryAfterMs || 1000));
      return;
    }
    pendingSaves.delete(message.requestId);
    pending.resolve(message); // saved includes storage: "cloud" | "device"
  }
});

function requestSavedSession() {
  if (!playthoxOrigin) return;
  window.parent.postMessage(
    { channel: "playthox", type: "playthox:session:request", version: 1 },
    playthoxOrigin,
  );
}

function postSave(requestId) {
  const pending = pendingSaves.get(requestId);
  if (pending && playthoxOrigin) window.parent.postMessage(pending.message, playthoxOrigin);
}

function savePlayThoxSession(state, score, playedSeconds, { slot = "default", stateVersion = 2 } = {}) {
  if (!playthoxOrigin) return Promise.resolve({ status: "unavailable" });
  const requestId = `sv-${Date.now().toString(36)}-${(++nextSaveId).toString(36)}`;
  const message = {
    channel: "playthox", type: "playthox:session:save", version: 1, requestId,
    slot, stateVersion, state, score, playedSeconds,
  };
  return new Promise((resolve) => {
    pendingSaves.set(requestId, { message, resolve });
    postSave(requestId);
  });
}

// Example game-specific state; wait for the persistence acknowledgement.
async function checkpointCampaign() {
  const result = await savePlayThoxSession(
    { level: 4, coins: 125, unlockedItems: ["blue-key"] },
    980,
    420,
    { slot: "campaign", stateVersion: 2 },
  );
  if (result.status === "saved") showSaveStatus(result.storage);
}
```

For low-level named-slot reads, send `playthox:session:load-request` with `version: 1`, a unique `ld-${time}-${counter}` request ID, and a valid `slot`; handle `playthox:session:load-result` with `loaded`, `not-found`, or `unavailable`. A loaded result includes the slot, state, state version, metrics, and timestamp. The SDK's `sessions.load()` handles request IDs, validation, migrations, and timeouts for you. Save acknowledgements use `saved` with `storage: "cloud" | "device"`, `retry` with `retryAfterMs`, or `unavailable`; retry the same request ID and payload after a `retry` result.

### Uploaded ZIP bridge

Uploaded builds retain the stricter sandbox: no `allow-same-origin`, top-navigation, or popup privileges are added. That gives the child an opaque origin, serialized as `"null"`; there is no safe exact `targetOrigin` string for a parent-to-child message. PlayThox therefore sends restore messages with `"*"` **only to the exact uploaded iframe window**, and includes a random token that is unique to that player frame. The parent accepts a save only when all of these match: the exact iframe `WindowProxy`, `event.origin === "null"`, a prior restore was sent, and the frame repeats its token. The bridge is limited to the current game's progress and is rate-limited.

The child still sees the real PlayThox origin on messages it receives from the parent. Check that origin against the production PlayThox origin before accepting the restore. Echo the token with each uploaded-game bridge message, but do not store it or send it to another origin.

```js
const allowedPlayThoxOrigin = "https://gamez-psi.vercel.app";
let playthoxOrigin = "";
let bridgeToken = "";
let nextSaveId = 0;
const pendingSaves = new Map();

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== allowedPlayThoxOrigin) return;
  const message = event.data;
  if (!message || message.channel !== "playthox" || message.version !== 1) return;
  if (typeof message.bridgeToken !== "string" || message.bridgeToken.length < 32) return;

  if (message.type === "playthox:session:restore") {
    playthoxOrigin = event.origin;
    bridgeToken = message.bridgeToken;
    const savedState = message.state; // null when there is no prior save
    const slot = message.slot ?? "default";
    const stateVersion = message.stateVersion ?? 1;
    // Validate and restore level, currency, inventory, etc. before acknowledging.
    applyGameState(savedState, { slot, stateVersion });
    window.parent.postMessage(
      { channel: "playthox", type: "playthox:session:ready", version: 1, bridgeToken },
      playthoxOrigin,
    );
    return;
  }

  if (message.type === "playthox:session:save-result") {
    const pending = pendingSaves.get(message.requestId);
    if (!pending) return;
    if (message.status === "retry") {
      window.setTimeout(() => postUploadedSave(message.requestId), Math.max(250, message.retryAfterMs || 1000));
      return;
    }
    pendingSaves.delete(message.requestId);
    pending.resolve(message);
  }
});

function postUploadedSave(requestId) {
  const pending = pendingSaves.get(requestId);
  if (pending && playthoxOrigin && bridgeToken) {
    window.parent.postMessage({ ...pending.message, bridgeToken }, playthoxOrigin);
  }
}

function saveUploadedPlayThoxSession(state, score, playedSeconds, { slot = "default", stateVersion = 2 } = {}) {
  if (!playthoxOrigin || !bridgeToken) return Promise.resolve({ status: "unavailable" });
  const requestId = `sv-${Date.now().toString(36)}-${(++nextSaveId).toString(36)}`;
  const message = {
    channel: "playthox", type: "playthox:session:save", version: 1, requestId,
    slot, stateVersion, state, score, playedSeconds,
  };
  return new Promise((resolve) => {
    pendingSaves.set(requestId, { message, resolve });
    postUploadedSave(requestId);
  });
}

async function checkpointCampaign() {
  const result = await saveUploadedPlayThoxSession(
    { level: 4, coins: 125, unlockedItems: ["blue-key"] },
    980,
    420,
    { slot: "campaign", stateVersion: 2 },
  );
  if (result.status === "saved") showSaveStatus(result.storage);
}
```

The iframe does not need same-origin access to the PlayThox page. Keep the existing sandbox restrictions; do not add `allow-same-origin` to make the save bridge work. Uploaded builds that do not implement this protocol remain playable but will not save PlayThox progress.
