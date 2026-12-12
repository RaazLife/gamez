import { NextResponse } from "next/server";
import { createAccountAuthClient } from "@/lib/account-auth-server";
import { ensureAccountRole } from "@/lib/account-roles";
import type { SelfServiceRole } from "@/lib/account-types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const responseHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Choose the account type you are signing in to." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Choose the account type you are signing in to." }, 400);
  }

  const requestedRole = (body as Record<string, unknown>).role;
  if (requestedRole !== "player" && requestedRole !== "developer" && requestedRole !== "affiliate") {
    return json({ error: "Choose the account type you are signing in to." }, 400);
  }
  const role: SelfServiceRole = requestedRole;
  const authClient = await createAccountAuthClient(role);
  if (!authClient) return json({ error: "PlayThox account authentication is not configured yet." }, 503);

  try {
    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) return json({ error: "Sign in to your PlayThox account to continue." }, 401);
    if (!data.user.email || !data.user.email_confirmed_at) {
      return json({ error: "Confirm your account email before continuing." }, 403);
    }

    const database = getSupabaseAdmin();
    if (!database) return json({ error: "Secure account roles are not configured yet." }, 503);

    const access = await ensureAccountRole(database, data.user, role);
    if (!access.ok) return json({ error: access.error }, access.status);
    return json({ role: access.role });
  } catch {
    return json({ error: "PlayThox account verification is temporarily unavailable." }, 503);
  }
}
