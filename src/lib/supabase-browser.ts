"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SelfServiceRole } from "@/lib/account-types";

const cookieNames: Record<SelfServiceRole, string> = {
  player: "gamez-player-auth",
  developer: "gamez-developer-auth",
  affiliate: "gamez-affiliate-auth",
};

const browserClients: Partial<Record<SelfServiceRole, SupabaseClient>> = {};

export function getAccountSupabaseClient(role: SelfServiceRole) {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !anonKey) return null;

  const options = {
    isSingleton: false,
    cookieOptions: {
      name: cookieNames[role],
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
  };

  try {
    // Separate cookies keep player and developer sessions independent in one browser.
    if (typeof window === "undefined") return createBrowserClient(projectUrl, anonKey, options);
    browserClients[role] ??= createBrowserClient(projectUrl, anonKey, options);
    return browserClients[role] ?? null;
  } catch {
    return null;
  }
}

export function getPlayerSupabaseClient() {
  return getAccountSupabaseClient("player");
}

export function getDeveloperSupabaseClient() {
  return getAccountSupabaseClient("developer");
}
