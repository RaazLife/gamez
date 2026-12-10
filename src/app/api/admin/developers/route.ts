import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { isCompleteDeveloperProfile, isValidAccountEmail } from "@/lib/developer-profile";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const applicationStatuses = new Set(["pending", "approved", "rejected"]);
const decisions = new Set(["approved", "rejected"]);

function shapeApplication(profile: Record<string, unknown>) {
  return {
    id: profile.user_id,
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
  };
}

export async function GET(request: Request) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const requestedStatus = new URL(request.url).searchParams.get("status") || "pending";
  if (requestedStatus !== "all" && !applicationStatuses.has(requestedStatus)) {
    return adminJson({ error: "Choose a valid developer application status." }, 400);
  }

  let query = reviewer.database
    .from("developer_profiles")
    .select("user_id,contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at")
    .order("submitted_at", { ascending: false })
    .limit(100);
  if (requestedStatus !== "all") query = query.eq("status", requestedStatus);

  const { data, error } = await query;
  if (error) return adminJson({ error: "Could not load developer applications. Apply the latest Gamez database migration and retry." }, 503);
  return adminJson({ applications: (data ?? []).map((profile) => shapeApplication(profile)) });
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
  const decision = typeof values.status === "string" ? values.status : "";
  const notesValue = values.reviewerNotes;
  const reviewerNotes = typeof notesValue === "string" ? notesValue.trim() : "";
  if (!uuidPattern.test(id) || !decisions.has(decision) || (notesValue !== undefined && typeof notesValue !== "string") || reviewerNotes.length > 2_000) {
    return adminJson({ error: "Check the developer decision and note, then try again." }, 400);
  }
  if (decision === "rejected" && reviewerNotes.length < 10) {
    return adminJson({ error: "Add at least 10 characters of helpful feedback before rejecting an application." }, 400);
  }

  const { data: profile, error: profileError } = await reviewer.database
    .from("developer_profiles")
    .select("user_id,contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status")
    .eq("user_id", id)
    .maybeSingle();
  if (profileError) return adminJson({ error: "Could not verify this developer application." }, 503);
  if (!profile) return adminJson({ error: "This developer application could not be found." }, 404);
  if (profile.status !== "pending") return adminJson({ error: "This application has already been reviewed. Refresh the applicant list." }, 409);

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
  const { data: updated, error: updateError } = await reviewer.database
    .from("developer_profiles")
    .update({
      status: decision,
      reviewer_notes: reviewerNotes || null,
      reviewed_by: reviewer.user.id,
      reviewed_at: reviewedAt,
      updated_at: reviewedAt,
    })
    .eq("user_id", id)
    .eq("status", "pending")
    .select("user_id,contact_email,email_confirmed_at,display_name,social_url,website_url,bio,status,reviewer_notes,submitted_at,reviewed_at")
    .maybeSingle();

  if (updateError) return adminJson({ error: "Could not save the developer decision. Apply the latest Gamez database migration and retry." }, 503);
  if (!updated) return adminJson({ error: "This application changed while it was being reviewed. Refresh the applicant list." }, 409);

  return adminJson({ application: shapeApplication(updated) });
}
