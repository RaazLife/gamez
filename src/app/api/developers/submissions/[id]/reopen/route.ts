import { randomUUID } from "node:crypto";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { scheduleAdminNotice, scheduleDeveloperNotice } from "@/lib/email-notifications";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return developerJson({ error: "Invalid submission reference." }, 400);

  const { data: current, error: currentError } = await developer.database
    .from("game_submissions")
    .select("id,title,developer_name,developer_user_id,developer_email,status,reviewer_notes,target_published_game_id,released_at")
    .eq("id", id)
    .eq("developer_user_id", developer.user.id)
    .maybeSingle();
  if (currentError) return developerJson({ error: "Could not load this submission's review state." }, 503);
  if (!current) return developerJson({ error: "This submission is not available in your developer account." }, 404);
  if (current.status !== "approved" && current.status !== "rejected") {
    return developerJson({ error: "Only a previously approved or rejected submission can be sent back for review." }, 409);
  }

  const { data: submission, error: updateError } = await developer.database
    .from("game_submissions")
    .update({ status: "pending", reviewed_at: null })
    .eq("id", current.id)
    .eq("developer_user_id", developer.user.id)
    .in("status", ["approved", "rejected"])
    .select("id,title,developer_name,developer_email,status,reviewer_notes,target_published_game_id,released_at")
    .maybeSingle();

  if (updateError?.code === "23505") {
    return developerJson({ error: "Another version update is already waiting for review or release for this game." }, 409);
  }
  if (updateError) return developerJson({ error: "Could not return this submission to the review queue." }, 503);
  if (!submission) return developerJson({ error: "The review state changed. Refresh your dashboard and try again." }, 409);

  const eventId = randomUUID();
  const publicStateMessage = submission.target_published_game_id || submission.released_at
    ? " The game's existing publication or archive state is unchanged; only its review status has returned to pending."
    : " The submission is waiting for the admin review team again.";
  scheduleDeveloperNotice({
    to: developer.user.email,
    eventKey: `game-submission:${submission.id}:developer-reopen:${eventId}`,
    subject: `“${submission.title}” was returned to PlayThox review`,
    heading: "Your submission is back in the review queue",
    message: `You asked for “${submission.title}” to be reviewed again.${publicStateMessage}`,
    detail: submission.reviewer_notes,
    actionLabel: "View your developer dashboard",
    actionPath: "/developers/dashboard",
  });
  scheduleAdminNotice({
    eventKey: `game-submission:${submission.id}:admin-reopen:${eventId}`,
    subject: `Developer requested a re-review: “${submission.title}”`,
    heading: "A developer returned a submission to review",
    message: `${submission.developer_name} asked the review team to review “${submission.title}” again. Its status is pending.${submission.target_published_game_id || submission.released_at ? " Its public listing remains live; this status change does not unpublish it." : ""}`,
    detail: submission.reviewer_notes,
    actionLabel: "Open the admin review queue",
    actionPath: "/admin",
  });

  return developerJson({ submission: { id: submission.id, title: submission.title, status: submission.status } });
}
