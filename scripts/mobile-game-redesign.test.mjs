import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const header = read("src/components/site-header.tsx");
const home = read("src/components/home-hub.tsx");
const gamePage = read("src/app/games/[slug]/page.tsx");
const mobileExperience = read("src/components/game-mobile-experience.tsx");
const arcade = read("src/components/arcade-game.tsx");
const partnerFrame = read("src/components/partner-game-frame.tsx");
const releaseMigration = read("supabase/migrations/20261211030937_add_public_game_release_info_rpc.sql");

test("mobile site navigation keeps player login, dashboard routes, and developer games separate", () => {
  assert.match(header, /const isPlayerDashboardPath = pathname === "\/account" \|\| pathname === "\/leaderboard" \|\| pathname === "\/streaks"/);
  assert.match(header, /showMobileNav = pathname === "\/" \|\| pathname\.startsWith\("\/games\/"\) \|\| isPlayerDashboardPath/);
  assert.match(header, /href="\/developers\/dashboard"/);
  assert.match(header, /onClick=\{\(\) => openAuthDialog\("signin"\)\}/);
  assert.match(header, /<span>My games<\/span>/);
  assert.match(header, /isPlayerDashboardPath \? "Player account" : "Login"/);
});

test("mobile home has actionable genre rails and a real featured published game", () => {
  assert.match(home, /mobileCategoryDefinitions/);
  assert.match(home, /mobileCategory\.match\.test\(searchable\)/);
  assert.match(home, /className="mobile-home-categories"/);
  assert.match(home, /mobile-collection-card/);
  assert.match(home, /className="featured-games-section"/);
  assert.match(home, /featuredGames\.map\(\(game, index\)/);
  assert.match(home, /href=\{`\/games\/\$\{featuredGame\.slug\}`\}/);
  assert.match(home, /onSearchChange=\{setSearch\}/);
});

test("mobile game page uses published ratings, share action, real fullscreen play and landscape lock", () => {
  assert.match(mobileExperience, /\/api\/games\/\$\{encodeURIComponent\(slug\)\}\/engagement/);
  assert.match(mobileExperience, /navigator\.share/);
  assert.match(mobileExperience, /stage\.requestFullscreen/);
  assert.match(mobileExperience, /orientation\.lock\("landscape"\)/);
  assert.match(mobileExperience, /\(!isMobile \|\| playerActive\) && <ArcadeGame/);
  assert.match(gamePage, /const playerPromotion = related\[0\] \?\? null/);
  assert.match(gamePage, /<GameMobileExperience game=\{game\} promotedGame=\{playerPromotion\} \/>/);
  assert.match(gamePage, /placement="after-frame"/);
  assert.match(gamePage, /<GameEngagement slug=\{game\.slug\} title=\{game\.title\} \/>/);
});

test("mobile auto-start reaches every built-in game and partner launch flow", () => {
  for (const mode of ["lane", "stack", "memory", "bubble"]) {
    assert.match(arcade, new RegExp(`<${mode === "lane" ? "LaneGame" : mode === "stack" ? "StackGame" : mode === "memory" ? "MemoryGame" : "BubbleGame"} game=\\{game\\} autoStart=\\{autoStart\\} \\/>`));
  }
  assert.match(partnerFrame, /if \(!autoStart \|\| !launchUrl \|\| started \|\| autoStartHandledRef\.current\) return/);
  assert.match(partnerFrame, /void startGame\(\)/);
});

test("public release info exposes only current version and release date for a live licensed game", () => {
  assert.match(releaseMigration, /security definer/i);
  assert.match(releaseMigration, /game\.is_published = true/i);
  assert.match(releaseMigration, /game\.archived_at is null/i);
  assert.match(releaseMigration, /game\.license_status = 'signed'/i);
  assert.match(releaseMigration, /'versionNumber', game\.current_version_number/i);
  assert.match(releaseMigration, /'releasedAt', release\.created_at/i);
  assert.match(releaseMigration, /from public\.published_game_versions/i);
  assert.match(releaseMigration, /revoke all on function public\.get_public_game_release_info\(text\) from public, anon, authenticated/i);
  assert.match(releaseMigration, /grant execute on function public\.get_public_game_release_info\(text\) to anon, authenticated, service_role/i);
  assert.doesNotMatch(releaseMigration, /'launchUrl'|'hostingNotes'|'agreementReference'/i);
});
