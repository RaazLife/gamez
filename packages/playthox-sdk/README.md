# @playthox/sdk

Typed browser package for PlayThox SDK v1. The canonical browser script is served at `https://gamez-psi.vercel.app/sdk/v1.js`.

The SDK is available directly as a browser script; games do **not** need the npm package to integrate. The typed package source and declarations live in this repository at `packages/playthox-sdk/`. The npm package has not been published. When it is released, install it with `npm install @playthox/sdk`; for local integration tests, use `npm install ../packages/playthox-sdk` from a game project.

```ts
import { connect } from "@playthox/sdk";

const playthox = connect({
  playthoxOrigin: "https://gamez-psi.vercel.app",
  stateVersion: 2,
  migrations: {
    1: (state) => ({ ...state, stars: state.stars ?? 0 }),
  },
  onRestore({ state }) {
    if (state) restoreGame(state);
  },
});

const saveResult = await playthox.saveAsync(
  { level: 4, coins: 80 },
  { score: 420, playedSeconds: 600, slot: "campaign", stateVersion: 2 },
);
if (saveResult.status === "queued") await playthox.flush();

await playthox.achievements.unlock("first-victory");
await playthox.analytics.track("level-complete");
```

For a plain browser game, load `<script src="https://gamez-psi.vercel.app/sdk/v1.js"></script>` and call `window.PlayThoxSDK.connect(...)`. Both the new `PlayThoxSDK` global and the former `GamezSDK` global are provided during the v1 compatibility period. New integrations should use `PlayThoxSDK`, `playthoxOrigin`, and the `playthox:` bridge protocol; the parent platform continues to accept existing Gamez v1 integrations.

The package includes the same browser bridge as `public/sdk/v1.js`; `scripts/sync-sdk-package.mjs` keeps the distributable copy in sync. See `examples/playthox-sdk-v1-starter/` for a complete starter and the local bridge simulator.

Scores, saves, achievements, and multiplayer messages received from a game frame are untrusted inputs. Competitive scores are not enabled by this package. PlayThox does not expose player credentials to games. Paid monetization and payouts remain disabled.
