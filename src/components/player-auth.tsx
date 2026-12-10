"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { X } from "lucide-react";
import { getPlayerSupabaseClient } from "@/lib/supabase-browser";

type AuthMode = "signin" | "signup";
type AuthMessage = { tone: "error" | "success"; text: string };

export type PlayerAuthContextValue = {
  client: ReturnType<typeof getPlayerSupabaseClient>;
  user: User | null;
  authReady: boolean;
  openAuthDialog: (mode?: AuthMode) => void;
  signOut: () => Promise<boolean>;
};

const PlayerAuthContext = createContext<PlayerAuthContextValue | null>(null);

export function PlayerAuthProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => getPlayerSupabaseClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!client);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<AuthMessage | null>(null);
  const [canResendConfirmation, setCanResendConfirmation] = useState(false);

  useEffect(() => {
    if (!client) return;
    let active = true;
    let authEventReceived = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      if (!active) return;
      setUser(session?.user ?? null);
      setAuthReady(true);
    });

    void client.auth.getSession().then(({ data }) => {
      if (!active || authEventReceived) return;
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    }).catch(() => {
      if (active && !authEventReceived) setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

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
        const response = await fetch("/api/player/signup", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: normalizedEmail, password }),
          cache: "no-store",
        });
        const result = await response.json().catch(() => ({})) as {
          error?: string;
          session?: { access_token: string; refresh_token: string } | null;
        };
        if (!response.ok) {
          setMessage({ tone: "error", text: result.error || "Could not create an account. Please try again." });
          return;
        }
        if (result.session) {
          const { error } = await client.auth.setSession(result.session);
          if (error) throw error;
        }
        setPassword("");
        if (result.session) {
          setCanResendConfirmation(false);
          setDialogOpen(false);
        } else {
          setCanResendConfirmation(true);
          setMessage({ tone: "success", text: "Check your inbox for a confirmation link, then sign in. Guest play stays available." });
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
        setPassword("");
        setCanResendConfirmation(false);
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

  const value = useMemo<PlayerAuthContextValue>(() => ({ client, user, authReady, openAuthDialog, signOut }), [
    authReady,
    client,
    openAuthDialog,
    signOut,
    user,
  ]);

  return (
    <PlayerAuthContext.Provider value={value}>
      {children}
      {dialogOpen && (
        <div
          className="player-auth-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setDialogOpen(false);
          }}
        >
          <section className="player-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="player-auth-title">
            <button className="player-auth-close" type="button" onClick={() => setDialogOpen(false)} disabled={busy} aria-label="Close sign-in dialog">
              <X size={18} aria-hidden="true" />
            </button>
            <span className="player-auth-kicker">GAMEZ ACCOUNT</span>
            <h2 id="player-auth-title">{mode === "signin" ? "Welcome back." : "Make it yours."}</h2>
            <p>Sync supported game saves and use verified developer tools. You can always play as a guest.</p>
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
                {mode === "signup" && <small>At least 8 characters. Email confirmation may be required.</small>}
              </label>
              {message && <p className={`player-auth-message player-auth-message-${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
              <button className="player-auth-submit" type="submit" disabled={busy || !authReady}>
                {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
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
                {mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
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
            <p className="player-auth-privacy">Gamez does not store your password. Authentication and account security are handled by Supabase.</p>
          </section>
        </div>
      )}
    </PlayerAuthContext.Provider>
  );
}

export function usePlayerAuth() {
  const context = useContext(PlayerAuthContext);
  if (!context) throw new Error("usePlayerAuth must be used inside PlayerAuthProvider.");
  return context;
}
