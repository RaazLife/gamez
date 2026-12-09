import { adminJson, createAdminAuthClient } from "@/lib/admin-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }

  const supabase = await createAdminAuthClient();
  if (supabase) {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) return adminJson({ error: "Could not end the reviewer session. Please retry." }, 503);
  }

  return adminJson({ ok: true });
}
