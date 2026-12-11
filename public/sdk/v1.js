(function attachGamezSdk(global) {
  "use strict";

  var VERSION = 1;
  var CHANNEL = "gamez";
  var DEFAULT_GAMEZ_ORIGIN = "https://gamez-psi.vercel.app";
  var MAX_STATE_BYTES = 48 * 1024;
  var MIN_SAVE_INTERVAL_MS = 1000;
  var AD_BREAK_TIMEOUT_MS = 15000;
  var AD_BREAK_PLACEMENTS = Object.freeze({ "level-end": true, pause: true, "user-requested": true });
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
        if (bridgeToken !== null ? message.bridgeToken !== bridgeToken : message.bridgeToken !== undefined && message.bridgeToken !== null) return;
        if (typeof message.requestId !== "string" || message.requestId.length > 64 || !/^[a-z0-9_-]+$/i.test(message.requestId)) return;
        if (message.status !== "shown" && message.status !== "unavailable") return;
        settleAdBreak(message.requestId, message.status);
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
        destroyed = true;
        if (embedded) global.removeEventListener("message", handleMessage);
        Array.from(pendingAdBreaks.keys()).forEach(function cancelAdBreak(requestId) {
          settleAdBreak(requestId, "unavailable");
        });
      },
    };
  }

  global.GamezSDK = Object.freeze({
    version: VERSION,
    maxStateBytes: MAX_STATE_BYTES,
    connect: connect,
  });
})(typeof window !== "undefined" ? window : globalThis);
