import { randomUUID } from "node:crypto";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { isCompleteDeveloperProfile, isValidAccountEmail } from "@/lib/developer-profile";
import { scheduleDeveloperNotice } from "@/lib/email-notifications";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const applicationStatuses = new Set(["pending", "reviewing", "approved", "rejected"]);
const profileChangeDecisions = new Set(["approved", "rejected"]);
const profileFields = "user_id,contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at";
const changeRequestFields = "id,user_id,contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at";

type ProfileRow = Record<string, unknown>;

function shapeApplication(profile: ProfileRow) {
  return {
    kind: "application",
    id: profile.user_id,
    userId: profile.user_id,
    email: profile.contact_email,
    emailConfirmedAt: profile.email_confirmed_at,
    displayName: profile.display_name,
    socialUrl: profile.social_url,
    websiteUrl: profile.website_url,
    bio: profile.bio,
    status: profile.status,
    reviewerNotes: profile.reviewer_notes,
    submittedAt: profile.submitted_at,
    reviewedAt: profile.reviewed_at,
    currentProfile: null,
  };
}

function shapeProfileChangeRequest(request: ProfileRow, currentProfile: ProfileRow | null) {
  return {
    kind: "profile_change",
    id: request.id,
    userId: request.user_id,
    email: request.contact_email,
    emailConfirmedAt: request.email_confirmed_at,
    displayName: request.display_name,
    socialUrl: request.social_url,
    websiteUrl: request.website_url,
    bio: request.bio,
    status: request.status,
    reviewerNotes: request.reviewer_notes,
    submittedAt: request.submitted_at,
    reviewedAt: request.reviewed_at,
    currentProfile: currentProfile ? {
      displayName: currentProfile.display_name,
      socialUrl: currentProfile.social_url,
      websiteUrl: currentProfile.website_url,
      bio: currentProfile.bio,
    } : null,
  };
}

export async function GET(request: Request) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const requestedStatus = new URL(request.url).searchParams.get("status") || "pending";
  if (requestedStatus !== "all" && !applicationStatuses.has(requestedStatus)) {
    return adminJson({ error: "Choose a valid developer application status." }, 400);
  }

  let profileQuery = reviewer.database
    .from("developer_profiles")
    .select(profileFields)
    .order("submitted_at", { ascending: false })
    .limit(100);
  let changeRequestQuery = reviewer.database
    .from("developer_profile_change_requests")
    .select(changeRequestFields)
    .order("submitted_at", { ascending: false })
    .limit(100);
  if (requestedStatus !== "all") {
    profileQuery = profileQuery.eq("status", requestedStatus);
    changeRequestQuery = changeRequestQuery.eq("status", requestedStatus);
  }

  const [profilesResult, requestsResult] = await Promise.all([profileQuery, changeRequestQuery]);
  if (profilesResult.error || requestsResult.error) {
    return adminJson({ error: "Could not load developer applications and profile changes. Apply the latest PlayThox database migration and retry." }, 503);
  }

  const changeRequests = requestsResult.data ?? [];
  const requestUserIds = Array.from(new Set(changeRequests.map((requestRow) => requestRow.user_id)));
  const currentProfilesResult = requestUserIds.length
    ? await reviewer.database
      .from("developer_profiles")
      .select("user_id,display_name,social_url,website_url,bio")
      .in("user_id", requestUserIds)
    : { data: [], error: null };
  if (currentProfilesResult.error) return adminJson({ error: "Could not load current developer profile details." }, 503);

  const profileByUserId = new Map((currentProfilesResult.data ?? []).map((profile) => [profile.user_id, profile as ProfileRow]));
  const applications = [
    ...(profilesResult.data ?? []).map((profile) => shapeApplication(profile as ProfileRow)),
    ...changeRequests.map((changeRequest) => shapeProfileChangeRequest(
      changeRequest as ProfileRow,
      profileByUserId.get(changeRequest.user_id) ?? null,
    )),
  ].sort((left, right) => {
    const leftTime = typeof left.submittedAt === "string" ? Date.parse(left.submittedAt) : 0;
    const rightTime = typeof right.submittedAt === "string" ? Date.parse(right.submittedAt) : 0;
    return rightTime - leftTime;
  });

  return adminJson({ applications });
}

