"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ExternalLink, Gamepad2, ShieldCheck } from "lucide-react";
import type { Game } from "@/lib/games";
import { safeGameLaunchUrl } from "@/lib/game-source";
import { addUploadedGameBaseHref, readUploadedGameHtml } from "@/lib/uploaded-game-html";
import { usePlayerSession } from "@/components/player-session";

type PartnerGameFrameProps = { game: Game };

export function PartnerGameFrame({ game }: PartnerGameFrameProps) {
  const source = game.source;
  const { savedSession, sessionLoaded, resumeVersion, saveSession, claimCurrentGame } = usePlayerSession();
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

  useEffect(() => {
    savedSessionRef.current = savedSession;
  }, [savedSession]);

  useEffect(() => {
    if (!source) return;
    // External games must never run on Gamez's own origin.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resolve the browser origin after hydration before enabling an external frame.
    setLaunchUrl(safeGameLaunchUrl(source.url, window.location.origin));
  }, [source]);

  useEffect(() => () => {
    launchAbortControllerRef.current?.abort();
    for (const objectUrl of objectUrlsRef.current) URL.revokeObjectURL(objectUrl);
  }, []);

  const startGame = async () => {
    if (!source || !launchUrl) return;

    launchAbortControllerRef.current?.abort();
    launchAbortControllerRef.current = null;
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
      if (!controller.signal.aborted) setLaunchError(true);
    }
  };

  const sendSessionToFrame = useCallback(() => {
    if (source?.type !== "hosted" || !launchUrl) return;
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow) return;
    const targetOrigin = new URL(launchUrl).origin;
    const session = savedSessionRef.current;
    frameWindow.postMessage({
      channel: "gamez",
      type: "gamez:session:restore",
      version: 1,
      gameSlug: game.slug,
      state: session?.state ?? null,
      updatedAt: session?.updatedAt ?? null,
    }, targetOrigin);
  }, [game.slug, launchUrl, source?.type]);

  useEffect(() => {
    if (!started || !frameLoaded || !sessionLoaded || source?.type !== "hosted") return;
    sendSessionToFrame();
  }, [frameLoaded, sendSessionToFrame, sessionLoaded, source?.type, started]);

  useEffect(() => {
    if (!started || !frameLoaded || !resumeVersion || source?.type !== "hosted") return;
    sendSessionToFrame();
  }, [frameLoaded, resumeVersion, sendSessionToFrame, source?.type, started]);

  useEffect(() => {
    if (!started || !launchUrl || source?.type !== "hosted") return;
    const expectedOrigin = new URL(launchUrl).origin;
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow) return;

    function onMessage(event: MessageEvent<unknown>) {
      if (event.origin !== expectedOrigin || event.source !== frameWindow) return;
      if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) return;
      const message = event.data as Record<string, unknown>;
      if (message.channel !== "gamez") return;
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
  }, [claimCurrentGame, launchUrl, saveSession, sendSessionToFrame, source?.type, started]);

  if (!source || !launchUrl) {
    return (
      <div className="partner-game-closed">
        <ShieldCheck size={22} aria-hidden="true" />
        <strong>This game can&apos;t be loaded safely.</strong>
        <span>Please return to the lobby and choose another game.</span>
      </div>
    );
  }

  return (
    <div className="partner-game-shell">
      {started ? frameUrl ? (
        <iframe
          className="partner-game-iframe"
          ref={frameRef}
          key={frameUrl}
          src={frameUrl}
          onLoad={() => { setFrameLoaded(true); sendSessionToFrame(); }}
          title={`${game.title} by ${source.developerName}`}
          loading="eager"
          referrerPolicy="no-referrer"
          sandbox={source.type === "hosted"
            ? "allow-scripts allow-same-origin allow-forms allow-pointer-lock"
            : "allow-scripts allow-forms allow-pointer-lock"}
          allow="autoplay; fullscreen; gamepad"
          allowFullScreen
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
              ? "Gamez loads this uploaded build from a separate static host and renders it in an isolated sandbox."
              : "Gamez will load this game from its developer in a sandboxed player."}</span>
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
