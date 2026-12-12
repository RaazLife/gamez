import { developerJson, requireDeveloperAccount } from "@/lib/developer-auth";
import { validateAccountProfile } from "@/lib/account-profile";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function shapeProfile(row: Record<string, unknown> | null) {
  return row ? {
    fullName: row.full_name,
    country: row.country,
    phone: row.phone,
    gender: row.gender,
  } : null;
}

export async function PATCH(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }

  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Complete your personal profile before saving." }, 400);
  }

  const validation = validateAccountProfile(body);
  if (!validation.ok) return developerJson({ error: validation.error }, 400);

  const { data, error } = await developer.database
    .from("account_profiles")
    .upsert({
      user_id: developer.user.id,
      role: "developer",
      full_name: validation.profile.fullName,
      country: validation.profile.country,
      phone: validation.profile.phone,
      gender: validation.profile.gender,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" })
    .select("full_name,country,phone,gender")
    .single();

  if (error || !data) {
    return developerJson({ error: "Could not save your personal developer details. Apply the latest PlayThox database migration and retry." }, 503);
  }

  return developerJson({ accountProfile: shapeProfile(data) });
}
