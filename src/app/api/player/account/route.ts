import { NextResponse } from "next/server";
import { ACCOUNT_AUTH_ACTIVITY_FIELDS, shapeAccountAuthActivity } from "@/lib/account-auth-activity";
import { requirePlayerAccount, playerResponseHeaders } from "@/lib/player-auth-server";
import { shapePlayerProfile } from "@/lib/player-profile";
import { parsePlayerStreakSummary } from "@/lib/player-streaks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: playerResponseHeaders });
}

function titleFromSlug(slug: string) {
  return slug.split("-").map((part) => part ? `${part[0].toUpperCase()}${part.slice(1)}` : "").join(" ");
}

export async function GET() {
  const player = await requirePlayerAccount();
  if (!player.ok) return json({ error: player.error }, player.status);

  const [sessionsResult, gameActivityResult, achievementsResult, profileResult, authActivityResult, streakResult] = await Promise.all([
    player.database
      .from("player_game_sessions")
      .select("game_slug,slot_key,state_version,score,played_seconds,updated_at")
      .eq("user_id", player.user.id)
      .order("updated_at", { ascending: false })
      .limit(500),
    player.database
      .from("player_game_activity")
      .select("game_slug,play_count,first_played_at,last_played_at")
      .eq("user_id", player.user.id)
      .order("last_played_at", { ascending: false })
      .limit(500),
    player.database
      .from("player_game_achievements")
      .select("game_slug,achievement_key,unlocked_at")
      .eq("user_id", player.user.id)
      .order("unlocked_at", { ascending: false })
      .limit(1000),
    player.database
      .from("account_profiles")
      .select("full_name,country,phone,gender,username,avatar_id,cover_id,leaderboard_opt_in")
      .eq("user_id", player.user.id)
      .eq("role", "player")
      .maybeSingle(),
    player.database
      .from("account_auth_activity")
      .select(ACCOUNT_AUTH_ACTIVITY_FIELDS)
      .eq("user_id", player.user.id)
      .eq("role", "player"),
    player.database.rpc("get_player_streak_summary", { p_user_id: player.user.id }),
  ]);

  if (sessionsResult.error || gameActivityResult.error || achievementsResult.error || profileResult.error || authActivityResult.error || streakResult.error) {
    return json({ error: "Could not load your player account details. Apply the latest PlayThox database migration and retry." }, 503);
  }

  const sessions = sessionsResult.data ?? [];
  const activity = gameActivityResult.data ?? [];
  const achievements = achievementsResult.data ?? [];
  const accountProfile = profileResult.data;
  const authActivity = shapeAccountAuthActivity(authActivityResult.data ?? []);
  const profile = shapePlayerProfile(accountProfile as Record<string, unknown> | null, player.user.id);
  const streak = parsePlayerStreakSummary(streakResult.data);
  if (!streak) return json({ error: "Could not verify your play streak details. Apply the latest PlayThox database migration and retry." }, 503);
  const gameSlugs = Array.from(new Set([
    ...sessions.map((session) => session.game_slug),
    ...activity.map((item) => item.game_slug),
    ...achievements.map((item) => item.game_slug),
  ]));
  const gameResult = gameSlugs.length
    ? await player.database
      .from("published_games")
      .select("slug,title,cover_url,is_published,license_status,archived_at")
      .in("slug", gameSlugs)
    : { data: [], error: null };

  if (gameResult.error) return json({ error: "Could not load game names for your player account." }, 503);
  const gameBySlug = new Map((gameResult.data ?? []).map((game) => [game.slug, game]));
  const shapeGame = (slug: string) => {
    const game = gameBySlug.get(slug);
    return {
      gameSlug: slug,
      title: game?.title ?? titleFromSlug(slug),
      coverUrl: game?.cover_url ?? null,
      available: game
        ? game.is_published === true && game.license_status === "signed" && game.archived_at === null
        : true,
    };
  };
  const playedGames = activity.map((item) => ({
    ...shapeGame(item.game_slug),
    playCount: item.play_count,
    firstPlayedAt: item.first_played_at,
    lastPlayedAt: item.last_played_at,
  }));
  const savedProgress = sessions.map((session) => ({
    ...shapeGame(session.game_slug),
    slot: session.slot_key ?? "default",
    stateVersion: session.state_version ?? 1,
    score: session.score,
    playedSeconds: session.played_seconds,
    updatedAt: session.updated_at,
  }));
  const unlockedAchievements = achievements.map((achievement) => ({
    ...shapeGame(achievement.game_slug),
    id: achievement.achievement_key,
    unlockedAt: achievement.unlocked_at,
  }));

  const totalPlaySessions = playedGames.reduce((total, game) => total + game.playCount, 0);
  const displayName = accountProfile?.full_name ?? player.user.user_metadata?.display_name;

  return json({
    account: {
      id: player.user.id,
      role: "player",
      email: player.user.email ?? null,
      emailConfirmedAt: player.user.email_confirmed_at ?? null,
      displayName: typeof displayName === "string" ? displayName.slice(0, 100) : null,
      createdAt: player.user.created_at ?? null,
      lastSignInAt: player.user.last_sign_in_at ?? null,
    },
    profile,
    authActivity,
    streak,
    stats: {
      gamesPlayed: playedGames.length,
      playSessions: totalPlaySessions,
      savedGames: savedProgress.length,
      achievementsEarned: unlockedAchievements.length,
    },
    playedGames,
    savedProgress,
    achievements: unlockedAchievements,
  });
}
