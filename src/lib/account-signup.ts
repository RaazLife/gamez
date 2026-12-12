import "server-only";

import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { GamezAccountRole, SelfServiceRole } from "@/lib/account-types";
import { isAdminEmail } from "@/lib/admin-emails";
import { recordAccountAuthActivity } from "@/lib/account-auth-activity";
import { createDefaultPlayerUsername } from "@/lib/player-profile";
import { scheduleAdminNotice } from "@/lib/email-notifications";
import { safeHttpsUrl } from "@/lib/game-source";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

const responseHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function signUpGamezAccount(request: Request, role: SelfServiceRole) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const database = getSupabaseAdmin();
  if (!projectUrl || !anonKey || !database) {
    return json({ error: "PlayThox account registration is not configured yet." }, 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Enter a valid email and password." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Enter a valid email and password." }, 400);
  }

  const values = body as Record<string, unknown>;
  const email = typeof values.email === "string" ? values.email.trim().toLowerCase() : "";
  const password = typeof values.password === "string" ? values.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 256) {
    return json({ error: "Enter a valid email and a password with at least 8 characters." }, 400);
  }

  let affiliateApplication: { organizationName: string; websiteUrl: string; intendedUse: string } | null = null;
  if (role === "affiliate") {
    const organizationName = typeof values.organizationName === "string"
      ? values.organizationName.trim().replace(/\s+/g, " ")
      : "";
    const websiteInput = typeof values.websiteUrl === "string" ? values.websiteUrl.trim() : "";
    const websiteUrl = websiteInput.length <= 2_048 ? safeHttpsUrl(websiteInput) : null;
    const intendedUse = typeof values.intendedUse === "string"
      ? values.intendedUse.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim()
      : "";
    if (organizationName.length < 2 || organizationName.length > 100) {
      return json({ error: "Enter a platform, publisher, or organization name between 2 and 100 characters." }, 400);
    }
    if (!websiteUrl) {
      return json({ error: "Add a valid public HTTPS website or creator profile for review." }, 400);
    }
    if (intendedUse.length < 20 || intendedUse.length > 1_000) {
      return json({ error: "Describe how you plan to use the game catalog in 20 to 1,000 characters." }, 400);
    }
    affiliateApplication = { organizationName, websiteUrl, intendedUse };
  }

  // Preserve verified self-service onboarding for allowlisted reviewers without
  // ever assigning those addresses a player or developer role.
  const accountRole: GamezAccountRole = isAdminEmail(email) ? "admin" : role;

  // Fail before creating an Auth user if the production role table has not been migrated.
  const { error: roleTableError } = await database.from("account_roles").select("user_id").limit(1);
  if (roleTableError) {
    return json({ error: "Account roles are not ready yet. Apply the latest PlayThox database migration and retry." }, 503);
  }
  if (accountRole !== "admin") {
    const [profilesReady, activityReady, affiliateProfilesReady] = await Promise.all([
      database.from("account_profiles").select("user_id,username,avatar_id,cover_id").limit(1),
      database.from("account_auth_activity").select("user_id").limit(1),
      accountRole === "affiliate"
        ? database.from("affiliate_profiles").select("user_id").limit(1)
        : Promise.resolve({ error: null }),
    ]);
    if (profilesReady.error || activityReady.error || affiliateProfilesReady.error) {
      return json({ error: "Account profiles and sign-in activity are not ready yet. Apply the latest PlayThox database migration and retry." }, 503);
    }
  }

  try {
    const auth = createClient(projectUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data, error } = await auth.auth.signUp({ email, password });
    if (error) return json({ error: "Could not create an account. Check the email and try again." }, 400);
    if (!data.user?.id) return json({ error: "Could not create an account. Check the email and try again." }, 400);

    // Supabase deliberately returns an identity-less user for an existing email
    // when email enumeration protection is enabled. Never reclassify that account.
    if (data.user.identities?.length === 0) {
      return json({ error: "A PlayThox account may already exist for this email. Sign in using its registered account type." }, 409);
    }

    const roleInsert = await database.from("account_roles").insert({ user_id: data.user.id, role: accountRole });
    if (roleInsert.error) {
      const { data: existingRole, error: roleReadError } = await database
        .from("account_roles")
        .select("role")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (!roleReadError && existingRole) {
        return json({ error: "A PlayThox account may already exist for this email. Sign in using its registered account type." }, 409);
      }
      const { error: cleanupError } = await database.auth.admin.deleteUser(data.user.id);
      if (cleanupError) {
        return json({ error: "Your account was created but could not be assigned a role. Contact PlayThox support to finish setup." }, 503);
      }
      return json({ error: "Account setup could not be completed. Please try registering again." }, 503);
    }

    if (accountRole !== "admin") {
      const { error: profileError } = await database.from("account_profiles").insert({
        user_id: data.user.id,
        role: accountRole,
        username: accountRole === "player" ? createDefaultPlayerUsername(data.user.id) : null,
      });
      const affiliateProfileResult = accountRole === "affiliate" && affiliateApplication
        ? await database.from("affiliate_profiles").insert({
          user_id: data.user.id,
          status: "pending",
          contact_email: data.user.email?.trim().toLowerCase() ?? email,
          organization_name: affiliateApplication.organizationName,
          website_url: affiliateApplication.websiteUrl,
          intended_use: affiliateApplication.intendedUse,
        })
        : { error: null };
      const activityResult = profileError || affiliateProfileResult.error
        ? { ok: false as const }
        : await recordAccountAuthActivity(database, request, data.user.id, accountRole, "signup", data.user.created_at ?? new Date().toISOString());
      if (profileError || affiliateProfileResult.error || !activityResult.ok) {
        const { error: cleanupError } = await database.auth.admin.deleteUser(data.user.id);
        if (cleanupError) {
          return json({ error: "Your account was created but its profile and sign-in activity could not be set up. Contact PlayThox support to finish setup." }, 503);
        }
        return json({ error: "Account profile setup could not be completed. Please try registering again." }, 503);
      }
    }

    if (accountRole === "affiliate" && affiliateApplication) {
      scheduleAdminNotice({
        eventKey: `affiliate-application:${data.user.id}:${data.user.created_at ?? new Date().toISOString()}`,
        subject: "New PlayThox affiliate application",
        heading: "Affiliate application awaiting review",
        message: `${affiliateApplication.organizationName} submitted a request for affiliate access. The private review console includes the verified account email and sign-in activity.`,
        detail: `Public site: ${affiliateApplication.websiteUrl}\nIntended use: ${affiliateApplication.intendedUse}`,
        actionLabel: "Review affiliate applications",
        actionPath: "/admin?section=affiliates",
      });
    }

    return json({
      role: accountRole,
      session: data.session
        ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
        : null,
    }, 200);
  } catch {
    return json({ error: "Could not reach the account service. Please try again." }, 503);
  }
}
