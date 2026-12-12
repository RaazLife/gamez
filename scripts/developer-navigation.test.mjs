import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const navigation = read("src/lib/developer-navigation.ts");
const dashboardPage = read("src/app/developers/dashboard/page.tsx");
const dashboard = read("src/components/developer-dashboard.tsx");
const publicGuide = read("src/app/developers/page.tsx");
const styles = read("src/app/partners.css");

const sections = ["overview", "new-game", "games", "analytics", "submissions", "profile"];

test("developer control-panel section routes are validated and reachable from the page URL", () => {
  for (const section of sections) {
    assert.match(navigation, new RegExp(`"${section}"`));
    assert.match(dashboard, new RegExp(`section: "${section}"`));
    assert.match(dashboard, new RegExp(`section === "${section}"`));
  }
  assert.match(navigation, /DEVELOPER_SECTIONS\.includes\(value as DeveloperSection\)/);
  assert.match(navigation, /: "overview";/);
  assert.match(dashboardPage, /searchParams: Promise<\{ section\?: string \| string\[\] \}>/);
  assert.match(dashboardPage, /parseDeveloperSection\(requestedSection\)/);
  assert.match(dashboard, /`\/developers\/dashboard\?section=\$\{encodeURIComponent\(section\)\}`/);
});

test("developer workspace keeps approval gates, removes dashboard breadcrumbs, and exposes the public entry point", () => {
  assert.doesNotMatch(dashboardPage, /className="breadcrumb"/);
  assert.match(dashboard, /if \(currentProfileStatus !== "approved"\)/);
  assert.match(dashboard, /<GameSubmissionForm enabled=\{gameSubmissionEnabled\} \/>/);
  assert.match(dashboard, /<DeveloperAccountPage \/>/);
  assert.match(dashboard, /onClick=\{\(\) => void handleSignOut\(\)\}/);
  assert.match(publicGuide, /href="\/developers\/dashboard"/);
  assert.match(styles, /@media \(max-width: 900px\)[\s\S]*?\.developer-control-sidebar \{ position: fixed/);
  assert.match(styles, /\.developer-control-sidebar-open \{ visibility: visible; transform: translateX\(0\); transition-delay: 0s; \}/);
});
