# Optional player accounts and saved sessions

Players can always start games as guests. Guest session checkpoints are stored in the current browser only. Signing in with a Gamez account stores checkpoints in Supabase for that account, so a supported game can be resumed on another device. Account email and password authentication is handled by Supabase Auth; Gamez never receives or stores the password itself.

## Supabase setup

1. Apply both `supabase/migrations/20261209032131_create_player_game_sessions.sql` and `supabase/migrations/20261209032226_tighten_player_game_session_privileges.sql` to the Gamez project.
2. Confirm the app has `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` set. These are the public client credentials; never expose `SUPABASE_SERVICE_ROLE_KEY` in browser code.
3. In Supabase Auth, choose whether new accounts require email confirmation and configure the site's production URL and allowed redirect URLs. If confirmations are enabled, players must confirm their email before they can sign in.
4. Redeploy the application after changing environment variables. The account panel remains optional and the game remains playable if Auth or cloud saves are not configured.

The `player_game_sessions` table is protected by row-level security. Authenticated players can read, write, and delete only rows whose `user_id` matches `auth.uid()`. Anonymous access is revoked. The app uses the public/anon client and does not use a service-role key for player saves. State is limited to 48 KiB in the client and 64 KiB in the database; it must be a JSON object.

## Game support and limitations

- Gamez's first-party mini-game modes checkpoint their current state automatically and let the player resume it from the account panel.
- A developer-hosted/link game can opt into the small `postMessage` protocol below. Gamez verifies both the iframe's `contentWindow` and the exact HTTPS origin configured for that game before accepting save messages. Gamez never sends the player's email, user ID, password, or Supabase token to the frame.
- Uploaded ZIP builds intentionally run in a more restrictive opaque-origin sandbox. Gamez does **not** send account state to those frames or accept their messages; this avoids weakening the uploaded-game sandbox just to enable saves. Such a game can use its own save behavior if it has one.
- A hosted game's state is passed back to that game. Keep it small and non-sensitive; do not put personal data, credentials, payment data, or secrets in session state. A player can clear the Gamez save from the account panel.

## Hosted-game message protocol, version 1

The iframe receives a `gamez:session:restore` message after it loads and again when the player's saved session is explicitly resumed. It may request the latest state at any time:

```js
let gamezOrigin = "";

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || !event.origin) return;
  const message = event.data;
  if (!message || message.channel !== "gamez") return;
  if (message.type !== "gamez:session:restore" || message.version !== 1) return;

  // Learn the exact parent origin from its verified session message.
  gamezOrigin = event.origin;
  const savedState = message.state; // null when there is no prior save
  // Restore only the state fields your game recognizes, then acknowledge it.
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
```

To save progress, send a JSON-serializable object (48 KiB maximum) and optional non-negative score/time totals. The parent associates the save with the published game's slug; a frame cannot choose another game's record. Use the previously received `gamezOrigin`, not `"*"`, as the target origin.

```js
function saveGamezSession(state, score, playedSeconds) {
  if (!gamezOrigin) return;
  window.parent.postMessage(
    {
      channel: "gamez",
      type: "gamez:session:save",
      state,
      score,
      playedSeconds,
    },
    gamezOrigin,
  );
}
```

Use the `event.origin` from a verified `gamez:session:restore` event as the target origin for later messages, not `"*"`. Save only at meaningful checkpoints (and not every animation frame). Guest saves stay local; signed-in saves sync through Gamez. When no save exists, the restore message's `state` and `updatedAt` fields are `null`. If a save exists, Gamez holds automatic writes until the game acknowledges the restored state with `gamez:session:ready` or the player explicitly chooses to resume or keep the current run; this prevents a fresh game state from overwriting an un-restored checkpoint.
