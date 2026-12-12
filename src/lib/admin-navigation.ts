export const ADMIN_SECTIONS = [
  "overview",
  "submissions",
  "developers",
  "affiliates",
  "developer-accounts",
  "players",
  "profile",
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export function parseAdminSection(value: unknown): AdminSection {
  return typeof value === "string" && ADMIN_SECTIONS.includes(value as AdminSection)
    ? value as AdminSection
    : "overview";
}
