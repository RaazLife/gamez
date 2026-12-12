import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const sdkSource = readFileSync(new URL("../public/sdk/v1.js", import.meta.url), "utf8");
const playthoxOrigin = "https://gamez-psi.vercel.app";

function createSdk({ childOrigin = "https://games.example", options = {} } = {}) {
  const sent = [];
  const listeners = new Map();
  let now = Date.now();
  class TestDate extends Date {
    static now() { return now; }
  }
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
  runInNewContext(sdkSource, { window, URL, TextEncoder, encodeURIComponent, unescape, Date: TestDate });
  const connectOptions = { ...options };
  if (connectOptions.playthoxOrigin === undefined && connectOptions.gamezOrigin === undefined) {
    connectOptions.playthoxOrigin = playthoxOrigin;
  }
  return {
    sdk: window.PlayThoxSDK.connect(connectOptions),
    window,
    parent,
    sent,
    listeners,
    advanceTime(milliseconds) { now += milliseconds; },
  };
}

function restoreEvent({ parent, token, origin = playthoxOrigin, state = null, slot, stateVersion, updatedAt = null, channel = "playthox" } = {}) {
  const message = {
    channel,
    type: `${channel}:session:restore`,
    version: 1,
    gameSlug: "sample-game",
    state,
    updatedAt,
  };
  if (slot !== undefined) message.slot = slot;
  if (stateVersion !== undefined) message.stateVersion = stateVersion;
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
  handleMessage({ ...restoreEvent({ parent }), data: { channel: "playthox", type: "playthox:session:restore", version: 2, state: null } });
  assert.equal(received.length, 0);
  assert.equal(sent.length, 0);

  handleMessage(restoreEvent({ parent, state: { level: 3, coins: 12 } }));
  assert.equal(sdk.isRestored, true);
  assert.equal(JSON.stringify(received[0]), JSON.stringify({
    state: { level: 3, coins: 12 },
    updatedAt: null,
    gameSlug: "sample-game",
    slot: "default",
    stateVersion: 1,
    migratedFrom: null,
  }));
  assert.equal(sent.length, 0);
  assert.equal(sdk.save({ level: 4 }), false, "saving remains blocked until restore finishes");

  finishRestore();
  await delay(0);
  assert.equal(messagesOfType(sent, "playthox:session:ready").length, 1);
  assert.equal(messagesOfType(sent, "playthox:session:ready")[0].targetOrigin, playthoxOrigin);
  assert.equal(sdk.ready(), true, "ready is idempotent for one restore event");
  assert.equal(messagesOfType(sent, "playthox:session:ready").length, 1);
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
  assert.equal(messagesOfType(sent, "playthox:session:ready").length, 0, "an old restore must not acknowledge the newer restore");

  pendingRestores[1].resolve();
  await delay(0);
  assert.equal(messagesOfType(sent, "playthox:session:ready").length, 1);
  assert.equal(sdk.save({ level: 3 }), true);
});

test("hosted saves target the exact PlayThox origin, normalize counters, and throttle bursts", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  listeners.get("message")(restoreEvent({ parent, state: null }));
  await delay(0);

  assert.equal(sdk.save({ level: 5, inventory: ["key"] }, { score: 93.7, playedSeconds: -2 }), true);
  const save = messagesOfType(sent, "playthox:session:save")[0];
  assert.equal(save.targetOrigin, playthoxOrigin);
  assert.equal(JSON.stringify(save.data.state), JSON.stringify({ level: 5, inventory: ["key"] }));
  assert.equal(save.data.score, 93);
  assert.equal(save.data.playedSeconds, 0);
  assert.equal(sdk.save({ level: 6 }), false, "saves less than one second apart are not posted");
  assert.throws(() => sdk.save({ payload: "x".repeat(49 * 1024) }), /48 KiB/);
});

test("saveAsync and flush wait for a per-slot cloud/device acknowledgement", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));

  const savePromise = sdk.saveAsync({ level: 7 }, { slot: "campaign", stateVersion: 2, score: 120 });
  const saveRequest = messagesOfType(sent, "playthox:session:save")[0];
  assert.equal(saveRequest.data.slot, "campaign");
  assert.equal(saveRequest.data.stateVersion, 2);
  assert.equal(saveRequest.data.score, 120);
  assert.equal(saveRequest.targetOrigin, playthoxOrigin);

  const flushPromise = sdk.flush();
  const retryRequest = messagesOfType(sent, "playthox:session:save").at(-1);
  assert.equal(retryRequest.data.requestId, saveRequest.data.requestId);
  handleMessage({
    source: parent,
    origin: playthoxOrigin,
    data: {
      channel: "playthox",
      type: "playthox:session:save-result",
      version: 1,
      requestId: saveRequest.data.requestId,
      slot: "campaign",
      status: "saved",
      storage: "cloud",
      updatedAt: "2026-12-12T00:00:00.000Z",
    },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(await savePromise)), {
    status: "saved",
    storage: "cloud",
    slot: "campaign",
    updatedAt: "2026-12-12T00:00:00.000Z",
  });
  assert.deepEqual(JSON.parse(JSON.stringify(await flushPromise)), { status: "flushed", pending: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(await sdk.flush())), { status: "flushed", pending: 0 });
});