export async function PATCH(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }

  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send a valid developer application decision." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send a valid developer application decision." }, 400);
  }

  const values = body as Record<string, unknown>;
  const id = typeof values.id === "string" ? values.id : "";
  const kind = values.kind === "profile_change" ? "profile_change" : "application";
  const decision = typeof values.status === "string" ? values.status : "";
  const allowedDecisions = kind === "profile_change" ? profileChangeDecisions : applicationStatuses;
  const notesValue = values.reviewerNotes;
  const reviewerNotes = typeof notesValue === "string" ? notesValue.trim() : "";
  if (!uuidPattern.test(id) || !allowedDecisions.has(decision) || (notesValue !== undefined && typeof notesValue !== "string") || reviewerNotes.length > 2_000) {
    return adminJson({ error: "Check the developer decision and note, then try again." }, 400);
  }
  if (decision === "rejected" && reviewerNotes.length < 10) {
    return adminJson({ error: "Add at least 10 characters of helpful feedback before rejecting an application or profile change." }, 400);
  }

  if (kind === "profile_change") {
    const { data: changeRequest, error: requestError } = await reviewer.database
      .from("developer_profile_change_requests")
      .select(changeRequestFields)
      .eq("id", id)
      .maybeSingle();
    if (requestError) return adminJson({ error: "Could not verify this developer profile change." }, 503);
    if (!changeRequest) return adminJson({ error: "This developer profile change could not be found." }, 404);
    if (changeRequest.status !== "pending") return adminJson({ error: "This profile change has already been reviewed. Refresh the applicant list." }, 409);

    if (decision === "approved") {
      const { data: authResult, error: authError } = await reviewer.database.auth.admin.getUserById(changeRequest.user_id);
      const authUser = authResult?.user;
      const requestedProfile = {
        contact_email: changeRequest.contact_email,
        display_name: changeRequest.display_name,
        social_url: changeRequest.social_url,
        website_url: changeRequest.website_url,
        bio: changeRequest.bio,
      };
      if (authError || !authUser?.email || !authUser.email_confirmed_at || !isValidAccountEmail(authUser.email)) {
        return adminJson({ error: "The developer needs a valid, currently confirmed account email before profile changes can be approved." }, 409);
      }
      if (
        !changeRequest.email_confirmed_at ||
        changeRequest.contact_email.trim().toLowerCase() !== authUser.email.trim().toLowerCase() ||
        !isCompleteDeveloperProfile(requestedProfile, authUser.email)
      ) {
        return adminJson({ error: "This proposed developer profile is incomplete or no longer matches the verified account email." }, 409);
      }
    }

    const { data: reviewedChange, error: reviewError } = await reviewer.database.rpc("review_developer_profile_change", {
      p_request_id: id,
      p_decision: decision,
      p_reviewer_notes: reviewerNotes || null,
      p_reviewer_id: reviewer.user.id,
    });
    if (reviewError) return adminJson({ error: "Could not save the developer profile decision. Apply the latest PlayThox database migration and retry." }, 503);
    if (!reviewedChange || typeof reviewedChange !== "object") {
      return adminJson({ error: "This profile change was reviewed by someone else. Refresh the applicant list." }, 409);
    }

    scheduleDeveloperNotice({
      to: changeRequest.contact_email,
      eventKey: `developer-profile-change:${id}:${decision}`,
      subject: decision === "approved" ? "Your PlayThox developer profile changes were approved" : "Your PlayThox developer profile changes need updates",
      heading: decision === "approved" ? "Your developer profile changes were approved" : "Your developer profile changes were not approved yet",
      message: decision === "approved"
        ? "Your updated developer profile is now active. You can continue managing your games from the developer dashboard."
        : "Your profile change request needs updates before it can be applied. Review the feedback and submit a new profile change request when ready.",
      detail: decision === "rejected" ? reviewerNotes : null,
      actionLabel: "Review your developer account",
      actionPath: "/developers/account",
    });

    return adminJson({ application: shapeProfileChangeRequest(reviewedChange as ProfileRow, null) });
  }

  const { data: profile, error: profileError } = await reviewer.database
    .from("developer_profiles")
    .select(profileFields)
    .eq("user_id", id)
    .maybeSingle();
  if (profileError) return adminJson({ error: "Could not verify this developer application." }, 503);
  if (!profile) return adminJson({ error: "This developer application could not be found." }, 404);
  if (profile.status === decision) {
    return adminJson({ error: "This application already has that status. Choose a different review state." }, 409);
  }

  if (decision === "approved") {
    const { data: authResult, error: authError } = await reviewer.database.auth.admin.getUserById(id);
    const authUser = authResult?.user;
    if (authError || !authUser?.email || !authUser.email_confirmed_at || !isValidAccountEmail(authUser.email)) {
      return adminJson({ error: "The developer needs a valid, currently confirmed account email before approval." }, 409);
    }
    if (!isCompleteDeveloperProfile(profile, authUser.email) || !profile.email_confirmed_at) {
      return adminJson({ error: "This developer profile is incomplete or no longer matches its verified email. Ask the applicant to update it." }, 409);
    }
  }

  const reviewedAt = new Date().toISOString();
  const reviewIsOpen = decision === "pending" || decision === "reviewing";
  const { data: updated, error: updateError } = await reviewer.database
    .from("developer_profiles")
    .update({
      status: decision,
      reviewer_notes: reviewerNotes || null,
      reviewed_by: reviewIsOpen ? null : reviewer.user.id,
      reviewed_at: reviewIsOpen ? null : reviewedAt,
      submitted_at: reviewIsOpen ? reviewedAt : profile.submitted_at,
      updated_at: reviewedAt,
    })
    .eq("user_id", id)
    .eq("status", profile.status)
    .select(profileFields)
    .maybeSingle();

  if (updateError) return adminJson({ error: "Could not save the developer decision. Apply the latest PlayThox database migration and retry." }, 503);
  if (!updated) return adminJson({ error: "This application changed while it was being reviewed. Refresh the applicant list." }, 409);

  const notificationSubject = decision === "approved"
    ? "Your PlayThox developer account is approved"
    : decision === "rejected"
      ? "Your PlayThox developer application needs updates"
      : decision === "pending"
        ? "Your PlayThox developer application was returned to pending review"
        : "Your PlayThox developer application is under review";
  const notificationHeading = decision === "approved"
    ? "Your developer account is approved"
    : decision === "rejected"
      ? "Your developer application was not approved yet"
      : decision === "pending"
        ? "Your developer application was returned to pending review"
        : "Your developer application is under review";
  const notificationMessage = decision === "approved"
    ? "Your developer account is verified for PlayThox submissions. Sign in to your developer dashboard to manage your profile and send games for review. Game approval and publication remain separate review steps."
    : decision === "rejected"
      ? "Your developer application needs updates before developer tools can be used. Review the feedback, update your profile, and reapply from your developer account page."
      : decision === "pending"
        ? "An administrator returned your developer application to pending review. Developer tools are paused until an administrator approves your account again."
        : "An administrator marked your developer application as under review. Developer tools are paused while the team reviews your account.";
  scheduleDeveloperNotice({
    to: updated.contact_email,
    eventKey: `developer-account:${updated.user_id}:review:${decision}:${reviewedAt}:${randomUUID()}`,
    subject: notificationSubject,
    heading: notificationHeading,
    message: notificationMessage,
    detail: reviewerNotes || null,
    actionLabel: "Open your developer account",
    actionPath: "/developers/account",
  });

  return adminJson({ application: shapeApplication(updated as ProfileRow) });
}
