"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Activity, ArrowUpRight, Flame, Gamepad2, LayoutDashboard, LogOut, Save, ShieldCheck, Trophy, UserRound } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { SiteHeader } from "@/components/site-header";
import { usePlayerAuth } from "@/components/player-auth";

type DashboardSection = "overview" | "leaderboard" | "streaks";
type NavigationItem = {
  id: string;
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
};

const playNavigation: NavigationItem[] = [
  { id: "overview", label: "Overview", href: "/account", icon: LayoutDashboard },
  { id: "leaderboard", label: "Leaderboard", href: "/leaderboard", icon: Trophy },
  { id: "streaks", label: "Play streaks", href: "/streaks", icon: Flame },
];

const accountNavigation: NavigationItem[] = [
  { id: "activity", label: "Activity", href: "/account#player-game-activity", icon: Activity },
  { id: "saves", label: "Saved progress", href: "/account#player-saved-progress", icon: Save },
  { id: "profile", label: "Profile", href: "/account#player-profile-editor", icon: UserRound },
  { id: "security", label: "Security", href: "/account#player-account-security", icon: ShieldCheck },
];

const signedOutAccountNavigation: NavigationItem[] = [
  { id: "account", label: "Player account", href: "/account", icon: UserRound },
];

type PlayerDashboardFrameProps = {
  active: DashboardSection;
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
};

export function PlayerDashboardFrame({ active, eyebrow, title, description, children }: PlayerDashboardFrameProps) {
  const pathname = usePathname();
  const { client, user, authReady, openAuthDialog, signOut } = usePlayerAuth();
  const [hash, setHash] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    const syncHash = () => setHash(window.location.hash);
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [pathname]);

  async function handleSignOut() {
    if (!user || signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      if (!await signOut()) setSignOutError("Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  function isActive(item: NavigationItem) {
    const [itemPath, itemHash] = item.href.split("#");
    if (pathname !== itemPath) return false;
    if (itemHash) return hash === `#${itemHash}`;
    return (item.id === active || (item.id === "account" && active === "overview")) && !hash;
  }

  const navigationLink = (item: NavigationItem) => {
    const Icon = item.icon;
    const selected = isActive(item);
    return (
      <Link
        key={item.id}
        className={`player-dashboard-nav-link${selected ? " is-active" : ""}`}
        href={item.href}
        aria-current={selected ? (item.href.includes("#") ? "location" : "page") : undefined}
      >
        <Icon size={16} aria-hidden="true" />
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <>
      <SiteHeader />
      <main className="developer-page player-dashboard-page">
        <div className="page-shell player-dashboard-shell">
          <aside className="player-dashboard-sidebar" aria-label="Player workspace">
            <div className="player-dashboard-sidebar-brand">
              <span className="player-dashboard-sidebar-mark"><Gamepad2 size={19} aria-hidden="true" /></span>
              <span><small>PLAYER SPACE</small><strong>Your arcade</strong></span>
            </div>

            <div className="player-dashboard-account-chip">
              <span className="player-dashboard-account-avatar" aria-hidden="true">
                {user?.email?.trim().charAt(0).toUpperCase() || <UserRound size={17} />}
              </span>
              <span className="player-dashboard-account-copy">
                <small>{user ? "PLAYER ACCOUNT" : authReady ? "GUEST MODE" : "CHECKING ACCOUNT"}</small>
                <strong title={user?.email ?? undefined}>{user?.email ?? (authReady ? "Sign in to sync play" : "One moment…")}</strong>
              </span>
            </div>

            <nav className="player-dashboard-nav" aria-label="Player dashboard pages">
              <div className="player-dashboard-nav-group">
                <span className="player-dashboard-nav-label">YOUR ARCADE</span>
                {playNavigation.map(navigationLink)}
              </div>
              <div className="player-dashboard-nav-group">
                <span className="player-dashboard-nav-label">YOUR ACCOUNT</span>
                {(user?.email_confirmed_at ? accountNavigation : signedOutAccountNavigation).map(navigationLink)}
              </div>
            </nav>

            <div className="player-dashboard-sidebar-footer">
              <Link className="player-dashboard-explore-link" href="/#explore">
                <span><Gamepad2 size={15} aria-hidden="true" /> Explore games</span><ArrowUpRight size={14} aria-hidden="true" />
              </Link>
              {user ? (
                <button className="player-dashboard-signout" type="button" onClick={() => void handleSignOut()} disabled={signingOut}>
                  {signingOut ? <span className="account-spinner" aria-hidden="true" /> : <LogOut size={15} aria-hidden="true" />}
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              ) : (
                <button className="player-dashboard-signout" type="button" onClick={() => openAuthDialog("signin")} disabled={!client}>
                  <UserRound size={15} aria-hidden="true" /> Sign in
                </button>
              )}
              {signOutError && <p className="player-dashboard-signout-error" role="alert">{signOutError}</p>}
            </div>
          </aside>

          <div className="player-dashboard-main">
            <header className="player-dashboard-page-heading">
              <div>
                <span className="player-dashboard-eyebrow"><span />{eyebrow}</span>
                <h1>{title}</h1>
                <p>{description}</p>
              </div>
              {user && <span className="player-dashboard-private-tag"><ShieldCheck size={14} aria-hidden="true" /> Private player space</span>}
            </header>
            {children}
          </div>
        </div>

        <footer className="site-footer game-footer player-dashboard-footer">
          <div className="footer-inner">
            <BrandLogo className="footer-brand" />
            <p>Good games for the gaps in your day.</p>
            <Link className="footer-made" href="/#explore">BACK TO THE LOBBY <span>✳</span></Link>
          </div>
        </footer>
      </main>
    </>
  );
}
