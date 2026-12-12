"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  Check,
  Clipboard,
  Clock3,
  Code2,
  ExternalLink,
  Gamepad2,
  KeyRound,
  LoaderCircle,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useAffiliateAuth } from "@/components/player-auth";

type AffiliateGame = {
  slug: string;
  title: string;
  genre: string;
  description: string;
  coverUrl: string | null;
  playUrl: string;
  embedUrl: string;
};

type AffiliateApiKey = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

type AffiliateAccountStatus = "pending" | "reviewing" | "active" | "rejected" | "suspended";

type AffiliateApiBody = {
  error?: string;
  status?: AffiliateAccountStatus;
  reviewerNotes?: string | null;
  submittedAt?: string;
  games?: unknown;
  keys?: unknown;
  limits?: { activeKeys?: number; requestsPerMinute?: number };
  key?: { id?: string; name?: string; prefix?: string; createdAt?: string; token?: string };
  notice?: string;
};

function safeInternalUrl(value: unknown, pathPrefix: string) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin && url.pathname.startsWith(pathPrefix) ? url.toString() : null;
  } catch {
    return null;
  }
}

function isAffiliateGame(value: unknown): value is AffiliateGame {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const coverValid = row.coverUrl === null || (typeof row.coverUrl === "string" && row.coverUrl.startsWith("https://"));
  return typeof row.slug === "string"
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)
    && typeof row.title === "string"
    && typeof row.genre === "string"
    && typeof row.description === "string"
    && coverValid
    && Boolean(safeInternalUrl(row.playUrl, "/games/"))
    && Boolean(safeInternalUrl(row.embedUrl, "/embed/"));
}

function isAffiliateApiKey(value: unknown): value is AffiliateApiKey {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string"
    && typeof row.name === "string"
    && typeof row.prefix === "string"
    && typeof row.createdAt === "string"
    && (row.lastUsedAt === null || typeof row.lastUsedAt === "string")
    && (row.revokedAt === null || typeof row.revokedAt === "string");
}

function formatDate(value: string | null) {
  if (!value) return "Never used";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
}

function embedMarkup(game: AffiliateGame) {
  const title = game.title.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
  return `<iframe src="${game.embedUrl}" title="${title}" width="960" height="600" loading="lazy" referrerpolicy="no-referrer" allow="autoplay; gamepad" allowfullscreen></iframe>`;
}

