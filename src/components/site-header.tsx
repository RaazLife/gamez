"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { ArrowLeft, ArrowUpRight, ChevronDown, Gamepad2, Home, LogOut, Search, UserRound, X } from "lucide-react";
import { useAccountAuth } from "@/components/player-auth";

type SiteHeaderProps = {
  currentSearch?: string;
  onSearchChange?: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  playHref?: string;
  playLabel?: string;
  backHref?: string;
};

export function SiteHeader({ currentSearch, onSearchChange, inputRef, playHref, playLabel, backHref }: SiteHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { client, user, role, openAuthDialog, signOut } = useAccountAuth();
  const [localSearch, setLocalSearch] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const localSearchRef = useRef<HTMLInputElement | null>(null);
  const accountLabel = role === "developer" ? "Developer" : "Player";
  const accountHref = role === "developer" ? "/developers/account" : "/account";
  const showMobileNav = pathname === "/" || pathname.startsWith("/games/");
  const value = currentSearch ?? localSearch;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMobileSearchOpen(false);
    if (onSearchChange) return;
    const query = value.trim();
    router.push(query ? `/?q=${encodeURIComponent(query)}#explore` : "/#explore");
  }

  function handleChange(next: string) {
    if (onSearchChange) onSearchChange(next);
    else setLocalSearch(next);
  }

  function toggleMobileSearch() {
    const next = !mobileSearchOpen;
    setMobileSearchOpen(next);
    if (next) window.requestAnimationFrame(() => (inputRef?.current ?? localSearchRef.current)?.focus());
    else (inputRef?.current ?? localSearchRef.current)?.blur();
  }

  async function handleSignOut() {
    const succeeded = await signOut();
    setSignOutError(!succeeded);
  }

  return (
    <>
      <header className={`site-header${showMobileNav ? " site-header-mobile-arcade" : ""}`}>
        <div className="header-inner">
          <div className="header-brand-group">
            {backHref && <Link className="mobile-header-back" href={backHref} aria-label="Back to the lobby"><ArrowLeft size={19} aria-hidden="true" /></Link>}
            <Link className="brand" href="/" aria-label="Gamez home" onClick={() => setMobileSearchOpen(false)}>
              <Image src="/brand-mark.svg" alt="" width={38} height={38} priority />
              <span>gamez<span className="brand-period">.</span></span>
            </Link>
          </div>

          <nav className="main-nav" aria-label="Main navigation">
            <Link href="/#explore" className="nav-link nav-link-active">Explore</Link>
            <Link href="/#categories" className="nav-link">Categories</Link>
            <Link href="/#about" className="nav-link">The Gamez way</Link>
            <Link href="/developers" className="nav-link">For developers</Link>
          </nav>

          <div className="header-tools">
            <form className={`search-box${mobileSearchOpen ? " search-box-open" : ""}`} role="search" onSubmit={handleSubmit}>
              <Search size={17} aria-hidden="true" />
              <label className="sr-only" htmlFor="site-search">Search games</label>
              <input
                id="site-search"
                ref={inputRef ?? localSearchRef}
                type="search"
                value={value}
                onChange={(event) => handleChange(event.target.value)}
                onFocus={() => {
                  if (showMobileNav && window.matchMedia("(max-width: 560px), (max-height: 500px) and (orientation: landscape) and (max-width: 900px)").matches) setMobileSearchOpen(true);
                }}
                placeholder="Find a game"
                autoComplete="off"
              />
              {value ? (
                <button className="search-clear" type="button" aria-label="Clear search" onClick={() => handleChange("")}>
                  <X size={15} aria-hidden="true" />
                </button>
              ) : (
                <kbd className="search-shortcut" aria-hidden="true">⌘ K</kbd>
              )}
              <button className="mobile-search-close" type="button" aria-label="Close search" onClick={(event) => { setMobileSearchOpen(false); (inputRef?.current ?? localSearchRef.current)?.blur(); event.currentTarget.blur(); }}>
                <X size={16} aria-hidden="true" />
              </button>
            </form>
            <button className="mobile-header-search" type="button" onClick={toggleMobileSearch} aria-label={mobileSearchOpen ? "Close search" : "Search games"} aria-expanded={mobileSearchOpen}>
              {mobileSearchOpen ? <X size={19} aria-hidden="true" /> : <Search size={19} aria-hidden="true" />}
            </button>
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

      {showMobileNav && (
        <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
          <Link className={`mobile-tab${pathname === "/" ? " mobile-tab-active" : ""}`} href="/" aria-current={pathname === "/" ? "page" : undefined} onClick={() => setMobileSearchOpen(false)}>
            <Home size={20} aria-hidden="true" /><span>Home</span>
          </Link>
          <button className={`mobile-tab${mobileSearchOpen ? " mobile-tab-active" : ""}`} type="button" onClick={toggleMobileSearch} aria-expanded={mobileSearchOpen}>
            <Search size={20} aria-hidden="true" /><span>Search</span>
          </button>
          <Link className={`mobile-tab${pathname.startsWith("/developers/dashboard") ? " mobile-tab-active" : ""}`} href="/developers/dashboard" aria-current={pathname.startsWith("/developers/dashboard") ? "page" : undefined} onClick={() => setMobileSearchOpen(false)}>
            <Gamepad2 size={20} aria-hidden="true" /><span>My games</span>
          </Link>
          {user ? (
            <Link className="mobile-tab" href={accountHref} onClick={() => setMobileSearchOpen(false)}>
              <UserRound size={20} aria-hidden="true" /><span>Account</span>
            </Link>
          ) : (
            <button className="mobile-tab" type="button" onClick={() => openAuthDialog("signin")} disabled={!client}>
              <UserRound size={20} aria-hidden="true" /><span>Login</span>
            </button>
          )}
        </nav>
      )}
    </>
  );
}
