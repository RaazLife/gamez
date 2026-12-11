export const gameAdBreakPlacements = ["level-end", "pause", "user-requested"] as const;

export type GameAdBreakPlacement = (typeof gameAdBreakPlacements)[number];
export type GameAdBreakResult = "shown" | "unavailable";

export type GameAdBreakRequest = {
  requestId: string;
  placement: GameAdBreakPlacement;
  respond: (result: GameAdBreakResult) => void;
};

export function isGameAdBreakPlacement(value: unknown): value is GameAdBreakPlacement {
  return typeof value === "string" && gameAdBreakPlacements.includes(value as GameAdBreakPlacement);
}
