import { developerJson, requireDeveloperAccount } from "@/lib/developer-auth";
import { isCompleteDeveloperProfile, validateDeveloperProfile } from "@/lib/developer-profile";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function shapeProfile(profile: Record<string, unknown> | null) {
  if (!profile) return null;
  return {
    displayName: profile.display_name,
    contactEmail: profile.contact_email,
    emailConfirmedAt: profile.email_confirmed_at,
    socialUrl: profile.social_url,
    websiteUrl: profile.website_url,
    bio: profile.bio,
    status: profile.status,
    reviewerNotes: profile.reviewer_notes,
    submittedAt: profile.submitted_at,
    reviewedAt: profile.reviewed_at,
  };
}

export async function GET() {
  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { data: profile, error } = await developer.database
    .from("developer_profiles")
    .select("display_name,contact_email,email_confirmed_at,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at")
    .eq("user_id", developer.user.id)
    .maybeSingle();

  if (error) {
    return developerJson({ error: "Developer profiles are not ready. Apply the latest Gamez database migration and retry." }, 503);
  }
  if (profile?.status === "approved" && (!profile.email_confirmed_at || !isCompleteDeveloperProfile(profile, developer.user.email))) {
    return developerJson({ error: "Your approved developer profile no longer matches your verified account. Contact Gamez support before using developer tools." }, 403);
  }

  return developerJson({ status: profile?.status ?? "not_applied", profile: shapeProfile(profile) });
}

export async function PUT(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }

  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Complete the developer profile form before applying." }, 400);
  }

  const validation = validateDeveloperProfile(body, developer.user.email);
  if (!validation.ok) return developerJson({ error: validation.error }, 400);

  const { data: existing, error: existingError } = await developer.database
    .from("developer_profiles")
    .select("status,contact_email")
    .eq("user_id", developer.user.id)
    .maybeSingle();
  if (existingError) return developerJson({ error: "Could not check your developer application. Please retry." }, 503);

  if (existing?.status === "approved") {
    return developerJson({ error: "Your developer profile is approved and locked. Contact Gamez support if it needs to change." }, 409);
  }
  if (existing?.status === "pending") {
    return developerJson({ error: "Your developer application is already waiting for review." }, 409);
  }

  const timestamp = new Date().toISOString();
  const values = {
    contact_email: validation.profile.contactEmail,
    email_confirmed_at: developer.user.email_confirmed_at,
    display_name: validation.profile.displayName,
    social_url: validation.profile.socialUrl,
    website_url: validation.profile.websiteUrl,
    bio: validation.profile.bio,
    status: "pending",
    reviewer_notes: null,
    reviewed_by: null,
    reviewed_at: null,
    submitted_at: timestamp,
    updated_at: timestamp,
  };

  const result = existing
    ? await developer.database
      .from("developer_profiles")
      .update(values)
      .eq("user_id", developer.user.id)
      .eq("status", "rejected")
      .select("display_name,contact_email,email_confirmed_at,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at")
      .maybeSingle()
    : await developer.database
      .from("developer_profiles")
      .insert({ user_id: developer.user.id, ...values })
      .select("display_name,contact_email,email_confirmed_at,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at")
      .maybeSingle();

  if (result.error) {
    if (result.error.code === "23505") {
      return developerJson({ error: "This verified email is already linked to a developer application. Contact Gamez support." }, 409);
    }
    return developerJson({ error: "Could not save your developer application. Apply the latest Gamez database migration and retry." }, 503);
  }
  if (!result.data) {
    return developerJson({ error: "Your developer application changed while it was being saved. Refresh and try again." }, 409);
  }

  return developerJson({ status: "pending", profile: shapeProfile(result.data) }, 201);
}
