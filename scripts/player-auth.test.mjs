import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const authUi = readFileSync(new URL("../src/components/player-auth.tsx", import.meta.url), "utf8");

test("player signup displays safe API errors instead of replacing them with a generic message", () => {
  assert.match(authUi, /if \(!response\.ok\)\s*\{\s*setMessage\(\{ tone: "error", text: result\.error \|\|/);
});

test("unconfirmed player accounts can request a new signup confirmation link", () => {
  assert.match(authUi, /client\.auth\.resend\(\{ type: "signup", email: normalizedEmail \}\)/);
  assert.match(authUi, /If an account is waiting for confirmation, a new link has been sent/);
  assert.match(authUi, /If you have not confirmed your email, you can request another link below/);
});
