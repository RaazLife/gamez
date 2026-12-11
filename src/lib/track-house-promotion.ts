"use client";

import type { HousePromotionEventType, HousePromotionPlacement } from "@/lib/house-promotion-analytics";

export function trackHousePromotionEvent(
  gameSlug: string,
  placement: HousePromotionPlacement,
  eventType: HousePromotionEventType,
) {
  if (typeof window === "undefined" || !window.crypto?.randomUUID) return;

  const payload = JSON.stringify({
    gameSlug,
    placement,
    eventType,
    eventId: window.crypto.randomUUID(),
  });
  void fetch("/api/house-promotions/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
    cache: "no-store",
    keepalive: true,
  }).catch(() => {
    // House-promotion metrics are best-effort and never block game navigation.
  });
}
