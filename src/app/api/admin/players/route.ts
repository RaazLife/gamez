import { adminJson, isAdminEmail, requireAdmin } from "@/lib/admin-auth";
import { ACCOUNT_AUTH_ACTIVITY_FIELDS, shapeAccountAuthActivity } from "@/lib/account-auth-activity";
import type { AccountAuthActivityRow } from "@/lib/account-auth-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pageSize = 50;

export async function GET(request: Request) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const requestedPage = new URL(request.url).searchParams.get("page") || "1";
  const page = Number(requestedPage);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) {
    return adminJson({ error: "Choose a valid player-list page." }, 400);
  }

  const { data, error } = await reviewer.database.auth.admin.listUsers({ page, perPage: pageSize });
  if (error) return adminJson({ error: "Could not load player accounts from Supabase Auth." }, 503);
  const allUserIds = (data.users ?? []).map((user) => user.id);
  const { data: accountRoles, error: roleError } = allUserIds.length
    ? await reviewer.database.from("account_roles").select("user_id,role").in("user_id", allUserIds)
    : { data: [], error: null };
  if (roleError) return adminJson({ error: "Could not load account roles for the player directory." }, 503);

  const roleByUserId = new Map((accountRoles ?? []).map((account) => [account.user_id, account.role]));
  const players = (data.users ?? []).filter((user) => !isAdminEmail(user.email) && roleByUserId.get(user.id) === "player");
  const userIds = players.map((user) => user.id);
  const [developerProfilesResult, accountProfilesResult, authActivityResult] = userIds.length
    ? await Promise.all([
      reviewer.database.from("developer_profiles").select("user_id,status").in("user_id", userIds),
      reviewer.database.from("account_profiles").select("user_id,full_name,country,phone,username,avatar_id").in("user_id", userIds),
      reviewer.database.from("account_auth_activity").select(ACCOUNT_AUTH_ACTIVITY_FIELDS).in("user_id", userIds).eq("role", "player"),
    ])
    : [
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
    ];

  if (developerProfilesResult.error) return adminJson({ error: "Could not load player developer-account states." }, 503);
  if (accountProfilesResult.error || authActivityResult.error) {
    return adminJson({ error: "Could not load player profiles and sign-in activity. Apply the latest PlayThox database migration and retry." }, 503);
  }

  const developerStatusByUser = new Map((developerProfilesResult.data ?? []).map((profile) => [profile.user_id, profile.status]));
  const profileByUserId = new Map((accountProfilesResult.data ?? []).map((profile) => [profile.user_id, profile]));
  const activityByUserId = new Map<string, AccountAuthActivityRow[]>();
  for (const event of authActivityResult.data ?? []) {
    const events = activityByUserId.get(event.user_id) ?? [];
    events.push(event as AccountAuthActivityRow);
    activityByUserId.set(event.user_id, events);
  }

  return adminJson({
    players: players.map((user) => {
      const profile = profileByUserId.get(user.id);
      const metadataName = user.user_metadata?.full_name ?? user.user_metadata?.display_name;
      return {
        id: user.id,
        email: user.email ?? null,
        fullName: profile?.full_name ?? (typeof metadataName === "string" ? metadataName.slice(0, 100) : null),
        username: profile?.username ?? null,
        avatarId: profile?.avatar_id ?? null,
        country: profile?.country ?? null,
        phone: profile?.phone ?? null,
        emailVerified: Boolean(user.email_confirmed_at),
        joinedAt: user.created_at,
        lastSignInAt: user.last_sign_in_at ?? null,
        developerStatus: developerStatusByUser.get(user.id) ?? null,
        authActivity: shapeAccountAuthActivity(activityByUserId.get(user.id) ?? []),
      };
    }),
    page,
    nextPage: data.nextPage,
    totalAccountsOnPage: players.length,
  });
}
