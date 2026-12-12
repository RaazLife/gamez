# @playthox/sdk

Typed browser package for PlayThox SDK v1. The canonical browser script is also served at `https://gamez-psi.vercel.app/sdk/v1.js`.

The package source and TypeScript declarations live in this repository at `packages/playthox-sdk/`. It is not published to the npm registry by this change; after a package release, install it with `npm install @playthox/sdk`. For local integration tests, use `npm install ../packages/playthox-sdk` from a game project or load the versioned browser script directly.

```ts
import { connect } from "@playthox/sdk";

const gamez = connect({
  gamezOrigin: "https://gamez-psi.vercel.app",
  stateVersion: 2,
  migrations: {
    1: (state) => ({ ...state, stars: state.stars ?? 0 }),
  },
  onRestore({ state }) {
    if (state) restoreGame(state);
  },
});

const saveResult = await gamez.saveAsync(
  { level: 4, coins: 80 },
  { score: 420, playedSeconds: 600, slot: "campaign", stateVersion: 2 },
);
if (saveResult.status === "queued") await gamez.flush();

await gamez.achievements.unlock("first-victory");
await gamez.analytics.track("level-complete");
```

The package includes the same browser bridge as `public/sdk/v1.js`; `scripts/sync-sdk-package.mjs` keeps the distributable copy in sync. See `examples/playthox-sdk-v1-starter/` for a complete starter and the local bridge simulator.

Scores, saves, achievements, and multiplayer messages received from a game frame are untrusted inputs. Competitive scores are not enabled by this package. PlayThox does not expose player credentials to games. Paid monetization and payouts are not part of the SDK and remain disabled.
