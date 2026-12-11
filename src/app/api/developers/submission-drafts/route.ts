import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { isGamezOrigin, safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import { siteUrl } from "@/lib/games";
import { getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;
const draftFields = "id,developer_user_id,kind,target_published_game_id,title,genre,kicker,description,controls,cover_url,source_type,build_method,source_url,build_object_path,uploaded_file_name,created_at,updated_at";

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, maxLength) : "";
}

function shapeDraft(draft: Record<string, unknown>) {
  return {
    id: draft.id,
    kind: draft.kind,
    targetPublishedGameId: draft.target_published_game_id,
    title: draft.title,
    genre: draft.genre,
    kicker: draft.kicker,
    description: draft.description,
    controls: draft.controls,
    coverUrl: draft.cover_url,
    sourceType: draft.source_type,
    buildMethod: draft.build_method,
    sourceUrl: draft.source_url,
    uploadedFileName: draft.uploaded_file_name,
    hasBuild: typeof draft.build_object_path === "string" && Boolean(draft.build_object_path),
    createdAt: draft.created_at,
    updatedAt: draft.updated_at,
  };
}

export async function GET(request: Request) {
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const url = new URL(request.url);
  const draftId = url.searchParams.get("id");
  const kind = url.searchParams.get("kind") || "submission";
  const targetGameId = url.searchParams.get("targetGameId");
  if (kind !== "submission" && kind !== "version_update") {
    return developerJson({ error: "Choose a valid developer draft type." }, 400);
  }
  if (draftId && !uuidPattern.test(draftId)) return developerJson({ error: "Invalid draft reference." }, 400);
  if (targetGameId && !uuidPattern.test(targetGameId)) return developerJson({ error: "Invalid game reference." }, 400);

  const baseQuery = developer.database
    .from("developer_game_drafts")
    .select(draftFields)
    .eq("developer_user_id", developer.user.id);

  if (draftId) {
    const { data, error } = await baseQuery.eq("id", draftId).maybeSingle();
    if (error) return developerJson({ error: "Could not load your saved drafts. Apply the latest PlayThox database migration and retry." }, 503);
    if (!data) return developerJson({ error: "This draft is not available in your developer account." }, 404);
    return developerJson({ draft: shapeDraft(data as Record<string, unknown>) });
  }

  let listQuery = baseQuery.eq("kind", kind).order("updated_at", { ascending: false }).limit(50);
  if (targetGameId) listQuery = listQuery.eq("target_published_game_id", targetGameId);
  const { data, error } = await listQuery;
  if (error) return developerJson({ error: "Could not load your saved drafts. Apply the latest PlayThox database migration and retry." }, 503);

  return developerJson({ drafts: (data ?? []).map((draft) => shapeDraft(draft as Record<string, unknown>)) });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Send a valid draft." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return developerJson({ error: "Send a valid draft." }, 400);
  const values = body as Record<string, unknown>;
  const draftId = typeof values.id === "string" ? values.id : "";
  const kind = values.kind;
  const targetGameId = typeof values.targetPublishedGameId === "string" ? values.targetPublishedGameId : "";
  const sourceType = values.sourceType;
  const buildMethod = values.buildMethod;
  const requestedPath = typeof values.buildObjectPath === "string" ? values.buildObjectPath.trim() : "";
  const reuseExistingBuild = values.reuseExistingBuild === true;

  if ((draftId && !uuidPattern.test(draftId)) || (kind !== "submission" && kind !== "version_update")) {
    return developerJson({ error: "Choose a valid draft and game type." }, 400);
  }
  if (kind === "version_update" && !uuidPattern.test(targetGameId)) return developerJson({ error: "Choose a live game for this version draft." }, 400);
  if (kind === "submission" && targetGameId) return developerJson({ error: "A new-game draft cannot target an existing listing." }, 400);
  if ((sourceType !== "hosted" && sourceType !== "uploaded") ||
    (sourceType === "hosted" && buildMethod !== "hosted_url") ||
    (sourceType === "uploaded" && buildMethod !== "code_editor" && buildMethod !== "zip_upload")) {
    return developerJson({ error: "Choose a valid hosted or uploaded build type." }, 400);
  }

  let game: Record<string, unknown> | null = null;
  if (kind === "version_update") {
    const { data: gameRow, error: gameError } = await developer.database
      .from("published_games")
      .select("id,title,genre,kicker,description,controls,cover_url,developer_name,developer_url")
      .eq("id", targetGameId)
      .eq("developer_user_id", developer.user.id)
      .eq("is_published", true)
      .eq("license_status", "signed")
      .is("archived_at", null)
      .maybeSingle();
    if (gameError) return developerJson({ error: "Could not verify ownership of this live game." }, 503);
    if (!gameRow) return developerJson({ error: "Only a live, signed game in your developer account can have a version draft." }, 404);
    game = gameRow as Record<string, unknown>;
  }

  let existingQuery = developer.database
    .from("developer_game_drafts")
    .select(draftFields)
    .eq("developer_user_id", developer.user.id);
  if (draftId) {
    existingQuery = existingQuery.eq("id", draftId);
  } else if (kind === "version_update") {
    existingQuery = existingQuery.eq("kind", kind).eq("target_published_game_id", targetGameId);
  } else {
    existingQuery = existingQuery.eq("id", "00000000-0000-0000-0000-000000000000");
  }
  const { data: existingRow, error: existingError } = await existingQuery.maybeSingle();
  if (existingError) return developerJson({ error: "Could not load the existing draft before saving." }, 503);
  if (draftId && !existingRow) return developerJson({ error: "This draft is not available in your developer account." }, 404);
  if (existingRow && existingRow.kind !== kind) return developerJson({ error: "This draft does not match the selected draft type." }, 409);
  if (existingRow && kind === "version_update" && existingRow.target_published_game_id !== targetGameId) {
    return developerJson({ error: "This draft belongs to a different game." }, 409);
  }
  if (!existingRow && kind === "submission") {
    const { count, error: countError } = await developer.database
      .from("developer_game_drafts")
      .select("id", { count: "exact", head: true })
      .eq("developer_user_id", developer.user.id)
      .eq("kind", "submission");
    if (countError) return developerJson({ error: "Could not check your saved draft limit." }, 503);
    if ((count ?? 0) >= 50) return developerJson({ error: "You have 50 saved drafts. Delete one before creating another." }, 409);
  }

  const title = kind === "version_update" ? String(game?.title ?? "") : cleanText(values.title, 80);
  const genre = kind === "version_update" ? String(game?.genre ?? "") : cleanText(values.genre, 40);
  const kicker = kind === "version_update" ? String(game?.kicker ?? "") : cleanText(values.kicker, 110);
  const description = kind === "version_update" ? String(game?.description ?? "") : cleanText(values.description, 240);
  const controls = kind === "version_update" ? String(game?.controls ?? "") : cleanText(values.controls, 120);
  const coverUrlInput = kind === "version_update" ? String(game?.cover_url ?? "") : cleanText(values.coverUrl, 2048);
  const coverUrl = coverUrlInput ? safeHttpsUrl(coverUrlInput) : null;
  if (coverUrlInput && !coverUrl) return developerJson({ error: "Artwork must use a public HTTPS URL." }, 400);

  const sourceUrlInput = typeof values.sourceUrl === "string" ? values.sourceUrl.trim() : "";
  let sourceUrl: string | null = null;
  if (sourceType === "hosted" && sourceUrlInput) {
    let knownOrigins: string[];
    try {
      knownOrigins = [new URL(siteUrl).origin, new URL(request.url).origin];
    } catch {
      return developerJson({ error: "The PlayThox site URL is not configured safely." }, 503);
    }
    sourceUrl = safeGameLaunchUrl(sourceUrlInput, knownOrigins[0]);
    if (!sourceUrl || isGamezOrigin(sourceUrl, knownOrigins)) {
      return developerJson({ error: "Use a public HTTPS URL on a host separate from PlayThox." }, 400);
    }
  }
  if (sourceType === "hosted" && requestedPath) return developerJson({ error: "Hosted drafts cannot include an uploaded ZIP path." }, 400);

  const oldPath = typeof existingRow?.build_object_path === "string" ? existingRow.build_object_path : "";
  let buildObjectPath: string | null = null;
  let uploadedFileName: string | null = null;
  let newUploadTicketId = "";
  if (sourceType === "uploaded") {
    if (requestedPath) {
      if (!incomingZipPattern.test(requestedPath)) return developerJson({ error: "The uploaded draft could not be verified. Upload it again." }, 400);
      if (requestedPath === oldPath) {
        buildObjectPath = oldPath;
        uploadedFileName = typeof existingRow?.uploaded_file_name === "string" ? existingRow.uploaded_file_name : null;
      } else {
        const { data: ticket, error: ticketError } = await developer.database
          .from("game_submission_upload_tickets")
          .select("id,original_file_name,expires_at,used_at")
          .eq("object_path", requestedPath)
          .eq("developer_user_id", developer.user.id)
          .maybeSingle();
        if (ticketError || !ticket || ticket.used_at || Date.parse(ticket.expires_at) <= Date.now()) {
          return developerJson({ error: "The draft upload link expired. Save the ZIP again." }, 400);
        }
        const [folder, fileName] = requestedPath.split("/");
        const { data: objects, error: listError } = await developer.database.storage.from(getSubmissionBucket()).list(folder, { search: fileName });
        if (listError || !objects?.some((object) => object.name === fileName)) {
          return developerJson({ error: "The ZIP has not finished uploading. Please retry saving the draft." }, 400);
        }
        buildObjectPath = requestedPath;
        uploadedFileName = ticket.original_file_name;
        newUploadTicketId = ticket.id;
      }
    } else if (reuseExistingBuild && oldPath) {
      buildObjectPath = oldPath;
      uploadedFileName = typeof existingRow?.uploaded_file_name === "string" ? existingRow.uploaded_file_name : null;
    }
  }

  const now = new Date().toISOString();
  const rowValues = {
    kind,
    target_published_game_id: kind === "version_update" ? targetGameId : null,
    title,
    genre,
    kicker,
    description,
    controls,
    cover_url: coverUrl,
    source_type: sourceType,
    build_method: buildMethod,
    source_url: sourceType === "hosted" ? sourceUrl : null,
    build_object_path: buildObjectPath,
    uploaded_file_name: uploadedFileName,
    updated_at: now,
  };

  const result = existingRow
    ? await developer.database
      .from("developer_game_drafts")
      .update(rowValues)
      .eq("id", existingRow.id)
      .eq("developer_user_id", developer.user.id)
      .select(draftFields)
      .maybeSingle()
    : await developer.database
      .from("developer_game_drafts")
      .insert({ developer_user_id: developer.user.id, ...rowValues, created_at: now })
      .select(draftFields)
      .maybeSingle();

  if (result.error || !result.data) {
    if (newUploadTicketId && requestedPath) {
      await developer.database.storage.from(getSubmissionBucket()).remove([requestedPath]);
      await developer.database.from("game_submission_upload_tickets").delete().eq("id", newUploadTicketId).eq("developer_user_id", developer.user.id);
    }
    if (result.error?.code === "23505") return developerJson({ error: "A version draft already exists for this game. Refresh the draft and retry." }, 409);
    return developerJson({ error: "Could not save this draft. Apply the latest PlayThox database migration and retry." }, 503);
  }

  if (oldPath && oldPath !== buildObjectPath) {
    await developer.database.storage.from(getSubmissionBucket()).remove([oldPath]);
    await developer.database.from("game_submission_upload_tickets").delete().eq("object_path", oldPath).eq("developer_user_id", developer.user.id);
  }

  return developerJson({ draft: shapeDraft(result.data as Record<string, unknown>) }, existingRow ? 200 : 201);
}
