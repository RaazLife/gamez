"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/realtime-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  gameMultiplayerLimits,
  isGameMultiplayerInviteCode,
  isGameMultiplayerMessageType,
  isGameMultiplayerPayload,
  normalizeGameMultiplayerDisplayName,
  normalizeGameMultiplayerMaxPlayers,
  type GameMultiplayerPlayer,
  type GameMultiplayerRoomSummary,
} from "@/lib/game-multiplayer";
import {
  formatPlayThoxBridgeMessageType,
  isPlayThoxBridgeChannel,
  normalizePlayThoxBridgeMessageType,
  type PlayThoxBridgeChannel,
} from "@/lib/playthox-sdk-bridge";

const playerIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const channelTopicPattern = /^playthox:game-room:[a-f0-9]{64}$/;
const requestIdPattern = /^mp-[a-z0-9]+-[a-z0-9]+$/i;
const MAX_RECONNECT_ATTEMPTS = 10;
const RECONNECT_BASE_DELAY_MS = 500;

type SourceType = "hosted" | "uploaded";
type FrameWindowRef = { current: HTMLIFrameElement | null };
type StringRef = { current: string | null };
type BooleanRef = { current: boolean };
type BridgeChannelRef = { current: PlayThoxBridgeChannel };

type MultiplayerTicket = {
  token: string;
  roomId: string;
  channelTopic: string;
  code: string;
  playerId: string;
  displayName: string;
  maxPlayers: number;
  expiresAt: string;
};

type ActiveRoom = {
  client: SupabaseClient;
  channel: RealtimeChannel;
  ticket: MultiplayerTicket;
  ready: boolean;
  cancelled: boolean;
  heartbeatTimer: number | null;
  reconnectTimer: number | null;
  reconnectAttempt: number;
  reconnecting: boolean;
  sequenceByPlayer: Map<string, number>;
  messageWindowStart: number;
  messagesInWindow: number;
};

type HookProps = {
  gameSlug: string;
  sourceType: SourceType | null;
  launchUrl: string | null;
  frameUrl: string | null;
  started: boolean;
  client: SupabaseClient | null;
  frameRef: FrameWindowRef;
  bridgeTokenRef: StringRef;
  bridgeChannelRef: BridgeChannelRef;
  restoreSentRef: BooleanRef;
};

type RoomApiResult = {
  token?: unknown;
  room?: unknown;
  error?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && playerIdPattern.test(value);
}

function parseRoomApiResult(value: unknown): { token: string; ticket: MultiplayerTicket } | null {
  if (!isRecord(value)) return null;
  const result = value as RoomApiResult;
  if (typeof result.token !== "string" || !tokenPattern.test(result.token) || !isRecord(result.room)) return null;
  const room = result.room;
  if (
    !isUuid(room.id)
    || typeof room.code !== "string" || !isGameMultiplayerInviteCode(room.code)
    || typeof room.channelTopic !== "string" || !channelTopicPattern.test(room.channelTopic)
    || !isUuid(room.playerId)
    || typeof room.displayName !== "string"
    || typeof room.maxPlayers !== "number"
    || !Number.isInteger(room.maxPlayers)
    || room.maxPlayers < gameMultiplayerLimits.minPlayers
    || room.maxPlayers > gameMultiplayerLimits.maxPlayers
    || typeof room.expiresAt !== "string"
  ) return null;

  return {
    token: result.token,
    ticket: {
      token: result.token,
      roomId: room.id,
      channelTopic: room.channelTopic,
      code: room.code,
      playerId: room.playerId,
      displayName: normalizeGameMultiplayerDisplayName(room.displayName),
      maxPlayers: room.maxPlayers,
      expiresAt: room.expiresAt,
    },
  };
}

function normalizePresencePlayer(value: unknown): GameMultiplayerPlayer | null {
  if (!isRecord(value) || !isUuid(value.playerId)) return null;
  return {
    playerId: value.playerId,
    displayName: normalizeGameMultiplayerDisplayName(value.displayName),
  };
}

