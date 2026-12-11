import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createAccountAuthClient } from "@/lib/account-auth-server";
import { ensureAccountRole } from "@/lib/account-roles";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { isCompleteDeveloperProfile, isValidAccountEmail } from "@/lib/developer-profile";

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
  const authClient = await createAccountAuthClient("developer");
  if (!authClient) {
    return { ok: false, status: 503, error: "Developer account authentication is not configured yet." };
  }

  try {
    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) {
      return { ok: false, status: 401, error: "Sign in to your developer account to continue." };
    }
    if (!data.user.email || !isValidAccountEmail(data.user.email) || !data.user.email_confirmed_at) {
      return { ok: false, status: 403, error: "Use a valid, confirmed developer account email before using developer tools." };
    }

    const database = getSupabaseAdmin();
    if (!database) {
      return { ok: false, status: 503, error: "The secure developer service is not configured yet." };
    }

    const role = await ensureAccountRole(database, data.user, "developer");
    if (!role.ok) return role;

    return {
      ok: true,
      user: data.user as User & { email: string; email_confirmed_at: string },
      database,
    };
  } catch {
    return { ok: false, status: 503, error: "Developer account verification is temporarily unavailable." };
  }
}

export async function requireApprovedDeveloperAccount(): Promise<DeveloperContext> {
  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developer;

  const { data: profile, error } = await developer.database
    .from("developer_profiles")
    .select("contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status")
    .eq("user_id", developer.user.id)
    .maybeSingle();

  if (error) {
    return { ok: false, status: 503, error: "Developer approval records are unavailable. Please retry shortly." };
  }
  if (!profile || profile.status !== "approved") {
    const message = profile?.status === "pending" || profile?.status === "reviewing"
      ? "Your developer application is under review. Developer tools remain paused until an admin approves your account."
      : profile?.status === "rejected"
        ? "Your developer application was declined. Update your profile and reapply from the developer dashboard."
        : "Apply for developer access from your dashboard and wait for admin approval before submitting games.";
    return { ok: false, status: 403, error: message };
  }
  if (!profile.email_confirmed_at || !isCompleteDeveloperProfile(profile, developer.user.email)) {
    return { ok: false, status: 403, error: "Your approved developer profile no longer matches your verified account. Contact PlayThox support before submitting games." };
  }

  return developer;
}
