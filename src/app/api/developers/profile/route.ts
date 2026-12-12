import { developerJson, requireDeveloperAccount } from "@/lib/developer-auth";
import { ACCOUNT_AUTH_ACTIVITY_FIELDS, shapeAccountAuthActivity } from "@/lib/account-auth-activity";
import { isCompleteDeveloperProfile, validateDeveloperProfile } from "@/lib/developer-profile";
import { scheduleDeveloperNotice } from "@/lib/email-notifications";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const profileFields = "display_name,contact_email,email_confirmed_at,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at";
const changeRequestFields = "id,user_id,contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at";

function shapeAccountProfile(profile: Record<string, unknown> | null) {
  if (!profile) return null;
  return {
    fullName: profile.full_name,
    country: profile.country,
    phone: profile.phone,
    gender: profile.gender,
  };
}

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

function shapeChangeRequest(request: Record<string, unknown> | null) {
  if (!request) return null;
  return {
    id: request.id,
    displayName: request.display_name,
    socialUrl: request.social_url,
    websiteUrl: request.website_url,
    bio: request.bio,
    status: request.status,
    reviewerNotes: request.reviewer_notes,
    submittedAt: request.submitted_at,
    reviewedAt: request.reviewed_at,
  };
}

export async function GET() {
  const developer = await requireDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const [profileResult, accountProfileResult, authActivityResult] = await Promise.all([
    developer.database
      .from("developer_profiles")
      .select(profileFields)
      .eq("user_id", developer.user.id)
      .maybeSingle(),
    developer.database
      .from("account_profiles")
      .select("full_name,country,phone,gender")
      .eq("user_id", developer.user.id)
      .eq("role", "developer")
      .maybeSingle(),
    developer.database
      .from("account_auth_activity")
      .select(ACCOUNT_AUTH_ACTIVITY_FIELDS)
      .eq("user_id", developer.user.id)
      .eq("role", "developer"),
  ]);
  const profile = profileResult.data;

  if (profileResult.error || accountProfileResult.error || authActivityResult.error) {
    return developerJson({ error: "Developer profiles and account activity are not ready. Apply the latest PlayThox database migration and retry." }, 503);
  }
  if (profile?.status === "approved" && (!profile.email_confirmed_at || !isCompleteDeveloperProfile(profile, developer.user.email))) {
    return developerJson({ error: "Your approved developer profile no longer matches your verified account. Contact PlayThox support before using developer tools." }, 403);
  }

  let changeRequest = null;
  if (profile?.status === "approved") {
    const result = await developer.database
      .from("developer_profile_change_requests")
      .select(changeRequestFields)
      .eq("user_id", developer.user.id)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (result.error) {
      return developerJson({ error: "Developer profile change requests are not ready. Apply the latest PlayThox database migration and retry." }, 503);
    }
    changeRequest = result.data;
  }

  return developerJson({
    account: {
      id: developer.user.id,
      role: "developer",
      email: developer.user.email,
      emailConfirmedAt: developer.user.email_confirmed_at,
      createdAt: developer.user.created_at ?? null,
      lastSignInAt: developer.user.last_sign_in_at ?? null,
    },
    status: profile?.status ?? "not_applied",
    profile: shapeProfile(profile),
    accountProfile: shapeAccountProfile(accountProfileResult.data),
    authActivity: shapeAccountAuthActivity(authActivityResult.data ?? []),
    changeRequest: shapeChangeRequest(changeRequest),
  });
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
    .select(profileFields)
    .eq("user_id", developer.user.id)
    .maybeSingle();
  if (existingError) return developerJson({ error: "Could not check your developer application. Please retry." }, 503);

  if (existing?.status === "approved") {
    if (!existing.email_confirmed_at || !isCompleteDeveloperProfile(existing, developer.user.email)) {
      return developerJson({ error: "Your approved developer profile no longer matches your verified account. Contact PlayThox support before changing it." }, 403);
    }

    const unchanged =
      existing.display_name === validation.profile.displayName &&
      existing.social_url === validation.profile.socialUrl &&
      (existing.website_url ?? null) === validation.profile.websiteUrl &&
      existing.bio === validation.profile.bio;
    if (unchanged) return developerJson({ error: "No profile changes to submit." }, 400);

    const { data: pendingRequest, error: pendingError } = await developer.database
      .from("developer_profile_change_requests")
      .select("id")
      .eq("user_id", developer.user.id)
      .eq("status", "pending")
      .maybeSingle();
    if (pendingError) return developerJson({ error: "Could not check for an existing profile change request." }, 503);
    if (pendingRequest) return developerJson({ error: "Your profile changes are already waiting for admin review." }, 409);

    const timestamp = new Date().toISOString();
    const { data: changeRequest, error: requestError } = await developer.database
      .from("developer_profile_change_requests")
      .insert({
        user_id: developer.user.id,
        contact_email: validation.profile.contactEmail,
        email_confirmed_at: developer.user.email_confirmed_at,
        display_name: validation.profile.displayName,
        social_url: validation.profile.socialUrl,
        website_url: validation.profile.websiteUrl,
        bio: validation.profile.bio,
        status: "pending",
        submitted_at: timestamp,
        updated_at: timestamp,
      })
      .select(changeRequestFields)
      .single();

    if (requestError || !changeRequest) {
      if (requestError?.code === "23505") {
        return developerJson({ error: "Your profile changes are already waiting for admin review." }, 409);
      }
      return developerJson({ error: "Could not save your profile change request. Apply the latest PlayThox database migration and retry." }, 503);
    }

    scheduleDeveloperNotice({
      to: developer.user.email,
      eventKey: `developer-profile-change:${changeRequest.id}:received`,
      subject: "Your PlayThox developer profile update is waiting for review",
      heading: "Your profile update is in review",
      message: "We received your proposed developer profile changes. Your current approved profile stays active until an administrator reviews the request.",
      actionLabel: "View your developer account",
      actionPath: "/developers/account",
    });

    return developerJson({
      status: "approved",
      profile: shapeProfile(existing),
      changeRequest: shapeChangeRequest(changeRequest),
    }, 202);
  }

  if (existing?.status === "pending" || existing?.status === "reviewing") {
    return developerJson({ error: "Your developer application is already under review. Check its status from your account page." }, 409);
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
      .select(profileFields)
      .maybeSingle()
    : await developer.database
      .from("developer_profiles")
      .insert({ user_id: developer.user.id, ...values })
      .select(profileFields)
      .maybeSingle();

  if (result.error) {
    if (result.error.code === "23505") {
      return developerJson({ error: "This verified email is already linked to a developer application. Contact PlayThox support." }, 409);
    }
    return developerJson({ error: "Could not save your developer application. Apply the latest PlayThox database migration and retry." }, 503);
  }
  if (!result.data) {
    return developerJson({ error: "Your developer application changed while it was being saved. Refresh and try again." }, 409);
  }

  scheduleDeveloperNotice({
    to: developer.user.email,
    eventKey: `developer-account:${developer.user.id}:application:${result.data.submitted_at ?? timestamp}`,
    subject: "Your PlayThox developer application is in review",
    heading: "Your developer application is in review",
    message: "We received your verified developer profile. An administrator will review it and email you when the decision is ready. You can follow the status from your developer account page.",
    actionLabel: "View your developer account",
    actionPath: "/developers/account",
  });

  return developerJson({ status: "pending", profile: shapeProfile(result.data), changeRequest: null }, 201);
}
