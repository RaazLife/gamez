"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import Link from "next/link";
import { X } from "lucide-react";
import { fetchJsonWithTimeout } from "@/lib/fetch-json-with-timeout";
import { getAccountSupabaseClient } from "@/lib/supabase-browser";
import type { SelfServiceRole } from "@/lib/account-types";

export type AccountRole = SelfServiceRole;
type AuthMode = "signin" | "signup";
type AuthMessage = { tone: "error" | "success"; text: string; href?: string; linkLabel?: string };

export type PlayerAuthContextValue = {
  role: AccountRole;
  client: ReturnType<typeof getAccountSupabaseClient>;
  user: User | null;
  authReady: boolean;
  openAuthDialog: (mode?: AuthMode) => void;
  signOut: () => Promise<boolean>;
};

type AccountAuthContextValue = PlayerAuthContextValue;

const AccountAuthContext = createContext<AccountAuthContextValue | null>(null);

async function checkAccountAccess(role: AccountRole) {
  const { response, body } = await fetchJsonWithTimeout(
    "/api/account/access",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role }),
      cache: "no-store",
    },
    { timeoutMs: 12_000, timeoutMessage: "Your account could not be checked in time. Check your connection and retry." },
  );
  return { response, result: (body ?? {}) as { error?: string } };
}

