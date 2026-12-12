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
    frame.contentWindow?.postMessage({
      channel: "gamez",
      type: "gamez:session:restore",
      version: 1,
      gameSlug: "sample-game",
      slot: "default",
      state: state?.state ?? null,
      stateVersion: state?.stateVersion ?? 1,
      updatedAt: state?.updatedAt ?? null,
    }, origin);
    logMessage(state ? "restore sent (default slot has data)" : "restore sent (empty default slot)");
  }

  window.addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    const message = event.data;
    if (!message || message.channel !== "gamez" || message.version !== 1 || typeof message.type !== "string") return;

    if (message.type === "gamez:session:ready") {
      logMessage("game acknowledged restore and is ready");
      return;
    }
    if (message.type === "gamez:session:request") {
      restore();
      return;
    }
    if (message.type === "gamez:session:save") {
      if (typeof message.requestId !== "string" || !/^sv-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.slot !== "string" || !slotPattern.test(message.slot)
        || !message.state || typeof message.state !== "object" || Array.isArray(message.state)) return;
      const state = cloneSaveState(message.state);
      if (!state) {
        respond("gamez:session:save-result", { requestId: message.requestId, slot: message.slot, status: "unavailable", reason: "invalid-save" });
        return;
      }
      const slots = getSlots();
      if (!Object.hasOwn(slots, message.slot) && Object.keys(slots).length >= 16) {
        respond("gamez:session:save-result", { requestId: message.requestId, slot: message.slot, status: "unavailable", reason: "slot-limit" });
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
        respond("gamez:session:save-result", {
          requestId: message.requestId,
          slot: message.slot,
          status: "saved",
          storage: "device",
          updatedAt: session.updatedAt,
        });
        logMessage(`save acknowledged · slot=${message.slot} · state v${session.stateVersion}`);
      } catch {
        respond("gamez:session:save-result", { requestId: message.requestId, slot: message.slot, status: "unavailable", reason: "local-storage" });
      }
      return;
    }
    if (message.type === "gamez:session:load-request") {
      if (typeof message.requestId !== "string" || !/^ld-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.slot !== "string" || !slotPattern.test(message.slot)) return;
      const slots = getSlots();
      const session = Object.hasOwn(slots, message.slot) ? slots[message.slot] : null;
      if (!session) {
        respond("gamez:session:load-result", { requestId: message.requestId, status: "not-found", slot: message.slot });
      } else {
        respond("gamez:session:load-result", {
          requestId: message.requestId,
          status: "loaded",
          session: { ...session, slot: message.slot },
        });
      }
      logMessage(`slot load ${session ? "returned data" : "not found"} · ${message.slot}`);
      return;
    }
    if (message.type === "gamez:achievements:request") {
      if (typeof message.requestId !== "string" || !/^ach-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.achievementId !== "string" || !idPattern.test(message.achievementId)) return;
      const unlocked = new Set(readStringArray(achievementKey).filter((id) => idPattern.test(id)).slice(0, 200));
      const existed = unlocked.has(message.achievementId);
      unlocked.add(message.achievementId);
      try {
        window.localStorage.setItem(achievementKey, JSON.stringify(Array.from(unlocked).slice(0, 200)));
      } catch {
        respond("gamez:achievements:result", { requestId: message.requestId, status: "unavailable" });
        return;
      }
      respond("gamez:achievements:result", { requestId: message.requestId, status: existed ? "already-unlocked" : "local" });
      logMessage(`private local achievement · ${message.achievementId}`);
      return;
    }
    if (message.type === "gamez:analytics:request") {
      if (typeof message.requestId !== "string" || !/^ev-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
        || typeof message.eventName !== "string" || !idPattern.test(message.eventName)) return;
      const aggregates = readAggregates();
      const exists = Object.hasOwn(aggregates, message.eventName);
      if (!exists && Object.keys(aggregates).length >= 32) {
        respond("gamez:analytics:result", { requestId: message.requestId, status: "limit-reached" });
        return;
      }
      aggregates[message.eventName] = Math.min(10000, (aggregates[message.eventName] || 0) + 1);
      try {
        window.localStorage.setItem(aggregateKey, JSON.stringify(aggregates));
      } catch {
        respond("gamez:analytics:result", { requestId: message.requestId, status: "unavailable" });
        return;
      }
      respond("gamez:analytics:result", { requestId: message.requestId, status: "recorded" });
      logMessage(`local aggregate event · ${message.eventName} (${aggregates[message.eventName]})`);
    }
  });

  frame.addEventListener("load", restore);
  frame.src = `/game?gamezOrigin=${encodeURIComponent(origin)}`;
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
