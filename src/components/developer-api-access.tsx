"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Check, Clipboard, Code2, KeyRound, LoaderCircle, Plus, RefreshCw, RotateCw, ShieldCheck, Trash2, X } from "lucide-react";

type ApiKeyType = "publishable" | "secret";
type ApiKey = {
  id: string;
  type: ApiKeyType;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  token?: string;
};
type ApiIntegration = {
  id: string;
  name: string;
  allowedOrigins: string[];
  status: "active" | "revoked";
  createdAt: string;
  updatedAt: string;
  keys: ApiKey[];
};
type ApiResponse = {
  error?: string;
  integrations?: ApiIntegration[];
  integration?: ApiIntegration;
  key?: ApiKey;
  notice?: string;
  limits?: { integrations: number; originsPerIntegration: number; requestsPerMinute: number };
};

const catalogApiUrl = "https://gamez-psi.vercel.app/api/v1/games";

async function readResponse(response: Response) {
  return await response.json().catch(() => ({})) as ApiResponse;
}

function displayDate(value: string | null) {
  if (!value) return "Never used";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function keyTypeLabel(type: ApiKeyType) {
  return type === "publishable" ? "Website publishable key" : "Server-only secret";
}

export function DeveloperApiAccess() {
  const [integrations, setIntegrations] = useState<ApiIntegration[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [name, setName] = useState("");
  const [originsText, setOriginsText] = useState("");
  const [oneTimeKeys, setOneTimeKeys] = useState<Array<{ integrationName: string; key: ApiKey }>>([]);
  const [editingId, setEditingId] = useState("");
  const [editName, setEditName] = useState("");
  const [editOriginsText, setEditOriginsText] = useState("");

  const loadIntegrations = useCallback(async () => {
    try {
      const response = await fetch("/api/developers/integrations", { cache: "no-store" });
      const body = await readResponse(response);
      if (!response.ok) throw new Error(body.error || "Could not load API integrations.");
      setIntegrations(body.integrations ?? []);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load API integrations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/developers/integrations", { cache: "no-store" })
      .then(async (response) => {
        const body = await readResponse(response);
        if (!response.ok) throw new Error(body.error || "Could not load API integrations.");
        if (active) {
          setIntegrations(body.integrations ?? []);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load API integrations.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function createIntegration(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("create");
    setError("");
    setStatus("");
    const allowedOrigins = originsText.split(/\r?\n/).map((origin) => origin.trim()).filter(Boolean);
    try {
      const response = await fetch("/api/developers/integrations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, allowedOrigins }),
      });
      const body = await readResponse(response);
      if (!response.ok || !body.integration) throw new Error(body.error || "Could not create this integration.");
      const newKeys = (body.integration.keys ?? []).filter((key) => Boolean(key.token));
      setOneTimeKeys(newKeys.map((key) => ({ integrationName: body.integration!.name, key })));
      setName("");
      setOriginsText("");
      setStatus("Integration created. Copy the two credentials below; their full values will not be shown again.");
      await loadIntegrations();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create this integration.");
    } finally {
      setBusy("");
    }
  }

  async function rotateKey(integration: ApiIntegration, type: ApiKeyType) {
    const activeKeyExists = integration.keys.some((key) => key.type === type && !key.revokedAt);
    const prompt = activeKeyExists
      ? `Replace the ${type === "publishable" ? "website" : "server"} key for “${integration.name}”? The old key will stop working immediately.`
      : `Issue a new ${type === "publishable" ? "website" : "server"} key for “${integration.name}”?`;
    if (!window.confirm(prompt)) return;
    setBusy(`${integration.id}:${type}`);
    setError("");
    setStatus("");
    try {
      const response = await fetch(`/api/developers/integrations/${encodeURIComponent(integration.id)}/keys`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type }),
      });
      const body = await readResponse(response);
      if (!response.ok || !body.key) throw new Error(body.error || "Could not rotate this key.");
      setOneTimeKeys([{ integrationName: integration.name, key: body.key }]);
      setStatus(body.notice || "Key rotated. Copy the replacement now; its full value is shown only once.");
      await loadIntegrations();
    } catch (rotateError) {
      setError(rotateError instanceof Error ? rotateError.message : "Could not rotate this key.");
    } finally {
      setBusy("");
    }
  }

  async function revokeKey(integration: ApiIntegration, key: ApiKey) {
    if (!window.confirm(`Revoke ${keyTypeLabel(key.type).toLowerCase()} ${key.prefix}? Any integration using it will stop working.`)) return;
    setBusy(`${integration.id}:${key.id}`);
    setError("");
    setStatus("");
    try {
      const response = await fetch(`/api/developers/integrations/${encodeURIComponent(integration.id)}/keys/${encodeURIComponent(key.id)}`, { method: "DELETE" });
      const body = await readResponse(response);
      if (!response.ok) throw new Error(body.error || "Could not revoke this key.");
      setStatus(`${key.prefix} has been revoked.`);
      await loadIntegrations();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not revoke this key.");
    } finally {
      setBusy("");
    }
  }

  async function revokeIntegration(integration: ApiIntegration) {
    if (!window.confirm(`Disable “${integration.name}” and revoke all of its keys?`)) return;
    setBusy(`${integration.id}:revoke`);
    setError("");
    setStatus("");
    try {
      const response = await fetch(`/api/developers/integrations/${encodeURIComponent(integration.id)}`, { method: "DELETE" });
      const body = await readResponse(response);
      if (!response.ok) throw new Error(body.error || "Could not revoke this integration.");
      setStatus(`“${integration.name}” and all of its API keys have been disabled.`);
      await loadIntegrations();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not revoke this integration.");
    } finally {
      setBusy("");
    }
  }

  function beginEdit(integration: ApiIntegration) {
    setEditingId(integration.id);
    setEditName(integration.name);
    setEditOriginsText(integration.allowedOrigins.join("\n"));
    setError("");
    setStatus("");
  }

  async function saveEdit(integration: ApiIntegration) {
    setBusy(`${integration.id}:edit`);
    setError("");
    setStatus("");
    const allowedOrigins = editOriginsText.split(/\r?\n/).map((origin) => origin.trim()).filter(Boolean);
    try {
      const response = await fetch(`/api/developers/integrations/${encodeURIComponent(integration.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: editName, allowedOrigins }),
      });
      const body = await readResponse(response);
      if (!response.ok) throw new Error(body.error || "Could not update this integration.");
      setEditingId("");
      setStatus(`“${integration.name}” settings updated.`);
      await loadIntegrations();
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : "Could not update this integration.");
    } finally {
      setBusy("");
    }
  }

  async function copyKey(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setStatus("Key copied to clipboard. Store it in your own secret manager; PlayThox cannot retrieve it again.");
    } catch {
      setStatus("Clipboard access was blocked. Select and copy the key value manually, then store it securely.");
    }
  }

  return (
    <div className="developer-api-access">
      <section className="developer-api-intro" aria-labelledby="developer-api-intro-title">
        <div className="developer-api-intro-icon"><Code2 size={21} aria-hidden="true" /></div>
        <div>
          <span className="article-index">PARTNER CATALOG API · READ ONLY</span>
          <h2 id="developer-api-intro-title">Bring the PlayThox catalog to your site.</h2>
          <p>Use a publishable key from an approved developer account to request the public catalog from your allowed website origins. Every returned game is published, signed for release, and linked back to its PlayThox game page.</p>
        </div>
      </section>

      <section className="developer-api-endpoint-panel" aria-label="Catalog API endpoint">
        <div><span className="article-index">API URL</span><strong>GET</strong><code>{catalogApiUrl}</code></div>
        <span className="developer-api-rate-note">Up to 120 requests per minute per integration</span>
      </section>

      <div className="developer-api-key-guidance">
        <article><span><KeyRound size={15} aria-hidden="true" /></span><div><strong>Website publishable key</strong><p>Visible to site visitors by design. Exact Origin checks help constrain browser use, but origins can be spoofed outside browsers; the key only reaches public catalog data and is not a secret.</p></div></article>
        <article><span><ShieldCheck size={15} aria-hidden="true" /></span><div><strong>Server-only secret</strong><p>Keep this only on your backend and send it as a Bearer token. Never put it in a website, mobile app, source control, or public build.</p></div></article>
      </div>

      <section className="developer-api-example-grid" aria-label="Partner catalog API usage examples">
        <article><span className="article-index">BROWSER REQUEST</span><pre><code>{`fetch("${catalogApiUrl}", {
  headers: { Authorization: "Bearer ptx_pub_YOUR_KEY" }
}).then((response) => response.json());`}</code></pre></article>
        <article><span className="article-index">SERVER REQUEST</span><pre><code>{`curl ${catalogApiUrl} \\
  -H "Authorization: Bearer ptx_sec_YOUR_KEY"`}</code></pre></article>
      </section>
      <p className="developer-api-response-note">The response includes public game metadata and a <code>playUrl</code> for each title. It does not include private builds, player data, account credentials, save data, or developer contact details.</p>

      <section className="developer-api-create-panel" aria-labelledby="developer-api-create-title">
        <div className="developer-api-section-heading"><div><span className="article-index">NEW INTEGRATION</span><h3 id="developer-api-create-title">Register a website or app backend</h3></div><span>Up to 10 active integrations</span></div>
        <form className="developer-api-create-form" onSubmit={(event) => void createIntegration(event)}>
          <label>Integration name<input autoComplete="off" maxLength={80} minLength={2} onChange={(event) => setName(event.target.value)} placeholder="My game portal" required value={name} /></label>
          <label>Allowed website origins <span>Optional for backend-only integrations; use one origin per line with no paths or wildcards.</span><textarea autoComplete="off" onChange={(event) => setOriginsText(event.target.value)} placeholder={"https://games.example.com\nhttp://localhost:3000"} rows={3} value={originsText} /></label>
          <div className="developer-api-form-footer"><p>Use exact HTTPS origins in production. Leave blank if requests come only from your server. Localhost is accepted for development. Mobile apps should call with a server-only secret through their backend.</p><button className="button button-primary" disabled={busy === "create"} type="submit">{busy === "create" ? <LoaderCircle className="admin-spinner" size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />} Create keys</button></div>
        </form>
      </section>

      {oneTimeKeys.length > 0 && (
        <section className="developer-api-onetime" aria-labelledby="developer-api-onetime-title" role="status">
          <div className="developer-api-onetime-heading"><span><Check size={16} aria-hidden="true" /></span><div><span className="article-index">COPY NOW · SHOWN ONCE</span><h3 id="developer-api-onetime-title">Keys for {oneTimeKeys[0].integrationName}</h3><p>Full key values are never stored, returned by list views, or emailed. Save them in your own password manager or server-side secret manager.</p></div><button className="developer-api-dismiss" type="button" aria-label="Dismiss one-time keys" onClick={() => setOneTimeKeys([])}><X size={17} aria-hidden="true" /></button></div>
          <div className="developer-api-onetime-list">{oneTimeKeys.map(({ integrationName, key }) => <div className="developer-api-onetime-key" key={`${integrationName}:${key.id}`}><div><strong>{keyTypeLabel(key.type)}</strong><code>{key.token}</code></div><button className="button button-quiet" type="button" onClick={() => void copyKey(key.token!)}><Clipboard size={14} aria-hidden="true" /> Copy</button></div>)}</div>
        </section>
      )}

      {error && <p className="developer-dashboard-message developer-dashboard-error" role="alert">{error}</p>}
      {status && <p className="developer-dashboard-message developer-dashboard-success" role="status" aria-live="polite">{status}</p>}

      <section className="developer-api-integrations" aria-labelledby="developer-api-integrations-title">
        <div className="developer-api-section-heading"><div><span className="article-index">YOUR REGISTERED CLIENTS</span><h3 id="developer-api-integrations-title">API integrations</h3></div><button className="button button-quiet" disabled={loading || busy !== ""} onClick={() => { setLoading(true); void loadIntegrations(); }} type="button">{loading ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />} Refresh</button></div>
        {loading ? <div className="developer-api-empty" role="status"><LoaderCircle className="admin-spinner" size={16} aria-hidden="true" /> Loading integrations…</div> : integrations.length === 0 ? <div className="developer-api-empty"><KeyRound size={17} aria-hidden="true" /> No integrations yet. Register a website above to issue its first keys.</div> : (
          <div className="developer-api-integration-list">
            {integrations.map((integration) => (
              <article className={`developer-api-integration-card${integration.status === "revoked" ? " developer-api-integration-card-revoked" : ""}`} key={integration.id}>
                <div className="developer-api-integration-heading"><div><span className={`developer-api-state${integration.status === "active" ? " developer-api-state-active" : ""}`}>{integration.status}</span><h4>{integration.name}</h4><small>Created {displayDate(integration.createdAt)}</small></div>
                  {integration.status === "active" && <div className="developer-api-card-actions"><button className="button button-quiet" type="button" disabled={busy !== ""} onClick={() => beginEdit(integration)}><Code2 size={14} aria-hidden="true" /> Edit</button><button className="button button-quiet developer-api-danger-button" type="button" disabled={busy !== ""} onClick={() => void revokeIntegration(integration)}><Trash2 size={14} aria-hidden="true" /> Revoke all</button></div>}
                </div>

                {editingId === integration.id && integration.status === "active" ? (
                  <div className="developer-api-edit-form"><label>Integration name<input maxLength={80} minLength={2} onChange={(event) => setEditName(event.target.value)} value={editName} /></label><label>Allowed website origins<textarea onChange={(event) => setEditOriginsText(event.target.value)} rows={3} value={editOriginsText} /></label><div><button className="button button-primary" type="button" disabled={busy === `${integration.id}:edit`} onClick={() => void saveEdit(integration)}>{busy === `${integration.id}:edit` ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Save settings</button><button className="button button-quiet" type="button" onClick={() => setEditingId("")}><X size={14} aria-hidden="true" /> Cancel</button></div></div>
                ) : (
                  <div className="developer-api-origin-list"><strong>Allowed browser origins</strong><div>{integration.allowedOrigins.length > 0 ? integration.allowedOrigins.map((origin) => <code key={origin}>{origin}</code>) : <span>No website origin registered; use the server-only key from your backend.</span>}</div></div>
                )}

                <div className="developer-api-key-list">{integration.keys.map((key) => <div className={`developer-api-key-row${key.revokedAt ? " developer-api-key-row-revoked" : ""}`} key={key.id}><span className="developer-api-key-icon"><KeyRound size={15} aria-hidden="true" /></span><div className="developer-api-key-copy"><strong>{keyTypeLabel(key.type)}</strong><code>{key.prefix}••••••••</code><small>{key.revokedAt ? `Revoked ${displayDate(key.revokedAt)}` : `Last used ${displayDate(key.lastUsedAt)}`}</small></div>
                    {!key.revokedAt && integration.status === "active" && <div className="developer-api-card-actions"><button className="button button-quiet" type="button" disabled={busy !== ""} onClick={() => void rotateKey(integration, key.type)}>{busy === `${integration.id}:${key.type}` ? <LoaderCircle className="admin-spinner" size={14} aria-hidden="true" /> : <RotateCw size={14} aria-hidden="true" />} Rotate</button><button className="button button-quiet developer-api-danger-button" type="button" disabled={busy !== ""} onClick={() => void revokeKey(integration, key)}><Trash2 size={14} aria-hidden="true" /> Revoke</button></div>}
                  </div>)}</div>
                {integration.status === "active" && (['publishable', 'secret'] as const).filter((type) => !integration.keys.some((key) => key.type === type && !key.revokedAt)).map((type) => <button className="button button-quiet" key={`${integration.id}:${type}:issue`} type="button" disabled={busy !== ""} onClick={() => void rotateKey(integration, type)}><RotateCw size={14} aria-hidden="true" /> Issue {type === "publishable" ? "website" : "server"} key</button>)}
                <p className="developer-api-card-footnote">Rotating a key immediately invalidates its previous value. Requests from a revoked developer account are also denied.</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <aside className="developer-api-future-note"><ArrowUpRight size={15} aria-hidden="true" /><p><strong>Revenue share is not active.</strong> This API is read-only and does not create earnings or payouts. A future partner program will need its own provider, written terms, and separate activation.</p></aside>
    </div>
  );
}
