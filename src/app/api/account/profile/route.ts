import { NextResponse } from "next/server";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { shapePlayerProfile, validatePlayerProfile } from "@/lib/player-profile";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: playerResponseHeaders });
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

  const validation = validatePlayerProfile(body);
  if (!validation.ok) return json({ error: validation.error }, 400);

  const { data, error } = await player.database
    .from("account_profiles")
    .upsert({
      user_id: player.user.id,
      role: "player",
      full_name: validation.profile.fullName,
      country: validation.profile.country,
      phone: validation.profile.phone,
      gender: validation.profile.gender,
      username: validation.profile.username,
      avatar_id: validation.profile.avatarId,
      cover_id: validation.profile.coverId,
      leaderboard_opt_in: validation.profile.showOnLeaderboard,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" })
    .select("full_name,country,phone,gender,username,avatar_id,cover_id,leaderboard_opt_in")
    .single();

  if (error || !data) {
    if (error?.code === "23505") return json({ error: "That username is already taken. Choose another one." }, 409);
    return json({ error: "Could not save your player profile. Apply the latest PlayThox database migration and retry." }, 503);
  }

  return json({ profile: shapePlayerProfile(data as Record<string, unknown>, player.user.id) });
}
