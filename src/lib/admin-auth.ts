import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ensureAccountRole } from "@/lib/account-roles";
import { getAdminEmails, isAdminEmail } from "@/lib/admin-emails";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export { getAdminEmails, isAdminEmail } from "@/lib/admin-emails";

const adminCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 8,
};

export const adminResponseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
};

export function adminJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: adminResponseHeaders });
}

export async function createAdminAuthClient() {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !anonKey) return null;

  const cookieStore = await cookies();
  return createServerClient(projectUrl, anonKey, {
    cookieOptions: { name: "gamez-admin-auth", ...adminCookieOptions },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, { ...options, ...adminCookieOptions });
        }
      },
    },
  });
}

export type AdminContext =
  | { ok: true; user: User; database: SupabaseClient }
  | { ok: false; status: 401 | 403 | 503; error: string };

export async function requireAdmin(): Promise<AdminContext> {
  if (getAdminEmails().size === 0) {
    return { ok: false, status: 503, error: "Admin access is not configured yet." };
  }

  const authClient = await createAdminAuthClient();
  if (!authClient) {
    return { ok: false, status: 503, error: "Admin authentication is not configured yet." };
  }

  try {
    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) {
      return { ok: false, status: 401, error: "Sign in to continue." };
    }
    if (!data.user.email_confirmed_at) {
      return { ok: false, status: 403, error: "Confirm your PlayThox account email before reviewer access." };
    }
    if (!isAdminEmail(data.user.email)) {
      return { ok: false, status: 403, error: "This account is not on the reviewer allowlist." };
    }

    const database = getSupabaseAdmin();
    if (!database) {
      return { ok: false, status: 503, error: "The private review database is not configured yet." };
    }

    const role = await ensureAccountRole(database, data.user, "admin");
    if (!role.ok) return role;

    return { ok: true, user: data.user, database };
  } catch {
    return { ok: false, status: 503, error: "Admin authentication is temporarily unavailable." };
  }
}
