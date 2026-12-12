"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  Expand,
  Keyboard,
  MousePointer2,
  Play,
  RotateCcw,
  Trophy,
  X,
} from "lucide-react";
import type { Game } from "@/lib/games";
import { BrandWatermark } from "@/components/brand-watermark";
import { HouseAdBreak, PlayerHousePromotion } from "@/components/house-promotion";
import { PartnerGameFrame } from "@/components/partner-game-frame";
import type { GameAdBreakRequest } from "@/lib/game-ad-break";
import { PlayerAccountPanel, PlayerSessionProvider, usePlayerSession } from "@/components/player-session";

type ArcadeGameProps = {
  game: Game;
  autoStart?: boolean;
  promotedGame?: Game | null;
  playerFeaturesEnabled?: boolean;
  showPlayerAccountPanel?: boolean;
  showHousePromotion?: boolean;
};

type PlayableProps = {
  game: Game;
  autoStart?: boolean;
  playerFeaturesEnabled?: boolean;
  onLoadingChange?: (loading: boolean) => void;
  onAdBreakRequest?: (request: GameAdBreakRequest) => void;
};

const HOUSE_PROMOTION_COOLDOWN_MS = 60_000;

export function ArcadeGame({
  game,
  autoStart = false,
  promotedGame = null,
  playerFeaturesEnabled = true,
  showPlayerAccountPanel = true,
  showHousePromotion = true,
}: ArcadeGameProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const activeHouseBreakRef = useRef<GameAdBreakRequest | null>(null);
  const lastHouseBreakAtRef = useRef(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [partnerFrameLoading, setPartnerFrameLoading] = useState(false);
  const [watermarkIntroActive, setWatermarkIntroActive] = useState(true);
  const [activeHouseBreak, setActiveHouseBreak] = useState<GameAdBreakRequest | null>(null);

  const handleAdBreakRequest = useCallback((request: GameAdBreakRequest) => {
    const now = Date.now();
    if (!promotedGame || activeHouseBreakRef.current || !showHousePromotion || now - lastHouseBreakAtRef.current < HOUSE_PROMOTION_COOLDOWN_MS) {
      request.respond("unavailable");
      return;
    }
    lastHouseBreakAtRef.current = now;
    activeHouseBreakRef.current = request;
    setActiveHouseBreak(request);
  }, [promotedGame, showHousePromotion]);

  const closeHouseAdBreak = useCallback(() => {
    const request = activeHouseBreakRef.current;
    if (!request) return;
    activeHouseBreakRef.current = null;
    setActiveHouseBreak(null);
    request.respond("shown");
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => setWatermarkIntroActive(false), 1500);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => () => {
    const request = activeHouseBreakRef.current;
    activeHouseBreakRef.current = null;
    request?.respond("unavailable");
  }, []);

  useEffect(() => {
    function onFullscreenChange() {
      setFullscreen(document.fullscreenElement === frameRef.current);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  async function toggleFullscreen() {
    if (!frameRef.current) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frameRef.current.requestFullscreen();
    } catch {
      // Fullscreen is optional; gameplay still works in the embedded view.
    }
  }

  return (
    <PlayerSessionProvider
      gameSlug={game.slug}
      gameMode={game.mode}
      supportsProgress={playerFeaturesEnabled && (game.mode !== null || Boolean(game.source))}
      playerFeaturesEnabled={playerFeaturesEnabled}
    >
      <div className={`arcade-window arcade-window-${game.mode ?? "external"}`} ref={frameRef}>
        <div className="arcade-topbar">
          <div className="arcade-live-label"><span className="live-dot" /> PLAYTHOX ARCADE <span className="arcade-divider">/</span> {game.genre.toUpperCase()}</div>
          <div className="arcade-top-actions">
            <span className="arcade-session-label">{game.source ? "PARTNER GAME" : "LOCAL DEMO"}</span>
            <button className="arcade-icon-button" type="button" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit full screen" : "Play in full screen"} title={fullscreen ? "Exit full screen" : "Play in full screen"}>
              <Expand size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className={`arcade-playfield arcade-playfield-${game.mode ?? "external"}`}>
          <Playable game={game} autoStart={autoStart} playerFeaturesEnabled={playerFeaturesEnabled} onLoadingChange={setPartnerFrameLoading} onAdBreakRequest={handleAdBreakRequest} />
          <BrandWatermark variant="frame" animated={watermarkIntroActive || partnerFrameLoading} />
          {showHousePromotion && activeHouseBreak && promotedGame && <HouseAdBreak game={promotedGame} placement={activeHouseBreak.placement} onContinue={closeHouseAdBreak} />}
        </div>
        {showHousePromotion && <PlayerHousePromotion game={promotedGame} />}
        {fullscreen && <button className="arcade-fullscreen-exit" type="button" onClick={() => { void toggleFullscreen(); }} aria-label="Exit full screen"><X size={15} aria-hidden="true" /><span>Exit</span></button>}
        <div className="arcade-footbar">
          <span><Keyboard size={14} aria-hidden="true" /> {game.controls}</span>
          <span className="arcade-foot-note"><span className="arcade-foot-dot" /> No install. Just play.</span>
        </div>
      </div>
      {showPlayerAccountPanel && <PlayerAccountPanel />}
    </PlayerSessionProvider>
  );
}

function Playable({ game, autoStart = false, playerFeaturesEnabled = true, onLoadingChange, onAdBreakRequest }: PlayableProps) {
  if (game.source) return <PartnerGameFrame game={game} autoStart={autoStart} playerFeaturesEnabled={playerFeaturesEnabled} onLoadingChange={onLoadingChange} onAdBreakRequest={onAdBreakRequest} />;

  switch (game.mode) {
    case "lane":
      return <LaneGame game={game} autoStart={autoStart} />;
    case "stack":
      return <StackGame game={game} autoStart={autoStart} />;
    case "memory":
      return <MemoryGame game={game} autoStart={autoStart} />;
    case "bubble":
      return <BubbleGame game={game} autoStart={autoStart} />;
    default:
      return null;
  }
}

type LaneObstacle = { lane: number; y: number; variant: number };
type LaneState = { running: boolean; lane: number; obstacles: LaneObstacle[]; score: number; spawn: number; stripe: number; elapsed: number };

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function LaneGame({ game, autoStart = false }: PlayableProps) {
  const { savedSession, resumeVersion, saveSession, recordGamePlay, claimCurrentGame } = usePlayerSession();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<LaneState>({ running: false, lane: 1, obstacles: [], score: 0, spawn: 0, stripe: 0, elapsed: 0 });
  const handledResumeVersion = useRef(0);
  const [status, setStatus] = useState<"ready" | "running" | "over">("ready");
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const bestRef = useRef(0);

  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(`gamez:best:${game.slug}`) ?? 0);
      bestRef.current = stored;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate the local-only best score after SSR.
      setBest(stored);
    } catch {
      // Local scores are optional.
    }
  }, [game.slug]);

  useEffect(() => {
    if (!resumeVersion || resumeVersion === handledResumeVersion.current) return;
    handledResumeVersion.current = resumeVersion;
    const saved = savedSession?.state;
    if (!saved || saved.gamezMode !== "lane") return;
    const lane = saved.lane;
    const scoreValue = saved.score;
    const spawn = saved.spawn;
    const stripe = saved.stripe;
    const elapsed = saved.elapsed;
    const obstacleRows = saved.obstacles;
    if (
      !Number.isInteger(lane) || typeof lane !== "number" || lane < 0 || lane > 2 ||
      !Number.isInteger(scoreValue) || typeof scoreValue !== "number" || scoreValue < 0 ||
      typeof spawn !== "number" || !Number.isFinite(spawn) || spawn < 0 || spawn > 5 ||
      typeof stripe !== "number" || !Number.isFinite(stripe) || stripe < 0 ||
      typeof elapsed !== "number" || !Number.isFinite(elapsed) || elapsed < 0 ||
      !Array.isArray(obstacleRows) || obstacleRows.length > 100
    ) return;
    const obstacles = obstacleRows.flatMap((row): LaneObstacle[] => {
      if (!row || typeof row !== "object") return [];
      const item = row as Record<string, unknown>;
      if (
        !Number.isInteger(item.lane) || typeof item.lane !== "number" || item.lane < 0 || item.lane > 2 ||
        typeof item.y !== "number" || !Number.isFinite(item.y) || item.y < 140 || item.y > 800 ||
        !Number.isInteger(item.variant) || typeof item.variant !== "number" || item.variant < 0 || item.variant > 2
      ) return [];
      return [{ lane: item.lane, y: item.y, variant: item.variant }];
    });
    if (obstacles.length !== obstacleRows.length) return;

    const finished = saved.finished === true;
    stateRef.current = { running: !finished, lane, obstacles, score: scoreValue, spawn, stripe, elapsed };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resume follows an explicit button press in the account panel.
    setScore(scoreValue);
    setStatus(finished ? "over" : "running");
  }, [resumeVersion, savedSession]);

  const begin = useCallback(() => {
    recordGamePlay();
    claimCurrentGame();
    const initial: LaneState = { running: true, lane: 1, obstacles: [], score: 0, spawn: 0, stripe: 0, elapsed: 0 };
    stateRef.current = initial;
    void saveSession({ gamezMode: "lane", ...initial }, 0, 0);
    setScore(0);
    setStatus("running");
  }, [claimCurrentGame, recordGamePlay, saveSession]);

  useEffect(() => {
    if (!autoStart || status !== "ready") return;
    const frame = window.requestAnimationFrame(begin);
    return () => window.cancelAnimationFrame(frame);
  }, [autoStart, begin, status]);

  const move = useCallback((direction: number) => {
    if (!stateRef.current.running) return;
    stateRef.current.lane = Math.max(0, Math.min(2, stateRef.current.lane + direction));
  }, []);

  useEffect(() => {
    if (status !== "running") return;
    const checkpoint = window.setInterval(() => {
      const state = stateRef.current;
      void saveSession({
        gamezMode: "lane",
        lane: state.lane,
        obstacles: state.obstacles,
        score: state.score,
        spawn: state.spawn,
        stripe: state.stripe,
        elapsed: state.elapsed,
      }, state.score, state.elapsed);
    }, 4000);
    return () => window.clearInterval(checkpoint);
  }, [saveSession, status]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const width = 900;
    const height = 500;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    let animationFrame = 0;
    let previousTime = 0;
    let hudTime = 0;
    const city = Array.from({ length: 18 }, (_, index) => ({
      x: index * 54 - 28,
      width: 31 + ((index * 19) % 18),
      height: 62 + ((index * 31) % 128),
      tint: index % 3,
    }));

    const roadLeft = (y: number) => 332 - (y / height) * 165;
    const roadWidth = (y: number) => 236 + (y / height) * 328;
    const laneX = (lane: number, y: number) => roadLeft(y) + roadWidth(y) * ((lane + 0.5) / 3);

    function drawCar(x: number, y: number, player: boolean, variant = 0) {
      const carWidth = player ? 47 : 41;
      const carHeight = player ? 66 : 53;
      const colors = game.slug === "neon-drift" ? ["#ff735f", "#e3c85c", "#a184ee"] : ["#ff9968", "#8ed1cf", "#c997ed"];
      const color = player ? "#d9f06c" : colors[variant % colors.length];
      context!.save();
      context!.translate(x, y);
      context!.shadowColor = player ? "rgba(200,241,106,.55)" : `${color}66`;
      context!.shadowBlur = player ? 17 : 8;
      context!.fillStyle = player ? "#1b2b25" : color;
      roundedRect(context!, -carWidth / 2, -carHeight / 2, carWidth, carHeight, player ? 12 : 9);
      context!.fill();
      context!.shadowBlur = 0;
      context!.fillStyle = player ? "#9ed8cb" : "rgba(18,30,39,.63)";
      roundedRect(context!, -carWidth / 2 + 8, -carHeight / 2 + 10, carWidth - 16, carHeight * 0.31, 6);
      context!.fill();
      context!.fillStyle = player ? "#f4f4de" : "rgba(255,241,202,.9)";
      roundedRect(context!, -carWidth / 2 + 5, carHeight / 2 - 11, 10, 5, 2);
      context!.fill();
      roundedRect(context!, carWidth / 2 - 15, carHeight / 2 - 11, 10, 5, 2);
      context!.fill();
      context!.restore();
    }

    function draw() {
      const state = stateRef.current;
      context!.clearRect(0, 0, width, height);
      const sky = context!.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, game.slug === "moonshot-run" ? "#27365a" : "#283b40");
      sky.addColorStop(0.68, game.slug === "moonshot-run" ? "#455174" : "#db795e");
      sky.addColorStop(1, "#172129");
      context!.fillStyle = sky;
      context!.fillRect(0, 0, width, height);

      if (game.slug === "moonshot-run") {
        context!.fillStyle = "rgba(255,245,215,.76)";
        for (let index = 0; index < 26; index += 1) {
          const x = (index * 137 + 29) % width;
          const y = (index * 71 + 17) % 235;
          context!.beginPath();
          context!.arc(x, y, index % 5 === 0 ? 2.3 : 1.2, 0, Math.PI * 2);
          context!.fill();
        }
      } else {
        context!.fillStyle = "rgba(255,215,166,.67)";
        context!.beginPath();
        context!.arc(690, 119, 54, 0, Math.PI * 2);
        context!.fill();
      }

      city.forEach((building, index) => {
        const isLeft = index < 9;
        const baseX = isLeft ? building.x : 900 - building.x - building.width;
        const y = 228 - building.height;
        context!.fillStyle = building.tint === 0 ? "rgba(24,38,52,.74)" : building.tint === 1 ? "rgba(46,51,69,.72)" : "rgba(44,45,63,.75)";
        context!.fillRect(baseX, y, building.width, building.height + 40);
        context!.fillStyle = "rgba(252,218,158,.42)";
        for (let row = 0; row < 4; row += 1) {
          for (let column = 0; column < 2; column += 1) {
            if ((row + column + index) % 2 === 0) context!.fillRect(baseX + 7 + column * 12, y + 13 + row * 18, 4, 7);
          }
        }
      });

      context!.beginPath();
      context!.moveTo(332, 160);
      context!.lineTo(568, 160);
      context!.lineTo(730, 500);
      context!.lineTo(170, 500);
      context!.closePath();
      context!.fillStyle = "#1c252e";
      context!.fill();
      context!.beginPath();
      context!.moveTo(332, 160);
      context!.lineTo(170, 500);
      context!.moveTo(568, 160);
      context!.lineTo(730, 500);
      context!.strokeStyle = "rgba(223,222,194,.58)";
      context!.lineWidth = 4;
      context!.stroke();

      state.stripe += state.running ? 4 : 0.65;
      for (let divider = 1; divider < 3; divider += 1) {
        for (let segment = 0; segment < 7; segment += 1) {
          const y = 166 + ((segment * 67 + state.stripe) % 340);
          const x = roadLeft(y) + roadWidth(y) * (divider / 3);
          const scale = 0.22 + y / height;
          context!.fillStyle = "rgba(232,233,202,.68)";
          context!.fillRect(x - 2 * scale, y, 4 * scale, 19 * scale);
        }
      }

      state.obstacles.forEach((obstacle) => drawCar(laneX(obstacle.lane, obstacle.y), obstacle.y, false, obstacle.variant));
      drawCar(laneX(state.lane, 419), 419, true);
      context!.fillStyle = "rgba(17,25,33,.42)";
      context!.fillRect(0, 475, width, 25);
    }

    function finish() {
      const state = stateRef.current;
      state.running = false;
      const newBest = Math.max(bestRef.current, state.score);
      bestRef.current = newBest;
      setBest(newBest);
      setScore(state.score);
      void saveSession({
        gamezMode: "lane",
        lane: state.lane,
        obstacles: state.obstacles,
        score: state.score,
        spawn: state.spawn,
        stripe: state.stripe,
        elapsed: state.elapsed,
        finished: true,
      }, state.score, state.elapsed);
      setStatus("over");
      try {
        window.localStorage.setItem(`gamez:best:${game.slug}`, String(newBest));
      } catch {
        // A score still counts for this session if storage is unavailable.
      }
    }

    function tick(time: number) {
      const state = stateRef.current;
      const delta = previousTime ? Math.min((time - previousTime) / 1000, 0.05) : 0;
      previousTime = time;
      if (state.running) {
        state.elapsed += delta;
        state.spawn += delta;
        const speed = Math.min(305, 190 + state.elapsed * 4.2);
        if (state.spawn > Math.max(0.5, 0.92 - state.elapsed * 0.004)) {
          state.obstacles.push({ lane: Math.floor(Math.random() * 3), y: 160, variant: Math.floor(Math.random() * 3) });
          state.spawn = 0;
        }
        state.obstacles.forEach((obstacle) => { obstacle.y += speed * delta; });
        const hit = state.obstacles.some((obstacle) => obstacle.lane === state.lane && obstacle.y > 384 && obstacle.y < 455);
        if (hit) finish();
        const passed = state.obstacles.filter((obstacle) => obstacle.y > 488).length;
        if (passed) {
          state.score += passed;
          state.obstacles = state.obstacles.filter((obstacle) => obstacle.y <= 488);
        }
        if (time - hudTime > 120) {
          hudTime = time;
          setScore(state.score);
        }
      }
      draw();
      animationFrame = window.requestAnimationFrame(tick);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (["ArrowLeft", "a", "A"].includes(event.key)) {
        event.preventDefault();
        move(-1);
      } else if (["ArrowRight", "d", "D"].includes(event.key)) {
        event.preventDefault();
        move(1);
      }
    }

    animationFrame = window.requestAnimationFrame(tick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [game.slug, move, saveSession]);

  return (
    <div className="lane-scene">
      <canvas ref={canvasRef} className="lane-canvas" aria-label={`${game.title} driving game. Use left and right arrow keys to change lanes.`} />
      <div className="lane-hud" aria-live="polite">
        <span><small>DISTANCE</small><strong>{String(score).padStart(2, "0")}</strong></span>
        <span><small>PERSONAL BEST</small><strong>{String(best).padStart(2, "0")}</strong></span>
      </div>
      {status !== "running" && (
        <div className="game-overlay">
          <div className="game-overlay-card">
            <span className="overlay-kicker"><span className="live-dot" /> {status === "over" ? "RUN COMPLETE" : "READY WHEN YOU ARE"}</span>
            <h2>{status === "over" ? "Nice run." : game.slug === "moonshot-run" ? "Find your orbit." : "Take the open lane."}</h2>
            <p>{status === "over" ? `You made it past ${score} ${score === 1 ? "car" : "cars"}. Fancy one more?` : "Three lanes. One tiny car. Keep moving and see how far you can get."}</p>
            {status === "over" && score >= best && score > 0 && <span className="best-note"><Trophy size={14} aria-hidden="true" /> New personal best</span>}
            <button className="game-start-button" type="button" onClick={begin}>
              {status === "over" ? <RotateCcw size={16} aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              {status === "over" ? "Race again" : "Start driving"}
            </button>
            <span className="overlay-hint"><ArrowLeft size={12} aria-hidden="true" /><ArrowRight size={12} aria-hidden="true" /> OR USE THE BUTTONS BELOW</span>
          </div>
        </div>
      )}
      <div className="lane-touch-controls" aria-label="Driving controls">
        <button type="button" onClick={() => move(-1)} aria-label="Move left"><ArrowLeft size={19} /></button>
        <button type="button" onClick={() => move(1)} aria-label="Move right"><ArrowRight size={19} /></button>
      </div>
    </div>
  );
}

