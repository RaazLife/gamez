import { createDeveloperApiKey, type DeveloperApiKeyType } from "@/lib/developer-api-keys";
import { developerJson, requireApprovedDeveloperAccount } from "@/lib/developer-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requestHasSameOrigin(request)) return developerJson({ error: "Request origin could not be verified." }, 403);
  const developer = await requireApprovedDeveloperAccount();
  if (!developer.ok) return developerJson({ error: developer.error }, developer.status);

  const { id } = await context.params;
  if (!idPattern.test(id)) return developerJson({ error: "Integration not found." }, 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return developerJson({ error: "Choose which integration key to rotate." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return developerJson({ error: "Choose which integration key to rotate." }, 400);
  }
  const keyType = (body as Record<string, unknown>).type;
  if (keyType !== "publishable" && keyType !== "secret") {
    return developerJson({ error: "Choose a publishable or server-secret key." }, 400);
  }

  const generatedKey = createDeveloperApiKey(keyType as DeveloperApiKeyType);
  const { data, error } = await developer.database.rpc("rotate_developer_api_key", {
    p_integration_id: id,
    p_owner_user_id: developer.user.id,
    p_key_type: generatedKey.keyType,
    p_key_hash: generatedKey.keyHash,
    p_key_prefix: generatedKey.keyPrefix,
  });
  if (error) {
    if (error.code === "P0002") return developerJson({ error: "Integration not found or already revoked." }, 404);
    if (error.code === "22023") return developerJson({ error: "This key request is invalid." }, 400);
    return developerJson({ error: "Could not rotate this key. Apply the latest PlayThox migration and retry." }, 503);
  }

  const savedKey = Array.isArray(data) ? data[0] as Record<string, unknown> | undefined : undefined;
  if (!savedKey || typeof savedKey.id !== "string") return developerJson({ error: "The replacement key could not be confirmed. Please refresh before retrying." }, 503);

  return developerJson({
    key: {
      id: savedKey.id,
      type: savedKey.key_type,
      prefix: savedKey.key_prefix,
      createdAt: savedKey.created_at,
      token: generatedKey.token,
    },
    notice: "The previous key of this type is revoked. Copy this replacement now; its full value is shown only once.",
  }, 201);
}