test("same-slot saves are serialized so delayed acknowledgements cannot persist out of order", async () => {
  const { sdk, parent, sent, listeners, advanceTime } = createSdk();
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));

  const firstPromise = sdk.saveAsync({ level: 1 }, { slot: "campaign" });
  const firstRequest = messagesOfType(sent, "playthox:session:save")[0];
  advanceTime(1001);
  const secondPromise = sdk.saveAsync({ level: 2 }, { slot: "campaign" });
  assert.equal(messagesOfType(sent, "playthox:session:save").length, 1, "the next checkpoint waits for the current slot acknowledgement");

  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:session:save-result", version: 1,
    requestId: firstRequest.data.requestId, slot: "campaign", status: "saved", storage: "cloud",
  } });
  assert.equal((await firstPromise).status, "saved");
  const secondRequest = messagesOfType(sent, "playthox:session:save").at(-1);
  assert.equal(messagesOfType(sent, "playthox:session:save").length, 2);
  assert.notEqual(secondRequest.data.requestId, firstRequest.data.requestId);
  assert.deepEqual(secondRequest.data.state, { level: 2 });
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:session:save-result", version: 1,
    requestId: secondRequest.data.requestId, slot: "campaign", status: "saved", storage: "cloud",
  } });
  assert.equal((await secondPromise).status, "saved");
});

test("state migrations upgrade restored data before invoking the game callback", async () => {
  const restored = [];
  const { sdk, parent, sent, listeners } = createSdk({
    options: {
      stateVersion: 2,
      migrations: { 1: (state) => ({ ...state, unlocked: [] }) },
      onRestore(payload) { restored.push(payload); },
    },
  });
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: { level: 3 }, stateVersion: 1 }));
  await delay(0);

  assert.equal(restored.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(restored[0])), {
    state: { level: 3, unlocked: [] },
    updatedAt: null,
    gameSlug: "sample-game",
    slot: "default",
    stateVersion: 2,
    migratedFrom: 1,
  });
  assert.equal(messagesOfType(sent, "playthox:session:ready").length, 1);
  const savePromise = sdk.saveAsync({ level: 3, unlocked: [] });
  const saveRequest = messagesOfType(sent, "playthox:session:save").at(-1);
  assert.equal(saveRequest.data.stateVersion, 2);
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:session:save-result", version: 1,
    requestId: saveRequest.data.requestId, slot: "default", status: "saved", storage: "device",
  } });
  assert.equal((await savePromise).status, "saved");
});

test("named save loading validates the reply and migrates its state", async () => {
  const { sdk, parent, sent, listeners } = createSdk({
    options: { stateVersion: 2, migrations: { 1: (state) => ({ ...state, versioned: true }) } },
  });
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));

  const loadPromise = sdk.sessions.load({ slot: "campaign" });
  const request = messagesOfType(sent, "playthox:session:load-request")[0];
  assert.equal(request.targetOrigin, playthoxOrigin);
  assert.equal(request.data.slot, "campaign");
  handleMessage({
    source: parent,
    origin: playthoxOrigin,
    data: {
      channel: "playthox",
      type: "playthox:session:load-result",
      version: 1,
      requestId: request.data.requestId,
      status: "loaded",
      session: {
        slot: "campaign",
        state: { level: 5 },
        stateVersion: 1,
        score: 50,
        playedSeconds: 90,
        updatedAt: "2026-12-12T00:00:00.000Z",
      },
    },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(await loadPromise)), {
    status: "loaded",
    session: {
      slot: "campaign",
      state: { level: 5, versioned: true },
      stateVersion: 2,
      migratedFrom: 1,
      score: 50,
      playedSeconds: 90,
      updatedAt: "2026-12-12T00:00:00.000Z",
    },
  });
});

