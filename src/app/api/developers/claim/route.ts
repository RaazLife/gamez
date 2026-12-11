import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return developerJson({ error: "Request origin could not be verified." }, 403);
  }

  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const email = developer.user.email.toLowerCase();
  const [unclaimedResult, ownedResult] = await Promise.all([
    developer.database
      .from("game_submissions")
      .select("id")
      .eq("developer_email", email)
      .is("developer_user_id", null)
      .order("id", { ascending: true })
      .limit(500),
    developer.database
      .from("game_submissions")
      .select("id")
      .eq("developer_email", email)
      .eq("developer_user_id", developer.user.id)
      .order("id", { ascending: true })
      .limit(500),
  ]);

  if (unclaimedResult.error || ownedResult.error) {
    return developerJson({ error: "Could not check for older submissions tied to this verified email." }, 503);
  }

  const unclaimedIds = (unclaimedResult.data ?? [])
    .map((submission) => submission.id)
    .filter((id): id is string => typeof id === "string");
  let claimedIds: string[] = [];
  if (unclaimedIds.length > 0) {
    const { data: claimedSubmissions, error: claimSubmissionsError } = await developer.database
      .from("game_submissions")
      .update({ developer_user_id: developer.user.id })
      .in("id", unclaimedIds)
      .is("developer_user_id", null)
      .select("id");

    if (claimSubmissionsError) {
      return developerJson({ error: "Could not associate those older submissions with this account." }, 503);
    }
    claimedIds = (claimedSubmissions ?? [])
      .map((submission) => submission.id)
      .filter((id): id is string => typeof id === "string");
  }

  // Include records already linked to this account so a retry can finish the
  // published-game link if a previous request stopped after claiming submissions.
  const submissionIds = Array.from(new Set([
    ...(ownedResult.data ?? []).map((submission) => submission.id),
    ...claimedIds,
  ].filter((id): id is string => typeof id === "string")));
  if (submissionIds.length === 0) return developerJson({ claimedSubmissions: 0, claimedGames: 0 });

  const { data: claimedGames, error: claimGamesError } = await developer.database
    .from("published_games")
    .update({ developer_user_id: developer.user.id })
    .in("source_submission_id", submissionIds)
    .is("developer_user_id", null)
    .eq("is_published", true)
    .eq("license_status", "signed")
    .select("id");

  if (claimGamesError) {
    return developerJson({ error: "Older submissions were linked, but PlayThox could not finish claiming their published listings. Retry from the developer area." }, 503);
  }

  return developerJson({
    claimedSubmissions: claimedIds.length,
    claimedGames: claimedGames?.length ?? 0,
  });
}
