import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createAccountAuthClient } from "@/lib/account-auth-server";
import { ensureAccountRole } from "@/lib/account-roles";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const playerResponseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
};

export type PlayerContext =
  | { ok: true; user: User; database: SupabaseClient }
  | { ok: false; status: 401 | 403 | 503; error: string };

export async function requirePlayerAccount(): Promise<PlayerContext> {
  const authClient = await createAccountAuthClient("player");
  if (!authClient) {
    return { ok: false, status: 503, error: "Player account authentication is not configured yet." };
  }

  try {
    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) {
      return { ok: false, status: 401, error: "Sign in to your player account to continue." };
    }
    if (!data.user.email || !data.user.email_confirmed_at) {
      return { ok: false, status: 403, error: "Confirm your player account email before continuing." };
    }

    const database = getSupabaseAdmin();
    if (!database) {
      return { ok: false, status: 503, error: "The secure player service is not configured yet." };
    }

    const access = await ensureAccountRole(database, data.user, "player");
    if (!access.ok) return access;

    return { ok: true, user: data.user, database };
  } catch {
    return { ok: false, status: 503, error: "Player account verification is temporarily unavailable." };
  }
}
