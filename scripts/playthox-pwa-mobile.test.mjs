import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const header = read("src/components/site-header.tsx");
const home = read("src/components/home-hub.tsx");
const brand = read("src/components/brand-logo.tsx");
const install = read("src/components/pwa-install-button.tsx");
const serviceWorkerRegistration = read("src/components/pwa-service-worker.tsx");
const layout = read("src/app/layout.tsx");
const styles = read("src/app/globals.css");
const serviceWorker = read("public/sw.js");
const manifest = JSON.parse(read("public/manifest.webmanifest"));

function assertPngSize(path, expected) {
  const png = readFileSync(new URL(`../${path}`, import.meta.url));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${path} is a PNG`);
  assert.equal(png.readUInt32BE(16), expected, `${path} width`);
  assert.equal(png.readUInt32BE(20), expected, `${path} height`);
}

test("PlayThox identity, animated mark, favicon, and social metadata use the new brand", () => {
  assert.match(layout, /applicationName: "PlayThox"/);
  assert.match(layout, /manifest: "\/manifest\.webmanifest"/);
  assert.match(layout, /PlayThox — Free online games/);
  assert.match(layout, /siteName: "PlayThox"/);
  assert.match(brand, /PlayThox home/);
  assert.match(brand, /brand-wordmark-accent/);
  assert.match(styles, /@keyframes playthox-mark-float/);
  assert.match(styles, /@keyframes playthox-spark-twinkle/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(read("public/favicon.svg"), /PlayThox icon/);
  assert.match(read("public/og-cover.svg"), />PlayThox<\/text>/);
});

test("mobile search is opened from the footer instead of a second header control", () => {
  assert.doesNotMatch(header, /className="mobile-header-search"/);
  assert.match(header, /className="search-box desktop-search-box"/);
  assert.match(header, /className="mobile-search-panel"/);
  assert.match(header, /id="mobile-site-search"/);
  assert.match(header, /id="mobile-search-trigger"/);
  assert.match(header, /aria-controls="mobile-search-panel"/);
  assert.match(header, /onSearchChange\) return/);
  assert.match(home, /mobile-site-search/);
  assert.match(styles, /site-header-compact \.header-tools \.desktop-search-box[\s\S]*display: none !important/);
  assert.match(styles, /\.mobile-search-panel \{[\s\S]*position: fixed[\s\S]*bottom: calc\(73px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(styles, /\.mobile-search-field input[\s\S]*font-size: 16px/);
});

test("mobile notifications use a viewport-wide, scrollable panel with readable copy", () => {
  assert.match(header, /aria-haspopup="dialog"/);
  assert.match(header, /aria-expanded=\{notificationsOpen\}/);
  assert.match(header, /id="header-notification-panel" role="dialog"/);
  assert.match(styles, /\.site-header-compact \.header-notification-panel \{[\s\S]*position: fixed[\s\S]*right: 12px; left: 12px[\s\S]*overflow-y: auto/);
  assert.match(styles, /max-height: calc\(100dvh - 88px/);
  assert.match(styles, /\.header-notification-copy-top strong \{ font-size: 12px; \}/);
});

test("PWA manifest, icons, install button, and offline service worker are wired", () => {
  assert.equal(manifest.name, "PlayThox — Free Browser Games");
  assert.equal(manifest.short_name, "PlayThox");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#f4f4ee");
  assert.ok(manifest.icons.some((icon) => icon.sizes === "192x192" && icon.purpose === "any"));
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "any"));
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable"));
  assertPngSize("public/icons/icon-192.png", 192);
  assertPngSize("public/icons/icon-512.png", 512);
  assertPngSize("public/icons/icon-maskable-512.png", 512);
  assertPngSize("public/icons/apple-touch-icon.png", 180);
  assert.match(layout, /appleWebApp: \{ capable: true, title: "PlayThox"/);
  assert.match(layout, /<PwaServiceWorker \/>/);
  assert.match(serviceWorkerRegistration, /navigator\.serviceWorker\.register\("\/sw\.js", \{ scope: "\/" \}\)/);
  assert.match(install, /beforeinstallprompt/);
  assert.match(install, /await prompt\.prompt\(\)/);
  assert.match(install, /Add to Home Screen/);
  assert.match(serviceWorker, /caches\.open\(CACHE_NAME\)/);
  assert.match(serviceWorker, /request\.mode === "navigate"/);
  assert.match(serviceWorker, /caches\.match\("\/offline\.html"\)/);
  assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
});