type Layer = { left: number; width: number; shade: string };
const baseLayers: Layer[] = [{ left: 32, width: 36, shade: "#e39a66" }];
const stackColors = ["#d88391", "#7fb7b2", "#e7b460", "#9e91d0", "#89ad79", "#e89470", "#84abc7", "#e6c16f"];

function StackGame({ game, autoStart = false }: PlayableProps) {
  const { savedSession, resumeVersion, saveSession, recordGamePlay, claimCurrentGame } = usePlayerSession();
  const handledResumeVersion = useRef(0);
  const [layers, setLayers] = useState<Layer[]>(baseLayers);
  const [position, setPosition] = useState(14);
  const [blockWidth, setBlockWidth] = useState(36);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [won, setWon] = useState(false);
  const direction = useRef(1);
  const positionRef = useRef(position);
  const dropRef = useRef<() => void>(() => undefined);

  useEffect(() => { positionRef.current = position; }, [position]);

  useEffect(() => {
    if (!resumeVersion || resumeVersion === handledResumeVersion.current) return;
    handledResumeVersion.current = resumeVersion;
    const saved = savedSession?.state;
    if (!saved || saved.gamezMode !== "stack" || !Array.isArray(saved.layers) || saved.layers.length < 1 || saved.layers.length > 8) return;
    const restoredLayers = saved.layers.flatMap((value): Layer[] => {
      if (!value || typeof value !== "object") return [];
      const layer = value as Record<string, unknown>;
      if (
        typeof layer.left !== "number" || !Number.isFinite(layer.left) || layer.left < 0 || layer.left > 100 ||
        typeof layer.width !== "number" || !Number.isFinite(layer.width) || layer.width < 2 || layer.width > 100 ||
        typeof layer.shade !== "string" || !["#e39a66", ...stackColors].includes(layer.shade)
      ) return [];
      return [{ left: layer.left, width: layer.width, shade: layer.shade }];
    });
    const restoredPosition = saved.position;
    const restoredWidth = saved.blockWidth;
    if (
      restoredLayers.length !== saved.layers.length ||
      typeof restoredPosition !== "number" || !Number.isFinite(restoredPosition) ||
      typeof restoredWidth !== "number" || !Number.isFinite(restoredWidth) || restoredWidth < 2 || restoredWidth > 100
    ) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resume follows an explicit button press in the account panel.
    setLayers(restoredLayers);
    setBlockWidth(restoredWidth);
    setPosition(Math.max(14, Math.min(86 - restoredWidth, restoredPosition)));
    positionRef.current = Math.max(14, Math.min(86 - restoredWidth, restoredPosition));
    direction.current = 1;
    const completed = saved.completed === true;
    const roundFinished = saved.finished === true || completed;
    setFinished(roundFinished);
    setWon(completed);
    setRunning(!roundFinished);
  }, [resumeVersion, savedSession]);

  const restart = useCallback(() => {
    recordGamePlay();
    claimCurrentGame();
    setLayers(baseLayers);
    setBlockWidth(36);
    setPosition(14);
    positionRef.current = 14;
    direction.current = 1;
    setFinished(false);
    setWon(false);
    setRunning(true);
    void saveSession({ gamezMode: "stack", layers: baseLayers, position: 14, blockWidth: 36, completed: false }, 0, 0);
  }, [claimCurrentGame, recordGamePlay, saveSession]);

  useEffect(() => {
    if (!autoStart || running || finished) return;
    const frame = window.requestAnimationFrame(restart);
    return () => window.cancelAnimationFrame(frame);
  }, [autoStart, finished, restart, running]);

  const drop = useCallback(() => {
    if (!running || finished) return;
    const current = layers[layers.length - 1];
    const left = Math.max(positionRef.current, current.left);
    const right = Math.min(positionRef.current + blockWidth, current.left + current.width);
    const overlap = right - left;
    if (overlap < 2.2) {
      void saveSession({ gamezMode: "stack", layers, position: positionRef.current, blockWidth, completed: false, finished: true }, layers.length - 1, 0);
      setFinished(true);
      setRunning(false);
      return;
    }
    const nextLayers = [...layers, { left, width: overlap, shade: stackColors[(layers.length - 1) % stackColors.length] }];
    const completed = nextLayers.length >= 8;
    void saveSession({ gamezMode: "stack", layers: nextLayers, position: 14, blockWidth: overlap, completed }, nextLayers.length - 1, 0);
    setLayers(nextLayers);
    setBlockWidth(overlap);
    setPosition(14);
    positionRef.current = 14;
    direction.current = 1;
    if (completed) {
      setWon(true);
      setFinished(true);
      setRunning(false);
    }
  }, [blockWidth, finished, layers, running, saveSession]);

  useEffect(() => { dropRef.current = drop; }, [drop]);

  useEffect(() => {
    if (!running || finished) return;
    const checkpoint = window.setInterval(() => {
      void saveSession({ gamezMode: "stack", layers, position: positionRef.current, blockWidth }, layers.length - 1, 0);
    }, 4000);
    return () => window.clearInterval(checkpoint);
  }, [blockWidth, finished, layers, running, saveSession]);

  useEffect(() => {
    if (!running || finished) return;
    const timer = window.setInterval(() => {
      setPosition((current) => {
        let next = current + direction.current * 0.9;
        if (next > 86 - blockWidth) {
          next = 86 - blockWidth;
          direction.current = -1;
        } else if (next < 14) {
          next = 14;
          direction.current = 1;
        }
        positionRef.current = next;
        return next;
      });
    }, 16);
    return () => window.clearInterval(timer);
  }, [blockWidth, finished, running]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.code === "Space" && !(event.target instanceof HTMLElement && event.target.closest("button, input, textarea, select"))) {
        event.preventDefault();
        dropRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="stack-scene">
      <div className="stack-sun" aria-hidden="true" />
      <div className="stack-cloud stack-cloud-one" aria-hidden="true" />
      <div className="stack-cloud stack-cloud-two" aria-hidden="true" />
      <div className="stack-sign">{game.slug === "sundae-stack" ? "SUNDAE" : "THE STACK"}<span> · Nº 01</span></div>
      <div className="stack-score"><small>LAYERS</small><strong>{String(layers.length - 1).padStart(2, "0")}<span> / 07</span></strong></div>
      <div className="stack-machine">
        <div className="stack-shadow" />
        <div className="stack-plate" />
        {layers.map((layer, index) => (
          <div
            className={`stack-layer${index === layers.length - 1 ? " stack-layer-top" : ""}`}
            key={`${index}-${layer.left.toFixed(1)}`}
            style={{ left: `${layer.left}%`, width: `${layer.width}%`, bottom: `${31 + index * 28}px`, background: layer.shade }}
          >
            <span />
          </div>
        ))}
        {running && !finished && (
          <button
            className="stack-moving-layer"
            type="button"
            style={{ left: `${position}%`, width: `${blockWidth}%`, bottom: `${31 + layers.length * 28}px` }}
            onClick={drop}
            aria-label="Drop the moving scoop"
          ><span /></button>
        )}
      </div>
      {(!running || finished) && (
        <div className="game-overlay game-overlay-soft">
          <div className="game-overlay-card">
            <span className="overlay-kicker"><span className="live-dot" /> {finished ? (won ? "NICE AND TALL" : "A LITTLE WOBBLY") : "THE SCOOP SHOP IS OPEN"}</span>
            <h2>{finished ? (won ? "Sundae supreme." : "One more scoop?") : "Stack it sweet."}</h2>
            <p>{finished ? (won ? "Seven layers and a cherry on top. That is a serious sundae." : `You kept ${layers.length - 1} ${layers.length === 2 ? "scoop" : "scoops"} in the air. Give it another go?`) : "Drop each scoop on the layer below. A neat stack goes a long way."}</p>
            <button className="game-start-button" type="button" onClick={restart}>
              {finished ? <RotateCcw size={16} aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              {finished ? "Make another" : "Start stacking"}
            </button>
            <span className="overlay-hint"><ArrowDown size={13} aria-hidden="true" /> SPACE OR TAP TO DROP</span>
          </div>
        </div>
      )}
      {running && !finished && <button className="stack-drop-button" type="button" onClick={drop}><ArrowDown size={16} /> Drop this scoop</button>}
    </div>
  );
}

type MemoryCard = { id: number; pair: string; emoji: string };

const tinyTreasureSymbols = ["🪁", "🧸", "🪙", "🔎", "🧵", "🪄"];
const misoSymbols = ["🍙", "🍣", "🍵", "🥟", "🍜", "🍓"];

function shuffledDeck(symbols: string[]): MemoryCard[] {
  return symbols.flatMap((emoji, index) => [
    { id: index * 2, pair: String(index), emoji },
    { id: index * 2 + 1, pair: String(index), emoji },
  ]).sort(() => Math.random() - 0.5);
}

function MemoryGame({ game, autoStart = false }: PlayableProps) {
  const { savedSession, resumeVersion, saveSession, recordGamePlay, claimCurrentGame } = usePlayerSession();
  const handledResumeVersion = useRef(0);
  const symbols = game.slug === "tiny-treasures" ? tinyTreasureSymbols : misoSymbols;
  const [deck, setDeck] = useState<MemoryCard[]>(() => symbols.flatMap((emoji, index) => [
    { id: index * 2, pair: String(index), emoji },
    { id: index * 2 + 1, pair: String(index), emoji },
  ]));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [moves, setMoves] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [locked, setLocked] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => () => { if (timeoutRef.current) window.clearTimeout(timeoutRef.current); }, []);

  useEffect(() => {
    if (!resumeVersion || resumeVersion === handledResumeVersion.current) return;
    handledResumeVersion.current = resumeVersion;
    const saved = savedSession?.state;
    if (!saved || saved.gamezMode !== "memory" || !Array.isArray(saved.deck) || saved.deck.length !== 12 || !Array.isArray(saved.matched)) return;
    const restoredDeck = saved.deck.flatMap((value): MemoryCard[] => {
      if (!value || typeof value !== "object") return [];
      const card = value as Record<string, unknown>;
      if (
        !Number.isInteger(card.id) || typeof card.id !== "number" || card.id < 0 || card.id > 11 ||
        typeof card.pair !== "string" || !/^[0-5]$/.test(card.pair) ||
        typeof card.emoji !== "string" || card.emoji !== symbols[Number(card.pair)]
      ) return [];
      return [{ id: card.id, pair: card.pair, emoji: card.emoji }];
    });
    const matchedPairs = saved.matched.filter((value): value is string => typeof value === "string" && /^[0-5]$/.test(value));
    const movesValue = saved.moves;
    if (
      restoredDeck.length !== 12 || new Set(restoredDeck.map((card) => card.id)).size !== 12 ||
      matchedPairs.length !== saved.matched.length || new Set(matchedPairs).size !== matchedPairs.length ||
      typeof movesValue !== "number" || !Number.isInteger(movesValue) || movesValue < 0
    ) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resume follows an explicit button press in the account panel.
    setDeck(restoredDeck);
    setFlipped([]);
    setMatched(matchedPairs);
    setMoves(movesValue);
    setLocked(false);
    setPlaying(true);
  }, [resumeVersion, savedSession, symbols]);

  useEffect(() => {
    if (!playing) return;
    void saveSession({ gamezMode: "memory", deck, matched, moves }, matched.length, 0);
  }, [deck, matched, moves, playing, saveSession]);

  const start = useCallback(() => {
    recordGamePlay();
    claimCurrentGame();
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    const newDeck = shuffledDeck(symbols);
    setDeck(newDeck);
    setFlipped([]);
    setMatched([]);
    setMoves(0);
    setLocked(false);
    setPlaying(true);
  }, [claimCurrentGame, recordGamePlay, symbols]);

  useEffect(() => {
    if (!autoStart || playing) return;
    const frame = window.requestAnimationFrame(start);
    return () => window.cancelAnimationFrame(frame);
  }, [autoStart, playing, start]);

  function flip(card: MemoryCard) {
    if (!playing || locked || matched.includes(card.pair) || flipped.includes(card.id)) return;
    const nextFlipped = [...flipped, card.id];
    setFlipped(nextFlipped);
    if (nextFlipped.length === 2) {
      setMoves((current) => current + 1);
      setLocked(true);
      const first = deck.find((item) => item.id === nextFlipped[0]);
      if (first?.pair === card.pair) {
        timeoutRef.current = window.setTimeout(() => {
          setMatched((current) => current.includes(card.pair) ? current : [...current, card.pair]);
          setFlipped([]);
          setLocked(false);
        }, 420);
      } else {
        timeoutRef.current = window.setTimeout(() => {
          setFlipped([]);
          setLocked(false);
        }, 760);
      }
    }
  }

  const complete = matched.length === 6;

  return (
    <div className="memory-scene">
      <div className="memory-topline">
        <div><span className="memory-eyebrow">{game.slug === "tiny-treasures" ? "THE KEEPSAKE TABLE" : "THE LITTLE TEA ROOM"}</span><h2>{complete ? "All found." : game.slug === "tiny-treasures" ? "A box of little wonders." : "A table full of favourites."}</h2></div>
        <div className="memory-stats"><span><small>MOVES</small><strong>{String(moves).padStart(2, "0")}</strong></span><span><small>PAIRS</small><strong>{String(matched.length).padStart(2, "0")}<i> / 06</i></strong></span></div>
      </div>
      <div className="memory-grid" role="group" aria-label="Memory match cards">
        {deck.map((card) => {
          const isOpen = flipped.includes(card.id) || matched.includes(card.pair);
          return (
            <button
              className={`memory-card${isOpen ? " memory-card-open" : ""}${matched.includes(card.pair) ? " memory-card-matched" : ""}`}
              type="button"
              key={card.id}
              onClick={() => flip(card)}
              disabled={!playing || locked || matched.includes(card.pair)}
              aria-label={isOpen ? `Card ${card.emoji}${matched.includes(card.pair) ? ", matched" : ""}` : "Face-down card"}
            >
              {isOpen ? <span>{card.emoji}</span> : <span className="memory-card-mark">g<span>.</span></span>}
            </button>
          );
        })}
      </div>
      {(!playing || complete) && (
        <div className="memory-overlay">
          <div className="memory-overlay-card">
            <span className="memory-overlay-stamp">{complete ? <Check size={14} /> : <MousePointer2 size={14} />} {complete ? "ALL SIX PAIRS" : "NO CLOCK, NO PRESSURE"}</span>
            <strong>{complete ? "Nicely remembered." : game.slug === "tiny-treasures" ? "Turn over a tiny treasure." : "Ready for a little matcha?"}</strong>
            <p>{complete ? `You found every pair in ${moves} ${moves === 1 ? "move" : "moves"}.` : "Flip two cards at a time. Remember what you see and find all six pairs."}</p>
            <button className="game-start-button" type="button" onClick={start}>
              {complete ? <RotateCcw size={16} aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              {complete ? "Play again" : "Start matching"}
            </button>
          </div>
        </div>
      )}
      {playing && !complete && <span className="memory-bottom-hint"><MousePointer2 size={13} aria-hidden="true" /> TAP TWO CARDS TO FIND A PAIR</span>}
    </div>
  );
}

type Bubble = { id: number; x: number; y: number; size: number; color: string; emoji: string };

const bubbleColors = ["#f4bd79", "#f1a2b9", "#93c4e7", "#a7d2a4", "#baa8e6", "#f3d98f"];
const bubbleEmojis = ["✳", "✦", "•", "✿", "✧", "○"];

function makeBubbles(count: number): Bubble[] {
  return Array.from({ length: count }, (_, index) => ({
    id: Date.now() + index + Math.floor(Math.random() * 10000),
    x: 8 + Math.random() * 80,
    y: 13 + Math.random() * 70,
    size: 44 + Math.floor(Math.random() * 35),
    color: bubbleColors[Math.floor(Math.random() * bubbleColors.length)],
    emoji: bubbleEmojis[Math.floor(Math.random() * bubbleEmojis.length)],
  }));
}

function BubbleGame({ game, autoStart = false }: PlayableProps) {
  const { savedSession, resumeVersion, saveSession, recordGamePlay, claimCurrentGame } = usePlayerSession();
  const handledResumeVersion = useRef(0);
  const initialBubbles: Bubble[] = [
    { id: 1, x: 17, y: 28, size: 58, color: bubbleColors[0], emoji: bubbleEmojis[0] },
    { id: 2, x: 69, y: 20, size: 66, color: bubbleColors[1], emoji: bubbleEmojis[1] },
    { id: 3, x: 43, y: 47, size: 48, color: bubbleColors[2], emoji: bubbleEmojis[2] },
    { id: 4, x: 81, y: 61, size: 52, color: bubbleColors[3], emoji: bubbleEmojis[3] },
    { id: 5, x: 23, y: 69, size: 63, color: bubbleColors[4], emoji: bubbleEmojis[4] },
    { id: 6, x: 57, y: 79, size: 43, color: bubbleColors[5], emoji: bubbleEmojis[5] },
  ];
  const [bubbles, setBubbles] = useState<Bubble[]>(initialBubbles);
  const bubblesRef = useRef(initialBubbles);
  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);
  const [time, setTime] = useState(30);
  const timeRef = useRef(30);
  const [best, setBest] = useState(0);
  const bestRef = useRef(0);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (!resumeVersion || resumeVersion === handledResumeVersion.current) return;
    handledResumeVersion.current = resumeVersion;
    const saved = savedSession?.state;
    if (!saved || saved.gamezMode !== "bubble" || !Array.isArray(saved.bubbles) || saved.bubbles.length < 1 || saved.bubbles.length > 20) return;
    const restoredBubbles = saved.bubbles.flatMap((value): Bubble[] => {
      if (!value || typeof value !== "object") return [];
      const bubble = value as Record<string, unknown>;
      if (
        typeof bubble.id !== "number" || !Number.isFinite(bubble.id) ||
        typeof bubble.x !== "number" || !Number.isFinite(bubble.x) || bubble.x < 0 || bubble.x > 100 ||
        typeof bubble.y !== "number" || !Number.isFinite(bubble.y) || bubble.y < 0 || bubble.y > 100 ||
        typeof bubble.size !== "number" || !Number.isFinite(bubble.size) || bubble.size < 30 || bubble.size > 100 ||
        typeof bubble.color !== "string" || !bubbleColors.includes(bubble.color) ||
        typeof bubble.emoji !== "string" || !bubbleEmojis.includes(bubble.emoji)
      ) return [];
      return [{ id: bubble.id, x: bubble.x, y: bubble.y, size: bubble.size, color: bubble.color, emoji: bubble.emoji }];
    });
    const scoreValue = saved.score;
    const timeValue = saved.time;
    if (
      restoredBubbles.length !== saved.bubbles.length ||
      typeof scoreValue !== "number" || !Number.isInteger(scoreValue) || scoreValue < 0 ||
      typeof timeValue !== "number" || !Number.isInteger(timeValue) || timeValue < 0 || timeValue > 30
    ) return;
    bubblesRef.current = restoredBubbles;
    scoreRef.current = scoreValue;
    timeRef.current = timeValue;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Resume follows an explicit button press in the account panel.
    setBubbles(restoredBubbles);
    setScore(scoreValue);
    setTime(timeValue);
    setFinished(timeValue === 0);
    setRunning(timeValue > 0);
  }, [resumeVersion, savedSession]);

  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(`gamez:best:${game.slug}`) ?? 0);
      bestRef.current = Number.isFinite(stored) ? Math.max(0, stored) : 0;
      setBest(bestRef.current);
    } catch { /* optional */ }
  }, [game.slug]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setTime((current) => {
        const next = Math.max(0, current - 1);
        timeRef.current = next;
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (!running || time !== 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- End the timed round as soon as its countdown reaches zero.
    setRunning(false);
    setFinished(true);
    const newBest = Math.max(bestRef.current, scoreRef.current);
    bestRef.current = newBest;
    setBest(newBest);
    try { window.localStorage.setItem(`gamez:best:${game.slug}`, String(newBest)); } catch { /* optional */ }
    void saveSession({ gamezMode: "bubble", bubbles: bubblesRef.current, score: scoreRef.current, time: 0 }, scoreRef.current, 30);
  }, [game.slug, running, saveSession, time]);

  useEffect(() => {
    if (!running) return;
    const checkpoint = window.setInterval(() => {
      void saveSession({ gamezMode: "bubble", bubbles: bubblesRef.current, score: scoreRef.current, time: timeRef.current }, scoreRef.current, 30 - timeRef.current);
    }, 4000);
    return () => window.clearInterval(checkpoint);
  }, [running, saveSession]);

  const start = useCallback(() => {
    recordGamePlay();
    claimCurrentGame();
    const nextBubbles = makeBubbles(7);
    bubblesRef.current = nextBubbles;
    scoreRef.current = 0;
    timeRef.current = 30;
    setBubbles(nextBubbles);
    setScore(0);
    setTime(30);
    setFinished(false);
    setRunning(true);
    void saveSession({ gamezMode: "bubble", bubbles: nextBubbles, score: 0, time: 30 }, 0, 0);
  }, [claimCurrentGame, recordGamePlay, saveSession]);

  useEffect(() => {
    if (!autoStart || running || finished) return;
    const frame = window.requestAnimationFrame(start);
    return () => window.cancelAnimationFrame(frame);
  }, [autoStart, finished, running, start]);

  function pop(id: number) {
    if (!running) return;
    scoreRef.current += 1;
    setScore(scoreRef.current);
    const nextBubbles = [...bubblesRef.current.filter((bubble) => bubble.id !== id), ...makeBubbles(1)];
    bubblesRef.current = nextBubbles;
    setBubbles(nextBubbles);
  }

  return (
    <div className={`bubble-scene${game.slug === "orbit-pop" ? " bubble-scene-orbit" : ""}`}>
      <div className="bubble-scene-orbit-line bubble-orbit-a" aria-hidden="true" />
      <div className="bubble-scene-orbit-line bubble-orbit-b" aria-hidden="true" />
      <div className="bubble-hud">
        <div><small>{game.slug === "orbit-pop" ? "PLANETS CAUGHT" : "BUBBLES POPPED"}</small><strong>{String(score).padStart(2, "0")}</strong></div>
        <div className={`bubble-timer${time < 8 && running ? " bubble-timer-low" : ""}`}><small>TIME LEFT</small><strong>00:{String(time).padStart(2, "0")}</strong></div>
        <div><small>PERSONAL BEST</small><strong>{String(best).padStart(2, "0")}</strong></div>
      </div>
      {bubbles.map((bubble) => (
        <button
          key={bubble.id}
          className="pop-bubble"
          type="button"
          disabled={!running}
          onClick={() => pop(bubble.id)}
          aria-label={`Pop ${game.slug === "orbit-pop" ? "planet" : "bubble"}`}
          style={{ left: `${bubble.x}%`, top: `${bubble.y}%`, width: bubble.size, height: bubble.size, "--bubble-color": bubble.color } as CSSProperties}
        >{bubble.emoji}</button>
      ))}
      {(!running || finished) && (
        <div className="game-overlay game-overlay-bubble">
          <div className="game-overlay-card">
            <span className="overlay-kicker"><span className="live-dot" /> {finished ? "THAT WAS A BLAST" : game.slug === "orbit-pop" ? "A TINY SOLAR SYSTEM" : "GROW A LITTLE JOY"}</span>
            <h2>{finished ? `${score} little pops.` : game.slug === "orbit-pop" ? "Catch the orbit." : "Pop a little colour."}</h2>
            <p>{finished ? `Your best is ${best}. Ready to beat it?` : "Tap as many floating friends as you can before the 30-second garden break ends."}</p>
            <button className="game-start-button" type="button" onClick={start}>
              {finished ? <RotateCcw size={16} aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              {finished ? "One more round" : "Start popping"}
            </button>
            <span className="overlay-hint"><MousePointer2 size={13} aria-hidden="true" /> TAP THE FLOATING BITS</span>
          </div>
        </div>
      )}
    </div>
  );
}
