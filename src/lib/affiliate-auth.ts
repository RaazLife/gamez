import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createAccountAuthClient } from "@/lib/account-auth-server";
import { ensureAccountRole } from "@/lib/account-roles";
import { isValidAccountEmail } from "@/lib/developer-profile";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const affiliateResponseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
};

export function affiliateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: affiliateResponseHeaders });
}

export type AffiliateContext =
  | { ok: true; user: User & { email: string; email_confirmed_at: string }; database: SupabaseClient }
  | { ok: false; status: 401 | 403 | 503; error: string };

export async function requireAffiliateAccount(): Promise<AffiliateContext> {
  const authClient = await createAccountAuthClient("affiliate");
  if (!authClient) {
    return { ok: false, status: 503, error: "Affiliate account authentication is not configured yet." };
  }

  try {
    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) {
      return { ok: false, status: 401, error: "Sign in to your affiliate account to continue." };
    }
    if (!data.user.email || !isValidAccountEmail(data.user.email) || !data.user.email_confirmed_at) {
      return { ok: false, status: 403, error: "Use a valid, confirmed affiliate account email before using affiliate tools." };
    }

    const database = getSupabaseAdmin();
    if (!database) {
      return { ok: false, status: 503, error: "The secure affiliate service is not configured yet." };
    }

    const role = await ensureAccountRole(database, data.user, "affiliate");
    if (!role.ok) return role;

    const { data: profile, error: profileError } = await database
      .from("affiliate_profiles")
      .select("status")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (profileError) {
      return { ok: false, status: 503, error: "Affiliate account records are unavailable. Apply the latest PlayThox migration and retry." };
    }
    if (!profile || profile.status !== "active") {
      return { ok: false, status: 403, error: "This affiliate account is not active. Contact PlayThox support if you think this is a mistake." };
    }

    return {
      ok: true,
      user: data.user as User & { email: string; email_confirmed_at: string },
      database,
    };
  } catch {
    return { ok: false, status: 503, error: "Affiliate account verification is temporarily unavailable." };
  }
}
