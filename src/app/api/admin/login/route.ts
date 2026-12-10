import { adminJson, createAdminAuthClient, getAdminEmails, isAdminEmail } from "@/lib/admin-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) {
    return adminJson({ error: "Request origin could not be verified." }, 403);
  }
  if (getAdminEmails().size === 0) {
    return adminJson({ error: "Admin access is not configured yet." }, 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return adminJson({ error: "Enter your reviewer email and password." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return adminJson({ error: "Enter your reviewer email and password." }, 400);
  }

  const credentials = body as Record<string, unknown>;
  const email = typeof credentials.email === "string" ? credentials.email.trim().toLowerCase() : "";
  const password = typeof credentials.password === "string" ? credentials.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 1 || password.length > 256) {
    return adminJson({ error: "Enter your reviewer email and password." }, 400);
  }
  if (!isAdminEmail(email)) {
    return adminJson({ error: "This account is not on the reviewer allowlist." }, 403);
  }

  const supabase = await createAdminAuthClient();
  if (!supabase) {
    return adminJson({ error: "Admin authentication is not configured yet." }, 503);
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user || !data.user.email_confirmed_at || !isAdminEmail(data.user.email)) {
    return adminJson({ error: "Unable to sign in with those credentials." }, 401);
  }

  return adminJson({ ok: true });
}
