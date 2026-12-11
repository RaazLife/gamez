import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const sdkSource = readFileSync(new URL("../public/sdk/v1.js", import.meta.url), "utf8");
const gamezOrigin = "https://gamez-psi.vercel.app";

function createSdk({ childOrigin = "https://games.example", options = {} } = {}) {
  const sent = [];
  const listeners = new Map();
  const parent = {
    postMessage(data, targetOrigin) {
      sent.push({ data: JSON.parse(JSON.stringify(data)), targetOrigin });
    },
  };
  const window = {
    parent,
    location: { origin: childOrigin },
    setTimeout,
    clearTimeout,
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  runInNewContext(sdkSource, { window, URL, TextEncoder, encodeURIComponent, unescape });
  return { sdk: window.GamezSDK.connect({ gamezOrigin, ...options }), window, parent, sent, listeners };
}

function restoreEvent({ parent, token, origin = gamezOrigin, state = null } = {}) {
  const message = {
    channel: "gamez",
    type: "gamez:session:restore",
    version: 1,
    gameSlug: "sample-game",
    state,
    updatedAt: null,
  };
  if (token !== undefined) message.bridgeToken = token;
  return { source: parent, origin, data: message };
}

function messagesOfType(sent, type) {
  return sent.filter((entry) => entry.data.type === type);
}

test("hosted SDK accepts only the configured parent origin and waits for the restore callback", async () => {
  let finishRestore;
  const received = [];
  const { sdk, parent, sent, listeners } = createSdk({
    options: {
      onRestore(payload) {
        received.push(payload);
        return new Promise((resolve) => { finishRestore = resolve; });
      },
    },
  });
  const handleMessage = listeners.get("message");

  assert.equal(sdk.isEmbedded, true);
  assert.equal(sdk.isRestored, false);
  assert.equal(sdk.save({ level: 1 }), false);
  handleMessage(restoreEvent({ parent: {} }));
  handleMessage(restoreEvent({ parent, origin: "https://attacker.example" }));
  handleMessage({ ...restoreEvent({ parent }), data: { channel: "gamez", type: "gamez:session:restore", version: 2, state: null } });
  assert.equal(received.length, 0);
  assert.equal(sent.length, 0);

  handleMessage(restoreEvent({ parent, state: { level: 3, coins: 12 } }));
  assert.equal(sdk.isRestored, true);
  assert.equal(JSON.stringify(received[0]), JSON.stringify({
    state: { level: 3, coins: 12 },
    updatedAt: null,
    gameSlug: "sample-game",
  }));
  assert.equal(sent.length, 0);
  assert.equal(sdk.save({ level: 4 }), false, "saving remains blocked until restore finishes");

  finishRestore();
  await delay(0);
  assert.equal(messagesOfType(sent, "gamez:session:ready").length, 1);
  assert.equal(messagesOfType(sent, "gamez:session:ready")[0].targetOrigin, gamezOrigin);
  assert.equal(sdk.ready(), true, "ready is idempotent for one restore event");
  assert.equal(messagesOfType(sent, "gamez:session:ready").length, 1);
});

test("overlapping restores acknowledge only after the newest async restore completes", async () => {
  const pendingRestores = [];
  const { sdk, parent, sent, listeners } = createSdk({
    options: {
      onRestore({ state }) {
        return new Promise((resolve) => pendingRestores.push({ state, resolve }));
      },
    },
  });
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: { level: 1 } }));
  handleMessage(restoreEvent({ parent, state: { level: 2 } }));
  assert.equal(pendingRestores.length, 2);

  pendingRestores[0].resolve();
  await delay(0);
  assert.equal(messagesOfType(sent, "gamez:session:ready").length, 0, "an old restore must not acknowledge the newer restore");

  pendingRestores[1].resolve();
  await delay(0);
  assert.equal(messagesOfType(sent, "gamez:session:ready").length, 1);
  assert.equal(sdk.save({ level: 3 }), true);
});

