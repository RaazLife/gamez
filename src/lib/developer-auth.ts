import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const developerResponseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
};

export function developerJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: developerResponseHeaders });
}

export type DeveloperContext =
  | { ok: true; user: User & { email: string; email_confirmed_at: string }; database: SupabaseClient }
  | { ok: false; status: 401 | 403 | 503; error: string };

export async function requireDeveloperAccount(): Promise<DeveloperContext> {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !anonKey) {
    return { ok: false, status: 503, error: "Gamez accounts are not configured yet." };
  }

  try {
    const cookieStore = await cookies();
    const authClient = createServerClient(projectUrl, anonKey, {
      cookieOptions: {
        name: "gamez-player-auth",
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
            // The current request may not allow refreshed cookies to be written.
          }
        },
      },
    });

    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) {
      return { ok: false, status: 401, error: "Sign in to your verified Gamez account to continue." };
    }
    if (!data.user.email || !data.user.email_confirmed_at) {
      return { ok: false, status: 403, error: "Confirm your account email before using developer tools." };
    }

    const database = getSupabaseAdmin();
    if (!database) {
      return { ok: false, status: 503, error: "The secure developer service is not configured yet." };
    }

    return {
      ok: true,
      user: data.user as User & { email: string; email_confirmed_at: string },
      database,
    };
  } catch {
    return { ok: false, status: 503, error: "Gamez account verification is temporarily unavailable." };
  }
}
