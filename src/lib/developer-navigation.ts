export const DEVELOPER_SECTIONS = [
  "overview",
  "new-game",
  "games",
  "analytics",
  "api-access",
  "submissions",
  "profile",
] as const;

export type DeveloperSection = (typeof DEVELOPER_SECTIONS)[number];

export function parseDeveloperSection(value: unknown): DeveloperSection {
  return typeof value === "string" && DEVELOPER_SECTIONS.includes(value as DeveloperSection)
    ? value as DeveloperSection
    : "overview";
}
