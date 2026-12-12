"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ExternalLink, Gamepad2, ShieldCheck } from "lucide-react";
import type { Game } from "@/lib/games";
import { safeGameLaunchUrl } from "@/lib/game-source";
import { addUploadedGameBaseHref, readUploadedGameHtml } from "@/lib/uploaded-game-html";
import { usePlayerSession } from "@/components/player-session";
import type { PlayerSaveResult } from "@/components/player-session";
import { usePartnerGameMultiplayerBridge } from "@/components/partner-game-multiplayer";
import { isGameAdBreakPlacement, type GameAdBreakRequest, type GameAdBreakResult } from "@/lib/game-ad-break";
import { DEFAULT_PLAYER_SAVE_SLOT, isPlayerSaveSlot } from "@/lib/player-progress";
import {
  LEGACY_GAMEZ_BRIDGE_CHANNEL,
  PLAYTHOX_BRIDGE_CHANNEL,
  formatPlayThoxBridgeMessageType,
  isPlayThoxBridgeChannel,
  normalizePlayThoxBridgeMessageType,
  type PlayThoxBridgeChannel,
} from "@/lib/playthox-sdk-bridge";

type PartnerGameFrameProps = {
  game: Game;
  autoStart?: boolean;
  playerFeaturesEnabled?: boolean;
  onLoadingChange?: (loading: boolean) => void;
  onAdBreakRequest?: (request: GameAdBreakRequest) => void;
};

type CachedSaveRequest = {
  slot: string;
  expiresAt: number;
  promise: Promise<PlayerSaveResult | null>;
};

