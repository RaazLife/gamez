"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ExternalLink, Gamepad2, ShieldCheck } from "lucide-react";
import type { Game } from "@/lib/games";
import { safeGameLaunchUrl } from "@/lib/game-source";
import { addUploadedGameBaseHref, readUploadedGameHtml } from "@/lib/uploaded-game-html";
import { usePlayerSession } from "@/components/player-session";
import { usePartnerGameMultiplayerBridge } from "@/components/partner-game-multiplayer";
import { isGameAdBreakPlacement, type GameAdBreakRequest, type GameAdBreakResult } from "@/lib/game-ad-break";

type PartnerGameFrameProps = {
  game: Game;
  autoStart?: boolean;
  onLoadingChange?: (loading: boolean) => void;
  onAdBreakRequest?: (request: GameAdBreakRequest) => void;
};

function createBridgeToken() {
  const bytes = window.crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function PartnerGameFrame({ game, autoStart = false, onLoadingChange, onAdBreakRequest }: PartnerGameFrameProps) {
  const source = game.source;
  const { client, savedSession, sessionLoaded, resumeVersion, saveSession, recordGamePlay, claimCurrentGame } = usePlayerSession();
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
  const bridgeTokenRef = useRef<string | null>(null);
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
    restoreSentRef.current = false;
    lastMessageSaveRef.current = 0;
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
    if (!source || !sessionLoaded) return;
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow) return;
    const session = savedSessionRef.current;
    const restoreMessage = {
      channel: "gamez",
      type: "gamez:session:restore",
      version: 1,
      gameSlug: game.slug,
      state: session?.state ?? null,
      updatedAt: session?.updatedAt ?? null,
    };

    if (source.type === "hosted" && launchUrl) {
      restoreSentRef.current = true;
      frameWindow.postMessage(restoreMessage, new URL(launchUrl).origin);
      return;
    }

    const bridgeToken = bridgeTokenRef.current;
    if (source.type === "uploaded" && bridgeToken) {
      // An opaque-origin sandbox has no stable targetOrigin. The random per-frame
      // token plus exact WindowProxy and origin="null" checks scope this bridge.
      restoreSentRef.current = true;
      frameWindow.postMessage({ ...restoreMessage, bridgeToken }, "*");
    }
  }, [game.slug, launchUrl, sessionLoaded, source]);

  useEffect(() => {
    if (!started || !frameLoaded || !sessionLoaded) return;
    sendSessionToFrame();
  }, [frameLoaded, resumeVersion, sendSessionToFrame, sessionLoaded, started]);

  useEffect(() => {
    if (!started || !source || (source.type === "hosted" && !launchUrl)) return;
    const sourceType = source.type;
    const expectedOrigin = sourceType === "hosted" && launchUrl ? new URL(launchUrl).origin : "null";
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow) return;

    function onMessage(event: MessageEvent<unknown>) {
      if (event.source !== frameWindow || event.origin !== expectedOrigin || !restoreSentRef.current) return;
      if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) return;
      const message = event.data as Record<string, unknown>;
      if (message.channel !== "gamez") return;
      if (sourceType === "uploaded" && (!bridgeTokenRef.current || message.bridgeToken !== bridgeTokenRef.current)) return;

      if (message.type === "gamez:ads:request") {
        if (message.version !== 1 || typeof message.requestId !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(message.requestId) || !isGameAdBreakPlacement(message.placement)) return;
        let responded = false;
        const respond = (result: GameAdBreakResult) => {
          if (responded || (result !== "shown" && result !== "unavailable")) return;
          responded = true;
          const target = frameRef.current?.contentWindow;
          if (!target) return;
          const response: Record<string, unknown> = {
            channel: "gamez",
            type: "gamez:ads:result",
            version: 1,
            requestId: message.requestId,
            status: result,
          };
          if (sourceType === "uploaded" && bridgeTokenRef.current) response.bridgeToken = bridgeTokenRef.current;
          target.postMessage(response, sourceType === "hosted" ? expectedOrigin : "*");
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

      if (message.type === "gamez:session:ready") {
        claimCurrentGame();
      } else if (message.type === "gamez:session:request") {
        const now = Date.now();
        if (now - lastMessageSaveRef.current < 1000) return;
        lastMessageSaveRef.current = now;
        sendSessionToFrame();
      } else if (message.type === "gamez:session:save") {
        const now = Date.now();
        if (now - lastMessageSaveRef.current < 1000) return;
        lastMessageSaveRef.current = now;
        void saveSession(message.state, message.score as number | undefined, message.playedSeconds as number | undefined);
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [bridgeTokenRef, claimCurrentGame, frameUrl, launchUrl, onAdBreakRequest, saveSession, sendSessionToFrame, source, started]);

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
