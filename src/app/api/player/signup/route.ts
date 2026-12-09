import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAdminEmails } from "@/lib/admin-auth";
import { requestHasSameOrigin } from "@/lib/turnstile-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const responseHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: "Request origin could not be verified." }, 403);

  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!projectUrl || !anonKey) return json({ error: "Player accounts are not configured yet." }, 503);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Enter a valid email and password." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Enter a valid email and password." }, 400);
  }

  const values = body as Record<string, unknown>;
  const email = typeof values.email === "string" ? values.email.trim().toLowerCase() : "";
  const password = typeof values.password === "string" ? values.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 256) {
    return json({ error: "Enter a valid email and a password with at least 8 characters." }, 400);
  }

  if (getAdminEmails().has(email)) {
    return json({ error: "This address is not eligible for self-service sign-up. Contact Gamez support." }, 403);
  }

  try {
    const supabase = createClient(projectUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return json({ error: "Could not create an account. Check the email and try again." }, 400);

    return json({
      session: data.session
        ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
        : null,
    }, 200);
  } catch {
    return json({ error: "Could not reach the account service. Please try again." }, 503);
  }
}