test("achievements and analytics send only bounded identifiers and resolve typed results", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));

  const achievementPromise = sdk.achievements.unlock("first-victory");
  const achievementRequest = messagesOfType(sent, "playthox:achievements:request")[0];
  assert.equal(achievementRequest.targetOrigin, playthoxOrigin);
  assert.equal(achievementRequest.data.achievementId, "first-victory");
  assert.match(achievementRequest.data.requestId, /^ach-[a-z0-9]+-[a-z0-9]+$/i);
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:achievements:result", version: 1,
    requestId: achievementRequest.data.requestId, status: "unlocked",
  } });
  assert.equal((await achievementPromise).status, "unlocked");

  const eventPromise = sdk.analytics.track("level-complete");
  const eventRequest = messagesOfType(sent, "playthox:analytics:request")[0];
  assert.deepEqual(Object.keys(eventRequest.data).sort(), ["channel", "eventName", "requestId", "type", "version"].sort());
  assert.equal(eventRequest.data.eventName, "level-complete");
  assert.match(eventRequest.data.requestId, /^ev-[a-z0-9]+-[a-z0-9]+$/i);
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:analytics:result", version: 1,
    requestId: eventRequest.data.requestId, status: "recorded",
  } });
  assert.equal((await eventPromise).status, "recorded");
  assert.throws(() => sdk.analytics.track("Bad Event"), /Event names/);
  assert.throws(() => sdk.achievements.unlock("Uppercase"), /Achievement IDs/);
});

test("SDK requests house promotion breaks at explicit placements and trusts only the PlayThox parent", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));
  await delay(0);

  const resultPromise = sdk.ads.requestBreak({ placement: "level-end" });
  const request = messagesOfType(sent, "playthox:ads:request")[0];
  assert.equal(request.targetOrigin, playthoxOrigin);
  assert.equal(request.data.placement, "level-end");
  assert.match(request.data.requestId, /^ad-[a-z0-9]+-[a-z0-9]+$/i);

  const reply = {
    channel: "playthox",
    type: "playthox:ads:result",
    version: 1,
    requestId: request.data.requestId,
    status: "shown",
  };
  handleMessage({ source: parent, origin: "https://attacker.example", data: reply });
  handleMessage({ source: {}, origin: playthoxOrigin, data: reply });
  handleMessage({ source: parent, origin: playthoxOrigin, data: { ...reply, requestId: "not-the-pending-request" } });
  handleMessage({ source: parent, origin: playthoxOrigin, data: { ...reply, status: "paid" } });

  handleMessage({ source: parent, origin: playthoxOrigin, data: reply });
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
  const request = messagesOfType(sent, "playthox:ads:request")[0];
  assert.equal(request.targetOrigin, playthoxOrigin);
  assert.equal(request.data.bridgeToken, token);
  const reply = {
    channel: "playthox",
    type: "playthox:ads:result",
    version: 1,
    requestId: request.data.requestId,
    status: "shown",
  };
  handleMessage({ source: parent, origin: playthoxOrigin, data: { ...reply, bridgeToken: "c".repeat(48) } });
  const stillPending = await Promise.race([resultPromise.then(() => "settled"), delay(0).then(() => "pending")]);
  assert.equal(stillPending, "pending");
  handleMessage({ source: parent, origin: playthoxOrigin, data: { ...reply, bridgeToken: token } });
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

  const ready = messagesOfType(sent, "playthox:session:ready")[0];
  assert.equal(ready.targetOrigin, playthoxOrigin);
  assert.equal(ready.data.bridgeToken, token);
  assert.equal(sdk.save({ checkpoint: 2 }), true);
  const save = messagesOfType(sent, "playthox:session:save")[0];
  assert.equal(save.targetOrigin, playthoxOrigin);
  assert.equal(save.data.bridgeToken, token);
});

