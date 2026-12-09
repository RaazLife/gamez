"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;

export function getPlayerSupabaseClient() {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !anonKey) return null;

  const options = {
    cookieOptions: {
      name: "gamez-player-auth",
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
  };

  try {
    // Avoid sharing an SSR-created client between requests; the browser singleton
    // is safe because it stores one player's cookie-backed session per tab.
    if (typeof window === "undefined") return createBrowserClient(projectUrl, anonKey, options);
    browserClient ??= createBrowserClient(projectUrl, anonKey, options);
    return browserClient;
  } catch {
    return null;
  }
}
