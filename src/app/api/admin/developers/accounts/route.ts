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
    return adminJson({ error: "Choose a valid developer-list page." }, 400);
  }

  const { data, error } = await reviewer.database.auth.admin.listUsers({ page, perPage: pageSize });
  if (error) return adminJson({ error: "Could not load developer accounts from Supabase Auth." }, 503);
  const allUserIds = (data.users ?? []).map((user) => user.id);
  const { data: accountRoles, error: roleError } = allUserIds.length
    ? await reviewer.database.from("account_roles").select("user_id,role").in("user_id", allUserIds)
    : { data: [], error: null };
  if (roleError) return adminJson({ error: "Could not load account roles for the developer directory." }, 503);

  const roleByUserId = new Map((accountRoles ?? []).map((account) => [account.user_id, account.role]));
  const developers = (data.users ?? []).filter((user) => !isAdminEmail(user.email) && roleByUserId.get(user.id) === "developer");
  const userIds = developers.map((user) => user.id);
  const [accountProfilesResult, developerProfilesResult, authActivityResult] = userIds.length
    ? await Promise.all([
      reviewer.database.from("account_profiles").select("user_id,full_name,country,phone").in("user_id", userIds),
      reviewer.database.from("developer_profiles").select("user_id,display_name,status").in("user_id", userIds),
      reviewer.database.from("account_auth_activity").select(ACCOUNT_AUTH_ACTIVITY_FIELDS).in("user_id", userIds).eq("role", "developer"),
    ])
    : [
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
    ];

  if (accountProfilesResult.error || developerProfilesResult.error || authActivityResult.error) {
    return adminJson({ error: "Could not load developer profiles and sign-in activity. Apply the latest PlayThox database migration and retry." }, 503);
  }

  const accountProfileByUserId = new Map((accountProfilesResult.data ?? []).map((profile) => [profile.user_id, profile]));
  const developerProfileByUserId = new Map((developerProfilesResult.data ?? []).map((profile) => [profile.user_id, profile]));
  const activityByUserId = new Map<string, AccountAuthActivityRow[]>();
  for (const event of authActivityResult.data ?? []) {
    const events = activityByUserId.get(event.user_id) ?? [];
    events.push(event as AccountAuthActivityRow);
    activityByUserId.set(event.user_id, events);
  }

  return adminJson({
    developers: developers.map((user) => {
      const profile = accountProfileByUserId.get(user.id);
      const developerProfile = developerProfileByUserId.get(user.id);
      const metadataName = user.user_metadata?.full_name ?? user.user_metadata?.display_name;
      return {
        id: user.id,
        email: user.email ?? null,
        fullName: profile?.full_name ?? (typeof metadataName === "string" ? metadataName.slice(0, 100) : null),
        country: profile?.country ?? null,
        phone: profile?.phone ?? null,
        developerName: developerProfile?.display_name ?? null,
        developerStatus: developerProfile?.status ?? "not_applied",
        emailVerified: Boolean(user.email_confirmed_at),
        joinedAt: user.created_at,
        lastSignInAt: user.last_sign_in_at ?? null,
        authActivity: shapeAccountAuthActivity((activityByUserId.get(user.id) ?? []) as AccountAuthActivityRow[]),
      };
    }),
    page,
    nextPage: data.nextPage,
    totalAccountsOnPage: developers.length,
  });
}