test("SDK multiplayer creates invite rooms, tracks presence, relays messages, and leaves safely", async () => {
  const { sdk, parent, sent, listeners } = createSdk();
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, state: null }));
  await delay(0);

  const receivedMessages = [];
  const receivedPlayers = [];
  const receivedConnections = [];
  const receivedResyncNotices = [];
  const messageListener = sdk.multiplayer.onMessage((message) => receivedMessages.push(message));
  const playersListener = sdk.multiplayer.onPlayersChanged((players) => receivedPlayers.push(players));
  const connectionListener = sdk.multiplayer.onConnectionChanged((status) => receivedConnections.push(status));
  const resyncListener = sdk.multiplayer.onResyncRequired((notice) => receivedResyncNotices.push(notice));
  const createResult = sdk.multiplayer.createRoom({ displayName: "  A\u0000da  ", maxPlayers: 4 });
  const createRequest = messagesOfType(sent, "playthox:multiplayer:request")[0];
  assert.equal(createRequest.targetOrigin, playthoxOrigin);
  assert.equal(createRequest.data.action, "create");
  assert.deepEqual(createRequest.data.payload, { displayName: "Ada", maxPlayers: 4 });
  assert.match(createRequest.data.requestId, /^mp-[a-z0-9]+-[a-z0-9]+$/i);

  const hostId = "11111111-1111-4111-8111-111111111111";
  const guestId = "22222222-2222-4222-8222-222222222222";
  const room = {
    code: "ABCD2345",
    playerId: hostId,
    displayName: "Ada",
    maxPlayers: 4,
    players: [{ playerId: hostId, displayName: "Ada" }],
  };
  const response = {
    channel: "playthox",
    type: "playthox:multiplayer:result",
    version: 1,
    requestId: createRequest.data.requestId,
    action: "create",
    status: "ready",
    room,
  };
  handleMessage({ source: parent, origin: "https://attacker.example", data: response });
  assert.equal((await Promise.race([createResult.then(() => "settled"), delay(0).then(() => "pending")])).toString(), "pending");
  handleMessage({ source: parent, origin: playthoxOrigin, data: response });
  const created = await createResult;
  assert.equal(created.status, "ready");
  assert.equal(created.room.code, "ABCD2345");
  assert.equal(sdk.multiplayer.currentRoom.playerId, hostId);

  handleMessage({
    source: parent,
    origin: playthoxOrigin,
    data: {
      channel: "playthox",
      type: "playthox:multiplayer:event",
      version: 1,
      event: "players",
      code: room.code,
      players: room.players.concat({ playerId: guestId, displayName: "Lin" }),
    },
  });
  handleMessage({
    source: parent,
    origin: playthoxOrigin,
    data: {
      channel: "playthox",
      type: "playthox:multiplayer:event",
      version: 1,
      event: "message",
      code: room.code,
      message: { playerId: guestId, type: "move", payload: { x: 3, y: 4 } },
    },
  });
  handleMessage({
    source: parent,
    origin: playthoxOrigin,
    data: {
      channel: "playthox",
      type: "playthox:multiplayer:event",
      version: 1,
      event: "connection",
      code: room.code,
      status: "connected",
    },
  });
  assert.equal(receivedPlayers.at(-1).length, 2);
  assert.equal(JSON.stringify(receivedMessages[0]), JSON.stringify({
    playerId: guestId,
    type: "move",
    payload: { x: 3, y: 4 },
    sequence: null,
    sequenceGap: false,
  }));
  assert.deepEqual(receivedConnections, ["connected"]);
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:multiplayer:event", version: 1,
    event: "connection", code: room.code, status: "reconnecting",
  } });
  assert.deepEqual(JSON.parse(JSON.stringify(await sdk.multiplayer.send("move", { x: 4, y: 4 }))), {
    status: "unavailable",
    reason: "network-unavailable",
  });
  assert.equal(messagesOfType(sent, "playthox:multiplayer:request").filter((entry) => entry.data.action === "send").length, 0);
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:multiplayer:event", version: 1,
    event: "connection", code: room.code, status: "connected",
  } });

  const sequencedMessage = {
    channel: "playthox",
    type: "playthox:multiplayer:event",
    version: 1,
    event: "message",
    code: room.code,
    message: { playerId: guestId, sequence: 2, type: "move", payload: { x: 6, y: 8 } },
  };
  handleMessage({ source: parent, origin: playthoxOrigin, data: sequencedMessage });
  handleMessage({ source: parent, origin: playthoxOrigin, data: sequencedMessage });
  assert.equal(receivedMessages.length, 2, "duplicate sequence values are discarded");
  assert.equal(receivedMessages[1].sequenceGap, true);
  assert.deepEqual(JSON.parse(JSON.stringify(receivedResyncNotices)), [{
    playerId: guestId,
    expectedSequence: 1,
    receivedSequence: 2,
  }]);

  const sendResult = sdk.multiplayer.send("move", { x: 5, y: 7 });
  const sendRequest = messagesOfType(sent, "playthox:multiplayer:request").at(-1);
  assert.equal(sendRequest.data.action, "send");
  assert.deepEqual(sendRequest.data.payload, { type: "move", sequence: 1, payload: { x: 5, y: 7 } });
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:multiplayer:result", version: 1,
    requestId: sendRequest.data.requestId, action: "send", status: "sent",
  } });
  assert.equal((await sendResult).status, "sent");

  const leaveResult = sdk.multiplayer.leaveRoom();
  const leaveRequest = messagesOfType(sent, "playthox:multiplayer:request").at(-1);
  assert.equal(leaveRequest.data.action, "leave");
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "playthox", type: "playthox:multiplayer:result", version: 1,
    requestId: leaveRequest.data.requestId, action: "leave", status: "left",
  } });
  assert.equal((await leaveResult).status, "left");
  assert.equal(sdk.multiplayer.currentRoom, null);
  messageListener();
  playersListener();
  connectionListener();
  resyncListener();
});

