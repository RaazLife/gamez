import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { ACCOUNT_AUTH_ACTIVITY_FIELDS, shapeAccountAuthActivity } from "@/lib/account-auth-activity";
import type { AccountAuthActivityRow } from "@/lib/account-auth-activity";
import { scheduleAffiliateNotice } from "@/lib/email-notifications";
import { isValidAccountEmail } from "@/lib/developer-profile";
import { safeHttpsUrl } from "@/lib/game-source";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const applicationStatuses = new Set(["pending", "reviewing", "active", "rejected", "suspended"]);
const profileFields = "user_id,contact_email,organization_name,website_url,intended_use,status,reviewer_notes,created_at,reviewed_at";
type ProfileRow = Record<string, unknown>;

function shapeApplication(profile: ProfileRow, authUser: {
  email?: string;
  email_confirmed_at?: string;
  created_at?: string;
  last_sign_in_at?: string;
} | null, activity: AccountAuthActivityRow[]) {
  return {
    id: profile.user_id,
    userId: profile.user_id,
    email: authUser?.email ?? profile.contact_email ?? null,
    emailConfirmed: Boolean(authUser?.email_confirmed_at),
    organizationName: profile.organization_name,
    websiteUrl: profile.website_url,
    intendedUse: profile.intended_use,
    status: profile.status,
    reviewerNotes: profile.reviewer_notes,
    submittedAt: profile.created_at,
    reviewedAt: profile.reviewed_at,
    joinedAt: authUser?.created_at ?? profile.created_at,
    lastSignInAt: authUser?.last_sign_in_at ?? null,
    authActivity: shapeAccountAuthActivity(activity),
  };
}

