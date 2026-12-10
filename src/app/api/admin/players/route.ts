import { adminJson, isAdminEmail, requireAdmin } from "@/lib/admin-auth";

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
  const { data: developerProfiles, error: profileError } = userIds.length
    ? await reviewer.database
      .from("developer_profiles")
      .select("user_id,status")
      .in("user_id", userIds)
    : { data: [], error: null };
  if (profileError) return adminJson({ error: "Could not load player developer-account states." }, 503);

  const developerStatusByUser = new Map((developerProfiles ?? []).map((profile) => [profile.user_id, profile.status]));
  return adminJson({
    players: players.map((user) => ({
      id: user.id,
      email: user.email ?? null,
      emailVerified: Boolean(user.email_confirmed_at),
      joinedAt: user.created_at,
      lastSignInAt: user.last_sign_in_at ?? null,
      developerStatus: developerStatusByUser.get(user.id) ?? null,
    })),
    page,
    nextPage: data.nextPage,
    totalAccountsOnPage: players.length,
  });
}