test("uploaded multiplayer replies require the opaque-frame token and SDK input stays bounded", async () => {
  const token = "d".repeat(48);
  const { sdk, parent, sent, listeners } = createSdk({ childOrigin: "null" });
  const handleMessage = listeners.get("message");
  handleMessage(restoreEvent({ parent, token, state: null }));
  await delay(0);

  const joinResult = sdk.multiplayer.joinRoom({ code: "abcd2345", displayName: "Mira" });
  const joinRequest = messagesOfType(sent, "playthox:multiplayer:request")[0];
  assert.equal(joinRequest.targetOrigin, playthoxOrigin);
  assert.equal(joinRequest.data.bridgeToken, token);
  assert.equal(joinRequest.data.action, "join");
  assert.equal(joinRequest.data.payload.code, "ABCD2345");
  const playerId = "33333333-3333-4333-8333-333333333333";
  const room = {
    code: "ABCD2345",
    playerId,
    displayName: "Mira",
    maxPlayers: 4,
    players: [{ playerId, displayName: "Mira" }],
  };
  const result = {
    channel: "playthox", type: "playthox:multiplayer:result", version: 1,
    requestId: joinRequest.data.requestId, action: "join", status: "ready", room,
  };
  handleMessage({ source: parent, origin: playthoxOrigin, data: { ...result, bridgeToken: "e".repeat(48) } });
  assert.equal((await Promise.race([joinResult.then(() => "settled"), delay(0).then(() => "pending")])).toString(), "pending");
  handleMessage({ source: parent, origin: playthoxOrigin, data: { ...result, bridgeToken: token } });
  assert.equal((await joinResult).room.code, "ABCD2345");
  assert.throws(() => sdk.multiplayer.createRoom({ maxPlayers: 9 }), /maxPlayers/);
  assert.throws(() => sdk.multiplayer.joinRoom({ code: "bad" }), /Room codes/);
  assert.throws(() => sdk.multiplayer.send("bad type", {}), /Message type/);
  assert.throws(() => sdk.multiplayer.send("move", { data: "x".repeat(5000) }), /4 KiB/);

  const pendingLeave = sdk.multiplayer.leaveRoom();
  sdk.destroy();
  assert.equal((await pendingLeave).status, "unavailable");
});

test("preserves the former Gamez global and wire protocol during the v1 compatibility period", async () => {
  const { sdk, window, parent, sent, listeners } = createSdk({ options: { gamezOrigin: playthoxOrigin } });
  const handleMessage = listeners.get("message");

  assert.equal(window.GamezSDK, window.PlayThoxSDK);
  handleMessage(restoreEvent({ parent, channel: "gamez", state: null }));
  assert.equal(sdk.isRestored, true);
  const ready = messagesOfType(sent, "gamez:session:ready")[0];
  assert.equal(ready.data.channel, "gamez");

  const savePromise = sdk.saveAsync({ level: 5 });
  const request = messagesOfType(sent, "gamez:session:save")[0];
  assert.equal(request.data.channel, "gamez");
  handleMessage({ source: parent, origin: playthoxOrigin, data: {
    channel: "gamez",
    type: "gamez:session:save-result",
    version: 1,
    requestId: request.data.requestId,
    slot: "default",
    status: "saved",
    storage: "device",
  } });
  assert.equal((await savePromise).status, "saved");
  sdk.destroy();
});

test("rejects unsafe PlayThox origins and removes the message listener on destroy", () => {
  const { sdk, listeners } = createSdk();
  assert.throws(() => createSdk({ options: { playthoxOrigin: "http://outside.example" } }), /HTTPS origin/);
  assert.throws(() => createSdk({ options: { playthoxOrigin: "https://gamez.example/path" } }), /HTTPS origin/);
  assert.throws(() => createSdk({ options: {
    playthoxOrigin: "https://playthox.example",
    gamezOrigin: "https://legacy.example",
  } }), /cannot point to different origins/);
  sdk.destroy();
  assert.equal(listeners.has("message"), false);
});
