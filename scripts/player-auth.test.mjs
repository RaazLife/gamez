import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const authUi = readFileSync(new URL("../src/components/player-auth.tsx", import.meta.url), "utf8");
const signupApi = readFileSync(new URL("../src/app/api/player/signup/route.ts", import.meta.url), "utf8");
const adminAuth = readFileSync(new URL("../src/lib/admin-auth.ts", import.meta.url), "utf8");
const adminLogin = readFileSync(new URL("../src/app/api/admin/login/route.ts", import.meta.url), "utf8");

test("player signup displays safe API errors instead of replacing them with a generic message", () => {
  assert.match(authUi, /if \(!response\.ok\)\s*\{\s*setMessage\(\{ tone: "error", text: result\.error \|\|/);
});

test("unconfirmed player accounts can request a new signup confirmation link", () => {
  assert.match(authUi, /client\.auth\.resend\(\{ type: "signup", email: normalizedEmail \}\)/);
  assert.match(authUi, /If an account is waiting for confirmation, a new link has been sent/);
  assert.match(authUi, /If you have not confirmed your email, you can request another link below/);
});

test("allowlisted addresses can use verified signup while admin access still requires verification and the allowlist", () => {
  assert.match(signupApi, /supabase\.auth\.signUp\(\{ email, password \}\)/);
  assert.doesNotMatch(signupApi, /getAdminEmails|not eligible for self-service sign-up/);
  assert.match(adminAuth, /!data\.user\.email_confirmed_at/);
  assert.match(adminAuth, /!isAdminEmail\(data\.user\.email\)/);
  assert.match(adminLogin, /!data\.user\.email_confirmed_at/);
});
