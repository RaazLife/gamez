(() => {
  "use strict";

  const origin = window.location.origin;
  const frame = document.querySelector("#simulated-game");
  const log = document.querySelector("#bridge-log");
  const storageKey = "playthox:sdk-simulator:sample-game";
  const achievementKey = `${storageKey}:achievements`;
  const aggregateKey = `${storageKey}:aggregates`;
  const slotPattern = /^[a-z0-9][a-z0-9_-]{0,31}$/;
  const idPattern = /^[a-z0-9][a-z0-9._-]{0,47}$/;
  const playThoxChannel = "playthox";
  const legacyGamezChannel = "gamez";
  let activeChannel = playThoxChannel;

  function normalizeMessageType(message) {
    if (message.channel === playThoxChannel && message.type.startsWith("playthox:")) return message.type;
    if (message.channel === legacyGamezChannel && message.type.startsWith("gamez:")) {
      return `playthox:${message.type.slice("gamez:".length)}`;
    }
    return null;
  }

  function postToGame(type, payload, channel = activeChannel) {
    const wireType = channel === legacyGamezChannel && type.startsWith("playthox:")
      ? `gamez:${type.slice("playthox:".length)}`
      : type;
    frame.contentWindow?.postMessage({ channel, type: wireType, version: 1, ...payload }, origin);
  }

  function respond(type, payload) {
    postToGame(type, payload, activeChannel);
  }

  function logMessage(message) {
    const item = document.createElement("li");
    item.textContent = `${new Date().toLocaleTimeString()} · ${message}`;
    log.prepend(item);
    while (log.children.length > 40) log.lastElementChild.remove();
  }

  function getSlots() {
    try {
      const value = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
      if (!value || typeof value !== "object" || Array.isArray(value)) return Object.create(null);
      const slots = Object.create(null);
      for (const key of Object.keys(value)) {
        if (slotPattern.test(key)) slots[key] = value[key];
      }
      return slots;
    } catch {
      return Object.create(null);
    }
  }

  function readStringArray(key) {
    try {
      const value = JSON.parse(window.localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
    } catch {
      return [];
    }
  }

  function readAggregates() {
    try {
      const value = JSON.parse(window.localStorage.getItem(aggregateKey) || "{}");
      if (!value || typeof value !== "object" || Array.isArray(value)) return Object.create(null);
      const aggregates = Object.create(null);
      for (const key of Object.keys(value)) {
        if (idPattern.test(key) && Number.isSafeInteger(value[key]) && value[key] >= 0) aggregates[key] = value[key];
      }
      return aggregates;
    } catch {
      return Object.create(null);
    }
  }

  function cloneSaveState(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    try {
      const serialized = JSON.stringify(value);
      if (typeof serialized !== "string" || new TextEncoder().encode(serialized).byteLength > 48 * 1024) return null;
      const parsed = JSON.parse(serialized);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function restore() {
    const state = getSlots().default ?? null;
    const restorePayload = {
      gameSlug: "sample-game",
      slot: "default",
      state: state?.state ?? null,
      stateVersion: state?.stateVersion ?? 1,
      updatedAt: state?.updatedAt ?? null,
    };
    postToGame("playthox:session:restore", restorePayload, playThoxChannel);
    // Send the legacy envelope as well so older cached GamezSDK builds still restore.
    postToGame("playthox:session:restore", restorePayload, legacyGamezChannel);
    logMessage(state ? "restore sent (default slot has data)" : "restore sent (empty default slot)");
  }

  window.addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    const message = event.data;
    if (!message || typeof message !== "object" || Array.isArray(message)
      || (message.channel !== playThoxChannel && message.channel !== legacyGamezChannel)
      || message.version !== 1 || typeof message.type !== "string") return;
    const messageType = normalizeMessageType(message);
    if (!messageType) return;
    activeChannel = message.channel;

    if (messageType === "playthox:session:ready") {
      logMessage("game acknowledged restore and is ready");
      return;
    }
    if (messageType === "playthox:session:request") {
      restore();
      return;
    }
    if (messageType === "playthox:session:save") {
      if (typeof message.requestId !== "string" || !/^sv-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.slot !== "string" || !slotPattern.test(message.slot)
        || !message.state || typeof message.state !== "object" || Array.isArray(message.state)) return;
      const state = cloneSaveState(message.state);
      if (!state) {
        respond("playthox:session:save-result", { requestId: message.requestId, slot: message.slot, status: "unavailable", reason: "invalid-save" });
        return;
      }
      const slots = getSlots();
      if (!Object.hasOwn(slots, message.slot) && Object.keys(slots).length >= 16) {
        respond("playthox:session:save-result", { requestId: message.requestId, slot: message.slot, status: "unavailable", reason: "slot-limit" });
        return;
      }
      const session = {
        state,
        stateVersion: Number.isSafeInteger(message.stateVersion) && message.stateVersion >= 1 && message.stateVersion <= 2_147_483_647 ? message.stateVersion : 1,
        score: Number.isSafeInteger(message.score) ? Math.max(0, message.score) : 0,
        playedSeconds: Number.isSafeInteger(message.playedSeconds) ? Math.max(0, message.playedSeconds) : 0,
        updatedAt: new Date().toISOString(),
      };
      slots[message.slot] = session;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(slots));
        respond("playthox:session:save-result", {
          requestId: message.requestId,
          slot: message.slot,
          status: "saved",
          storage: "device",
          updatedAt: session.updatedAt,
        });
        logMessage(`save acknowledged · slot=${message.slot} · state v${session.stateVersion}`);
      } catch {
        respond("playthox:session:save-result", { requestId: message.requestId, slot: message.slot, status: "unavailable", reason: "local-storage" });
      }
      return;
    }
    if (messageType === "playthox:session:load-request") {
      if (typeof message.requestId !== "string" || !/^ld-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.slot !== "string" || !slotPattern.test(message.slot)) return;
      const slots = getSlots();
      const session = Object.hasOwn(slots, message.slot) ? slots[message.slot] : null;
      if (!session) {
        respond("playthox:session:load-result", { requestId: message.requestId, status: "not-found", slot: message.slot });
      } else {
        respond("playthox:session:load-result", {
          requestId: message.requestId,
          status: "loaded",
          session: { ...session, slot: message.slot },
        });
      }
      logMessage(`slot load ${session ? "returned data" : "not found"} · ${message.slot}`);
      return;
    }
    if (messageType === "playthox:achievements:request") {
      if (typeof message.requestId !== "string" || !/^ach-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.achievementId !== "string" || !idPattern.test(message.achievementId)) return;
      const unlocked = new Set(readStringArray(achievementKey).filter((id) => idPattern.test(id)).slice(0, 200));
      const existed = unlocked.has(message.achievementId);
      unlocked.add(message.achievementId);
      try {
        window.localStorage.setItem(achievementKey, JSON.stringify(Array.from(unlocked).slice(0, 200)));
      } catch {
        respond("playthox:achievements:result", { requestId: message.requestId, status: "unavailable" });
        return;
      }
      respond("playthox:achievements:result", { requestId: message.requestId, status: existed ? "already-unlocked" : "local" });
      logMessage(`private local achievement · ${message.achievementId}`);
      return;
    }
    if (messageType === "playthox:analytics:request") {
      if (typeof message.requestId !== "string" || !/^ev-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.eventName !== "string" || !idPattern.test(message.eventName)) return;
      const aggregates = readAggregates();
      const exists = Object.hasOwn(aggregates, message.eventName);
      if (!exists && Object.keys(aggregates).length >= 32) {
        respond("playthox:analytics:result", { requestId: message.requestId, status: "limit-reached" });
        return;
      }
      aggregates[message.eventName] = Math.min(10000, (aggregates[message.eventName] || 0) + 1);
      try {
        window.localStorage.setItem(aggregateKey, JSON.stringify(aggregates));
      } catch {
        respond("playthox:analytics:result", { requestId: message.requestId, status: "unavailable" });
        return;
      }
      respond("playthox:analytics:result", { requestId: message.requestId, status: "recorded" });
      logMessage(`local aggregate event · ${message.eventName} (${aggregates[message.eventName]})`);
    }
  });

  frame.addEventListener("load", restore);
  frame.src = `/game?playthoxOrigin=${encodeURIComponent(origin)}`;
  document.querySelector("#clear-data").addEventListener("click", () => {
    try {
      window.localStorage.removeItem(storageKey);
      window.localStorage.removeItem(achievementKey);
      window.localStorage.removeItem(aggregateKey);
    } catch {
      logMessage("browser storage is unavailable; data could not be cleared");
      return;
    }
    log.replaceChildren();
    logMessage("local test data cleared; reloading the game frame");
    frame.contentWindow?.location.reload();
  });
})();
