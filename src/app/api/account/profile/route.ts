import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { validateAccountProfile } from "@/lib/account-profile";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: playerResponseHeaders });
}

function shapeProfile(row: Record<string, unknown> | null) {
  return row ? {
    fullName: row.full_name,
    country: row.country,
    phone: row.phone,
  } : null;
}

export async function PUT(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return json({ error: "Request origin could not be verified." }, 403);
  }

  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Complete your player profile before saving." }, 400);
  }

  const validation = validateAccountProfile(body);
  if (!validation.ok) return json({ error: validation.error }, 400);

  const { data, error } = await player.database
    .from("account_profiles")
    .upsert({
      user_id: player.user.id,
      role: "player",
      full_name: validation.profile.fullName,
      country: validation.profile.country,
      phone: validation.profile.phone,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" })
    .select("full_name,country,phone")
    .single();

  if (error || !data) {
    return json({ error: "Could not save your player name. Apply the latest PlayThox database migration and retry." }, 503);
  }

  return json({ profile: shapeProfile(data) });
}
