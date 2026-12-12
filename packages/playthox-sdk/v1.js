(function attachPlayThoxSdk(global) {
  "use strict";

  var VERSION = 1;
  var CHANNEL = "playthox";
  var LEGACY_CHANNEL = "gamez";
  var MESSAGE_PREFIX = CHANNEL + ":";
  var LEGACY_MESSAGE_PREFIX = LEGACY_CHANNEL + ":";
  var DEFAULT_PLAYTHOX_ORIGIN = "https://gamez-psi.vercel.app";
  var MAX_STATE_BYTES = 48 * 1024;
  var MIN_SAVE_INTERVAL_MS = 1000;
  var SAVE_ACK_TIMEOUT_MS = 5000;
  var SAVE_MAX_RETRIES = 3;
  var MAX_SAVE_SLOTS = 16;
  var SAVE_SLOT_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
  var ACHIEVEMENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,47}$/;
  var ANALYTICS_EVENT_PATTERN = /^[a-z0-9][a-z0-9._-]{0,47}$/;
  var AD_BREAK_TIMEOUT_MS = 15000;
  var AD_BREAK_PLACEMENTS = Object.freeze({ "level-end": true, pause: true, "user-requested": true });
  var MULTIPLAYER_TIMEOUT_MS = 15000;
  var MULTIPLAYER_MAX_MESSAGE_BYTES = 4096;
  var MULTIPLAYER_MESSAGES_PER_SECOND = 20;
  var ANALYTICS_MAX_EVENTS_PER_MINUTE = 10;
  var MULTIPLAYER_INVITE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
  var MULTIPLAYER_MESSAGE_TYPE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/;
  var PLAYER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  var SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  function isBridgeChannel(value) {
    return value === CHANNEL || value === LEGACY_CHANNEL;
  }

  function normalizeMessageType(value, channel) {
    if (typeof value !== "string") return "";
    if (channel === CHANNEL && value.indexOf(MESSAGE_PREFIX) === 0) return value;
    if (channel === LEGACY_CHANNEL && value.indexOf(LEGACY_MESSAGE_PREFIX) === 0) {
      return MESSAGE_PREFIX + value.slice(LEGACY_MESSAGE_PREFIX.length);
    }
    return "";
  }

  function formatMessageType(value, channel) {
    if (channel === LEGACY_CHANNEL && typeof value === "string" && value.indexOf(MESSAGE_PREFIX) === 0) {
      return LEGACY_MESSAGE_PREFIX + value.slice(MESSAGE_PREFIX.length);
    }
    return value;
  }

  function normalizeOrigin(value) {
    if (typeof value !== "string" || !value.trim()) {
      throw new TypeError("Provide the exact PlayThox site origin in playthoxOrigin.");
    }

    var url;
    try {
      url = new URL(value.trim());
    } catch {
      throw new TypeError("playthoxOrigin must be an origin such as https://gamez-psi.vercel.app.");
    }

    var isLocalHttp = url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");
    if ((url.protocol !== "https:" && !isLocalHttp) || url.username || url.password ||
        (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
      throw new TypeError("playthoxOrigin must be an HTTPS origin without a path, query, or credentials. HTTP is allowed only for localhost testing.");
    }
    return url.origin;
  }

  function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.prototype.toString.call(value) !== "[object Object]") return false;
    var prototype = Object.getPrototypeOf(value);
    if (prototype === null || prototype === Object.prototype) return true;
    return Object.getPrototypeOf(prototype) === null && typeof prototype.constructor === "function" && prototype.constructor.name === "Object";
  }

  function utf8Length(value) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(value).length;
    return unescape(encodeURIComponent(value)).length;
  }

  function cloneState(value) {
    if (!isPlainObject(value)) throw new TypeError("A PlayThox checkpoint must be a JSON object.");
    var serialized;
    try {
      serialized = JSON.stringify(value);
    } catch {
      throw new TypeError("This checkpoint cannot be represented as JSON.");
    }
    if (typeof serialized !== "string") throw new TypeError("This checkpoint cannot be represented as JSON.");
    if (utf8Length(serialized) > MAX_STATE_BYTES) throw new RangeError("A PlayThox checkpoint must be no larger than 48 KiB.");

    var parsed = JSON.parse(serialized);
    if (!isPlainObject(parsed)) throw new TypeError("A PlayThox checkpoint must be a JSON object.");
    return parsed;
  }

  function safeCounter(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    return Math.min(2147483647, Math.max(0, Math.floor(value)));
  }

  function normalizeStateVersion(value, fallback) {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 2147483647
      ? value
      : fallback;
  }

  function normalizeSaveSlot(value) {
    var slot = value === undefined ? "default" : value;
    if (typeof slot !== "string" || !SAVE_SLOT_PATTERN.test(slot)) {
      throw new TypeError("Save slots use 1 to 32 lowercase letters, numbers, underscores, or hyphens.");
    }
    return slot;
  }

  function connect(options) {
    var settings = options || {};
    if (!isPlainObject(settings)) throw new TypeError("PlayThoxSDK.connect expects an options object.");
    if (settings.onRestore !== undefined && typeof settings.onRestore !== "function") {
      throw new TypeError("onRestore must be a function when provided.");
    }
    if (settings.onError !== undefined && typeof settings.onError !== "function") {
      throw new TypeError("onError must be a function when provided.");
    }
    var targetStateVersion = settings.stateVersion === undefined ? 1 : normalizeStateVersion(settings.stateVersion, 0);
    if (targetStateVersion < 1) throw new RangeError("stateVersion must be a positive whole number.");
    var migrations = settings.migrations === undefined ? {} : settings.migrations;
    if (!isPlainObject(migrations)) throw new TypeError("migrations must be an object of version-to-function steps.");
    Object.keys(migrations).forEach(function validateMigration(key) {
      if (!/^[1-9][0-9]*$/.test(key) || !Number.isSafeInteger(Number(key)) || typeof migrations[key] !== "function") {
        throw new TypeError("Each migration key must be a prior state version with a function value.");
      }
    });

    if (settings.playthoxOrigin !== undefined && settings.gamezOrigin !== undefined
        && normalizeOrigin(settings.playthoxOrigin) !== normalizeOrigin(settings.gamezOrigin)) {
      throw new TypeError("playthoxOrigin and the deprecated gamezOrigin option cannot point to different origins.");
    }
    var configuredOrigin = settings.playthoxOrigin !== undefined ? settings.playthoxOrigin : settings.gamezOrigin;
    var playthoxOrigin = normalizeOrigin(configuredOrigin === undefined ? DEFAULT_PLAYTHOX_ORIGIN : configuredOrigin);
    var embedded = Boolean(global.parent && global.parent !== global);
    var autoReady = settings.autoReady !== false;
    var onRestore = settings.onRestore;
    var onError = settings.onError;
    var parentOrigin = "";
    var bridgeChannel = null;
    var bridgeToken = null;
    var hasTokenMode = false;
    var hasReceivedRestore = false;
    var restoreGeneration = 0;
    var readyGeneration = 0;
    var currentGameSlug = null;
    var lastSaveAtBySlot = new Map();
    var pendingSaves = new Map();
    var saveQueuesBySlot = new Map();
    var activeSaveBySlot = new Map();
    var flushWaiters = new Set();
    var knownSaveSlots = new Set(["default"]);
    var nextSaveRequestId = 0;
    var pendingSessionLoads = new Map();
    var nextSessionLoadId = 0;
    var nextAchievementId = 0;
    var pendingAchievements = new Map();
    var nextAnalyticsId = 0;
    var pendingAnalytics = new Map();
    var analyticsWindowStartedAt = 0;
    var analyticsEventsInWindow = 0;
    var nextAdBreakId = 0;
    var pendingAdBreaks = new Map();
    var nextMultiplayerRequestId = 0;
    var pendingMultiplayerRequests = new Map();
    var multiplayerMessageListeners = new Set();
    var multiplayerPlayersListeners = new Set();
    var multiplayerConnectionListeners = new Set();
    var multiplayerLifecycleListeners = new Set();
    var multiplayerResyncListeners = new Set();
    var currentMultiplayerRoom = null;
    var multiplayerConnectionStatus = "disconnected";
    var receivedSequenceByPlayer = new Map();
    var nextOutgoingSequence = 0;
    var multiplayerMessageWindowStartedAt = 0;
    var multiplayerMessagesInWindow = 0;
    var destroyed = false;

    function reportError(error) {
      if (onError) {
        try {
          onError(error);
        } catch {
          // Reporting a callback error must not break the game's own loop.
        }
      }
    }

    function post(type, payload) {
      if (!embedded || destroyed || !hasReceivedRestore || !parentOrigin || !bridgeChannel) return false;
      var message = Object.assign({
        channel: bridgeChannel,
        type: formatMessageType(type, bridgeChannel),
        version: VERSION,
      }, payload || {});
      if (bridgeToken) message.bridgeToken = bridgeToken;
      global.parent.postMessage(message, parentOrigin);
      return true;
    }

    function sendReady() {
      if (!hasReceivedRestore) return false;
      if (readyGeneration === restoreGeneration) return true;
      if (!post("playthox:session:ready")) return false;
      readyGeneration = restoreGeneration;
      return true;
    }

    function makeTimer(callback, delay) {
      var timer = global.setTimeout(callback, delay);
      if (timer && typeof timer.unref === "function") timer.unref();
      return timer;
    }

    function clearSaveTimer(item) {
      if (item.timer !== null) global.clearTimeout(item.timer);
      item.timer = null;
    }

    function notifyFlushWaiters() {
      if (pendingSaves.size > 0) return;
      Array.from(flushWaiters).forEach(function finishFlush(waiter) {
        global.clearTimeout(waiter.timer);
        flushWaiters.delete(waiter);
        waiter.resolve({ status: "flushed", pending: 0 });
      });
    }

    function resolveSaveResult(item, result) {
      if (item.resultResolved) return;
      item.resultResolved = true;
      item.resolve(result);
    }

    function startNextSave(slot) {
      if (destroyed || activeSaveBySlot.has(slot)) return;
      var queue = saveQueuesBySlot.get(slot);
      while (queue && queue.length && !pendingSaves.has(queue[0].requestId)) queue.shift();
      if (!queue || !queue.length) {
        saveQueuesBySlot.delete(slot);
        return;
      }
      var item = queue.shift();
      activeSaveBySlot.set(slot, item.requestId);
      sendSaveAttempt(item);
    }

    function settleSave(requestId, result) {
      var item = pendingSaves.get(requestId);
      if (!item) return;
      clearSaveTimer(item);
      if (result.status === "saved") {
        pendingSaves.delete(requestId);
        resolveSaveResult(item, result);
        if (activeSaveBySlot.get(item.slot) === requestId) {
          activeSaveBySlot.delete(item.slot);
          startNextSave(item.slot);
        }
        notifyFlushWaiters();
        return;
      }

      var retryAfter = typeof result.retryAfterMs === "number"
        ? Math.min(10000, Math.max(250, Math.floor(result.retryAfterMs)))
        : Math.min(10000, 500 * Math.pow(2, Math.max(0, item.attempts - 1)));
      if (item.attempts >= SAVE_MAX_RETRIES) {
        resolveSaveResult(item, { status: "queued", reason: result.reason || "offline", slot: item.slot });
        retryAfter = Math.max(retryAfter, 15000);
      }
      item.timer = makeTimer(function retrySave() {
        item.timer = null;
        sendSaveAttempt(item);
      }, retryAfter);
    }

    function sendSaveAttempt(item) {
      if (!pendingSaves.has(item.requestId)
          || activeSaveBySlot.get(item.slot) !== item.requestId
          || destroyed) return;
      clearSaveTimer(item);
      item.attempts += 1;
      var posted = post("playthox:session:save", {
        requestId: item.requestId,
        slot: item.slot,
        stateVersion: item.stateVersion,
        state: item.state,
        score: item.score,
        playedSeconds: item.playedSeconds,
      });
      if (!posted) {
        settleSave(item.requestId, { status: "unavailable", reason: "not-ready" });
        return;
      }
      item.timer = makeTimer(function onSaveAckTimeout() {
        item.timer = null;
        settleSave(item.requestId, { status: "unavailable", reason: "ack-timeout" });
      }, SAVE_ACK_TIMEOUT_MS);
    }

    function retryPendingSaves() {
      activeSaveBySlot.forEach(function retry(requestId) {
        var item = pendingSaves.get(requestId);
        if (!item) return;
        clearSaveTimer(item);
        sendSaveAttempt(item);
      });
    }

    function enqueueSave(state, progress) {
      var safeState = cloneState(state);
      var details = progress === undefined ? {} : progress;
      if (!isPlainObject(details)) throw new TypeError("Progress metrics must be an object.");
      var slot = normalizeSaveSlot(details.slot);
      var stateVersion = normalizeStateVersion(details.stateVersion, targetStateVersion);
      if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration || !parentOrigin) {
        return { accepted: false, result: { status: "unavailable", reason: "not-ready" } };
      }
      if (!knownSaveSlots.has(slot) && knownSaveSlots.size >= MAX_SAVE_SLOTS) {
        return { accepted: false, result: { status: "unavailable", reason: "slot-limit" } };
      }
      var now = Date.now();
      var lastSaveAt = lastSaveAtBySlot.get(slot) || 0;
      if (now - lastSaveAt < MIN_SAVE_INTERVAL_MS) {
        return { accepted: false, result: { status: "unavailable", reason: "rate-limited", retryAfterMs: MIN_SAVE_INTERVAL_MS - (now - lastSaveAt) } };
      }
      lastSaveAtBySlot.set(slot, now);
      knownSaveSlots.add(slot);

      var requestId = "sv-" + now.toString(36) + "-" + (++nextSaveRequestId).toString(36);
      var item = {
        requestId: requestId,
        slot: slot,
        stateVersion: stateVersion,
        state: safeState,
        score: safeCounter(details.score),
        playedSeconds: safeCounter(details.playedSeconds),
        attempts: 0,
        timer: null,
        resultResolved: false,
        resolve: null,
      };
      item.promise = new Promise(function waitForSaveResult(resolve) { item.resolve = resolve; });
      pendingSaves.set(requestId, item);
      var slotQueue = saveQueuesBySlot.get(slot);
      if (!slotQueue) {
        slotQueue = [];
        saveQueuesBySlot.set(slot, slotQueue);
      }
      slotQueue.push(item);
      startNextSave(slot);
      return { accepted: true, item: item };
    }

    function flushSaves(options) {
      var settings = options === undefined ? {} : options;
      if (!isPlainObject(settings)) throw new TypeError("playthox.flush expects an options object.");
      var timeoutMs = settings.timeoutMs === undefined ? 10000 : settings.timeoutMs;
      if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs < 0) {
        throw new RangeError("timeoutMs must be a non-negative number.");
      }
      if (!pendingSaves.size) return Promise.resolve({ status: "flushed", pending: 0 });
      retryPendingSaves();
      if (!pendingSaves.size) return Promise.resolve({ status: "flushed", pending: 0 });
      return new Promise(function waitForPendingSaves(resolve) {
        var waiter = { resolve: resolve, timer: null };
        if (!pendingSaves.size) {
          resolve({ status: "flushed", pending: 0 });
          return;
        }
        waiter.timer = makeTimer(function onFlushTimeout() {
          flushWaiters.delete(waiter);
          resolve({ status: "queued", pending: pendingSaves.size });
        }, Math.min(60000, Math.floor(timeoutMs)));
        flushWaiters.add(waiter);
      });
    }

    function migrateState(state, fromVersion) {
      var version = normalizeStateVersion(fromVersion, 1);
      if (state === null) {
        return { state: null, stateVersion: targetStateVersion, migratedFrom: null };
      }
      if (version === targetStateVersion) {
        return { state: state, stateVersion: version, migratedFrom: null };
      }
      if (version > targetStateVersion) {
        return Promise.reject(new Error("This save uses a newer state version than this game supports."));
      }
      var originalVersion = version;
      var result = Promise.resolve(state);
      while (version < targetStateVersion) {
        (function addMigrationStep(sourceVersion) {
          var migrate = migrations[String(sourceVersion)];
          if (typeof migrate !== "function") {
            result = result.then(function missingMigration() {
              throw new Error("No migration is registered for save version " + sourceVersion + ".");
            });
          } else {
            result = result.then(function applyMigration(currentState) {
              return Promise.resolve(migrate(cloneState(currentState))).then(cloneState);
            });
          }
        })(version);
        version += 1;
      }
      return result.then(function migrated(finalState) {
        return { state: finalState, stateVersion: targetStateVersion, migratedFrom: originalVersion };
      });
    }

    function settleSessionLoad(requestId, result) {
      var pending = pendingSessionLoads.get(requestId);
      if (!pending) return;
      global.clearTimeout(pending.timeout);
      pendingSessionLoads.delete(requestId);
      pending.resolve(result);
    }

    function requestSaveSlotLoad(options) {
      var requestOptions = options === undefined ? {} : options;
      if (!isPlainObject(requestOptions)) throw new TypeError("playthox.sessions.load expects an options object.");
      var slot = normalizeSaveSlot(requestOptions.slot);
      if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration || !parentOrigin) {
        return Promise.resolve({ status: "unavailable", reason: "not-ready" });
      }
      var requestId = "ld-" + Date.now().toString(36) + "-" + (++nextSessionLoadId).toString(36);
      return new Promise(function waitForSaveSlot(resolve) {
        var timeout = makeTimer(function onLoadTimeout() {
          settleSessionLoad(requestId, { status: "unavailable", reason: "timeout" });
        }, MULTIPLAYER_TIMEOUT_MS);
        pendingSessionLoads.set(requestId, { resolve: resolve, timeout: timeout, slot: slot });
        if (!post("playthox:session:load-request", { requestId: requestId, slot: slot })) {
          settleSessionLoad(requestId, { status: "unavailable", reason: "not-ready" });
        }
      });
    }

    function requestAchievementUnlock(achievementId) {
      if (typeof achievementId !== "string" || !ACHIEVEMENT_ID_PATTERN.test(achievementId)) {
        throw new TypeError("Achievement IDs use 1 to 48 lowercase letters, numbers, dots, underscores, or hyphens.");
      }
      if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration || !parentOrigin) {
        return Promise.resolve({ status: "unavailable" });
      }
      var requestId = "ach-" + Date.now().toString(36) + "-" + (++nextAchievementId).toString(36);
      return new Promise(function waitForAchievement(resolve) {
        var timeout = makeTimer(function onAchievementTimeout() {
          var pending = pendingAchievements.get(requestId);
          if (!pending) return;
          pendingAchievements.delete(requestId);
          pending.resolve({ status: "unavailable" });
        }, MULTIPLAYER_TIMEOUT_MS);
        pendingAchievements.set(requestId, { resolve: resolve, timeout: timeout });
        if (!post("playthox:achievements:request", { requestId: requestId, achievementId: achievementId })) {
          global.clearTimeout(timeout);
          pendingAchievements.delete(requestId);
          resolve({ status: "unavailable" });
        }
      });
    }

    function trackAggregateEvent(eventName) {
      if (typeof eventName !== "string" || !ANALYTICS_EVENT_PATTERN.test(eventName)) {
        throw new TypeError("Event names use 1 to 48 lowercase letters, numbers, dots, underscores, or hyphens.");
      }
      if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration || !parentOrigin) {
        return Promise.resolve({ status: "unavailable" });
      }
      var now = Date.now();
      if (now - analyticsWindowStartedAt >= 60000) {
        analyticsWindowStartedAt = now;
        analyticsEventsInWindow = 0;
      }
      if (analyticsEventsInWindow >= ANALYTICS_MAX_EVENTS_PER_MINUTE) {
        return Promise.resolve({ status: "rate-limited" });
      }
      analyticsEventsInWindow += 1;
      var requestId = "ev-" + now.toString(36) + "-" + (++nextAnalyticsId).toString(36);
      return new Promise(function waitForAggregateEvent(resolve) {
        var timeout = makeTimer(function onEventTimeout() {
          var pending = pendingAnalytics.get(requestId);
          if (!pending) return;
          pendingAnalytics.delete(requestId);
          pending.resolve({ status: "unavailable" });
        }, MULTIPLAYER_TIMEOUT_MS);
        pendingAnalytics.set(requestId, { resolve: resolve, timeout: timeout });
        if (!post("playthox:analytics:request", { requestId: requestId, eventName: eventName })) {
          global.clearTimeout(timeout);
          pendingAnalytics.delete(requestId);
          resolve({ status: "unavailable" });
        }
      });
    }

    function settleAdBreak(requestId, status) {
      var pending = pendingAdBreaks.get(requestId);
      if (!pending) return;
      global.clearTimeout(pending.timeout);
      pendingAdBreaks.delete(requestId);
      pending.resolve({ status: status });
    }

    function hasExpectedBridgeToken(message) {
      return bridgeToken !== null
        ? message.bridgeToken === bridgeToken
        : message.bridgeToken === undefined || message.bridgeToken === null;
    }

    function normalizeMultiplayerDisplayName(value) {
      if (typeof value !== "string") return "Player";
      var normalized = value.normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, "").trim();
      return Array.from(normalized).slice(0, 24).join("") || "Player";
    }

    function normalizeMultiplayerPlayer(value) {
      if (!isPlainObject(value) || typeof value.playerId !== "string" || !PLAYER_ID_PATTERN.test(value.playerId)) return null;
      return { playerId: value.playerId, displayName: normalizeMultiplayerDisplayName(value.displayName) };
    }

    function normalizeMultiplayerRoom(value) {
      if (!isPlainObject(value)
          || typeof value.code !== "string" || !MULTIPLAYER_INVITE_CODE_PATTERN.test(value.code)
          || typeof value.playerId !== "string" || !PLAYER_ID_PATTERN.test(value.playerId)
          || !Number.isInteger(value.maxPlayers) || value.maxPlayers < 2 || value.maxPlayers > 8
          || !Array.isArray(value.players)) return null;

      var players = value.players.slice(0, 8).map(normalizeMultiplayerPlayer).filter(Boolean);
      if (!players.some(function isCurrentPlayer(player) { return player.playerId === value.playerId; })) {
        players.push({ playerId: value.playerId, displayName: normalizeMultiplayerDisplayName(value.displayName) });
      }
      return {
        code: value.code,
        playerId: value.playerId,
        displayName: normalizeMultiplayerDisplayName(value.displayName),
        maxPlayers: value.maxPlayers,
        players: players.slice(0, value.maxPlayers),
      };
    }

    function settleMultiplayerRequest(requestId, result) {
      var pending = pendingMultiplayerRequests.get(requestId);
      if (!pending) return;
      global.clearTimeout(pending.timeout);
      pendingMultiplayerRequests.delete(requestId);
      if ((pending.action === "create" || pending.action === "join") && result.status === "ready" && result.room) {
        currentMultiplayerRoom = result.room;
        multiplayerConnectionStatus = "connected";
        receivedSequenceByPlayer.clear();
        nextOutgoingSequence = 0;
      } else if (pending.action === "leave" && result.status === "left") {
        currentMultiplayerRoom = null;
        multiplayerConnectionStatus = "disconnected";
        receivedSequenceByPlayer.clear();
        nextOutgoingSequence = 0;
      }
      pending.resolve(result);
    }

    function requestMultiplayer(action, payload) {
      if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration || !parentOrigin) {
        return Promise.resolve({ status: "unavailable" });
      }
      if ((action === "create" || action === "join") && currentMultiplayerRoom) {
        return Promise.resolve({ status: "unavailable", reason: "already-in-room" });
      }
      if ((action === "send" || action === "leave") && !currentMultiplayerRoom) {
        return Promise.resolve({ status: "unavailable", reason: "not-in-room" });
      }
      if (action === "send" && multiplayerConnectionStatus !== "connected") {
        return Promise.resolve({ status: "unavailable", reason: "network-unavailable" });
      }
      if (pendingMultiplayerRequests.size >= MULTIPLAYER_MESSAGES_PER_SECOND) {
        return Promise.resolve({ status: "unavailable", reason: "rate-limited" });
      }

      var requestId = "mp-" + Date.now().toString(36) + "-" + (++nextMultiplayerRequestId).toString(36);
      return new Promise(function waitForMultiplayerRequest(resolve) {
        var timeout = global.setTimeout(function onMultiplayerTimeout() {
          settleMultiplayerRequest(requestId, { status: "unavailable", reason: "timeout" });
        }, MULTIPLAYER_TIMEOUT_MS);
        pendingMultiplayerRequests.set(requestId, { action: action, resolve: resolve, timeout: timeout });
        if (!post("playthox:multiplayer:request", { requestId: requestId, action: action, payload: payload || {} })) {
          settleMultiplayerRequest(requestId, { status: "unavailable" });
        }
      });
    }

    function requestAdBreak(options) {
      var requestOptions = options === undefined ? {} : options;
      if (!isPlainObject(requestOptions)) throw new TypeError("playthox.ads.requestBreak expects an options object.");
      var placement = requestOptions.placement === undefined ? "level-end" : requestOptions.placement;
      if (typeof placement !== "string" || !Object.prototype.hasOwnProperty.call(AD_BREAK_PLACEMENTS, placement)) {
        throw new TypeError("placement must be level-end, pause, or user-requested.");
      }
      if (!embedded || destroyed || !hasReceivedRestore || !parentOrigin || pendingAdBreaks.size > 0) {
        return Promise.resolve({ status: "unavailable" });
      }

      var requestId = "ad-" + Date.now().toString(36) + "-" + (++nextAdBreakId).toString(36);
      return new Promise(function waitForAdBreak(resolve) {
        var timeout = global.setTimeout(function onAdBreakTimeout() {
          settleAdBreak(requestId, "unavailable");
        }, AD_BREAK_TIMEOUT_MS);
        pendingAdBreaks.set(requestId, { resolve: resolve, timeout: timeout });
        if (!post("playthox:ads:request", { requestId: requestId, placement: placement })) {
          settleAdBreak(requestId, "unavailable");
        }
      });
    }

    function handleMessage(event) {
      if (destroyed || !embedded || event.source !== global.parent || event.origin !== playthoxOrigin) return;
      if (!isPlainObject(event.data)) return;

      var message = event.data;
      if (!isBridgeChannel(message.channel) || message.version !== VERSION) return;
      if (bridgeChannel && message.channel !== bridgeChannel) return;
      var messageType = normalizeMessageType(message.type, message.channel);
      if (!messageType) return;

      if (messageType === "playthox:session:save-result") {
        if (!hasExpectedBridgeToken(message)
            || typeof message.requestId !== "string"
            || !/^sv-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)) return;
        if (message.status === "saved" && (message.storage === "cloud" || message.storage === "device")) {
          settleSave(message.requestId, {
            status: "saved",
            storage: message.storage,
            slot: typeof message.slot === "string" && SAVE_SLOT_PATTERN.test(message.slot) ? message.slot : "default",
            updatedAt: typeof message.updatedAt === "string" ? message.updatedAt : null,
          });
        } else if (message.status === "retry" || message.status === "unavailable") {
          settleSave(message.requestId, {
            status: "unavailable",
            reason: typeof message.reason === "string" ? message.reason.slice(0, 48) : "unavailable",
            retryAfterMs: message.retryAfterMs,
          });
        }
        return;
      }

      if (messageType === "playthox:session:load-result") {
        if (!hasExpectedBridgeToken(message)
            || typeof message.requestId !== "string"
            || !/^ld-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)) return;
        var pendingLoad = pendingSessionLoads.get(message.requestId);
        if (!pendingLoad) return;
        if (message.status === "not-found") {
          settleSessionLoad(message.requestId, { status: "not-found", slot: pendingLoad.slot });
          return;
        }
        if (message.status !== "loaded" || !isPlainObject(message.session)) return;
        var loaded = message.session;
        if (loaded.slot !== pendingLoad.slot
            || (loaded.updatedAt !== null && loaded.updatedAt !== undefined && typeof loaded.updatedAt !== "string")) return;
        var loadedState;
        try { loadedState = cloneState(loaded.state); } catch (error) { reportError(error); return; }
        var loadedVersion = normalizeStateVersion(loaded.stateVersion, 1);
        Promise.resolve(migrateState(loadedState, loadedVersion)).then(function completeSlotLoad(migrated) {
          settleSessionLoad(message.requestId, {
            status: "loaded",
            session: {
              slot: pendingLoad.slot,
              state: migrated.state,
              stateVersion: migrated.stateVersion,
              migratedFrom: migrated.migratedFrom,
              score: safeCounter(loaded.score),
              playedSeconds: safeCounter(loaded.playedSeconds),
              updatedAt: typeof loaded.updatedAt === "string" ? loaded.updatedAt : null,
            },
          });
        }, function failSlotMigration(error) {
          reportError(error);
          settleSessionLoad(message.requestId, { status: "unavailable", reason: "migration-failed" });
        });
        return;
      }

      if (messageType === "playthox:achievements:result") {
        if (!hasExpectedBridgeToken(message)
            || typeof message.requestId !== "string"
            || !/^ach-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)) return;
        var pendingAchievement = pendingAchievements.get(message.requestId);
        if (!pendingAchievement) return;
        if (["unlocked", "already-unlocked", "local", "unavailable"].indexOf(message.status) < 0) return;
        global.clearTimeout(pendingAchievement.timeout);
        pendingAchievements.delete(message.requestId);
        pendingAchievement.resolve({ status: message.status });
        return;
      }

      if (messageType === "playthox:analytics:result") {
        if (!hasExpectedBridgeToken(message)
            || typeof message.requestId !== "string"
            || !/^ev-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)) return;
        var pendingEvent = pendingAnalytics.get(message.requestId);
        if (!pendingEvent) return;
        if (["recorded", "limit-reached", "unavailable"].indexOf(message.status) < 0) return;
        global.clearTimeout(pendingEvent.timeout);
        pendingAnalytics.delete(message.requestId);
        pendingEvent.resolve({ status: message.status });
        return;
      }

      if (messageType === "playthox:ads:result") {
        if (!hasExpectedBridgeToken(message)) return;
        if (typeof message.requestId !== "string" || message.requestId.length > 64 || !/^[a-z0-9_-]+$/i.test(message.requestId)) return;
        if (message.status !== "shown" && message.status !== "unavailable") return;
        settleAdBreak(message.requestId, message.status);
        return;
      }

      if (messageType === "playthox:multiplayer:result") {
        if (!hasExpectedBridgeToken(message)
            || typeof message.requestId !== "string"
            || !/^mp-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)) return;
        var pendingMultiplayer = pendingMultiplayerRequests.get(message.requestId);
        if (!pendingMultiplayer || pendingMultiplayer.action !== message.action) return;
        if (message.status === "unavailable") {
          var reason = ["already-in-room", "not-in-room", "rate-limited", "room-full", "room-unavailable", "network-unavailable", "stale-sequence", "timeout"].indexOf(message.reason) >= 0
            ? message.reason
            : "unavailable";
          settleMultiplayerRequest(message.requestId, { status: "unavailable", reason: reason });
          return;
        }
        if (message.status === "ready" && (message.action === "create" || message.action === "join")) {
          var safeRoom = normalizeMultiplayerRoom(message.room);
          if (!safeRoom) return;
          settleMultiplayerRequest(message.requestId, { status: "ready", room: safeRoom });
          return;
        }
        if (message.status === "sent" && message.action === "send") {
          settleMultiplayerRequest(message.requestId, { status: "sent" });
          return;
        }
        if (message.status === "left" && message.action === "leave") {
          settleMultiplayerRequest(message.requestId, { status: "left" });
        }
        return;
      }

      if (messageType === "playthox:multiplayer:event") {
        if (!hasExpectedBridgeToken(message)) return;
        if (message.event === "lifecycle" && (message.status === "visible" || message.status === "hidden")) {
          multiplayerLifecycleListeners.forEach(function notifyLifecycle(listener) {
            try { listener(message.status); } catch (error) { reportError(error); }
          });
          return;
        }
        if (!currentMultiplayerRoom || message.code !== currentMultiplayerRoom.code) return;
        if (message.event === "players" && Array.isArray(message.players)) {
          var safePlayers = message.players.slice(0, currentMultiplayerRoom.maxPlayers).map(normalizeMultiplayerPlayer).filter(Boolean);
          if (!safePlayers.some(function hasCurrentPlayer(player) { return player.playerId === currentMultiplayerRoom.playerId; })) {
            safePlayers.push({ playerId: currentMultiplayerRoom.playerId, displayName: currentMultiplayerRoom.displayName });
          }
          currentMultiplayerRoom = Object.assign({}, currentMultiplayerRoom, { players: safePlayers.slice(0, currentMultiplayerRoom.maxPlayers) });
          multiplayerPlayersListeners.forEach(function notifyPlayers(listener) {
            try { listener(currentMultiplayerRoom.players.slice()); } catch (error) { reportError(error); }
          });
          return;
        }
        if (message.event === "message"
            && isPlainObject(message.message)
            && typeof message.message.playerId === "string"
            && PLAYER_ID_PATTERN.test(message.message.playerId)
            && typeof message.message.type === "string"
            && MULTIPLAYER_MESSAGE_TYPE_PATTERN.test(message.message.type)
            && isPlainObject(message.message.payload)
            && utf8Length(JSON.stringify(message.message.payload)) <= MULTIPLAYER_MAX_MESSAGE_BYTES) {
          var hasSequence = Number.isSafeInteger(message.message.sequence) && message.message.sequence > 0;
          var previousSequence = receivedSequenceByPlayer.get(message.message.playerId) || 0;
          if (hasSequence && message.message.sequence <= previousSequence) return;
          var sequenceGap = hasSequence && message.message.sequence > previousSequence + 1;
          var receivedPayload = JSON.parse(JSON.stringify(message.message.payload));
          if (hasSequence) receivedSequenceByPlayer.set(message.message.playerId, message.message.sequence);
          if (sequenceGap) {
            multiplayerResyncListeners.forEach(function notifyResync(listener) {
              try { listener({ playerId: message.message.playerId, expectedSequence: previousSequence + 1, receivedSequence: message.message.sequence }); } catch (error) { reportError(error); }
            });
          }
          multiplayerMessageListeners.forEach(function notifyMessage(listener) {
            try {
              listener({
                playerId: message.message.playerId,
                type: message.message.type,
                payload: receivedPayload,
                sequence: hasSequence ? message.message.sequence : null,
                sequenceGap: sequenceGap,
              });
            } catch (error) { reportError(error); }
          });
          return;
        }
        if (message.event === "connection" && ["connected", "reconnecting", "disconnected"].indexOf(message.status) >= 0) {
          multiplayerConnectionStatus = message.status;
          multiplayerConnectionListeners.forEach(function notifyConnection(listener) {
            try { listener(message.status); } catch (error) { reportError(error); }
          });
          return;
        }
        if (message.event === "lifecycle" && (message.status === "visible" || message.status === "hidden")) {
          multiplayerLifecycleListeners.forEach(function notifyLifecycle(listener) {
            try { listener(message.status); } catch (error) { reportError(error); }
          });
        }
        return;
      }

      if (messageType !== "playthox:session:restore") return;
      if (message.gameSlug !== undefined && (typeof message.gameSlug !== "string" || !SLUG_PATTERN.test(message.gameSlug))) return;
      if (message.updatedAt !== undefined && message.updatedAt !== null && typeof message.updatedAt !== "string") return;
      if (message.slot !== undefined && (typeof message.slot !== "string" || !SAVE_SLOT_PATTERN.test(message.slot))) return;
      if (message.stateVersion !== undefined && normalizeStateVersion(message.stateVersion, 0) < 1) return;

      var nextToken = null;
      if (message.bridgeToken !== undefined && message.bridgeToken !== null) {
        if (typeof message.bridgeToken !== "string" || message.bridgeToken.length < 32 || message.bridgeToken.length > 160) return;
        nextToken = message.bridgeToken;
      }
      if (hasTokenMode && nextToken !== bridgeToken) return;

      var state = null;
      if (message.state !== null) {
        try {
          state = cloneState(message.state);
        } catch (error) {
          reportError(error);
          return;
        }
      }

      if (!hasTokenMode) {
        bridgeToken = nextToken;
        hasTokenMode = true;
      }
      bridgeChannel = message.channel;
      parentOrigin = event.origin;
      currentGameSlug = typeof message.gameSlug === "string" ? message.gameSlug : null;
      hasReceivedRestore = true;
      restoreGeneration += 1;
      var receivedGeneration = restoreGeneration;
      var originalStateVersion = normalizeStateVersion(message.stateVersion, 1);
      var restoreSlot = typeof message.slot === "string" ? message.slot : "default";

      function finishRestore(migrated) {
        if (receivedGeneration !== restoreGeneration) return;
        knownSaveSlots.add(restoreSlot);
        var restore = {
          state: migrated.state,
          updatedAt: typeof message.updatedAt === "string" ? message.updatedAt : null,
          gameSlug: currentGameSlug,
          slot: restoreSlot,
          stateVersion: migrated.stateVersion,
          migratedFrom: migrated.migratedFrom,
        };

        if (!onRestore) {
          if (autoReady) sendReady();
          return;
        }

        var result;
        try {
          result = onRestore(restore);
        } catch (error) {
          reportError(error);
          return;
        }
        if (autoReady) Promise.resolve(result).then(function onRestoreComplete() {
          if (receivedGeneration === restoreGeneration) sendReady();
        }, reportError);
      }

      try {
        var migratedState = migrateState(state, originalStateVersion);
        if (migratedState && typeof migratedState.then === "function") {
          migratedState.then(finishRestore, reportError);
        } else {
          finishRestore(migratedState);
        }
      } catch (error) {
        reportError(error);
      }
    }

    function createMultiplayerRoom(options) {
      var requestOptions = options === undefined ? {} : options;
      if (!isPlainObject(requestOptions)) throw new TypeError("playthox.multiplayer.createRoom expects an options object.");
      var maxPlayers = requestOptions.maxPlayers === undefined ? 4 : requestOptions.maxPlayers;
      if (!Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 8) {
        throw new RangeError("maxPlayers must be a whole number from 2 to 8.");
      }
      if (requestOptions.displayName !== undefined && typeof requestOptions.displayName !== "string") {
        throw new TypeError("displayName must be a string.");
      }
      return requestMultiplayer("create", {
        maxPlayers: maxPlayers,
        displayName: normalizeMultiplayerDisplayName(requestOptions.displayName),
      });
    }

    function joinMultiplayerRoom(options) {
      if (!isPlainObject(options) || typeof options.code !== "string") {
        throw new TypeError("playthox.multiplayer.joinRoom expects an options object with a room code.");
      }
      if (options.displayName !== undefined && typeof options.displayName !== "string") {
        throw new TypeError("displayName must be a string.");
      }
      var code = options.code.trim().toUpperCase();
      if (!MULTIPLAYER_INVITE_CODE_PATTERN.test(code)) throw new TypeError("Room codes use eight letters or numbers.");
      return requestMultiplayer("join", {
        code: code,
        displayName: normalizeMultiplayerDisplayName(options.displayName),
      });
    }

    function sendMultiplayerMessage(type, payload) {
      if (typeof type !== "string" || !MULTIPLAYER_MESSAGE_TYPE_PATTERN.test(type)) {
        throw new TypeError("Message type must be 1 to 48 letters, numbers, dots, underscores, or hyphens.");
      }
      if (!isPlainObject(payload)) throw new TypeError("Multiplayer message payload must be a JSON object.");
      var serialized;
      try {
        serialized = JSON.stringify(payload);
      } catch {
        throw new TypeError("Multiplayer message payload must be JSON serializable.");
      }
      if (typeof serialized !== "string" || utf8Length(serialized) > MULTIPLAYER_MAX_MESSAGE_BYTES) {
        throw new RangeError("Multiplayer message payloads must be no larger than 4 KiB.");
      }
      if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration || !parentOrigin) {
        return Promise.resolve({ status: "unavailable" });
      }
      if (!currentMultiplayerRoom) return Promise.resolve({ status: "unavailable", reason: "not-in-room" });
      if (multiplayerConnectionStatus !== "connected") return Promise.resolve({ status: "unavailable", reason: "network-unavailable" });
      if (pendingMultiplayerRequests.size >= MULTIPLAYER_MESSAGES_PER_SECOND) {
        return Promise.resolve({ status: "unavailable", reason: "rate-limited" });
      }
      var now = Date.now();
      if (now - multiplayerMessageWindowStartedAt >= 1000) {
        multiplayerMessageWindowStartedAt = now;
        multiplayerMessagesInWindow = 0;
      }
      if (multiplayerMessagesInWindow >= MULTIPLAYER_MESSAGES_PER_SECOND) {
        return Promise.resolve({ status: "unavailable", reason: "rate-limited" });
      }
      multiplayerMessagesInWindow += 1;
      nextOutgoingSequence += 1;
      return requestMultiplayer("send", {
        type: type,
        sequence: nextOutgoingSequence,
        payload: JSON.parse(serialized),
      });
    }

    function subscribeMultiplayer(listenerSet, callback) {
      if (typeof callback !== "function") throw new TypeError("Multiplayer event listeners must be functions.");
      listenerSet.add(callback);
      return function unsubscribe() { listenerSet.delete(callback); };
    }

    var multiplayer = Object.freeze({
      createRoom: createMultiplayerRoom,
      joinRoom: joinMultiplayerRoom,
      leaveRoom: function leaveRoom() {
        return requestMultiplayer("leave", {});
      },
      send: sendMultiplayerMessage,
      onMessage: function onMessage(callback) { return subscribeMultiplayer(multiplayerMessageListeners, callback); },
      onPlayersChanged: function onPlayersChanged(callback) { return subscribeMultiplayer(multiplayerPlayersListeners, callback); },
      onConnectionChanged: function onConnectionChanged(callback) { return subscribeMultiplayer(multiplayerConnectionListeners, callback); },
      onLifecycle: function onLifecycle(callback) { return subscribeMultiplayer(multiplayerLifecycleListeners, callback); },
      onResyncRequired: function onResyncRequired(callback) { return subscribeMultiplayer(multiplayerResyncListeners, callback); },
      get connectionStatus() { return multiplayerConnectionStatus; },
      get currentRoom() { return currentMultiplayerRoom; },
    });

    if (embedded) global.addEventListener("message", handleMessage);
    if (embedded && typeof global.addEventListener === "function") global.addEventListener("online", retryPendingSaves);

    return {
      version: VERSION,
      isEmbedded: embedded,
      get isRestored() {
        return hasReceivedRestore;
      },
      ready: sendReady,
      requestRestore: function requestRestore() {
        if (readyGeneration !== restoreGeneration) return false;
        return post("playthox:session:request");
      },
      ads: Object.freeze({ requestBreak: requestAdBreak }),
      sessions: Object.freeze({ load: requestSaveSlotLoad, maxSlots: MAX_SAVE_SLOTS }),
      achievements: Object.freeze({ unlock: requestAchievementUnlock }),
      analytics: Object.freeze({ track: trackAggregateEvent }),
      multiplayer: multiplayer,
      save: function save(state, progress) {
        return enqueueSave(state, progress).accepted;
      },
      saveAsync: function saveAsync(state, progress) {
        var queued = enqueueSave(state, progress);
        return queued.accepted ? queued.item.promise : Promise.resolve(queued.result);
      },
      flush: flushSaves,
      destroy: function destroy() {
        if (destroyed) return;
        if (currentMultiplayerRoom && embedded && hasReceivedRestore) {
          post("playthox:multiplayer:request", {
            requestId: "mp-" + Date.now().toString(36) + "-" + (++nextMultiplayerRequestId).toString(36),
            action: "leave",
            payload: {},
          });
        }
        currentMultiplayerRoom = null;
        destroyed = true;
        if (embedded) {
          global.removeEventListener("message", handleMessage);
          if (typeof global.removeEventListener === "function") global.removeEventListener("online", retryPendingSaves);
        }
        Array.from(pendingAdBreaks.keys()).forEach(function cancelAdBreak(requestId) {
          settleAdBreak(requestId, "unavailable");
        });
        Array.from(pendingMultiplayerRequests.keys()).forEach(function cancelMultiplayerRequest(requestId) {
          settleMultiplayerRequest(requestId, { status: "unavailable" });
        });
        pendingSaves.forEach(function cancelSave(item, requestId) {
          clearSaveTimer(item);
          pendingSaves.delete(requestId);
          resolveSaveResult(item, { status: "unavailable", reason: "destroyed", slot: item.slot });
        });
        saveQueuesBySlot.clear();
        activeSaveBySlot.clear();
        Array.from(pendingSessionLoads.keys()).forEach(function cancelSessionLoad(requestId) {
          settleSessionLoad(requestId, { status: "unavailable", reason: "destroyed" });
        });
        pendingAchievements.forEach(function cancelAchievement(pending, requestId) {
          global.clearTimeout(pending.timeout);
          pendingAchievements.delete(requestId);
          pending.resolve({ status: "unavailable" });
        });
        pendingAnalytics.forEach(function cancelAnalytics(pending, requestId) {
          global.clearTimeout(pending.timeout);
          pendingAnalytics.delete(requestId);
          pending.resolve({ status: "unavailable" });
        });
        notifyFlushWaiters();
        multiplayerMessageListeners.clear();
        multiplayerPlayersListeners.clear();
        multiplayerConnectionListeners.clear();
        multiplayerLifecycleListeners.clear();
        multiplayerResyncListeners.clear();
      },
    };
  }

  var sdk = Object.freeze({
    version: VERSION,
    maxStateBytes: MAX_STATE_BYTES,
    connect: connect,
  });

  global.PlayThoxSDK = sdk;
  // Preserve the former global name so existing v1 games continue to run.
  global.GamezSDK = sdk;
})(typeof window !== "undefined" ? window : globalThis);
