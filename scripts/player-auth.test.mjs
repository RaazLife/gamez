import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const authUi = readFileSync(new URL("../src/components/player-auth.tsx", import.meta.url), "utf8");
const playerSignupRoute = readFileSync(new URL("../src/app/api/player/signup/route.ts", import.meta.url), "utf8");
const developerSignupRoute = readFileSync(new URL("../src/app/api/developers/signup/route.ts", import.meta.url), "utf8");
const signupService = readFileSync(new URL("../src/lib/account-signup.ts", import.meta.url), "utf8");
const accountAccess = readFileSync(new URL("../src/app/api/account/access/route.ts", import.meta.url), "utf8");
const adminAuth = readFileSync(new URL("../src/lib/admin-auth.ts", import.meta.url), "utf8");
const adminLogin = readFileSync(new URL("../src/app/api/admin/login/route.ts", import.meta.url), "utf8");

test("player signup displays safe API errors instead of replacing them with a generic message", () => {
  assert.match(authUi, /if \(!response\.ok\)\s*\{\s*setMessage\(\{ tone: "error", text: result\.error \|\|/);
});

test("unconfirmed role accounts can request a new signup confirmation link", () => {
  assert.match(authUi, /client\.auth\.resend\(\{ type: "signup", email: normalizedEmail \}\)/);
  assert.match(authUi, /If an account is waiting for confirmation, a new link has been sent/);
  assert.match(authUi, /If you have not confirmed your email, you can request another link below/);
});

test("player and developer signup routes assign one server-owned role and keep admin registration allowlisted", () => {
  assert.match(playerSignupRoute, /signUpGamezAccount\(request, "player"\)/);
  assert.match(developerSignupRoute, /signUpGamezAccount\(request, "developer"\)/);
  assert.match(signupService, /auth\.auth\.signUp\(\{ email, password \}\)/);
  assert.match(signupService, /const accountRole: GamezAccountRole = isAdminEmail\(email\) \? "admin" : role/);
  assert.match(signupService, /database\.from\("account_roles"\)\.insert\(\{ user_id: data\.user\.id, role: accountRole \}\)/);
  assert.match(authUi, /result\.role === "admin"/);
  assert.match(authUi, /href: "\/admin"/);
  assert.match(signupService, /isAdminEmail\(email\)/);
  assert.match(signupService, /identities\?\.length === 0/);
  assert.match(signupService, /auth\.admin\.deleteUser\(data\.user\.id\)/);
  assert.match(accountAccess, /ensureAccountRole\(database, data\.user, role\)/);
  assert.match(adminAuth, /!data\.user\.email_confirmed_at/);
  assert.match(adminAuth, /!isAdminEmail\(data\.user\.email\)/);
  assert.match(adminLogin, /!data\.user\.email_confirmed_at/);
});
