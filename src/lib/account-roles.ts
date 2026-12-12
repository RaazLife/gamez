import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { GamezAccountRole, SelfServiceRole } from "@/lib/account-types";
import { isAdminEmail } from "@/lib/admin-emails";

export type { GamezAccountRole, SelfServiceRole } from "@/lib/account-types";

export type RoleAccessResult =
  | { ok: true; role: GamezAccountRole }
  | { ok: false; status: 403 | 503; error: string };

function roleMismatchMessage(role: GamezAccountRole, expected: GamezAccountRole) {
  if (role === "admin") {
    return expected === "admin"
      ? "This email is not authorized for the PlayThox admin console."
      : "This email is reserved for admin access. Sign in at /admin.";
  }
  if (role === "developer") {
    return expected === "developer"
      ? "This email is not registered for developer access."
      : "This email is registered as a developer account. Use the developer portal instead.";
  }
  if (role === "affiliate") {
    return expected === "affiliate"
      ? "This email is not registered for affiliate access."
      : "This email is registered as an affiliate account. Use the affiliate portal instead.";
  }
  return expected === "player"
    ? "This email is not registered for player access."
    : "This email is registered as a player account. Use the player sign-in instead.";
}

async function readStoredRole(database: SupabaseClient, userId: string) {
  const { data, error } = await database
    .from("account_roles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { ok: false as const };
  if (data?.role === "admin" || data?.role === "developer" || data?.role === "affiliate" || data?.role === "player") {
    return { ok: true as const, role: data.role as GamezAccountRole };
  }
  return { ok: true as const, role: null };
}

async function readLegacyDeveloperProfile(database: SupabaseClient, userId: string) {
  const { data, error } = await database
    .from("developer_profiles")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { ok: false as const };
  return { ok: true as const, exists: Boolean(data) };
}

async function createRoleIfMissing(database: SupabaseClient, userId: string, role: SelfServiceRole) {
  const { error } = await database.from("account_roles").insert({ user_id: userId, role });
  if (!error) return { ok: true as const };

  // A parallel request may have created the role first. Re-read instead of
  // turning a duplicate-role race into an authorization bypass.
  const current = await readStoredRole(database, userId);
  if (!current.ok) return { ok: false as const };
  return current.role === role ? { ok: true as const } : { ok: false as const };
}

export async function ensureAccountRole(
  database: SupabaseClient,
  user: Pick<User, "id" | "email">,
  expectedRole: GamezAccountRole,
): Promise<RoleAccessResult> {
  const email = user.email?.trim().toLowerCase();
  if (!email) return { ok: false, status: 403, error: "A confirmed account email is required." };

  if (isAdminEmail(email)) {
    if (expectedRole !== "admin") {
      return { ok: false, status: 403, error: roleMismatchMessage("admin", expectedRole) };
    }
    const stored = await readStoredRole(database, user.id);
    if (!stored.ok) {
      return { ok: false, status: 503, error: "Admin role records are unavailable. Apply the latest PlayThox database migration and retry." };
    }
    if (stored.role !== "admin") {
      const { error } = await database
        .from("account_roles")
        .upsert({ user_id: user.id, role: "admin", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) return { ok: false, status: 503, error: "Admin role records are unavailable. Apply the latest PlayThox database migration and retry." };
    }
    return { ok: true, role: "admin" };
  }

  if (expectedRole === "admin") {
    return { ok: false, status: 403, error: "This account is not on the server-side PlayThox admin allowlist." };
  }

  const stored = await readStoredRole(database, user.id);
  if (!stored.ok) {
    return { ok: false, status: 503, error: "Account role records are unavailable. Apply the latest PlayThox database migration and retry." };
  }

  let role = stored.role;
  if (!role) {
    const legacyDeveloper = await readLegacyDeveloperProfile(database, user.id);
    if (!legacyDeveloper.ok) {
      return { ok: false, status: 503, error: "Developer role records are unavailable. Apply the latest PlayThox database migration and retry." };
    }
    if (legacyDeveloper.exists) {
      role = "developer";
      const created = await createRoleIfMissing(database, user.id, role);
      if (!created.ok) {
        return { ok: false, status: 503, error: "Could not restore this developer account role. Please retry." };
      }
    } else {
      return {
        ok: false,
        status: 403,
        error: expectedRole === "developer"
          ? "This account is not registered for developer access. Create a separate developer account first."
          : expectedRole === "affiliate"
            ? "This account is not registered for affiliate access. Create a separate affiliate account first."
            : "This account is not registered for player access. Create a player account first.",
      };
    }
  }

  if (role !== expectedRole) {
    return { ok: false, status: 403, error: roleMismatchMessage(role, expectedRole) };
  }
  return { ok: true, role };
}
