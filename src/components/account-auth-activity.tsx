import { Clock3, Fingerprint, MapPin, Monitor } from "lucide-react";
import type { AccountAuthActivityEvent, AccountAuthActivitySummary } from "@/lib/account-profile-types";

function formatDate(value: string | null | undefined) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatCountry(value: string | null) {
  if (!value) return null;
  if (!/^[A-Z]{2}$/.test(value)) return value;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(value) ?? value;
  } catch {
    return value;
  }
}

function formatLocation(event: AccountAuthActivityEvent) {
  return [event.city, event.region, formatCountry(event.country)].filter(Boolean).join(", ") || null;
}

function formatBrowser(event: AccountAuthActivityEvent) {
  const browser = event.browserName
    ? `${event.browserName}${event.browserVersion ? ` ${event.browserVersion}` : ""}`
    : null;
  return [browser, event.operatingSystem, event.deviceType].filter(Boolean).join(" · ") || null;
}

function ActivityCard({ title, event }: { title: string; event: AccountAuthActivityEvent | null }) {
  return (
    <article className="account-auth-event">
      <div className="account-auth-event-title"><Clock3 size={14} aria-hidden="true" /><strong>{title}</strong></div>
      {event ? (
        <dl>
          <div><dt>When</dt><dd>{formatDate(event.occurredAt)}</dd></div>
          <div><dt>IP address</dt><dd>{event.ipAddress ?? "Not available"}</dd></div>
          <div><dt>Approximate location</dt><dd>{formatLocation(event) ?? "Not available"}</dd></div>
          <div><dt>Browser and device</dt><dd>{formatBrowser(event) ?? "Not available"}</dd></div>
          {event.userAgent && <details><summary>Browser user-agent</summary><code>{event.userAgent}</code></details>}
        </dl>
      ) : (
        <p>No sign-in details are available yet.</p>
      )}
    </article>
  );
}

export function AccountAuthActivity({ activity }: { activity: AccountAuthActivitySummary | null | undefined }) {
  return (
    <section className="account-auth-activity" aria-label="Account sign-up and sign-in activity">
      <div className="account-auth-activity-heading">
        <span className="account-panel-icon"><Fingerprint size={16} aria-hidden="true" /></span>
        <div><span className="article-index">ACCOUNT SECURITY</span><h3>Sign-up and sign-in activity</h3></div>
      </div>
      <div className="account-auth-activity-grid">
        <ActivityCard title="Account created" event={activity?.signup ?? null} />
        <ActivityCard title="Most recent sign-in" event={activity?.lastLogin ?? null} />
      </div>
      <p className="account-auth-activity-note"><MapPin size={13} aria-hidden="true" /><span>Location is approximate and depends on network metadata provided by the hosting platform. IP and browser details are visible to the account holder and authorized PlayThox admins.</span><Monitor size={13} aria-hidden="true" /></p>
    </section>
  );
}
