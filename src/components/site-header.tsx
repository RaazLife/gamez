"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent, RefObject } from "react";
import { ArrowUpRight, ChevronDown, LogOut, Search, UserRound, X } from "lucide-react";
import { useAccountAuth } from "@/components/player-auth";

type SiteHeaderProps = {
  currentSearch?: string;
  onSearchChange?: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  playHref?: string;
  playLabel?: string;
};

export function SiteHeader({ currentSearch, onSearchChange, inputRef, playHref, playLabel }: SiteHeaderProps) {
  const router = useRouter();
  const { client, user, role, openAuthDialog, signOut } = useAccountAuth();
  const [localSearch, setLocalSearch] = useState("");
  const accountLabel = role === "developer" ? "Developer" : "Player";
  const accountHref = role === "developer" ? "/developers/account" : "/account";
  const [signOutError, setSignOutError] = useState(false);
  const value = currentSearch ?? localSearch;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (onSearchChange) return;
    const query = value.trim();
    router.push(query ? `/?q=${encodeURIComponent(query)}#explore` : "/#explore");
  }

  function handleChange(next: string) {
    if (onSearchChange) onSearchChange(next);
    else setLocalSearch(next);
  }

  async function handleSignOut() {
    const succeeded = await signOut();
    setSignOutError(!succeeded);
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" href="/" aria-label="Gamez home">
          <Image src="/brand-mark.svg" alt="" width={38} height={38} priority />
          <span>gamez<span className="brand-period">.</span></span>
        </Link>

        <nav className="main-nav" aria-label="Main navigation">
          <Link href="/#explore" className="nav-link nav-link-active">Explore</Link>
          <Link href="/#categories" className="nav-link">Categories</Link>
          <Link href="/#about" className="nav-link">The Gamez way</Link>
          <Link href="/developers" className="nav-link">For developers</Link>
        </nav>

        <div className="header-tools">
          <form className="search-box" role="search" onSubmit={handleSubmit}>
            <Search size={17} aria-hidden="true" />
            <label className="sr-only" htmlFor="site-search">Search games</label>
            <input
              id="site-search"
              ref={inputRef}
              type="search"
              value={value}
              onChange={(event) => handleChange(event.target.value)}
              placeholder="Find a game"
              autoComplete="off"
            />
            {value ? (
              <button className="search-clear" type="button" aria-label="Clear search" onClick={() => handleChange("")}>
                <X size={15} />
              </button>
            ) : (
              <kbd className="search-shortcut" aria-hidden="true">⌘ K</kbd>
            )}
          </form>
          <Link className="header-cta" href={playHref ?? "/#explore"}>
            <span>{playLabel ?? "Browse games"}</span><ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          {user ? (
            <details className="header-account-menu">
                <summary className="header-account-trigger" aria-label={`${accountLabel} account${user.email ? ` for ${user.email}` : ""}`}>
                  <span className="header-avatar" aria-hidden="true">{user.email?.trim().charAt(0).toUpperCase() || accountLabel.charAt(0)}</span>
                  <span className="header-account-label">Account</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </summary>
                <div className="header-account-popover">
                  <span className="header-account-caption">{accountLabel.toUpperCase()} ACCOUNT</span>
                  <strong title={user.email ?? "Signed in"}>{user.email ?? "Signed in"}</strong>
                  <Link className="header-account-link" href={accountHref}><UserRound size={14} aria-hidden="true" /> Account details</Link>
                  {signOutError && <span className="header-account-error" role="alert">Could not sign out. Try again.</span>}
                  <button type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button>
                </div>
            </details>
          ) : (
            <button className="header-sign-in" type="button" onClick={() => openAuthDialog("signin")} disabled={!client}>
              <UserRound size={15} aria-hidden="true" /><span>{client ? "Sign in" : "Accounts offline"}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
