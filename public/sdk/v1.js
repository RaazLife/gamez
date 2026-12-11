(function attachGamezSdk(global) {
  "use strict";

  var VERSION = 1;
  var CHANNEL = "gamez";
  var DEFAULT_GAMEZ_ORIGIN = "https://gamez-psi.vercel.app";
  var MAX_STATE_BYTES = 48 * 1024;
  var MIN_SAVE_INTERVAL_MS = 1000;
  var AD_BREAK_TIMEOUT_MS = 15000;
  var AD_BREAK_PLACEMENTS = Object.freeze({ "level-end": true, pause: true, "user-requested": true });
  var MULTIPLAYER_TIMEOUT_MS = 15000;
  var MULTIPLAYER_MAX_MESSAGE_BYTES = 4096;
  var MULTIPLAYER_MESSAGES_PER_SECOND = 20;
  var MULTIPLAYER_INVITE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
  var MULTIPLAYER_MESSAGE_TYPE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/;
  var PLAYER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  var SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  function normalizeOrigin(value) {
    if (typeof value !== "string" || !value.trim()) {
      throw new TypeError("Provide the exact PlayThox site origin in gamezOrigin.");
    }

    var url;
    try {
      url = new URL(value.trim());
    } catch {
      throw new TypeError("gamezOrigin must be an origin such as https://gamez-psi.vercel.app.");
    }

    var isLocalHttp = url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");
    if ((url.protocol !== "https:" && !isLocalHttp) || url.username || url.password ||
        (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
      throw new TypeError("gamezOrigin must be an HTTPS origin without a path, query, or credentials. HTTP is allowed only for localhost testing.");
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

  function connect(options) {
    var settings = options || {};
    if (!isPlainObject(settings)) throw new TypeError("GamezSDK.connect expects an options object.");
    if (settings.onRestore !== undefined && typeof settings.onRestore !== "function") {
      throw new TypeError("onRestore must be a function when provided.");
    }
    if (settings.onError !== undefined && typeof settings.onError !== "function") {
      throw new TypeError("onError must be a function when provided.");
    }

    var gamezOrigin = normalizeOrigin(settings.gamezOrigin || DEFAULT_GAMEZ_ORIGIN);
    var embedded = Boolean(global.parent && global.parent !== global);
    var autoReady = settings.autoReady !== false;
    var onRestore = settings.onRestore;
    var onError = settings.onError;
    var parentOrigin = "";
    var bridgeToken = null;
    var hasTokenMode = false;
    var hasReceivedRestore = false;
    var restoreGeneration = 0;
    var readyGeneration = 0;
    var lastSaveAt = 0;
    var nextAdBreakId = 0;
    var pendingAdBreaks = new Map();
    var nextMultiplayerRequestId = 0;
    var pendingMultiplayerRequests = new Map();
    var multiplayerMessageListeners = new Set();
    var multiplayerPlayersListeners = new Set();
    var multiplayerConnectionListeners = new Set();
    var currentMultiplayerRoom = null;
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
      if (!embedded || destroyed || !hasReceivedRestore || !parentOrigin) return false;
      var message = Object.assign({
        channel: CHANNEL,
        type: type,
        version: VERSION,
      }, payload || {});
      if (bridgeToken) message.bridgeToken = bridgeToken;
      global.parent.postMessage(message, parentOrigin);
      return true;
    }

    function sendReady() {
      if (!hasReceivedRestore) return false;
      if (readyGeneration === restoreGeneration) return true;
      if (!post("gamez:session:ready")) return false;
      readyGeneration = restoreGeneration;
      return true;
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
      } else if (pending.action === "leave" && result.status === "left") {
        currentMultiplayerRoom = null;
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
      if (pendingMultiplayerRequests.size >= MULTIPLAYER_MESSAGES_PER_SECOND) {
        return Promise.resolve({ status: "unavailable", reason: "rate-limited" });
      }

      var requestId = "mp-" + Date.now().toString(36) + "-" + (++nextMultiplayerRequestId).toString(36);
      return new Promise(function waitForMultiplayerRequest(resolve) {
        var timeout = global.setTimeout(function onMultiplayerTimeout() {
          settleMultiplayerRequest(requestId, { status: "unavailable", reason: "timeout" });
        }, MULTIPLAYER_TIMEOUT_MS);
        pendingMultiplayerRequests.set(requestId, { action: action, resolve: resolve, timeout: timeout });
        if (!post("gamez:multiplayer:request", { requestId: requestId, action: action, payload: payload || {} })) {
          settleMultiplayerRequest(requestId, { status: "unavailable" });
        }
      });
    }

    function requestAdBreak(options) {
      var requestOptions = options === undefined ? {} : options;
      if (!isPlainObject(requestOptions)) throw new TypeError("gamez.ads.requestBreak expects an options object.");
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
        if (!post("gamez:ads:request", { requestId: requestId, placement: placement })) {
          settleAdBreak(requestId, "unavailable");
        }
      });
    }

    function handleMessage(event) {
      if (destroyed || !embedded || event.source !== global.parent || event.origin !== gamezOrigin) return;
      if (!isPlainObject(event.data)) return;

      var message = event.data;
      if (message.channel !== CHANNEL || message.version !== VERSION) return;

      if (message.type === "gamez:ads:result") {
        if (!hasExpectedBridgeToken(message)) return;
        if (typeof message.requestId !== "string" || message.requestId.length > 64 || !/^[a-z0-9_-]+$/i.test(message.requestId)) return;
        if (message.status !== "shown" && message.status !== "unavailable") return;
        settleAdBreak(message.requestId, message.status);
        return;
      }

      if (message.type === "gamez:multiplayer:result") {
        if (!hasExpectedBridgeToken(message)
            || typeof message.requestId !== "string"
            || !/^mp-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)) return;
        var pendingMultiplayer = pendingMultiplayerRequests.get(message.requestId);
        if (!pendingMultiplayer || pendingMultiplayer.action !== message.action) return;
        if (message.status === "unavailable") {
          var reason = ["already-in-room", "not-in-room", "rate-limited", "room-full", "room-unavailable", "network-unavailable", "timeout"].indexOf(message.reason) >= 0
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

      if (message.type === "gamez:multiplayer:event") {
        if (!hasExpectedBridgeToken(message)
            || !currentMultiplayerRoom
            || message.code !== currentMultiplayerRoom.code) return;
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
            && MULTIPLAYER_MESSAGE_TYPE_PATTERN.test(message.message.type)
            && isPlainObject(message.message.payload)
            && utf8Length(JSON.stringify(message.message.payload)) <= MULTIPLAYER_MAX_MESSAGE_BYTES) {
          var receivedPayload = JSON.parse(JSON.stringify(message.message.payload));
          multiplayerMessageListeners.forEach(function notifyMessage(listener) {
            try { listener({ playerId: message.message.playerId, type: message.message.type, payload: receivedPayload }); } catch (error) { reportError(error); }
          });
          return;
        }
        if (message.event === "connection" && (message.status === "connected" || message.status === "disconnected")) {
          multiplayerConnectionListeners.forEach(function notifyConnection(listener) {
            try { listener(message.status); } catch (error) { reportError(error); }
          });
        }
        return;
      }

      if (message.type !== "gamez:session:restore") return;
      if (message.gameSlug !== undefined && (typeof message.gameSlug !== "string" || !SLUG_PATTERN.test(message.gameSlug))) return;
      if (message.updatedAt !== undefined && message.updatedAt !== null && typeof message.updatedAt !== "string") return;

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
      parentOrigin = event.origin;
      hasReceivedRestore = true;
      restoreGeneration += 1;
      var receivedGeneration = restoreGeneration;

      var restore = {
        state: state,
        updatedAt: typeof message.updatedAt === "string" ? message.updatedAt : null,
        gameSlug: typeof message.gameSlug === "string" ? message.gameSlug : null,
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

    function createMultiplayerRoom(options) {
      var requestOptions = options === undefined ? {} : options;
      if (!isPlainObject(requestOptions)) throw new TypeError("gamez.multiplayer.createRoom expects an options object.");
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
        throw new TypeError("gamez.multiplayer.joinRoom expects an options object with a room code.");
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
      var now = Date.now();
      if (now - multiplayerMessageWindowStartedAt >= 1000) {
        multiplayerMessageWindowStartedAt = now;
        multiplayerMessagesInWindow = 0;
      }
      if (multiplayerMessagesInWindow >= MULTIPLAYER_MESSAGES_PER_SECOND) {
        return Promise.resolve({ status: "unavailable", reason: "rate-limited" });
      }
      multiplayerMessagesInWindow += 1;
      return requestMultiplayer("send", { type: type, payload: JSON.parse(serialized) });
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
      get currentRoom() { return currentMultiplayerRoom; },
    });

    if (embedded) global.addEventListener("message", handleMessage);

    return {
      version: VERSION,
      isEmbedded: embedded,
      get isRestored() {
        return hasReceivedRestore;
      },
      ready: sendReady,
      requestRestore: function requestRestore() {
        if (readyGeneration !== restoreGeneration) return false;
        return post("gamez:session:request");
      },
      ads: Object.freeze({ requestBreak: requestAdBreak }),
      multiplayer: multiplayer,
      save: function save(state, progress) {
        var safeState = cloneState(state);
        var details = progress === undefined ? {} : progress;
        if (!isPlainObject(details)) throw new TypeError("Progress metrics must be an object.");
        if (!embedded || destroyed || !hasReceivedRestore || readyGeneration !== restoreGeneration) return false;

        var now = Date.now();
        if (now - lastSaveAt < MIN_SAVE_INTERVAL_MS) return false;
        var posted = post("gamez:session:save", {
          state: safeState,
          score: safeCounter(details.score),
          playedSeconds: safeCounter(details.playedSeconds),
        });
        if (posted) lastSaveAt = now;
        return posted;
      },
      destroy: function destroy() {
        if (destroyed) return;
        if (currentMultiplayerRoom && embedded && hasReceivedRestore) {
          post("gamez:multiplayer:request", {
            requestId: "mp-" + Date.now().toString(36) + "-" + (++nextMultiplayerRequestId).toString(36),
            action: "leave",
            payload: {},
          });
        }
        currentMultiplayerRoom = null;
        destroyed = true;
        if (embedded) global.removeEventListener("message", handleMessage);
        Array.from(pendingAdBreaks.keys()).forEach(function cancelAdBreak(requestId) {
          settleAdBreak(requestId, "unavailable");
        });
        Array.from(pendingMultiplayerRequests.keys()).forEach(function cancelMultiplayerRequest(requestId) {
          settleMultiplayerRequest(requestId, { status: "unavailable" });
        });
        multiplayerMessageListeners.clear();
        multiplayerPlayersListeners.clear();
        multiplayerConnectionListeners.clear();
      },
    };
  }

  global.GamezSDK = Object.freeze({
    version: VERSION,
    maxStateBytes: MAX_STATE_BYTES,
    connect: connect,
  });
})(typeof window !== "undefined" ? window : globalThis);
