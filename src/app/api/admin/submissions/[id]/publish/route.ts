import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { extractGameBuild, GameBuildArchiveError } from "@/lib/game-build-archive";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import { getGameBuildBucket, getMaximumZipBytes, getSubmissionBucket } from "@/lib/supabase-admin";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const incomingZipPattern = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://gamez-psi.vercel.app";
const uploadConcurrency = 4;

function isGamezOrigin(origin: string, knownOrigins: string[]) {
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return knownOrigins.some((knownOrigin) => {
      const knownHost = new URL(knownOrigin).hostname.toLowerCase();
      return hostname === knownHost || hostname.endsWith(`.${knownHost}`);
    });
  } catch {
    return true;
  }
}

function validSignedDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value && value <= new Date().toISOString().slice(0, 10);
}

type AdminDatabase = SupabaseClient;

async function isPublicGameBuildBucket(database: AdminDatabase, bucket: string) {
  if (bucket === getSubmissionBucket()) return false;
  try {
    const { data, error } = await database.storage.getBucket(bucket);
    return !error && data.public;
  } catch {
    return false;
  }
}

async function removeBuildObjects(database: AdminDatabase, bucket: string, paths: string[]) {
  if (paths.length === 0) return;
  try {
    const { error } = await database.storage.from(bucket).remove(paths);
    if (error) console.error("Could not clean up an unpublished static game build.", error.message);
  } catch {
    console.error("Could not clean up an unpublished static game build after a storage request failed.");
  }
}

