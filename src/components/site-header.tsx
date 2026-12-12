"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Bell, ChevronDown, Flame, Gamepad2, Home, LogOut, Search, Sparkles, TrendingUp, UserRound, X } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { BrandWatermark } from "@/components/brand-watermark";
import { PwaInstallButton } from "@/components/pwa-install-button";
import { useAccountAuth } from "@/components/player-auth";
import type { GameDiscoveryStats } from "@/lib/games";

type GameNotification = GameDiscoveryStats & { id: string; kind: "launch" | "update" | "trending" };
type NotificationsResponse = { announcements?: GameNotification[] };

function formatNotificationDate(value: string | null) {
  if (!value) return "Recently";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Recently" : new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric" }).format(date);
}

function formatCount(value: number) {
  return new Intl.NumberFormat("en-IN", { notation: value >= 1_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

function isGameNotification(value: unknown): value is GameNotification {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const validDate = (candidate: unknown) => candidate === null || (typeof candidate === "string" && !Number.isNaN(Date.parse(candidate)));
  const validCount = (candidate: unknown) => typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0;
  return typeof record.id === "string"
    && typeof record.slug === "string"
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.slug)
    && typeof record.title === "string"
    && (record.coverUrl === null || (typeof record.coverUrl === "string" && record.coverUrl.startsWith("https://")))
    && (record.kind === "launch" || record.kind === "update" || record.kind === "trending")
    && validCount(record.versionNumber)
    && validDate(record.publishedAt)
    && validDate(record.releasedAt)
    && validCount(record.playCount)
    && validCount(record.playerCount)
    && validCount(record.activePlayers30d)
    && validCount(record.ratingCount)
    && typeof record.averageRating === "number"
    && Number.isFinite(record.averageRating)
    && validCount(record.likes)
    && validCount(record.trendingScore)
    && typeof record.isNewlyLaunched === "boolean"
    && typeof record.isRecentlyUpdated === "boolean";
}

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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [announcements, setAnnouncements] = useState<GameNotification[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [readStorageReady, setReadStorageReady] = useState(false);
  const localSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchPanelRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchTriggerRef = useRef<HTMLButtonElement | null>(null);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const accountLabel = role === "developer" ? "Developer" : role === "affiliate" ? "Affiliate" : "Player";
  const accountHref = role === "developer" ? "/developers/account" : role === "affiliate" ? "/affiliates/dashboard" : "/account";
  const isPlayerDashboardPath = pathname === "/account" || pathname === "/leaderboard" || pathname === "/streaks";
  const showMobileNav = pathname === "/" || pathname.startsWith("/games/") || isPlayerDashboardPath;
  const value = currentSearch ?? localSearch;
  const unreadCount = readStorageReady
    ? announcements.filter((item) => item.kind !== "trending" && !readNotificationIds.includes(item.id)).length
    : 0;
  const dismissMobileSearch = useCallback((restoreFocus: boolean) => {
    setMobileSearchOpen(false);
    mobileSearchRef.current?.blur();
    if (restoreFocus) window.requestAnimationFrame(() => mobileSearchTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/games/notifications", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load arcade notifications.");
        return response.json() as Promise<NotificationsResponse>;
      })
      .then((body) => setAnnouncements(Array.isArray(body.announcements) ? body.announcements.filter(isGameNotification) : []))
      .catch(() => { if (!controller.signal.aborted) setAnnouncements([]); })
      .finally(() => { if (!controller.signal.aborted) setNotificationsLoaded(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem("gamez:read-notifications");
        const parsed: unknown = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed)) setReadNotificationIds(parsed.filter((id): id is string => typeof id === "string").slice(-100));
      } catch {
        // Notifications remain available if local storage is unavailable.
      }
      setReadStorageReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    function closeOnOutside(event: PointerEvent) {
      if (!notificationsRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setNotificationsOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    function closeOnOutside(event: PointerEvent) {
      const target = event.target as Node;
      if (mobileSearchPanelRef.current?.contains(target) || mobileSearchTriggerRef.current?.contains(target)) return;
      dismissMobileSearch(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") dismissMobileSearch(true);
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [dismissMobileSearch, mobileSearchOpen]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    dismissMobileSearch(false);
    if (onSearchChange) return;
    const query = value.trim();
    router.push(query ? `/?q=${encodeURIComponent(query)}#explore` : "/#explore");
  }

  function handleChange(next: string) {
    if (onSearchChange) onSearchChange(next);
    else setLocalSearch(next);
  }

  function toggleMobileSearch() {
    if (mobileSearchOpen) {
      dismissMobileSearch(false);
      return;
    }
    setNotificationsOpen(false);
    setMobileSearchOpen(true);
    window.requestAnimationFrame(() => mobileSearchRef.current?.focus());
  }

  function markNotificationsRead(ids: string[]) {
    const updated = Array.from(new Set([...readNotificationIds, ...ids])).slice(-100);
    setReadNotificationIds(updated);
    try {
      window.localStorage.setItem("gamez:read-notifications", JSON.stringify(updated));
    } catch {
      // Keep the bell usable if local storage is blocked.
    }
  }

  function handleNotificationClick(notification: GameNotification) {
    if (notification.kind !== "trending") markNotificationsRead([notification.id]);
    setNotificationsOpen(false);
  }

  async function handleSignOut() {
    const succeeded = await signOut();
    setSignOutError(!succeeded);
  }

  return (
    <>
      <header className={`site-header site-header-compact${showMobileNav ? " site-header-mobile-arcade" : ""}`}>
        <div className="header-inner">
          <div className="header-brand-group">
            {backHref && <Link className="mobile-header-back" href={backHref} aria-label="Back to the lobby"><ArrowLeft size={19} aria-hidden="true" /></Link>}
            <BrandLogo priority onClick={() => dismissMobileSearch(false)} />
          </div>

          <nav className="main-nav" aria-label="Main navigation">
            <Link href="/#explore" className="nav-link nav-link-active">Explore</Link>
            <Link href="/#categories" className="nav-link">Categories</Link>
            <Link href="/#about" className="nav-link">The PlayThox way</Link>
            <Link href="/developers" className="nav-link">For developers</Link>
          </nav>

          <div className="header-tools">
            <form className="search-box desktop-search-box" role="search" onSubmit={handleSubmit}>
              <Search size={17} aria-hidden="true" />
              <label className="sr-only" htmlFor="site-search">Search games</label>
              <input
                id="site-search"
                ref={inputRef ?? localSearchRef}
                type="search"
                value={value}
                onChange={(event) => handleChange(event.target.value)}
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
            </form>
            <div className="header-notification-wrap" ref={notificationsRef}>
              <button
                className={`header-notification-trigger${notificationsOpen ? " header-notification-trigger-open" : ""}`}
                type="button"
                onClick={() => {
                  setMobileSearchOpen(false);
                  setNotificationsOpen((open) => !open);
                }}
                aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
                aria-haspopup="dialog"
                aria-expanded={notificationsOpen}
                aria-controls="header-notification-panel"
              >
                <Bell size={18} aria-hidden="true" />
                {unreadCount > 0 && <span className="header-notification-count">{unreadCount > 9 ? "9+" : unreadCount}</span>}
              </button>
              <div className="header-notification-panel" id="header-notification-panel" role="dialog" aria-label="Arcade updates" hidden={!notificationsOpen}>
                <div className="header-notification-heading">
                  <div><span>PLAYTHOX ARCADE</span><strong>What&apos;s new</strong></div>
                  {unreadCount > 0 && <button type="button" onClick={() => markNotificationsRead(announcements.filter((item) => item.kind !== "trending").map((item) => item.id))}>Mark read</button>}
                </div>
                {!notificationsLoaded ? (
                  <p className="header-notification-empty" role="status">Checking for new releases…</p>
                ) : announcements.length ? (
                  <div className="header-notification-list">
                    {announcements.map((announcement) => {
                      const isUnread = announcement.kind !== "trending" && !readNotificationIds.includes(announcement.id);
                      const kindLabel = announcement.kind === "launch" ? "NEW GAME" : announcement.kind === "update" ? "UPDATE" : "TRENDING";
                      const description = announcement.kind === "launch"
                        ? `Just launched · v${announcement.versionNumber}`
                        : announcement.kind === "update"
                          ? `New release · v${announcement.versionNumber}`
                          : `${formatCount(announcement.activePlayers30d)} active · ${formatCount(announcement.playCount)} plays`;
                      return (
                        <Link key={announcement.id} className={`header-notification-item${isUnread ? " header-notification-item-unread" : ""}`} href={`/games/${announcement.slug}`} onClick={() => handleNotificationClick(announcement)}>
                          <span className="header-notification-art" style={announcement.coverUrl ? { backgroundImage: `url("${announcement.coverUrl}")` } : undefined} aria-hidden="true">
                            {!announcement.coverUrl && (announcement.kind === "trending" ? <Flame size={17} /> : announcement.kind === "launch" ? <Sparkles size={17} /> : <TrendingUp size={17} />)}
                            <BrandWatermark variant="micro" />
                          </span>
                          <span className="header-notification-copy">
                            <span className="header-notification-copy-top"><strong>{announcement.title}</strong><small>{kindLabel}</small></span>
                            <span className="header-notification-description">{description}</span>
                            <span className="header-notification-date">{formatNotificationDate(announcement.releasedAt ?? announcement.publishedAt)}</span>
                          </span>
                          {isUnread && <span className="header-notification-unread-dot" aria-label="Unread" />}
                        </Link>
                      );
                    })}
                    <Link className="header-notification-all" href="/#explore" onClick={() => setNotificationsOpen(false)}>Browse all games <ArrowRight size={14} aria-hidden="true" /></Link>
                  </div>
                ) : (
                  <div className="header-notification-empty"><span className="header-notification-empty-icon"><Gamepad2 size={17} aria-hidden="true" /></span><span><strong>You&apos;re all caught up.</strong><small>New launches and player favorites will show here.</small></span></div>
                )}
              </div>
            </div>
            <PwaInstallButton />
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
              <button className="header-sign-in" type="button" onClick={() => openAuthDialog("signin")} aria-label={client ? "Sign in" : "Accounts offline"} disabled={!client}>
                <UserRound size={15} aria-hidden="true" /><span>{client ? "Sign in" : "Accounts offline"}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {showMobileNav && (
        <>
          <div className="mobile-search-panel" id="mobile-search-panel" ref={mobileSearchPanelRef} hidden={!mobileSearchOpen}>
            <form className="mobile-search-form" role="search" onSubmit={handleSubmit}>
              <Search size={18} aria-hidden="true" />
              <div className="mobile-search-field">
                <label className="sr-only" htmlFor="mobile-site-search">Search games</label>
                <input
                  id="mobile-site-search"
                  ref={mobileSearchRef}
                  type="search"
                  value={value}
                  onChange={(event) => handleChange(event.target.value)}
                  placeholder="Find a game"
                  autoComplete="off"
                  enterKeyHint="search"
                />
              </div>
              {value && <button className="search-clear" type="button" aria-label="Clear search" onClick={() => handleChange("")}><X size={16} aria-hidden="true" /></button>}
              <button className="mobile-search-dismiss" type="button" aria-label="Close search" onClick={() => dismissMobileSearch(true)}><X size={17} aria-hidden="true" /></button>
            </form>
            <p>Search the arcade by game, category, or mood.</p>
          </div>
          <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
            <Link className={`mobile-tab${pathname === "/" ? " mobile-tab-active" : ""}`} href="/" aria-current={pathname === "/" ? "page" : undefined} onClick={() => dismissMobileSearch(false)}>
              <Home size={20} aria-hidden="true" /><span>Home</span>
            </Link>
            <button
              className={`mobile-tab${mobileSearchOpen ? " mobile-tab-active" : ""}`}
              id="mobile-search-trigger"
              ref={mobileSearchTriggerRef}
              type="button"
              onClick={toggleMobileSearch}
              aria-label={mobileSearchOpen ? "Close search" : "Search games"}
              aria-expanded={mobileSearchOpen}
              aria-controls="mobile-search-panel"
            >
              {mobileSearchOpen ? <X size={20} aria-hidden="true" /> : <Search size={20} aria-hidden="true" />}<span>Search</span>
            </button>
            <Link className={`mobile-tab${pathname.startsWith("/developers/dashboard") ? " mobile-tab-active" : ""}`} href="/developers/dashboard" aria-current={pathname.startsWith("/developers/dashboard") ? "page" : undefined} onClick={() => dismissMobileSearch(false)}>
              <Gamepad2 size={20} aria-hidden="true" /><span>My games</span>
            </Link>
            {user ? (
              <Link className={`mobile-tab${isPlayerDashboardPath ? " mobile-tab-active" : ""}`} href={accountHref} aria-current={isPlayerDashboardPath ? "page" : undefined} onClick={() => dismissMobileSearch(false)}>
                <UserRound size={20} aria-hidden="true" /><span>Account</span>
              </Link>
            ) : (
              <button className={`mobile-tab${isPlayerDashboardPath ? " mobile-tab-active" : ""}`} type="button" onClick={() => { dismissMobileSearch(false); openAuthDialog("signin"); }} disabled={!client}>
                <UserRound size={20} aria-hidden="true" /><span>{isPlayerDashboardPath ? "Player account" : "Login"}</span>
              </button>
            )}
          </nav>
        </>
      )}
    </>
  );
}