export function usePartnerGameMultiplayerBridge({
  gameSlug,
  sourceType,
  launchUrl,
  frameUrl,
  started,
  client,
  frameRef,
  bridgeTokenRef,
  bridgeChannelRef,
  restoreSentRef,
}: HookProps) {
  const activeRoomRef = useRef<ActiveRoom | null>(null);
  const setupInProgressRef = useRef(false);

  useEffect(() => {
    if (!started || !sourceType || !launchUrl || !frameUrl) return;
    const expectedOrigin = sourceType === "hosted" ? new URL(launchUrl).origin : "null";
    const requestChannelById = new Map<string, PlayThoxBridgeChannel>();

    function getActiveRoom() {
      return activeRoomRef.current;
    }

    function postToGame(payload: Record<string, unknown>, channel = bridgeChannelRef.current) {
      const target = frameRef.current?.contentWindow;
      if (!target) return false;
      const message: Record<string, unknown> = {
        channel,
        version: 1,
        ...payload,
        type: typeof payload.type === "string" ? formatPlayThoxBridgeMessageType(payload.type, channel) : payload.type,
      };
      if (sourceType === "uploaded" && bridgeTokenRef.current) message.bridgeToken = bridgeTokenRef.current;
      target.postMessage(message, sourceType === "hosted" ? expectedOrigin : "*");
      return true;
    }

    function reply(requestId: string, action: string, status: string, options: { reason?: string; room?: GameMultiplayerRoomSummary } = {}) {
      const channel = requestChannelById.get(requestId) ?? bridgeChannelRef.current;
      requestChannelById.delete(requestId);
      postToGame({
        type: "playthox:multiplayer:result",
        requestId,
        action,
        status,
        ...(options.reason ? { reason: options.reason } : {}),
        ...(options.room ? { room: options.room } : {}),
      }, channel);
    }

    function getPlayers(active: ActiveRoom): GameMultiplayerPlayer[] {
      const presence = active.channel.presenceState<{ playerId?: unknown; displayName?: unknown }>();
      const uniquePlayers = new Map<string, GameMultiplayerPlayer>();
      for (const values of Object.values(presence)) {
        for (const value of values) {
          const player = normalizePresencePlayer(value);
          if (player) uniquePlayers.set(player.playerId, player);
        }
      }
      if (!uniquePlayers.has(active.ticket.playerId)) {
        uniquePlayers.set(active.ticket.playerId, {
          playerId: active.ticket.playerId,
          displayName: active.ticket.displayName,
        });
      }
      return Array.from(uniquePlayers.values()).slice(0, active.ticket.maxPlayers);
    }

    function getPublicRoom(active: ActiveRoom): GameMultiplayerRoomSummary {
      return {
        code: active.ticket.code,
        playerId: active.ticket.playerId,
        displayName: active.ticket.displayName,
        maxPlayers: active.ticket.maxPlayers,
        players: getPlayers(active),
      };
    }

    function emitPlayers(active: ActiveRoom) {
      if (!active.ready || activeRoomRef.current !== active) return;
      postToGame({
        type: "playthox:multiplayer:event",
        event: "players",
        code: active.ticket.code,
        players: getPlayers(active),
      });
    }

    function attachRealtimeHandlers(active: ActiveRoom) {
      active.channel.on("presence", { event: "sync" }, () => emitPlayers(active));
      active.channel.on("broadcast", { event: "game-message" }, (event) => {
        if (!active.ready || activeRoomRef.current !== active || !isRecord(event.payload)) return;
        const message = event.payload;
        if (!isUuid(message.playerId)
          || !isGameMultiplayerMessageType(message.type)
          || typeof message.sequence !== "number" || !Number.isSafeInteger(message.sequence) || message.sequence < 1
          || !isGameMultiplayerPayload(message.payload)) return;
        postToGame({
          type: "playthox:multiplayer:event",
          event: "message",
          code: active.ticket.code,
          message: {
            playerId: message.playerId,
            sequence: message.sequence,
            type: message.type,
            payload: message.payload,
          },
        });
      });
    }

    function stopRoom(active: ActiveRoom, notifyGame: boolean, notifyServer: boolean) {
      active.cancelled = true;
      active.ready = false;
      if (active.heartbeatTimer !== null) window.clearInterval(active.heartbeatTimer);
      if (active.reconnectTimer !== null) window.clearTimeout(active.reconnectTimer);
      active.heartbeatTimer = null;
      active.reconnectTimer = null;
      active.reconnecting = false;
      if (activeRoomRef.current === active) activeRoomRef.current = null;
      if (notifyGame) {
        postToGame({
          type: "playthox:multiplayer:event",
          event: "connection",
          code: active.ticket.code,
          status: "disconnected",
        });
      }
      if (notifyServer) {
        void fetch("/api/multiplayer/rooms/leave", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: active.ticket.token }),
          cache: "no-store",
          keepalive: true,
        }).catch(() => undefined);
      }
      void active.channel.untrack().catch(() => undefined);
      void active.client.removeChannel(active.channel).catch(() => undefined);
    }

    function publishConnection(active: ActiveRoom, status: "connected" | "reconnecting" | "disconnected") {
      if (activeRoomRef.current !== active) return;
      postToGame({
        type: "playthox:multiplayer:event",
        event: "connection",
        code: active.ticket.code,
        status,
      });
    }

    function markConnected(active: ActiveRoom) {
      if (active.cancelled || activeRoomRef.current !== active) return;
      active.ready = true;
      active.reconnecting = false;
      active.reconnectAttempt = 0;
      if (active.reconnectTimer !== null) window.clearTimeout(active.reconnectTimer);
      active.reconnectTimer = null;
      publishConnection(active, "connected");
      emitPlayers(active);
    }

    function scheduleReconnect(active: ActiveRoom) {
      if (active.cancelled || activeRoomRef.current !== active || active.reconnectTimer !== null) return;
      if (active.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
        stopRoom(active, true, true);
        return;
      }
      const attempt = active.reconnectAttempt++;
      const delay = Math.min(30_000, RECONNECT_BASE_DELAY_MS * (2 ** attempt));
      active.reconnectTimer = window.setTimeout(() => {
        active.reconnectTimer = null;
        void rejoinRoom(active).catch(() => {
          if (active.cancelled || activeRoomRef.current !== active) return;
          active.reconnecting = false;
          handleRealtimeDisconnect(active);
        });
      }, delay);
    }

    function handleRealtimeDisconnect(active: ActiveRoom) {
      if (active.cancelled || activeRoomRef.current !== active) return;
      active.ready = false;
      if (!active.reconnecting) {
        active.reconnecting = true;
        publishConnection(active, "reconnecting");
      }
      scheduleReconnect(active);
    }

    async function rejoinRoom(active: ActiveRoom) {
      if (active.cancelled || activeRoomRef.current !== active) return;
      const response = await fetch("/api/multiplayer/rooms/rejoin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: active.ticket.token, displayName: active.ticket.displayName }),
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 410) {
        stopRoom(active, true, false);
        return;
      }
      if (!response.ok) throw new Error("The multiplayer room could not be rejoined.");
      const parsed = parseRoomApiResult(await response.json().catch(() => null));
      if (!parsed
        || parsed.ticket.roomId !== active.ticket.roomId
        || parsed.ticket.playerId !== active.ticket.playerId
        || parsed.ticket.code !== active.ticket.code
        || parsed.ticket.channelTopic !== active.ticket.channelTopic) {
        throw new Error("The multiplayer rejoin ticket was invalid.");
      }

      const previousChannel = active.channel;
      await previousChannel.untrack().catch(() => undefined);
      await active.client.removeChannel(previousChannel).catch(() => undefined);
      if (active.cancelled || activeRoomRef.current !== active) return;
      active.ticket = { ...parsed.ticket, token: active.ticket.token };
      active.channel = active.client.channel(active.ticket.channelTopic, {
        config: {
          private: true,
          presence: { key: active.ticket.playerId, enabled: true },
          broadcast: { self: false, ack: true },
        },
      });
      attachRealtimeHandlers(active);
      await subscribeToRoom(active);
      if (active.cancelled || activeRoomRef.current !== active) return;
      const tracked = await active.channel.track({ playerId: active.ticket.playerId, displayName: active.ticket.displayName });
      if (tracked !== "ok") throw new Error("Could not restore multiplayer presence.");
      markConnected(active);
    }

    async function subscribeToRoom(active: ActiveRoom) {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timeout = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error("Multiplayer channel timed out."));
        }, 12_000);

        active.channel.subscribe((status, error) => {
          if (status === "SUBSCRIBED") {
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
              resolve();
            } else if (active.reconnecting) {
              void active.channel.track({ playerId: active.ticket.playerId, displayName: active.ticket.displayName }).then((tracked) => {
                if (tracked === "ok") markConnected(active);
                else handleRealtimeDisconnect(active);
              }).catch(() => handleRealtimeDisconnect(active));
            } else if (active.ready) {
              publishConnection(active, "connected");
            }
            return;
          }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
              reject(error ?? new Error("Multiplayer channel is unavailable."));
            } else {
              handleRealtimeDisconnect(active);
            }
          }
        });
      });
    }

    async function heartbeat(active: ActiveRoom) {
      try {
        const response = await fetch("/api/multiplayer/rooms/heartbeat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: active.ticket.token }),
          cache: "no-store",
        });
        if (response.status === 410 || response.status === 401) stopRoom(active, true, false);
      } catch {
        // A missed heartbeat is harmless; a later heartbeat will refresh the short-lived room.
      }
    }

    async function openRoom(ticket: MultiplayerTicket, token: string) {
      if (!client) throw new Error("Realtime is not configured.");
      const channel = client.channel(ticket.channelTopic, {
        config: {
          private: true,
          presence: { key: ticket.playerId, enabled: true },
          broadcast: { self: false, ack: true },
        },
      });
      const active: ActiveRoom = {
        client,
        channel,
        ticket: { ...ticket, token },
        ready: false,
        cancelled: false,
        heartbeatTimer: null,
        reconnectTimer: null,
        reconnectAttempt: 0,
        reconnecting: false,
        sequenceByPlayer: new Map(),
        messageWindowStart: Date.now(),
        messagesInWindow: 0,
      };
      activeRoomRef.current = active;
      attachRealtimeHandlers(active);

      try {
        await subscribeToRoom(active);
        if (active.cancelled) throw new Error("Room setup was cancelled.");
        const tracked = await active.channel.track({ playerId: ticket.playerId, displayName: ticket.displayName });
        if (tracked !== "ok" || active.cancelled) throw new Error("Could not join the realtime room.");
        markConnected(active);
        active.heartbeatTimer = window.setInterval(() => { void heartbeat(active); }, gameMultiplayerLimits.heartbeatIntervalMs);
        return getPublicRoom(active);
      } catch (error) {
        stopRoom(active, false, true);
        throw error;
      }
    }

    async function leaveRoom(requestId: string) {
      const active = activeRoomRef.current;
      if (!active) {
        reply(requestId, "leave", "left");
        return;
      }
      stopRoom(active, false, true);
      reply(requestId, "leave", "left");
    }

    async function createOrJoinRoom(requestId: string, action: "create" | "join", payload: Record<string, unknown>) {
      if (activeRoomRef.current || setupInProgressRef.current) {
        reply(requestId, action, "unavailable", { reason: "already-in-room" });
        return;
      }
      if (!client) {
        reply(requestId, action, "unavailable", { reason: "network-unavailable" });
        return;
      }

      let maxPlayers: number = gameMultiplayerLimits.defaultMaxPlayers;
      let code = "";
      if (action === "create") {
        const normalizedMaxPlayers = normalizeGameMultiplayerMaxPlayers(payload.maxPlayers);
        if (normalizedMaxPlayers === null) {
          reply(requestId, action, "unavailable", { reason: "network-unavailable" });
          return;
        }
        maxPlayers = normalizedMaxPlayers;
      } else {
        code = typeof payload.code === "string" ? payload.code.trim().toUpperCase() : "";
        if (!isGameMultiplayerInviteCode(code)) {
          reply(requestId, action, "unavailable", { reason: "room-unavailable" });
          return;
        }
      }
      if (payload.displayName !== undefined && typeof payload.displayName !== "string") {
        reply(requestId, action, "unavailable", { reason: "network-unavailable" });
        return;
      }

      setupInProgressRef.current = true;
      let joinedTicket: MultiplayerTicket | null = null;
      try {
        const response = await fetch("/api/multiplayer/rooms", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            gameSlug,
            ...(action === "create" ? { maxPlayers } : { code }),
            displayName: normalizeGameMultiplayerDisplayName(payload.displayName),
          }),
          cache: "no-store",
        });
        const result: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const reason = response.status === 409 ? "room-full" : response.status === 404 ? "room-unavailable" : "network-unavailable";
          reply(requestId, action, "unavailable", { reason });
          return;
        }
        const parsed = parseRoomApiResult(result);
        if (!parsed) {
          reply(requestId, action, "unavailable", { reason: "network-unavailable" });
          return;
        }
        joinedTicket = parsed.ticket;
        const room = await openRoom(parsed.ticket, parsed.token);
        reply(requestId, action, "ready", { room });
        const active = getActiveRoom();
        if (active?.ticket.roomId === parsed.ticket.roomId) {
          publishConnection(active, "connected");
          emitPlayers(active);
        }
      } catch {
        if (joinedTicket) {
          const active = getActiveRoom();
          if (active?.ticket.roomId === joinedTicket.roomId) stopRoom(active, false, true);
          else {
            void fetch("/api/multiplayer/rooms/leave", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ token: joinedTicket.token }),
              cache: "no-store",
              keepalive: true,
            }).catch(() => undefined);
          }
        }
        reply(requestId, action, "unavailable", { reason: "network-unavailable" });
      } finally {
        setupInProgressRef.current = false;
      }
    }

    async function sendRoomMessage(requestId: string, payload: Record<string, unknown>) {
      const active = activeRoomRef.current;
      if (!active || !active.ready || active.cancelled) {
        reply(requestId, "send", "unavailable", { reason: "not-in-room" });
        return;
      }
      if (!isGameMultiplayerMessageType(payload.type)
        || !isGameMultiplayerPayload(payload.payload)
        || typeof payload.sequence !== "number"
        || !Number.isSafeInteger(payload.sequence)
        || payload.sequence < 1
        || payload.sequence > 2_147_483_647) {
        reply(requestId, "send", "unavailable", { reason: "network-unavailable" });
        return;
      }
      const previousSequence = active.sequenceByPlayer.get(active.ticket.playerId) ?? 0;
      if (payload.sequence <= previousSequence) {
        reply(requestId, "send", "unavailable", { reason: "stale-sequence" });
        return;
      }

      const now = Date.now();
      if (now - active.messageWindowStart >= 1000) {
        active.messageWindowStart = now;
        active.messagesInWindow = 0;
      }
      if (active.messagesInWindow >= gameMultiplayerLimits.messagesPerSecond) {
        reply(requestId, "send", "unavailable", { reason: "rate-limited" });
        return;
      }
      active.messagesInWindow += 1;
      active.sequenceByPlayer.set(active.ticket.playerId, payload.sequence);

      try {
        const status = await active.channel.send({
          type: "broadcast",
          event: "game-message",
          payload: {
            playerId: active.ticket.playerId,
            sequence: payload.sequence,
            type: payload.type,
            payload: payload.payload,
          },
        });
        if (status === "ok") reply(requestId, "send", "sent");
        else reply(requestId, "send", "unavailable", { reason: "network-unavailable" });
      } catch {
        reply(requestId, "send", "unavailable", { reason: "network-unavailable" });
      }
    }

    function onMessage(event: MessageEvent<unknown>) {
      if (event.source !== frameRef.current?.contentWindow || event.origin !== expectedOrigin || !restoreSentRef.current) return;
      if (!isRecord(event.data)) return;
      const channel = event.data.channel;
      if (!isPlayThoxBridgeChannel(channel) || event.data.version !== 1) return;
      if (sourceType === "uploaded" && (!bridgeTokenRef.current || event.data.bridgeToken !== bridgeTokenRef.current)) return;

      const message = event.data;
      if (normalizePlayThoxBridgeMessageType(message.type, channel) !== "playthox:multiplayer:request") return;
      if (typeof message.requestId !== "string" || message.requestId.length > 64
        || !requestIdPattern.test(message.requestId) || !isRecord(message.payload)) return;
      if (message.action !== "create" && message.action !== "join" && message.action !== "send" && message.action !== "leave") return;

      bridgeChannelRef.current = channel;
      requestChannelById.set(message.requestId, channel);
      if (message.action === "create" || message.action === "join") {
        void createOrJoinRoom(message.requestId, message.action, message.payload);
      } else if (message.action === "send") {
        void sendRoomMessage(message.requestId, message.payload);
      } else {
        void leaveRoom(message.requestId);
      }
    }

    function publishLifecycle() {
      postToGame({
        type: "playthox:multiplayer:event",
        event: "lifecycle",
        status: document.visibilityState === "hidden" ? "hidden" : "visible",
      });
    }

    window.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", publishLifecycle);
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", publishLifecycle);
      const active = activeRoomRef.current;
      if (active) stopRoom(active, false, true);
    };
  }, [client, frameRef, frameUrl, gameSlug, launchUrl, restoreSentRef, sourceType, bridgeTokenRef, bridgeChannelRef, started]);
}
