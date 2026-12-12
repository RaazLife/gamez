import "server-only";

import { createHash } from "node:crypto";
import { after } from "next/server";
import { getAdminEmails } from "@/lib/admin-emails";
import { isValidAccountEmail } from "@/lib/developer-profile";
import { siteUrl } from "@/lib/games";

type WorkflowNotice = {
  to: string | null | undefined;
  eventKey: string;
  subject: string;
  heading: string;
  message: string;
  detail?: string | null;
  actionLabel?: string;
  actionPath?: string;
};

type AdminNotice = Omit<WorkflowNotice, "to">;

export type EmailDeliveryStatus = "sent" | "not_configured" | "failed" | "skipped";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function safeActionUrl(path: string | undefined) {
  if (!path) return null;
  try {
    const base = new URL(siteUrl);
    const url = new URL(path, base);
    return url.origin === base.origin && url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function sendWorkflowNotice(notice: WorkflowNotice, audience: "developer" | "affiliate" | "admin"): Promise<EmailDeliveryStatus> {
  const recipient = notice.to?.trim().toLowerCase() ?? "";
  if (!isValidAccountEmail(recipient)) return "skipped";

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.GAMEZ_EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    console.warn("[workflow-email] skipped: configure RESEND_API_KEY and GAMEZ_EMAIL_FROM to enable delivery.");
    return "not_configured";
  }

  const detail = notice.detail?.trim() ?? "";
  const actionUrl = safeActionUrl(notice.actionPath);
  const audienceLabel = audience === "admin"
    ? "PLAYTHOX · REVIEW TEAM"
    : audience === "affiliate"
      ? "PLAYTHOX · AFFILIATE UPDATE"
      : "PLAYTHOX · DEVELOPER UPDATE";
  const text = [
    notice.heading,
    "",
    notice.message,
    ...(detail ? ["", `Review details: ${detail}`] : []),
    ...(actionUrl && notice.actionLabel ? ["", `${notice.actionLabel}: ${actionUrl}`] : []),
    "",
    "PlayThox · Good games for your next break",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4ee;color:#20271f;font-family:Arial,sans-serif"><div style="max-width:600px;margin:32px auto;padding:0 16px"><div style="background:#fff;border:1px solid #e2e5dc;border-radius:16px;padding:32px"><p style="margin:0 0 18px;color:#52714d;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase">${escapeHtml(audienceLabel)}</p><h1 style="margin:0 0 16px;font-size:26px;line-height:1.2">${escapeHtml(notice.heading)}</h1><p style="margin:0 0 18px;font-size:16px;line-height:1.6">${escapeHtml(notice.message).replace(/\n/g, "<br>")}</p>${detail ? `<div style="margin:20px 0;padding:16px;border-left:3px solid #78936c;background:#f6f7f2"><strong>Review details</strong><p style="margin:8px 0 0;line-height:1.6;white-space:pre-wrap">${escapeHtml(detail)}</p></div>` : ""}${actionUrl && notice.actionLabel ? `<p style="margin:24px 0"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#365d3a;color:#fff;font-weight:700;text-decoration:none">${escapeHtml(notice.actionLabel)}</a></p>` : ""}<hr style="border:0;border-top:1px solid #e2e5dc;margin:24px 0 16px"><p style="margin:0;color:#687267;font-size:13px">PlayThox · Good games for your next break</p></div></div></body></html>`;
  const idempotencyKey = `gamez-${createHash("sha256").update(notice.eventKey).digest("hex")}`;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        subject: notice.subject,
        html,
        text,
        ...(process.env.GAMEZ_EMAIL_REPLY_TO?.trim() ? { reply_to: process.env.GAMEZ_EMAIL_REPLY_TO.trim() } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.warn(`[workflow-email] provider rejected a notice (HTTP ${response.status}).`);
      return "failed";
    }
    return "sent";
  } catch {
    console.warn("[workflow-email] delivery request failed.");
    return "failed";
  }
}

export async function sendDeveloperNotice(notice: WorkflowNotice): Promise<EmailDeliveryStatus> {
  return sendWorkflowNotice(notice, "developer");
}

export async function sendAdminNotice(notice: WorkflowNotice): Promise<EmailDeliveryStatus> {
  return sendWorkflowNotice(notice, "admin");
}

export function scheduleDeveloperNotice(notice: WorkflowNotice) {
  after(async () => {
    try {
      await sendDeveloperNotice(notice);
    } catch {
      console.warn("[workflow-email] scheduled developer notice failed unexpectedly.");
    }
  });
}

export function scheduleAffiliateNotice(notice: WorkflowNotice) {
  after(async () => {
    try {
      await sendWorkflowNotice(notice, "affiliate");
    } catch {
      console.warn("[workflow-email] scheduled affiliate notice failed unexpectedly.");
    }
  });
}

export function scheduleAdminNotice(notice: AdminNotice) {
  after(async () => {
    try {
      const recipients = Array.from(getAdminEmails());
      if (recipients.length === 0) {
        console.warn("[workflow-email] skipped admin notice: configure GAMEZ_ADMIN_EMAILS with the review-team recipients.");
        return;
      }
      await Promise.all(recipients.map((to) => sendAdminNotice({
        ...notice,
        to,
        eventKey: `${notice.eventKey}:admin:${createHash("sha256").update(to.toLowerCase()).digest("hex")}`,
      })));
    } catch {
      console.warn("[workflow-email] scheduled admin notice failed unexpectedly.");
    }
  });
}