async function uploadStaticBuild(database: AdminDatabase, bucket: string, releasePrefix: string, files: ReturnType<typeof extractGameBuild>) {
  const objectPaths = new Array<string>(files.length);
  let nextIndex = 0;
  let uploadFailed = false;

  async function worker() {
    while (!uploadFailed) {
      const index = nextIndex++;
      if (index >= files.length) return;
      const file = files[index];
      const objectPath = `${releasePrefix}/${file.path}`;
      objectPaths[index] = objectPath;
      try {
        const { error } = await database.storage.from(bucket).upload(objectPath, file.data, {
          cacheControl: "31536000",
          contentType: file.contentType,
          upsert: false,
        });
        if (error) {
          uploadFailed = true;
          return;
        }
      } catch {
        uploadFailed = true;
        return;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(uploadConcurrency, files.length) }, () => worker()));
  if (uploadFailed) {
    await removeBuildObjects(database, bucket, objectPaths.filter(Boolean));
    throw new Error("The validated game files could not be deployed to static hosting.");
  }

  try {
    const launchUrl = database.storage.from(bucket).getPublicUrl(`${releasePrefix}/index.html`).data.publicUrl;
    return { bucket, objectPaths, launchUrl };
  } catch {
    await removeBuildObjects(database, bucket, objectPaths.filter(Boolean));
    throw new Error("The validated build URL could not be created.");
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }

  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  const { id } = await context.params;
  if (!uuidPattern.test(id)) return adminJson({ error: "Invalid submission reference." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Send a complete publishing record." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Send a complete publishing record." }, 400);
  }

  const values = body as Record<string, unknown>;
  const slug = typeof values.slug === "string" ? values.slug.trim().toLowerCase() : "";
  const launchInput = typeof values.launchUrl === "string" ? values.launchUrl.trim() : "";
  const agreementReference = typeof values.agreementReference === "string" ? values.agreementReference.trim() : "";
  const agreementSignedAt = values.agreementSignedAt;
  const hostingNotes = typeof values.hostingNotes === "string" ? values.hostingNotes.trim() : "";

  if (!slugPattern.test(slug) || slug.length > 80) {
    return adminJson({ error: "Choose a URL slug using lowercase letters, numbers, and single hyphens." }, 400);
  }
  if (agreementReference.length < 3 || agreementReference.length > 120 || /^https?:\/\//i.test(agreementReference)) {
    return adminJson({ error: "Enter an internal agreement record ID or name, not a public document link." }, 400);
  }
  if (!validSignedDate(agreementSignedAt)) {
    return adminJson({ error: "Enter a valid agreement signing date that is not in the future." }, 400);
  }
  if (hostingNotes.length < 20 || hostingNotes.length > 1000) {
    return adminJson({ error: "Record at least 20 characters of hosting and safety review notes." }, 400);
  }
  if (values.agreementConfirmed !== true || values.hostingConfirmed !== true) {
    return adminJson({ error: "Confirm the signed agreement and independently verified safe hosting before publishing." }, 400);
  }

  let siteOrigin: string;
  let requestOrigin: string;
  try {
    siteOrigin = new URL(siteUrl).origin;
    requestOrigin = new URL(request.url).origin;
  } catch {
    return adminJson({ error: "The Gamez site URL is not configured safely." }, 503);
  }

  const { data: submission, error: submissionError } = await reviewer.database
    .from("game_submissions")
    .select("id,title,developer_name,developer_email,developer_user_id,developer_url,genre,kicker,description,controls,cover_url,source_type,source_url,build_object_path,status")
    .eq("id", id)
    .maybeSingle();

  if (submissionError) return adminJson({ error: "Could not verify the submission before publishing." }, 503);
  if (!submission) return adminJson({ error: "This submission could not be found." }, 404);
  if (submission.status !== "approved") {
    return adminJson({ error: "Only an approved submission can be published. Approval and publication are separate steps." }, 409);
  }

  const { data: existing, error: existingError } = await reviewer.database
    .from("published_games")
    .select("slug,is_published,license_status")
    .eq("source_submission_id", id)
    .maybeSingle();
  if (existingError) return adminJson({ error: "Could not verify whether this submission has already been published." }, 503);
  if (existing) return adminJson({ error: "This submission already has a publication record. Refresh the queue and check the existing listing." }, 409);

  const { data: slugOwner, error: slugError } = await reviewer.database
    .from("published_games")
    .select("slug")
    .eq("slug", slug)
    .maybeSingle();
  if (slugError) return adminJson({ error: "Could not verify whether that public URL slug is available." }, 503);
  if (slugOwner) return adminJson({ error: "A game with that URL slug already exists. Choose another slug." }, 409);

  const developerUrl = submission.developer_url ? safeHttpsUrl(submission.developer_url) : null;
  const coverUrl = submission.cover_url ? safeHttpsUrl(submission.cover_url) : null;
  let launchUrl: string;
  let uploadedBuild: { bucket: string; objectPaths: string[] } | null = null;

  if (submission.source_type === "hosted") {
    launchUrl = safeGameLaunchUrl(launchInput, siteOrigin) ?? "";
    if (!launchUrl || isGamezOrigin(launchUrl, [siteOrigin, requestOrigin])) {
      return adminJson({ error: "Use a valid public HTTPS game URL on a separate host, not the Gamez site origin." }, 400);
    }
  } else {
    if (submission.source_type !== "uploaded") {
      return adminJson({ error: "This submission has an unsupported game source." }, 409);
    }
    // For uploaded builds, the ZIP is authoritative; any stale launchUrl value is intentionally ignored.
    const buildBucket = getGameBuildBucket();
    if (!(await isPublicGameBuildBucket(reviewer.database, buildBucket))) {
      return adminJson({ error: "The separate public static game host is not configured safely." }, 503);
    }
    if (!submission.build_object_path || !incomingZipPattern.test(submission.build_object_path)) {
      return adminJson({ error: "The approved submission does not have a valid private ZIP build." }, 409);
    }

    const { data: zipBlob, error: downloadError } = await reviewer.database
      .storage
      .from(getSubmissionBucket())
      .download(submission.build_object_path);
    if (downloadError || !zipBlob) return adminJson({ error: "The private ZIP could not be retrieved for safe deployment." }, 503);
    if (zipBlob.size < 1 || zipBlob.size > getMaximumZipBytes()) {
      return adminJson({ error: "The uploaded ZIP is empty or exceeds the configured upload limit." }, 400);
    }

    let files: ReturnType<typeof extractGameBuild>;
    try {
      files = extractGameBuild(new Uint8Array(await zipBlob.arrayBuffer()));
    } catch (error) {
      if (error instanceof GameBuildArchiveError) return adminJson({ error: error.message }, 400);
      return adminJson({ error: "The ZIP could not be validated. Download it and replace it with a clean HTML5 archive." }, 400);
    }

    const releasePrefix = `releases/${randomUUID()}`;
    try {
      const deployed = await uploadStaticBuild(reviewer.database, buildBucket, releasePrefix, files);
      const safeLaunchUrl = safeGameLaunchUrl(deployed.launchUrl, siteOrigin);
      if (!safeLaunchUrl || isGamezOrigin(safeLaunchUrl, [siteOrigin, requestOrigin])) {
        await removeBuildObjects(reviewer.database, deployed.bucket, deployed.objectPaths);
        return adminJson({ error: "The configured static game host is not a safe HTTPS origin separate from Gamez." }, 503);
      }
      launchUrl = safeLaunchUrl;
      uploadedBuild = { bucket: deployed.bucket, objectPaths: deployed.objectPaths };
    } catch {
      return adminJson({ error: "The validated ZIP could not be deployed. No public listing was created; retry after checking static game hosting." }, 503);
    }
  }

  const { data: publishedGame, error: publishError } = await reviewer.database
    .from("published_games")
    .insert({
      source_submission_id: submission.id,
      developer_user_id: submission.developer_user_id,
      slug,
      title: submission.title,
      genre: submission.genre,
      kicker: submission.kicker,
      description: submission.description,
      long_description: submission.description,
      source_type: submission.source_type,
      launch_url: launchUrl,
      developer_name: submission.developer_name,
      developer_url: developerUrl,
      cover_url: coverUrl,
      controls: submission.controls,
      license_status: "signed",
      agreement_reference: agreementReference,
      agreement_signed_at: agreementSignedAt,
      hosting_verified_at: new Date().toISOString(),
      hosting_verified_by: reviewer.user.email,
      hosting_notes: hostingNotes,
      is_published: true,
    })
    .select("id,slug,title,is_published,license_status,agreement_signed_at,hosting_verified_at")
    .single();

  if (publishError) {
    if (uploadedBuild) await removeBuildObjects(reviewer.database, uploadedBuild.bucket, uploadedBuild.objectPaths);
    if (publishError.code === "23505") {
      return adminJson({ error: "A game with that URL slug already exists, or this submission was already published. Refresh the queue and check the existing listing." }, 409);
    }
    return adminJson({ error: "Could not publish this game. Verify the publishing migration has been applied and try again." }, 503);
  }

  revalidateTag("published-games", { expire: 0 });
  return adminJson({ publishedGame });
}