export function AffiliateDashboard() {
  const { client, user, authReady, openAuthDialog, signOut } = useAffiliateAuth();
  const [games, setGames] = useState<AffiliateGame[]>([]);
  const [keys, setKeys] = useState<AffiliateApiKey[]>([]);
  const [accountStatus, setAccountStatus] = useState<AffiliateAccountStatus | null>(null);
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [submittedAt, setSubmittedAt] = useState("");
  const [loadedUserId, setLoadedUserId] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [keyName, setKeyName] = useState("");
  const [oneTimeSecret, setOneTimeSecret] = useState<{ userId: string; token: string } | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const affiliateUserId = user?.id;
  const dashboardDataReady = Boolean(affiliateUserId && loadedUserId === affiliateUserId && accountStatus);
  const dashboardLoading = Boolean(user && (loadedUserId !== affiliateUserId || loading));
  const visibleGames = dashboardDataReady ? games : [];
  const visibleKeys = dashboardDataReady ? keys : [];
  const activeKeys = visibleKeys.filter((key) => !key.revokedAt).length;
  const currentOneTimeToken = affiliateUserId && oneTimeSecret?.userId === affiliateUserId ? oneTimeSecret.token : "";

  const loadDashboard = useCallback(async (userId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    setAccountStatus(null);
    try {
      const accountResponse = await fetch("/api/affiliates/status", { cache: "no-store", signal });
      const accountBody = await accountResponse.json().catch(() => ({})) as AffiliateApiBody;
      if (!accountResponse.ok) throw new Error(accountBody.error || "Could not load affiliate approval status.");
      if (accountBody.status !== "pending" && accountBody.status !== "reviewing" && accountBody.status !== "active" && accountBody.status !== "rejected" && accountBody.status !== "suspended") {
        throw new Error("Affiliate approval status is unavailable. Please retry.");
      }
      setAccountStatus(accountBody.status);
      setReviewerNotes(typeof accountBody.reviewerNotes === "string" ? accountBody.reviewerNotes : "");
      setSubmittedAt(typeof accountBody.submittedAt === "string" ? accountBody.submittedAt : "");
      if (accountBody.status !== "active") {
        setGames([]);
        setKeys([]);
        setOneTimeSecret(null);
        setLoadedUserId(userId);
        return;
      }

      const [gamesResponse, keysResponse] = await Promise.all([
        fetch("/api/affiliates/games", { cache: "no-store", signal }),
        fetch("/api/affiliates/keys", { cache: "no-store", signal }),
      ]);
      const [gamesBody, keysBody] = await Promise.all([
        gamesResponse.json().catch(() => ({})) as Promise<AffiliateApiBody>,
        keysResponse.json().catch(() => ({})) as Promise<AffiliateApiBody>,
      ]);
      if (!gamesResponse.ok) throw new Error(gamesBody.error || "Could not load eligible games.");
      if (!keysResponse.ok) throw new Error(keysBody.error || "Could not load API keys.");
      setGames(Array.isArray(gamesBody.games) ? gamesBody.games.filter(isAffiliateGame) : []);
      setKeys(Array.isArray(keysBody.keys) ? keysBody.keys.filter(isAffiliateApiKey) : []);
      setLoadedUserId(userId);
    } catch (loadError) {
      if (signal?.aborted) return;
      setAccountStatus(null);
      setReviewerNotes("");
      setSubmittedAt("");
      setGames([]);
      setKeys([]);
      setLoadedUserId(userId);
      setError(loadError instanceof Error ? loadError.message : "Could not load your affiliate dashboard.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !affiliateUserId) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void loadDashboard(affiliateUserId, controller.signal);
    });
    return () => controller.abort();
  }, [affiliateUserId, authReady, loadDashboard]);

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !user || !keyName.trim()) return;
    setBusy("create");
    setError("");
    setStatus("");
    setOneTimeSecret(null);
    try {
      const response = await fetch("/api/affiliates/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: keyName }),
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as AffiliateApiBody;
      if (!response.ok || !body.key?.id || !body.key.name || !body.key.prefix || !body.key.createdAt || !body.key.token) {
        throw new Error(body.error || "Could not create an API key.");
      }
      const newKey: AffiliateApiKey = {
        id: body.key.id,
        name: body.key.name,
        prefix: body.key.prefix,
        createdAt: body.key.createdAt,
        lastUsedAt: null,
        revokedAt: null,
      };
      setKeys((current) => [newKey, ...current.filter((key) => key.id !== newKey.id)]);
      setOneTimeSecret({ userId: user.id, token: body.key.token });
      setKeyName("");
      setStatus(body.notice || "Your API key is ready. Copy the full value now; it will not be shown again.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create an API key.");
    } finally {
      setBusy("");
    }
  }

  async function revokeKey(key: AffiliateApiKey) {
    if (!window.confirm(`Revoke “${key.name}”? Any service using this key will stop working immediately.`)) return;
    setBusy(key.id);
    setError("");
    setStatus("");
    try {
      const response = await fetch(`/api/affiliates/keys/${encodeURIComponent(key.id)}`, { method: "DELETE", cache: "no-store" });
      const body = await response.json().catch(() => ({})) as AffiliateApiBody;
      if (!response.ok) throw new Error(body.error || "Could not revoke this API key.");
      const revokedAt = new Date().toISOString();
      setKeys((current) => current.map((item) => item.id === key.id ? { ...item, revokedAt } : item));
      setOneTimeSecret(null);
      setStatus(`“${key.name}” has been revoked.`);
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not revoke this API key.");
    } finally {
      setBusy("");
    }
  }

  async function copyText(value: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(successMessage);
      setError("");
    } catch {
      setError("Could not copy to the clipboard. Select and copy the value manually.");
    }
  }

  async function handleSignOut() {
    const succeeded = await signOut();
    if (succeeded) {
      setOneTimeSecret(null);
      setError("");
      setStatus("");
    } else {
      setError("Could not sign out. Please try again.");
    }
  }

  if (!authReady) {
    return <div className="affiliate-loading" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Checking affiliate account…</div>;
  }

  if (!user) {
    return (
      <>
        <section className="affiliate-hero">
          <span className="affiliate-eyebrow"><span /> THE PLAYTHOX AFFILIATE PROGRAM</span>
          <h1>Good games.<br /><em>New audiences.</em></h1>
          <p>Discover PlayThox titles cleared for external embedding and distribute them through your own website or app. Affiliate access is separate from player and developer accounts.</p>
          <div className="affiliate-hero-actions">
            <button className="button button-primary" type="button" onClick={() => openAuthDialog("signup")} disabled={!client}>
              Create affiliate account <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button className="button button-quiet" type="button" onClick={() => openAuthDialog("signin")} disabled={!client}>
              Sign in <ArrowUpRight size={15} aria-hidden="true" />
            </button>
            <Link className="button button-quiet" href="/affiliates/docs"><BookOpenText size={15} aria-hidden="true" /> API guide</Link>
          </div>
          {!client && <p className="affiliate-offline-note">Affiliate accounts are temporarily unavailable.</p>}
        </section>

        <section className="affiliate-principles" aria-label="Program safeguards">
          <article><ShieldCheck size={19} aria-hidden="true" /><h2>Permission first</h2><p>A game appears only after its developer has signed title-specific terms that explicitly allow affiliate distribution and external embedding.</p></article>
          <article><Code2 size={19} aria-hidden="true" /><h2>Separate API access</h2><p>Use a dedicated affiliate account and server-only API key. The read-only catalog never returns private builds, source URLs, player details, or save data.</p></article>
          <article><TriangleAlert size={19} aria-hidden="true" /><h2>No earnings or payouts yet</h2><p>Percentage-based sharing is the planned model, but rates, attribution, revenue source, and payout terms are not finalized. Nothing is calculated or payable.</p></article>
        </section>
        <p className="affiliate-separation-note">Ad-network partnerships are separate from this game-affiliate program and are not enabled here.</p>
      </>
    );
  }

  if (dashboardLoading) {
    return <div className="affiliate-loading" role="status"><LoaderCircle className="admin-spinner" size={18} aria-hidden="true" /> Checking your application status…</div>;
  }

  if (!accountStatus) {
    return (
      <section className="affiliate-review-gate" role="alert">
        <span className="affiliate-review-gate-icon"><TriangleAlert size={22} aria-hidden="true" /></span>
        <div><span className="article-index">ACCOUNT STATUS</span><h1>Dashboard access is unavailable.</h1><p>{error || "Your affiliate approval status could not be confirmed. Dashboard and API access remain locked until the status check succeeds."}</p></div>
        <div className="affiliate-review-gate-actions"><button className="button button-primary" type="button" onClick={() => void loadDashboard(user.id)}><RefreshCw size={14} aria-hidden="true" /> Retry status check</button><button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button></div>
      </section>
    );
  }

  if (accountStatus !== "active") {
    const rejected = accountStatus === "rejected";
    const suspended = accountStatus === "suspended";
    const reviewing = accountStatus === "reviewing";
    return (
      <section className="affiliate-review-gate" role="status">
        <span className="affiliate-review-gate-icon">{rejected || suspended ? <ShieldCheck size={22} aria-hidden="true" /> : <Clock3 size={22} aria-hidden="true" />}</span>
        <div><span className="article-index">AFFILIATE ACCOUNT REVIEW</span><h1>{suspended ? "Affiliate access is paused." : rejected ? "Your application needs attention." : reviewing ? "Your application is under review." : "Your application is awaiting review."}</h1><p>{suspended ? "An administrator has paused your affiliate access. Contact PlayThox support if you need help." : rejected ? "Your dashboard and API remain locked until an administrator approves the application. Review the admin note or contact PlayThox support." : "Affiliate applications are reviewed by a PlayThox administrator to reduce spam and verify the intended platform. Your dashboard, eligible-game list, and API keys stay unavailable until approval."}</p>{submittedAt && <small>Submitted {formatDate(submittedAt)}</small>}{reviewerNotes && <div className="affiliate-reviewer-note"><strong>Admin note</strong><p>{reviewerNotes}</p></div>}</div>
        <div className="affiliate-review-gate-actions"><button className="button button-quiet" type="button" onClick={() => void loadDashboard(user.id)} disabled={loading}>{loading ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />} Check status</button><button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={14} aria-hidden="true" /> Sign out</button></div>
      </section>
    );
  }

  return (
    <section className="affiliate-dashboard" aria-labelledby="affiliate-dashboard-title">
      <div className="affiliate-dashboard-heading">
        <div>
          <span className="affiliate-eyebrow"><span /> PRIVATE AFFILIATE WORKSPACE</span>
          <h1 id="affiliate-dashboard-title">Your game shelf.</h1>
          <p>Signed-in as <strong>{user.email}</strong>. This workspace is separate from player, developer, and admin accounts.</p>
        </div>
        <div className="affiliate-dashboard-actions">
          <Link className="button button-quiet" href="/affiliates/docs"><BookOpenText size={15} aria-hidden="true" /> API guide</Link>
          <button className="button button-quiet" type="button" onClick={() => void handleSignOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>
        </div>
      </div>

      <div className="affiliate-status-grid">
        <article><span>ELIGIBLE GAMES</span><strong>{dashboardLoading ? "—" : visibleGames.length}</strong><small>Only signed title-specific permissions count.</small></article>
        <article><span>ACTIVE API KEYS</span><strong>{dashboardLoading ? "—" : activeKeys}</strong><small>Read-only · server-side use · up to 5.</small></article>
        <article className="affiliate-revenue-status"><span>REVENUE SHARING</span><strong>Not active</strong><small>No attribution or commission calculations yet.</small></article>
      </div>

      {error && <p className="affiliate-message affiliate-message-error" role="alert">{error}</p>}
      {status && <p className="affiliate-message affiliate-message-success" role="status">{status}</p>}

      {currentOneTimeToken && (
        <section className="affiliate-one-time-key" aria-labelledby="affiliate-one-time-key-title">
          <div><span className="affiliate-one-time-icon"><Check size={17} aria-hidden="true" /></span><div><span className="article-index">COPY NOW · SHOWN ONCE</span><h2 id="affiliate-one-time-key-title">Your new API key</h2><p>Store it in a backend secret manager. It stays in this page&apos;s temporary memory only and is not shown again after you leave.</p></div></div>
          <code>{currentOneTimeToken}</code>
          <button className="button button-quiet" type="button" onClick={() => void copyText(currentOneTimeToken, "API key copied. Store it securely; the full value is shown only once.")}><Clipboard size={14} aria-hidden="true" /> Copy key</button>
        </section>
      )}

      <div className="affiliate-dashboard-grid">
        <section className="affiliate-panel affiliate-game-panel" aria-labelledby="affiliate-games-title">
          <div className="affiliate-panel-heading">
            <div><span className="article-index">TITLE-SPECIFIC APPROVAL</span><h2 id="affiliate-games-title">Eligible games</h2><p>Embedding and distribution permission are checked again whenever this list is served.</p></div>
            <button className="button button-quiet" type="button" disabled={dashboardLoading} onClick={() => void loadDashboard(user.id)}>{dashboardLoading ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />} Refresh</button>
          </div>
          {dashboardLoading ? (
            <div className="affiliate-empty-state" role="status"><LoaderCircle className="admin-spinner" size={17} aria-hidden="true" /> Loading eligible games…</div>
          ) : visibleGames.length === 0 ? (
            <div className="affiliate-empty-state"><Gamepad2 size={20} aria-hidden="true" /><div><strong>No titles are cleared for affiliate embedding yet.</strong><span>Existing PlayThox publication permission does not grant affiliate distribution or external-embed rights. Only titles with verified, signed, title-specific terms will appear here.</span></div></div>
          ) : (
            <div className="affiliate-game-list">
              {visibleGames.map((game) => (
                <article className="affiliate-game-card" key={game.slug}>
                  <span className="affiliate-game-art" aria-hidden="true" style={game.coverUrl ? { backgroundImage: `url("${game.coverUrl}")` } : undefined}><Gamepad2 size={20} aria-hidden="true" /></span>
                  <div className="affiliate-game-copy"><span>{game.genre} · APPROVED FOR AFFILIATE EMBEDS</span><h3>{game.title}</h3><p>{game.description}</p><div className="affiliate-game-links"><Link href={game.playUrl} target="_blank" rel="noopener noreferrer">Play page <ExternalLink size={13} aria-hidden="true" /></Link><Link href={game.embedUrl} target="_blank" rel="noopener noreferrer">Embed preview <ExternalLink size={13} aria-hidden="true" /></Link></div></div>
                  <button className="button button-quiet affiliate-copy-embed" type="button" onClick={() => void copyText(embedMarkup(game), `Embed code for ${game.title} copied.`)}><Clipboard size={14} aria-hidden="true" /> Copy iframe code</button>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="affiliate-panel affiliate-key-panel" aria-labelledby="affiliate-keys-title">
          <div className="affiliate-panel-heading">
            <div><span className="article-index">READ-ONLY ACCESS</span><h2 id="affiliate-keys-title">API keys</h2><p>Keep full keys on your server. Never place them in browser JavaScript or public repositories.</p></div>
            <KeyRound size={20} aria-hidden="true" />
          </div>
          <form className="affiliate-key-form" onSubmit={(event) => void createKey(event)}>
            <label htmlFor="affiliate-key-name">Key name</label>
            <div><input id="affiliate-key-name" autoComplete="off" maxLength={60} minLength={2} placeholder="e.g. Main site backend" value={keyName} onChange={(event) => setKeyName(event.currentTarget.value)} /><button className="button button-primary" type="submit" disabled={busy !== "" || keyName.trim().length < 2}>{busy === "create" ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Create key</button></div>
            <small>Full key values are displayed once. You can revoke a key at any time.</small>
          </form>
          {dashboardLoading ? <div className="affiliate-empty-state" role="status"><LoaderCircle className="admin-spinner" size={16} aria-hidden="true" /> Loading keys…</div> : visibleKeys.length === 0 ? <div className="affiliate-key-empty"><KeyRound size={17} aria-hidden="true" /> No keys yet. Create one for your backend integration.</div> : (
            <div className="affiliate-key-list">
              {visibleKeys.map((key) => (
                <article className={`affiliate-key-row${key.revokedAt ? " affiliate-key-row-revoked" : ""}`} key={key.id}>
                  <span className="affiliate-key-icon"><KeyRound size={15} aria-hidden="true" /></span>
                  <div><strong>{key.name}</strong><code>{key.prefix}••••••••</code><small>{key.revokedAt ? `Revoked ${formatDate(key.revokedAt)}` : `Last used ${formatDate(key.lastUsedAt)}`}</small></div>
                  {!key.revokedAt && <button className="affiliate-revoke-key" type="button" disabled={busy !== ""} onClick={() => void revokeKey(key)} aria-label={`Revoke ${key.name}`} title={`Revoke ${key.name}`}>{busy === key.id ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}</button>}
                </article>
              ))}
            </div>
          )}
          <div className="affiliate-api-callout"><Code2 size={16} aria-hidden="true" /><p>API endpoint: <code>GET /api/v1/affiliates/games</code>. Server requests only; 120 requests per minute per affiliate.</p><Link href="/affiliates/docs">Read the API guide <ArrowRight size={13} aria-hidden="true" /></Link></div>
        </section>
      </div>

      <div className="affiliate-terms-footnote"><TriangleAlert size={15} aria-hidden="true" /><p>Percentage-based sharing is the intended model, but the rate, eligible revenue source, attribution rules/window, currency, provider, minimum, and payout schedule are not finalized. This dashboard does not track referrals, estimate commissions, show balances, or issue payouts. Ad-network partnerships remain separate.</p></div>
    </section>
  );
}