function createBridgeToken() {
  const bytes = window.crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function PartnerGameFrame({ game, autoStart = false, playerFeaturesEnabled = true, onLoadingChange, onAdBreakRequest }: PartnerGameFrameProps) {
  const source = game.source;
  const { client, user, savedSession, sessionLoaded, resumeVersion, saveSession, loadSaveSlot, recordGamePlay, claimCurrentGame } = usePlayerSession();
  const [launchUrl, setLaunchUrl] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const launchAbortControllerRef = useRef<AbortController | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const savedSessionRef = useRef(savedSession);
  const lastMessageSaveRef = useRef(0);
  const lastSlotSaveAtRef = useRef(new Map<string, number>());
  const saveRequestCacheRef = useRef(new Map<string, CachedSaveRequest>());
  const bridgeTokenRef = useRef<string | null>(null);
  const bridgeChannelRef = useRef<PlayThoxBridgeChannel>(PLAYTHOX_BRIDGE_CHANNEL);
  const restoreSentRef = useRef(false);
  const handledResumeVersionRef = useRef(0);
  const autoStartHandledRef = useRef(false);

  usePartnerGameMultiplayerBridge({
    gameSlug: game.slug,
    sourceType: source?.type ?? null,
    launchUrl,
    frameUrl,
    started,
    client,
    frameRef,
    bridgeTokenRef,
    bridgeChannelRef,
    restoreSentRef,
  });

  useEffect(() => {
    savedSessionRef.current = savedSession;
  }, [savedSession]);

  useEffect(() => {
    if (!source) return;
    // External games must never run on PlayThox's own origin.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resolve the browser origin after hydration before enabling an external frame.
    setLaunchUrl(safeGameLaunchUrl(source.url, window.location.origin));
  }, [source]);

  useEffect(() => () => {
    launchAbortControllerRef.current?.abort();
    for (const objectUrl of objectUrlsRef.current) URL.revokeObjectURL(objectUrl);
  }, []);

  const startGame = useCallback(async (recordPlay = true) => {
    if (!source || !launchUrl) return;

    onLoadingChange?.(true);
    if (recordPlay) recordGamePlay();
    launchAbortControllerRef.current?.abort();
    launchAbortControllerRef.current = null;
    bridgeTokenRef.current = source.type === "uploaded" ? createBridgeToken() : null;
    bridgeChannelRef.current = PLAYTHOX_BRIDGE_CHANNEL;
    restoreSentRef.current = false;
    lastMessageSaveRef.current = 0;
    lastSlotSaveAtRef.current.clear();
    saveRequestCacheRef.current.clear();
    for (const objectUrl of objectUrlsRef.current) URL.revokeObjectURL(objectUrl);
    objectUrlsRef.current = [];
    setFrameLoaded(false);
    setFrameUrl(null);
    setLaunchError(false);
    setStarted(true);

    if (source.type === "hosted") {
      setFrameUrl(launchUrl);
      return;
    }

    const controller = new AbortController();
    launchAbortControllerRef.current = controller;
    try {
      // Supabase Storage deliberately serves uploaded HTML as text/plain. Read
      // the bytes here and re-wrap them as HTML while keeping the iframe opaque-origin sandbox.
      const response = await fetch(launchUrl, {
        cache: "force-cache",
        credentials: "omit",
        mode: "cors",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("The uploaded game could not be downloaded.");

      const html = await readUploadedGameHtml(response);
      const htmlWithBuildBase = addUploadedGameBaseHref(html, launchUrl);
      const objectUrl = URL.createObjectURL(new Blob([htmlWithBuildBase], { type: "text/html;charset=utf-8" }));
      if (controller.signal.aborted) {
        URL.revokeObjectURL(objectUrl);
        return;
      }

      objectUrlsRef.current.push(objectUrl);
      setFrameUrl(objectUrl);
    } catch {
      if (!controller.signal.aborted) {
        setLaunchError(true);
        onLoadingChange?.(false);
      }
    }
  }, [launchUrl, onLoadingChange, recordGamePlay, source]);

  useEffect(() => {
    if (!autoStart || !launchUrl || started || autoStartHandledRef.current) return;
    autoStartHandledRef.current = true;
    void startGame();
  }, [autoStart, launchUrl, startGame, started]);

  useEffect(() => {
    if (!resumeVersion || resumeVersion === handledResumeVersionRef.current || !source || !launchUrl) return;
    handledResumeVersionRef.current = resumeVersion;
    if (started) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The player explicitly requested a saved partner-game session.
    void startGame(false);
  }, [launchUrl, resumeVersion, source, started, startGame]);

  const sendSessionToFrame = useCallback(() => {
    if (!playerFeaturesEnabled || !source || !sessionLoaded) return;
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow) return;
    const session = savedSessionRef.current;
    const restorePayload = {
      version: 1,
      gameSlug: game.slug,
      state: session?.state ?? null,
      stateVersion: session?.stateVersion ?? 1,
      slot: session?.slot ?? "default",
      updatedAt: session?.updatedAt ?? null,
    };
    const postRestore = (targetOrigin: string, bridgeToken?: string) => {
      for (const channel of [PLAYTHOX_BRIDGE_CHANNEL, LEGACY_GAMEZ_BRIDGE_CHANNEL]) {
        frameWindow.postMessage({
          channel,
          type: formatPlayThoxBridgeMessageType("playthox:session:restore", channel),
          ...restorePayload,
          ...(bridgeToken ? { bridgeToken } : {}),
        }, targetOrigin);
      }
    };

    if (source.type === "hosted" && launchUrl) {
      restoreSentRef.current = true;
      postRestore(new URL(launchUrl).origin);
      return;
    }

    const bridgeToken = bridgeTokenRef.current;
    if (source.type === "uploaded" && bridgeToken) {
      // An opaque-origin sandbox has no stable targetOrigin. The random per-frame
      // token plus exact WindowProxy and origin="null" checks scope this bridge.
      restoreSentRef.current = true;
      postRestore("*", bridgeToken);
    }
  }, [game.slug, launchUrl, playerFeaturesEnabled, sessionLoaded, source]);

  useEffect(() => {
    if (!started || !frameLoaded || !sessionLoaded) return;
    sendSessionToFrame();
  }, [frameLoaded, resumeVersion, sendSessionToFrame, sessionLoaded, started]);

  useEffect(() => {
    if (!started || !source || (source.type === "hosted" && !launchUrl)) return;
    const sourceType = source.type;
    const expectedOrigin = sourceType === "hosted" && launchUrl ? new URL(launchUrl).origin : "null";
    const frameWindow = frameRef.current?.contentWindow;
    const frameBridgeToken = bridgeTokenRef.current;
    if (!frameWindow) return;

    function reply(type: string, payload: Record<string, unknown>, channel = bridgeChannelRef.current) {
      const targetWindow = frameRef.current?.contentWindow;
      if (!targetWindow || targetWindow !== frameWindow || bridgeTokenRef.current !== frameBridgeToken) return;
      const response: Record<string, unknown> = {
        channel,
        type: formatPlayThoxBridgeMessageType(type, channel),
        version: 1,
        ...payload,
      };
      if (sourceType === "uploaded" && frameBridgeToken) response.bridgeToken = frameBridgeToken;
      targetWindow.postMessage(response, sourceType === "hosted" ? expectedOrigin : "*");
    }

    function getSaveRequest(requestId: string, slot: string, run: () => Promise<PlayerSaveResult | null>) {
      const cache = saveRequestCacheRef.current;
      const now = Date.now();
      for (const [key, entry] of cache) {
        if (entry.expiresAt <= now) cache.delete(key);
      }
      const existing = cache.get(requestId);
      if (existing) return existing.promise;
      if (cache.size >= 256) {
        for (const [key, entry] of cache) {
          if (entry.expiresAt !== Number.POSITIVE_INFINITY) {
            cache.delete(key);
            break;
          }
        }
      }
      const entry: CachedSaveRequest = {
        slot,
        expiresAt: Number.POSITIVE_INFINITY,
        promise: Promise.resolve(null),
      };
      entry.promise = Promise.resolve().then(run).then((result) => {
        entry.expiresAt = Date.now() + 60_000;
        return result;
      }, () => {
        cache.delete(requestId);
        return null;
      });
      cache.set(requestId, entry);
      return entry.promise;
    }

    function saveLocalAchievement(achievementId: string) {
      const key = `gamez:guest-achievements:${game.slug}`;
      try {
        const raw = window.localStorage.getItem(key);
        const stored: unknown = raw ? JSON.parse(raw) : [];
        const existing = Array.isArray(stored)
          ? stored.filter((value): value is string => typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,47}$/.test(value)).slice(0, 200)
          : [];
        if (existing.includes(achievementId)) return "local" as const;
        if (existing.length >= 200) return "unavailable" as const;
        existing.push(achievementId);
        window.localStorage.setItem(key, JSON.stringify(existing));
        return "local" as const;
      } catch {
        return "unavailable" as const;
      }
    }

    async function unlockAchievement(achievementId: string) {
      if (!playerFeaturesEnabled) return "unavailable";
      if (user?.id && user.email_confirmed_at) {
        try {
          const response = await fetch("/api/player/achievements", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ gameSlug: game.slug, achievementId }),
            cache: "no-store",
          });
          const body = await response.json().catch(() => ({})) as { status?: string };
          if (response.ok && (body.status === "unlocked" || body.status === "already-unlocked")) return body.status;
        } catch {
          // Keep a private device copy when account sync cannot be reached.
        }
      }
      return saveLocalAchievement(achievementId);
    }

    function onMessage(event: MessageEvent<unknown>) {
      if (event.source !== frameWindow || event.origin !== expectedOrigin || !restoreSentRef.current) return;
      if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) return;
      const message = event.data as Record<string, unknown>;
      const channel = message.channel;
      if (!isPlayThoxBridgeChannel(channel) || message.version !== 1) return;
      if (sourceType === "uploaded" && (!bridgeTokenRef.current || message.bridgeToken !== bridgeTokenRef.current)) return;
      const messageType = normalizePlayThoxBridgeMessageType(message.type, channel);
      if (!messageType || (!playerFeaturesEnabled && messageType.startsWith("playthox:session:"))) return;
      bridgeChannelRef.current = channel;
      const replyToMessage = (type: string, payload: Record<string, unknown>) => reply(type, payload, channel);

      if (messageType === "playthox:ads:request") {
        if (message.version !== 1 || typeof message.requestId !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(message.requestId) || !isGameAdBreakPlacement(message.placement)) return;
        let responded = false;
        const respond = (result: GameAdBreakResult) => {
          if (responded || (result !== "shown" && result !== "unavailable")) return;
          responded = true;
          replyToMessage("playthox:ads:result", { requestId: message.requestId as string, status: result });
        };
        if (!onAdBreakRequest) {
          respond("unavailable");
          return;
        }
        try {
          onAdBreakRequest({ requestId: message.requestId, placement: message.placement, respond });
        } catch {
          respond("unavailable");
        }
        return;
      }

      if (messageType === "playthox:session:ready") {
        claimCurrentGame();
        return;
      }
      if (messageType === "playthox:session:request") {
        const now = Date.now();
        if (now - lastMessageSaveRef.current < 1000) return;
        lastMessageSaveRef.current = now;
        sendSessionToFrame();
        return;
      }
      if (messageType === "playthox:session:save") {
        if (message.version !== undefined && message.version !== 1) return;
        if (message.requestId !== undefined
          && (typeof message.requestId !== "string" || !/^sv-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId))) return;
        const requestId = typeof message.requestId === "string" ? message.requestId : null;
        const slot = message.slot === undefined ? DEFAULT_PLAYER_SAVE_SLOT : message.slot;
        const stateVersion = message.stateVersion === undefined ? 1 : message.stateVersion;
        if (!isPlayerSaveSlot(slot) || typeof stateVersion !== "number" || !Number.isSafeInteger(stateVersion) || stateVersion < 1 || stateVersion > 2_147_483_647) {
          if (requestId) replyToMessage("playthox:session:save-result", { requestId, status: "unavailable", reason: "invalid-save" });
          return;
        }
        const now = Date.now();
        if (requestId) {
          const cached = saveRequestCacheRef.current.get(requestId);
          if (cached && cached.expiresAt <= now) saveRequestCacheRef.current.delete(requestId);
          else if (cached) {
            if (cached.slot !== slot) {
              replyToMessage("playthox:session:save-result", { requestId, slot, status: "unavailable", reason: "invalid-save" });
              return;
            }
            void cached.promise.then((result) => {
              replyToMessage("playthox:session:save-result", result?.ok
                ? { requestId, slot, status: "saved", storage: result.storage, updatedAt: new Date().toISOString() }
                : { requestId, slot, status: "unavailable", reason: result?.reason ?? "save-locked" });
            });
            return;
          }
        }
        const previousSaveAt = lastSlotSaveAtRef.current.get(slot) ?? 0;
        if (now - previousSaveAt < 1000) {
          if (requestId) replyToMessage("playthox:session:save-result", {
            requestId,
            slot,
            status: "retry",
            reason: "rate-limited",
            retryAfterMs: 1000 - (now - previousSaveAt),
          });
          return;
        }
        lastSlotSaveAtRef.current.set(slot, now);
        const savePromise = requestId
          ? getSaveRequest(requestId, slot, () => saveSession(
            message.state,
            message.score as number | undefined,
            message.playedSeconds as number | undefined,
            slot,
            stateVersion,
          ))
          : saveSession(
            message.state,
            message.score as number | undefined,
            message.playedSeconds as number | undefined,
            slot,
            stateVersion,
          );
        void savePromise.then((result) => {
          if (!requestId) return;
          replyToMessage("playthox:session:save-result", result?.ok
            ? { requestId, slot, status: "saved", storage: result.storage, updatedAt: new Date().toISOString() }
            : { requestId, slot, status: "unavailable", reason: result?.reason ?? "save-locked" });
        });
        return;
      }
      if (messageType === "playthox:session:load-request") {
        if (message.version !== 1 || typeof message.requestId !== "string" || !/^ld-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId) || !isPlayerSaveSlot(message.slot)) return;
        void loadSaveSlot(message.slot).then((session) => {
          if (!session) {
            replyToMessage("playthox:session:load-result", { requestId: message.requestId as string, status: "not-found", slot: message.slot as string });
            return;
          }
          replyToMessage("playthox:session:load-result", {
            requestId: message.requestId as string,
            status: "loaded",
            session: {
              slot: session.slot,
              state: session.state,
              stateVersion: session.stateVersion,
              score: session.score,
              playedSeconds: session.playedSeconds,
              updatedAt: session.updatedAt,
            },
          });
        }).catch(() => replyToMessage("playthox:session:load-result", { requestId: message.requestId as string, status: "unavailable", slot: message.slot as string }));
        return;
      }
      if (messageType === "playthox:achievements:request") {
        if (message.version !== 1 || typeof message.requestId !== "string" || !/^ach-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
          || typeof message.achievementId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,47}$/.test(message.achievementId)) return;
        void unlockAchievement(message.achievementId).then((status) => {
          replyToMessage("playthox:achievements:result", { requestId: message.requestId as string, status });
        });
        return;
      }
      if (messageType === "playthox:analytics:request") {
        if (message.version !== 1 || typeof message.requestId !== "string" || !/^ev-[a-z0-9]+-[a-z0-9]+$/i.test(message.requestId)
          || typeof message.eventName !== "string" || !/^[a-z0-9][a-z0-9._-]{0,47}$/.test(message.eventName)) return;
        void fetch(`/api/games/${encodeURIComponent(game.slug)}/events`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ eventName: message.eventName }),
          cache: "no-store",
        }).then(async (response) => {
          const body = await response.json().catch(() => ({})) as { status?: string };
          const status = response.status === 429 || body.status === "limit-reached"
            ? "limit-reached"
            : response.ok && body.status === "recorded" ? "recorded" : "unavailable";
          replyToMessage("playthox:analytics:result", { requestId: message.requestId as string, status });
        }).catch(() => replyToMessage("playthox:analytics:result", { requestId: message.requestId as string, status: "unavailable" }));
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [bridgeTokenRef, claimCurrentGame, frameUrl, game.slug, launchUrl, loadSaveSlot, onAdBreakRequest, playerFeaturesEnabled, saveSession, sendSessionToFrame, source, started, user]);

  if (!source || !launchUrl) {
    return (
      <div className="partner-game-closed">
        <ShieldCheck size={22} aria-hidden="true" />
        <strong>This game can&apos;t be loaded safely.</strong>
        <span>Please return to the lobby and choose another game.</span>
      </div>
    );
  }

  // Partner frames deliberately do not receive fullscreen permission; fullscreen uses the outer player overlay.
  return (
    <div className="partner-game-shell">
      {started ? frameUrl ? (
        <iframe
          className="partner-game-iframe"
          ref={frameRef}
          key={frameUrl}
          src={frameUrl}
          onLoad={() => {
            setFrameLoaded(true);
            onLoadingChange?.(false);
          }}
          title={`${game.title} by ${source.developerName}`}
          loading="eager"
          referrerPolicy="no-referrer"
          sandbox={source.type === "hosted"
            ? "allow-scripts allow-same-origin allow-forms allow-pointer-lock"
            : "allow-scripts allow-forms allow-pointer-lock"}
          allow="autoplay; gamepad"
        />
      ) : (
        <div className="partner-game-loading" role={launchError ? "alert" : "status"}>
          {launchError ? (
            <>
              <strong>This game couldn&apos;t be loaded.</strong>
              <span>Please check your connection and try again.</span>
              <button className="partner-game-start" type="button" onClick={() => { void startGame(); }}>Try again</button>
            </>
          ) : <span>Loading game…</span>}
        </div>
      ) : (
        <div
          className="partner-game-launch"
          style={{ backgroundImage: `linear-gradient(180deg, rgba(16, 27, 22, .12), rgba(16, 27, 22, .78)), url("${game.cover}")` }}
        >
          <span className="partner-game-launch-icon"><Gamepad2 size={22} aria-hidden="true" /></span>
          <span className="partner-game-launch-copy">
            <span className="partner-game-byline">A GAME BY {source.developerName.toUpperCase()}</span>
            <strong>{game.title}</strong>
            <span>{source.type === "uploaded"
              ? "PlayThox loads this uploaded build from a separate static host and renders it in an isolated sandbox."
              : "PlayThox will load this game from its developer in a sandboxed player."}</span>
          </span>
          <button className="partner-game-start" type="button" onClick={() => { void startGame(); }}>
            Play game <ArrowUpRight size={16} aria-hidden="true" />
          </button>
          {source.type === "hosted" && (
            <a className="partner-game-external" href={launchUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${game.title} on the developer's site`}>
              <ExternalLink size={14} aria-hidden="true" /> Open on developer site
            </a>
          )}
        </div>
      )}
    </div>
  );
}