async function recordAccountLogin(role: AccountRole) {
  try {
    const response = await fetch("/api/account/activity", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role }),
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function AccountAuthProvider({ role, children }: { role: AccountRole; children: ReactNode }) {
  const client = useMemo(() => getAccountSupabaseClient(role), [role]);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!client);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [intendedUse, setIntendedUse] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<AuthMessage | null>(null);
  const [canResendConfirmation, setCanResendConfirmation] = useState(false);

  useEffect(() => {
    if (!client) return;
    const authClient = client;
    let active = true;
    let authEventReceived = false;
    let validationSequence = 0;

    async function validateSession(session: Session | null) {
      const currentSequence = ++validationSequence;
      if (!active) return;
      if (!session) {
        setUser(null);
        setAuthReady(true);
        return;
      }

      setAuthReady(false);
      setUser((current) => current?.id === session.user.id ? current : null);
      try {
        const { response } = await checkAccountAccess(role);
        if (!active || currentSequence !== validationSequence) return;
        if (response.status === 401 || response.status === 403) {
          await authClient.auth.signOut();
          if (active && currentSequence === validationSequence) setUser(null);
        } else {
          // Keep the local session available during a temporary role-service
          // outage; every protected API independently verifies the role.
          setUser(session.user);
        }
      } catch {
        if (active && currentSequence === validationSequence) setUser(session.user);
      } finally {
        if (active && currentSequence === validationSequence) setAuthReady(true);
      }
    }

    const { data: { subscription } } = authClient.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      void Promise.resolve().then(() => validateSession(session));
    });

    void authClient.auth.getSession().then(({ data }) => {
      if (!active || authEventReceived) return;
      void validateSession(data.session);
    }).catch(() => {
      if (active && !authEventReceived) setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client, role]);

  useEffect(() => {
    if (!dialogOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) setDialogOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, dialogOpen]);

  const openAuthDialog = useCallback((nextMode: AuthMode = "signin") => {
    if (!client) return;
    setMode(nextMode);
    setEmail("");
    setPassword("");
    setOrganizationName("");
    setWebsiteUrl("");
    setIntendedUse("");
    setMessage(null);
    setCanResendConfirmation(false);
    setDialogOpen(true);
  }, [client]);

  const signOut = useCallback(async () => {
    if (!client) return false;
    try {
      const { error } = await client.auth.signOut();
      return !error;
    } catch {
      return false;
    }
  }, [client]);

  async function resendConfirmationEmail() {
    if (!client || busy) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setMessage({ tone: "error", text: "Enter your email address first." });
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const { error } = await client.auth.resend({ type: "signup", email: normalizedEmail });
      if (error) throw error;
      setMessage({
        tone: "success",
        text: "If an account is waiting for confirmation, a new link has been sent. Check your inbox and spam folder.",
      });
    } catch {
      setMessage({ tone: "error", text: "Could not request a confirmation link right now. Please wait a few minutes and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (mode === "signup" && password.length < 8) {
      setMessage({ tone: "error", text: "Choose a password with at least 8 characters." });
      return;
    }
    if (password.length < 1 || password.length > 256) {
      setMessage({ tone: "error", text: "Enter a valid password." });
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      if (mode === "signup") {
        const endpoint = role === "developer"
          ? "/api/developers/signup"
          : role === "affiliate"
            ? "/api/affiliates/signup"
            : "/api/player/signup";
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: normalizedEmail,
            password,
            ...(role === "affiliate" ? { organizationName, websiteUrl, intendedUse } : {}),
          }),
          cache: "no-store",
        });
        const result = await response.json().catch(() => ({})) as {
          error?: string;
          role?: AccountRole | "admin";
          session?: { access_token: string; refresh_token: string } | null;
        };
        if (!response.ok) {
          setMessage({ tone: "error", text: result.error || "Could not create an account. Please try again." });
          return;
        }
        if (result.role === "admin") {
          setPassword("");
          setCanResendConfirmation(!result.session);
          setMessage({
            tone: "success",
            text: result.session
              ? "Your reviewer account is ready. Admin access is available only to confirmed allowlisted emails."
              : "Check your inbox for a confirmation link, then sign in with your allowlisted email.",
            href: "/admin",
            linkLabel: "Go to admin sign-in",
          });
          return;
        }
        if (result.session) {
          const { error } = await client.auth.setSession(result.session);
          if (error) throw error;
          const access = await checkAccountAccess(role);
          if (!access.response.ok) {
            await client.auth.signOut();
            setMessage({ tone: "error", text: access.result.error || "This email is not registered for the selected account type." });
            return;
          }
        }
        setPassword("");
        if (result.session) {
          setCanResendConfirmation(false);
          setDialogOpen(false);
        } else {
          setCanResendConfirmation(true);
          setMessage({
            tone: "success",
            text: role === "developer"
              ? "Check your inbox for a confirmation link, then sign in here. Your developer profile will still need admin approval."
              : role === "affiliate"
                ? "Check your inbox for a confirmation link. Your affiliate application is queued for admin review; the dashboard and API stay locked until approved. Player, developer, and admin access use separate accounts."
                : "Check your inbox for a confirmation link, then sign in as a player. Developer and admin access use separate accounts.",
          });
        }
      } else {
        const { error } = await client.auth.signInWithPassword({ email: normalizedEmail, password });
        if (error) {
          setCanResendConfirmation(true);
          setMessage({
            tone: "error",
            text: "Could not sign in with those details. If you have not confirmed your email, you can request another link below.",
          });
          return;
        }

        const access = await checkAccountAccess(role);
        if (!access.response.ok) {
          if (access.response.status === 401 || access.response.status === 403) await client.auth.signOut();
          setMessage({ tone: "error", text: access.result.error || "This email is not registered for the selected account type." });
          return;
        }
        const activityRecorded = await recordAccountLogin(role);
        setPassword("");
        setCanResendConfirmation(false);
        if (!activityRecorded) {
          setMessage({ tone: "error", text: "You are signed in, but your recent sign-in details could not be recorded. Your account remains active; sign out and sign in again later to retry." });
          return;
        }
        setDialogOpen(false);
      }
    } catch {
      setMessage({
        tone: "error",
        text: mode === "signin" ? "Could not sign in with those details." : "Could not create an account. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  const isDeveloper = role === "developer";
  const isAffiliate = role === "affiliate";
  const accountLabel = isDeveloper ? "Developer" : isAffiliate ? "Affiliate" : "Player";
  const value = useMemo<AccountAuthContextValue>(() => ({ role, client, user, authReady, openAuthDialog, signOut }), [
    authReady,
    client,
    openAuthDialog,
    role,
    signOut,
    user,
  ]);

  return (
    <AccountAuthContext.Provider value={value}>
      {children}
      {dialogOpen && (
        <div
          className="player-auth-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setDialogOpen(false);
          }}
        >
          <section className="player-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="account-auth-title">
            <button className="player-auth-close" type="button" onClick={() => setDialogOpen(false)} disabled={busy} aria-label="Close sign-in dialog">
              <X size={18} aria-hidden="true" />
            </button>
            <span className="player-auth-kicker">{accountLabel.toUpperCase()} ACCOUNT</span>
            <h2 id="account-auth-title">{mode === "signin" ? "Welcome back." : isDeveloper ? "Create your developer account." : isAffiliate ? "Create your affiliate account." : "Make it yours."}</h2>
            <p>{isDeveloper
              ? "Use this separate account for developer applications and game tools. Admin approval is still required before submitting games."
              : isAffiliate
                ? "Use this separate account to discover eligible PlayThox games and manage API keys. Player, developer, and admin access use separate accounts."
                : "Sync supported game saves with a player account. Developer and admin access use separate accounts; guest play stays available."}</p>
            <form className="player-auth-form" onSubmit={submitAccount}>
              <label>
                Email address
                <input type="email" name="email" autoComplete="email" autoFocus required maxLength={254} value={email} onChange={(event) => setEmail(event.currentTarget.value)} />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  required
                  minLength={mode === "signup" ? 8 : 1}
                  maxLength={256}
                  value={password}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                />
                {mode === "signup" && <small>At least 8 characters. Confirm your email to activate this account.</small>}
              </label>
              {isAffiliate && mode === "signup" && (
                <div className="player-auth-application-fields">
                  <strong>Affiliate application · reviewed by PlayThox admins</strong>
                  <label>
                    Platform, publisher, or organization name
                    <input type="text" name="organizationName" autoComplete="organization" required minLength={2} maxLength={100} value={organizationName} onChange={(event) => setOrganizationName(event.currentTarget.value)} />
                  </label>
                  <label>
                    Public website or creator profile
                    <input type="url" name="websiteUrl" autoComplete="url" inputMode="url" placeholder="https://example.com" required maxLength={2_048} value={websiteUrl} onChange={(event) => setWebsiteUrl(event.currentTarget.value)} />
                    <small>Use a public HTTPS site, publisher page, or creator profile.</small>
                  </label>
                  <label>
                    How will you use the catalog?
                    <textarea name="intendedUse" required minLength={20} maxLength={1_000} value={intendedUse} onChange={(event) => setIntendedUse(event.currentTarget.value)} placeholder="Tell us where you plan to feature games and how your audience will discover them." />
                  </label>
                  <small>Dashboard and API access are granted only after an admin approves this application.</small>
                </div>
              )}
              {message && <p className={`player-auth-message player-auth-message-${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}{message.href && <> <Link href={message.href}>{message.linkLabel ?? "Continue"}</Link></>}</p>}
              <button className="player-auth-submit" type="submit" disabled={busy || !authReady}>
                {busy ? "Please wait…" : mode === "signin" ? "Sign in" : isDeveloper ? "Create developer account" : isAffiliate ? "Create affiliate account" : "Create player account"}
              </button>
              <button
                className="player-auth-switch"
                type="button"
                disabled={busy}
                onClick={() => {
                  setMode((current) => current === "signin" ? "signup" : "signin");
                  setMessage(null);
                  setPassword("");
                  setCanResendConfirmation(false);
                }}
              >
                {mode === "signin"
                  ? `New ${isDeveloper ? "to developer tools" : isAffiliate ? "to PlayThox affiliates" : "to PlayThox"}? Create an account`
                  : "Already have an account? Sign in"}
              </button>
              {canResendConfirmation && (
                <button
                  className="player-auth-switch"
                  type="button"
                  onClick={() => void resendConfirmationEmail()}
                  disabled={busy || !email.trim()}
                >
                  Resend confirmation email
                </button>
              )}
            </form>
            <p className="player-auth-privacy">PlayThox does not store your password. Supabase handles authentication. {isAffiliate ? "We record sign-up and sign-in IP, approximate location, and browser details for account security; PlayThox admins can view these records." : "We record sign-up and sign-in IP, approximate location, and browser details for account security; you and PlayThox admins can view them."}</p>
          </section>
        </div>
      )}
    </AccountAuthContext.Provider>
  );
}

export function PlayerAuthProvider({ children }: { children: ReactNode }) {
  return <AccountAuthProvider role="player">{children}</AccountAuthProvider>;
}

export function DeveloperAuthProvider({ children }: { children: ReactNode }) {
  return <AccountAuthProvider role="developer">{children}</AccountAuthProvider>;
}

export function AffiliateAuthProvider({ children }: { children: ReactNode }) {
  return <AccountAuthProvider role="affiliate">{children}</AccountAuthProvider>;
}

export function useAccountAuth(expectedRole?: AccountRole) {
  const context = useContext(AccountAuthContext);
  if (!context) throw new Error("Account authentication must be used inside AccountAuthProvider.");
  if (expectedRole && context.role !== expectedRole) {
    throw new Error(`This component requires a ${expectedRole} account provider.`);
  }
  return context;
}

export function usePlayerAuth() {
  return useAccountAuth("player");
}

export function useDeveloperAuth() {
  return useAccountAuth("developer");
}

export function useAffiliateAuth() {
  return useAccountAuth("affiliate");
}
