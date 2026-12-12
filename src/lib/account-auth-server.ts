import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { SelfServiceRole } from "@/lib/account-types";

const accountCookieNames: Record<SelfServiceRole, string> = {
  player: "gamez-player-auth",
  developer: "gamez-developer-auth",
  affiliate: "gamez-affiliate-auth",
};

export async function createAccountAuthClient(role: SelfServiceRole) {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !anonKey) return null;

  const cookieStore = await cookies();
  return createServerClient(projectUrl, anonKey, {
    cookieOptions: {
      name: accountCookieNames[role],
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server components cannot always write refreshed auth cookies.
        }
      },
    },
  });
}
