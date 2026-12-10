import { adminJson, requireAdmin } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const reviewer = await requireAdmin();
  if (!reviewer.ok) return adminJson({ error: reviewer.error }, reviewer.status);

  return adminJson({
    account: {
      id: reviewer.user.id,
      role: "admin",
      email: reviewer.user.email ?? null,
      emailConfirmedAt: reviewer.user.email_confirmed_at ?? null,
      createdAt: reviewer.user.created_at ?? null,
      lastSignInAt: reviewer.user.last_sign_in_at ?? null,
    },
  });
}
