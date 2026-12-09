import { revalidateTag } from "next/cache";
import { adminJson, requireAdmin } from "@/lib/admin-auth";
import { safeGameLaunchUrl, safeHttpsUrl } from "@/lib/game-source";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://gamez-psi.vercel.app";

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

  const launchUrl = safeGameLaunchUrl(launchInput, siteOrigin);
  if (!launchUrl || isGamezOrigin(launchUrl, [siteOrigin, requestOrigin])) {
    return adminJson({ error: "Use a valid public HTTPS game URL on a separate host, not the Gamez site origin." }, 400);
  }

  const { data: submission, error: submissionError } = await reviewer.database
    .from("game_submissions")
    .select("id,title,developer_name,developer_url,genre,kicker,description,controls,cover_url,source_type,status")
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
  if (existing) return adminJson({ error: "This submission already has a publication record. Refresh the queue before continuing." }, 409);

  const developerUrl = submission.developer_url ? safeHttpsUrl(submission.developer_url) : null;
  const coverUrl = submission.cover_url ? safeHttpsUrl(submission.cover_url) : null;
  const { data: publishedGame, error: publishError } = await reviewer.database
    .from("published_games")
    .insert({
      source_submission_id: submission.id,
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
    if (publishError.code === "23505") {
      return adminJson({ error: "A game with that URL slug already exists, or this submission was already published. Refresh the queue and check the existing listing." }, 409);
    }
    return adminJson({ error: "Could not publish this game. Verify the publishing migration has been applied and try again." }, 503);
  }

  revalidateTag("published-games", { expire: 0 });
  return adminJson({ publishedGame });
}