test("hosted saves target the exact Gamez origin, normalize counters, and throttle bursts", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  listeners.get("message")(restoreEvent({ parent, state: null }));
  await delay(0);

  assert.equal(sdk.save({ level: 5, inventory: ["key"] }, { score: 93.7, playedSeconds: -2 }), true);
  const save = messagesOfType(sent, "gamez:session:save")[0];
  assert.equal(save.targetOrigin, gamezOrigin);
  assert.equal(JSON.stringify(save.data.state), JSON.stringify({ level: 5, inventory: ["key"] }));
  assert.equal(save.data.score, 93);
  assert.equal(save.data.playedSeconds, 0);
  assert.equal(sdk.save({ level: 6 }), false, "saves less than one second apart are not posted");
  assert.throws(() => sdk.save({ payload: "x".repeat(49 * 1024) }), /48 KiB/);
});

test("SDK requests house promotion breaks at explicit placements and trusts only the PlayThox parent", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));
  await delay(0);

  const resultPromise = sdk.ads.requestBreak({ placement: "level-end" });
  const request = messagesOfType(sent, "gamez:ads:request")[0];
  assert.equal(request.targetOrigin, gamezOrigin);
  assert.equal(request.data.placement, "level-end");
  assert.match(request.data.requestId, /^ad-[a-z0-9]+-[a-z0-9]+$/i);

  const reply = {
    channel: "gamez",
    type: "gamez:ads:result",
    version: 1,
    requestId: request.data.requestId,
    status: "shown",
  };
  handleMessage({ source: parent, origin: "https://attacker.example", data: reply });
  handleMessage({ source: {}, origin: gamezOrigin, data: reply });
  handleMessage({ source: parent, origin: gamezOrigin, data: { ...reply, requestId: "not-the-pending-request" } });
  handleMessage({ source: parent, origin: gamezOrigin, data: { ...reply, status: "paid" } });

  handleMessage({ source: parent, origin: gamezOrigin, data: reply });
  assert.equal((await resultPromise).status, "shown");
  assert.throws(() => sdk.ads.requestBreak({ placement: "fake-placement" }), /placement must be/);
  assert.throws(() => sdk.ads.requestBreak({ placement: "toString" }), /placement must be/);
});

test("uploaded ad-break replies require the per-frame bridge token and destroy resolves pending calls", async () => {
  const token = "b".repeat(48);
  const { sdk, parent, sent, listeners } = createSdk({ childOrigin: "null" });
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, token, state: null }));
  await delay(0);

  const resultPromise = sdk.ads.requestBreak({ placement: "pause" });
  const request = messagesOfType(sent, "gamez:ads:request")[0];
  assert.equal(request.targetOrigin, gamezOrigin);
  assert.equal(request.data.bridgeToken, token);
  const reply = {
    channel: "gamez",
    type: "gamez:ads:result",
    version: 1,
    requestId: request.data.requestId,
    status: "shown",
  };
  handleMessage({ source: parent, origin: gamezOrigin, data: { ...reply, bridgeToken: "c".repeat(48) } });
  const stillPending = await Promise.race([resultPromise.then(() => "settled"), delay(0).then(() => "pending")]);
  assert.equal(stillPending, "pending");
  handleMessage({ source: parent, origin: gamezOrigin, data: { ...reply, bridgeToken: token } });
  assert.equal((await resultPromise).status, "shown");

  const cancelled = sdk.ads.requestBreak({ placement: "user-requested" });
  sdk.destroy();
  assert.equal((await cancelled).status, "unavailable");
});

test("uploaded sandbox echoes its per-frame token without broadening the target origin", async () => {
  const token = "a".repeat(48);
  const { sdk, parent, sent, listeners } = createSdk({ childOrigin: "null" });
  listeners.get("message")(restoreEvent({ parent, token, state: { checkpoint: 1 } }));
  await delay(0);

  const ready = messagesOfType(sent, "gamez:session:ready")[0];
  assert.equal(ready.targetOrigin, gamezOrigin);
  assert.equal(ready.data.bridgeToken, token);
  assert.equal(sdk.save({ checkpoint: 2 }), true);
  const save = messagesOfType(sent, "gamez:session:save")[0];
  assert.equal(save.targetOrigin, gamezOrigin);
  assert.equal(save.data.bridgeToken, token);
});

test("rejects unsafe Gamez origins and removes the message listener on destroy", () => {
  const { sdk, listeners } = createSdk();
  assert.throws(() => createSdk({ options: { gamezOrigin: "http://outside.example" } }), /HTTPS origin/);
  assert.throws(() => createSdk({ options: { gamezOrigin: "https://gamez.example/path" } }), /HTTPS origin/);
  sdk.destroy();
  assert.equal(listeners.has("message"), false);
});
