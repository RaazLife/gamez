import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { captureAccountRequestDetails } from "@/lib/account-activity-parser";
import type { AccountAuthActivityEvent, AccountAuthActivitySummary } from "@/lib/account-profile-types";
import type { SelfServiceRole } from "@/lib/account-types";

export const ACCOUNT_AUTH_ACTIVITY_FIELDS = "user_id,role,event_type,occurred_at,ip_address,country,region,city,browser_name,browser_version,operating_system,device_type,user_agent";

export type AccountAuthActivityRow = {
  user_id: string;
  role: SelfServiceRole;
  event_type: "signup" | "login";
  occurred_at: string;
  ip_address: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  browser_name: string | null;
  browser_version: string | null;
  operating_system: string | null;
  device_type: string | null;
  user_agent: string | null;
};

function shapeEvent(row: AccountAuthActivityRow | undefined): AccountAuthActivityEvent | null {
  if (!row) return null;
  return {
    occurredAt: row.occurred_at,
    ipAddress: row.ip_address,
    country: row.country,
    region: row.region,
    city: row.city,
    browserName: row.browser_name,
    browserVersion: row.browser_version,
    operatingSystem: row.operating_system,
    deviceType: row.device_type,
    userAgent: row.user_agent,
  };
}

export function shapeAccountAuthActivity(rows: readonly AccountAuthActivityRow[] | null | undefined): AccountAuthActivitySummary {
  const events = rows ?? [];
  return {
    signup: shapeEvent(events.find((event) => event.event_type === "signup")),
    lastLogin: shapeEvent(events.find((event) => event.event_type === "login")),
  };
}

export async function recordAccountAuthActivity(
  database: SupabaseClient,
  request: Request,
  userId: string,
  role: SelfServiceRole,
  eventType: "signup" | "login",
  occurredAt = new Date().toISOString(),
) {
  const details = captureAccountRequestDetails(request.headers);
  const { error } = await database.from("account_auth_activity").upsert({
    user_id: userId,
    role,
    event_type: eventType,
    occurred_at: occurredAt,
    ip_address: details.ipAddress,
    country: details.country,
    region: details.region,
    city: details.city,
    browser_name: details.browserName,
    browser_version: details.browserVersion,
    operating_system: details.operatingSystem,
    device_type: details.deviceType,
    user_agent: details.userAgent,
  }, { onConflict: "user_id,event_type" });
  return { ok: !error, error: error ?? null };
}
