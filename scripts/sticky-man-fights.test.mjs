import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const game = readFileSync(new URL("../standalone/sticky-man-fights/game.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../standalone/sticky-man-fights/README.md", import.meta.url), "utf8");

test("the sample provides five arenas and local progress checkpoints", () => {
  for (const level of ["Rooftop Warm-Up", "Market Mayhem", "Neon Alley", "Bridge Brawl", "Champion's Ring"]) {
    assert.ok(game.includes(`name: "${level}"`), `missing ${level}`);
  }
  assert.match(game, /localStorage\.getItem\(STORAGE_KEY\)/);
  assert.match(game, /localStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(currentCheckpoint\(\)\)\)/);
  assert.match(readme, /Progress is always kept in this browser with `localStorage`\./);
});

test("the sample shows static intermission ad-space placeholders only on result screens", () => {
  assert.match(game, /adSlotPlaceholder\("After level clear, before the next level"\)/);
  assert.match(game, /adSlotPlaceholder\("After defeat, before retry or level select"\)/);
  assert.match(game, /adSlotPlaceholder\("After campaign completion, before rematch"\)/);
  assert.match(game, /no ad is loaded or tracked/);
  assert.match(readme, /They do not load ads, SDKs, scripts, or tracking\./i);
  assert.doesNotMatch(game, /googlesyndication|adsbygoogle|googletag\.pubads/);
});

test("the sample accepts the PlayThox v1 bridge from its exact parent and echoes uploaded-build tokens", () => {
  assert.match(game, /const ALLOWED_GAMEZ_ORIGINS = new Set\(\["https:\/\/gamez-psi\.vercel\.app"\]\)/);
  assert.match(game, /event\.source !== window\.parent/);
  assert.match(game, /message\.type !== "gamez:session:restore"/);
  assert.match(game, /message\.version !== 1/);
  assert.match(game, /type: "gamez:session:ready"/);
  assert.match(game, /type: "gamez:session:save"/);
  assert.match(game, /\.\.\.\(gamezBridgeToken \? \{ bridgeToken: gamezBridgeToken \} : \{\}\)/);
  assert.doesNotMatch(game, /gamezPlayerSignedIn/);
  assert.match(readme, /echoes PlayThox's per-frame token/);
});
