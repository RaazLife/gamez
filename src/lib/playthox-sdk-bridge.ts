export const PLAYTHOX_BRIDGE_CHANNEL = "playthox" as const;
export const LEGACY_GAMEZ_BRIDGE_CHANNEL = "gamez" as const;

export type PlayThoxBridgeChannel = typeof PLAYTHOX_BRIDGE_CHANNEL | typeof LEGACY_GAMEZ_BRIDGE_CHANNEL;

const playThoxMessagePrefix = `${PLAYTHOX_BRIDGE_CHANNEL}:`;
const legacyGamezMessagePrefix = `${LEGACY_GAMEZ_BRIDGE_CHANNEL}:`;

export function isPlayThoxBridgeChannel(value: unknown): value is PlayThoxBridgeChannel {
  return value === PLAYTHOX_BRIDGE_CHANNEL || value === LEGACY_GAMEZ_BRIDGE_CHANNEL;
}

export function normalizePlayThoxBridgeMessageType(value: unknown, channel: PlayThoxBridgeChannel): string | null {
  if (typeof value !== "string") return null;
  if (channel === PLAYTHOX_BRIDGE_CHANNEL && value.startsWith(playThoxMessagePrefix)) return value;
  if (channel === LEGACY_GAMEZ_BRIDGE_CHANNEL && value.startsWith(legacyGamezMessagePrefix)) {
    return `${playThoxMessagePrefix}${value.slice(legacyGamezMessagePrefix.length)}`;
  }
  return null;
}

export function formatPlayThoxBridgeMessageType(type: string, channel: PlayThoxBridgeChannel): string {
  if (channel === LEGACY_GAMEZ_BRIDGE_CHANNEL && type.startsWith(playThoxMessagePrefix)) {
    return `${legacyGamezMessagePrefix}${type.slice(playThoxMessagePrefix.length)}`;
  }
  return type;
}
