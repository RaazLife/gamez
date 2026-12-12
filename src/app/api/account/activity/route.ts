import { NextResponse } from "next/server";
import { recordAccountAuthActivity } from "@/lib/account-auth-activity";
import type { SelfServiceRole } from "@/lib/account-types";
import { requireDeveloperAccount } from "@/lib/developer-auth";
import { requireAffiliateAccount } from "@/lib/affiliate-auth";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const responseHeaders = { ...playerResponseHeaders, Vary: "Cookie, Origin" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Choose the account type to record this sign-in." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Choose the account type to record this sign-in." }, 400);
  }

  const role = (body as Record<string, unknown>).role;
  if (role !== "player" && role !== "developer" && role !== "affiliate") {
    return json({ error: "Choose the account type to record this sign-in." }, 400);
  }

  const account = role === "player"
    ? await requirePlayerAccount()
    : role === "developer"
      ? await requireDeveloperAccount()
      : await requireAffiliateAccount();
  if (!account.ok) return json({ error: account.error }, account.status);

  const lastSignInAt = account.user.last_sign_in_at ?? null;
  if (lastSignInAt) {
    const ageMs = Date.now() - Date.parse(lastSignInAt);
    if (!Number.isFinite(ageMs) || ageMs < -60_000 || ageMs > 15 * 60_000) {
      return json({ error: "Sign in again before recording a new account activity event." }, 409);
    }
  }

  const activity = await recordAccountAuthActivity(
    account.database,
    request,
    account.user.id,
    role as SelfServiceRole,
    "login",
    lastSignInAt ?? new Date().toISOString(),
  );
  if (!activity.ok) {
    return json({ error: "Your sign-in succeeded, but its activity details could not be saved. Please retry shortly." }, 503);
  }

  return json({ ok: true });
}
