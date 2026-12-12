export const housePromotionPlacements = [
  "after-frame",
  "sidebar",
  "in-frame-level-end",
  "in-frame-pause",
  "in-frame-user-requested",
  "in-frame-player",
] as const;

export type HousePromotionPlacement = (typeof housePromotionPlacements)[number];
export type HousePromotionEventType = "impression" | "click";

export function isHousePromotionPlacement(value: unknown): value is HousePromotionPlacement {
  return typeof value === "string" && housePromotionPlacements.includes(value as HousePromotionPlacement);
}
