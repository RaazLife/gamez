import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const watermark = read("src/components/brand-watermark.tsx");
const brandMark = read("public/brand-mark.svg");
const arcade = read("src/components/arcade-game.tsx");
const partnerFrame = read("src/components/partner-game-frame.tsx");
const gameCard = read("src/components/game-card.tsx");
const home = read("src/components/home-hub.tsx");
const mobileGame = read("src/components/game-mobile-experience.tsx");
const developerDashboard = read("src/components/developer-dashboard.tsx");
const playerAccount = read("src/components/player-account-page.tsx");
const siteHeader = read("src/components/site-header.tsx");
const globalStyles = read("src/app/globals.css");
const partnerStyles = read("src/app/partners.css");

test("PlayThox watermark retains the official logo and only the game-frame variant is transparent", () => {
  assert.match(watermark, /src="\/brand-mark\.svg"/);
  assert.match(watermark, /animated\?: boolean/);
  assert.match(watermark, /aria-hidden="true"/);
  assert.match(watermark, /<span>PlayThox<\/span>/);
  assert.match(watermark, /"frame" \| "thumbnail" \| "feature" \| "micro"/);
  assert.match(brandMark, /linearGradient id="playthox-surface"/);
  assert.match(globalStyles, /\.brand-watermark \{[\s\S]*background: rgba\(15,25,20,\.72\); border: 1px solid/);
  assert.match(globalStyles, /\.brand-watermark-frame \{[^}]*background: transparent; border: 0; border-radius: 0; box-shadow: none/);
});

test("game-frame watermark introduces itself while loading and stays visible in fullscreen", () => {
  assert.match(arcade, /className=\{`arcade-playfield[^`]+`\}[\s\S]*<Playable[\s\S]*<BrandWatermark variant="frame" animated=\{watermarkIntroActive \|\| partnerFrameLoading\} \/>/);
  assert.match(arcade, /onLoadingChange=\{setPartnerFrameLoading\}/);
  assert.match(arcade, /setWatermarkIntroActive\(false\)/);
  assert.match(arcade, /onClick=\{toggleFullscreen\}/);
  assert.match(partnerFrame, /onLoadingChange\?\.\(true\)/);
  assert.match(partnerFrame, /onLoad=\{\(\) => \{[\s\S]*setFrameLoaded\(true\);[\s\S]*onLoadingChange\?\.\(false\);/);
  assert.match(globalStyles, /\.brand-watermark-frame \{[^}]*top: 12px; left: 12px; z-index: 20/);
  assert.match(globalStyles, /@keyframes playthox-watermark-intro[\s\S]*translate3d\(-12px, 2px, 0\)/);
  assert.match(globalStyles, /\.arcade-window:fullscreen \.arcade-playfield \{[\s\S]*aspect-ratio: auto/);
  assert.match(globalStyles, /\.game-player-stage:fullscreen \{[\s\S]*display: flex/);
  assert.match(globalStyles, /\.brand-watermark \{[\s\S]*pointer-events: none/);
  assert.match(globalStyles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.brand-watermark-animated \{ animation: none/);
  assert.match(partnerFrame, /allow="autoplay; gamepad"/);
  assert.doesNotMatch(partnerFrame, /allowFullScreen|allow="[^"]*fullscreen/i);
});

test("watermarks appear on standalone, featured, and player-page cover artwork", () => {
  assert.match(gameCard, /<BrandWatermark variant="thumbnail" \/>/);
  assert.match(home, /<BrandWatermark variant="feature" \/>/);
  assert.match(mobileGame, /<BrandWatermark variant="frame" \/>/);
  assert.match(playerAccount, /<BrandWatermark variant="micro" \/>/);
  assert.match(siteHeader, /<BrandWatermark variant="micro" \/>/);
});

test("developer-uploaded current and proposed thumbnails are branded in the dashboard", () => {
  assert.match(developerDashboard, /<BrandWatermark variant="thumbnail" \/>/);
  assert.match(developerDashboard, /developer-pending-art-wrap[\s\S]*<BrandWatermark variant="micro" \/>/);
  assert.match(partnerStyles, /\.developer-managed-game-art > \.brand-watermark-thumbnail/);
  assert.match(partnerStyles, /\.developer-pending-art-wrap \{[\s\S]*overflow: hidden/);
  assert.match(partnerStyles, /@media[\s\S]*\.developer-pending-art-wrap \{ width: 50px; height: 34px; \}/);
});

test("watermarks remain sized and anchored on narrow screens", () => {
  assert.match(globalStyles, /@media \(max-width: 560px\) \{[\s\S]*\.brand-watermark-frame \{ --watermark-opacity: \.76; top: 8px; left: 8px; padding: 0/);
  assert.match(globalStyles, /\.brand-watermark-thumbnail > img \{ width: 12px; height: 12px; \}/);
  assert.match(globalStyles, /\.mobile-game-hero \{ position: relative;/);
});