export async function GET(request: Request) {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const requestedStatus = new URL(request.url).searchParams.get("status") || "pending";
  if (requestedStatus !== "all" && !applicationStatuses.has(requestedStatus)) {
    return adminJson({ error: "Choose a valid affiliate application status." }, 400);
  }

  let query = reviewer.database
    .from("affiliate_profiles")
    .select(profileFields)
    .order("created_at", { ascending: false })
    .limit(100);
  if (requestedStatus !== "all") query = query.eq("status", requestedStatus);

  const { data: profiles, error } = await query;
  if (error) {
    return adminJson({ error: "Could not load affiliate applications. Apply the latest PlayThox database migration and retry." }, 503);
  }
  const rows = (profiles ?? []) as ProfileRow[];
  const [authResults, activityResult] = await Promise.all([
    Promise.all(rows.map(async (profile) => reviewer.database.auth.admin.getUserById(String(profile.user_id)))),
    rows.length
      ? reviewer.database
        .from("account_auth_activity")
        .select(ACCOUNT_AUTH_ACTIVITY_FIELDS)
        .in("user_id", rows.map((profile) => String(profile.user_id)))
        .eq("role", "affiliate")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (authResults.some((result) => result.error)) {
    return adminJson({ error: "Could not verify affiliate account emails. Retry the review queue." }, 503);
  }
  if (activityResult.error) {
    return adminJson({ error: "Could not load affiliate sign-in activity. Apply the latest PlayThox database migration and retry." }, 503);
  }

  const userById = new Map(rows.map((profile, index) => [String(profile.user_id), authResults[index]?.data?.user ?? null]));
  const activityByUserId = new Map<string, AccountAuthActivityRow[]>();
  for (const row of (activityResult.data ?? []) as AccountAuthActivityRow[]) {
    const events = activityByUserId.get(row.user_id) ?? [];
    events.push(row);
    activityByUserId.set(row.user_id, events);
  }

  return adminJson({
    applications: rows.map((profile) => shapeApplication(
      profile,
      userById.get(String(profile.user_id)) ?? null,
      activityByUserId.get(String(profile.user_id)) ?? [],
    )),
  });
}

export async function PATCH(request: Request) {
  if (!requestHasSameOrigin(request)) return adminJson({ error: "Request origin could not be verified." }, 403);

  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send a valid affiliate application decision." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send a valid affiliate application decision." }, 400);
  }

  const values = body as Record<string, unknown>;
  const id = typeof values.id === "string" ? values.id : "";
  const decision = typeof values.status === "string" ? values.status : "";
  const notesValue = values.reviewerNotes;
  const reviewerNotes = typeof notesValue === "string" ? notesValue.trim() : "";
  if (
    !uuidPattern.test(id) || !applicationStatuses.has(decision) ||
    (notesValue !== undefined && typeof notesValue !== "string") || reviewerNotes.length > 2_000
  ) {
    return adminJson({ error: "Check the affiliate decision and note, then try again." }, 400);
  }
  if ((decision === "rejected" || decision === "suspended") && reviewerNotes.length < 10) {
    return adminJson({ error: "Add at least 10 characters of helpful feedback before rejecting or suspending an affiliate account." }, 400);
  }

  const { data: profile, error: profileError } = await reviewer.database
    .from("affiliate_profiles")
    .select(profileFields)
    .eq("user_id", id)
    .maybeSingle();
  if (profileError) return adminJson({ error: "Could not verify this affiliate application." }, 503);
  if (!profile) return adminJson({ error: "This affiliate application could not be found." }, 404);
  if (profile.status === decision) {
    return adminJson({ error: "This application already has that status. Choose a different review state." }, 409);
  }

  let authUser: { email?: string; email_confirmed_at?: string } | null = null;
  if (decision === "active") {
    const { data: authResult, error: authError } = await reviewer.database.auth.admin.getUserById(id);
    authUser = authResult?.user ?? null;
    if (authError || !authUser?.email || !authUser.email_confirmed_at || !isValidAccountEmail(authUser.email)) {
      return adminJson({ error: "The affiliate must have a valid, currently confirmed account email before approval." }, 409);
    }
    if (
      typeof profile.contact_email === "string" &&
      profile.contact_email.trim().toLowerCase() !== authUser.email.trim().toLowerCase()
    ) {
      return adminJson({ error: "The application email no longer matches the verified account. Ask the applicant to contact support." }, 409);
    }
    if (typeof profile.website_url === "string" && profile.website_url && !safeHttpsUrl(profile.website_url)) {
      return adminJson({ error: "The application website is no longer a valid public HTTPS URL." }, 409);
    }
  }

  const reviewedAt = new Date().toISOString();
  const reviewIsOpen = decision === "pending" || decision === "reviewing";
  const { data: updated, error: updateError } = await reviewer.database
    .from("affiliate_profiles")
    .update({
      status: decision,
      reviewer_notes: reviewerNotes || null,
      reviewed_by: reviewIsOpen ? null : reviewer.user.id,
      reviewed_at: reviewIsOpen ? null : reviewedAt,
      updated_at: reviewedAt,
    })
    .eq("user_id", id)
    .eq("status", profile.status)
    .select(profileFields)
    .maybeSingle();
  if (updateError) {
    return adminJson({ error: "Could not save the affiliate decision. Apply the latest PlayThox database migration and retry." }, 503);
  }
  if (!updated) return adminJson({ error: "This application changed while it was being reviewed. Refresh the applicant list." }, 409);

  const email = authUser?.email ?? profile.contact_email;
  const notification = decision === "active"
    ? {
        subject: "Your PlayThox affiliate application is approved",
        heading: "Your affiliate account is approved",
        message: "You can now sign in to your separate affiliate dashboard to view eligible games and manage server-only API keys.",
      }
    : decision === "rejected"
      ? {
          subject: "Your PlayThox affiliate application needs updates",
          heading: "Your affiliate application was not approved yet",
          message: "Affiliate dashboard and API access remain locked. Review the admin note and contact PlayThox support if you need to clarify your application.",
        }
      : decision === "suspended"
        ? {
            subject: "Your PlayThox affiliate access is paused",
            heading: "Your affiliate access is paused",
            message: "Affiliate dashboard and API access are paused while this account is suspended. Contact PlayThox support if you have questions.",
          }
        : {
            subject: "Your PlayThox affiliate application status changed",
            heading: decision === "reviewing" ? "Your affiliate application is being reviewed" : "Your affiliate application is awaiting review",
            message: "Affiliate dashboard and API access remain locked until an administrator approves the application.",
          };
  if (typeof email === "string") {
    scheduleAffiliateNotice({
      to: email,
      eventKey: `affiliate-account:${id}:review:${decision}:${reviewedAt}`,
      ...notification,
      detail: reviewerNotes || null,
      actionLabel: "Open the affiliate portal",
      actionPath: "/affiliates/dashboard",
    });
  }

  return adminJson({ application: updated });
}
