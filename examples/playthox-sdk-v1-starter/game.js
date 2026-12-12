(() => {
  "use strict";

  const status = document.querySelector("#save-status");
  const coinsNode = document.querySelector("#coins");
  const levelNode = document.querySelector("#level");
  const errorNode = document.querySelector("#sdk-error");
  const game = { coins: 0, level: 1, score: 0, startedAt: Date.now() };
  let playthox;

  function render() {
    coinsNode.textContent = String(game.coins);
    levelNode.textContent = String(game.level);
  }

  function reportError(error) {
    errorNode.textContent = error instanceof Error ? error.message : "The PlayThox bridge is unavailable.";
  }

  const searchParams = new URL(window.location.href).searchParams;
  const playthoxOrigin = searchParams.get("playthoxOrigin") || searchParams.get("gamezOrigin") || "https://gamez-psi.vercel.app";
  playthox = window.PlayThoxSDK?.connect({
    playthoxOrigin,
    stateVersion: 2,
    migrations: {
      1: (oldState) => ({ ...oldState, score: Number(oldState.score) || 0 }),
    },
    onRestore({ state, slot, stateVersion, migratedFrom }) {
      if (!state) {
        status.textContent = "New game";
        return;
      }
      game.coins = Number.isFinite(state.coins) ? Math.max(0, Math.floor(state.coins)) : 0;
      game.level = Number.isFinite(state.level) ? Math.max(1, Math.floor(state.level)) : 1;
      game.score = Number.isFinite(state.score) ? Math.max(0, Math.floor(state.score)) : 0;
      status.textContent = `Restored ${slot} · v${stateVersion}${migratedFrom ? ` (from v${migratedFrom})` : ""}`;
      render();
    },
    onError: reportError,
  });

  async function saveCheckpoint(slot = "default") {
    if (!playthox) {
      status.textContent = "Open this game inside the local simulator or PlayThox.";
      return;
    }
    const result = await playthox.saveAsync(
      { coins: game.coins, level: game.level, score: game.score },
      { score: game.score, playedSeconds: Math.floor((Date.now() - game.startedAt) / 1000), slot, stateVersion: 2 },
    );
    status.textContent = result.status === "saved"
      ? `Saved ${slot} to ${result.storage}`
      : result.status === "queued" ? `Queued ${slot} · retrying in background` : "Save unavailable";
  }

  document.querySelector("#collect").addEventListener("click", () => {
    game.coins += 1;
    game.score += 10;
    render();
    if (game.coins === 10) void playthox?.achievements.unlock("ten-coins");
  });
  document.querySelector("#save-default").addEventListener("click", () => { void saveCheckpoint(); });
  document.querySelector("#save-campaign").addEventListener("click", () => { void saveCheckpoint("campaign"); });
  document.querySelector("#load-campaign").addEventListener("click", async () => {
    const result = await playthox?.sessions.load({ slot: "campaign" });
    if (result?.status !== "loaded") {
      status.textContent = result?.status === "not-found" ? "Campaign slot is empty" : "Could not load campaign slot";
      return;
    }
    game.coins = Number(result.session.state.coins) || 0;
    game.level = Number(result.session.state.level) || 1;
    game.score = Number(result.session.state.score) || 0;
    status.textContent = `Loaded campaign · v${result.session.stateVersion}`;
    render();
  });
  document.querySelector("#level-up").addEventListener("click", () => {
    game.level += 1;
    game.score += 100;
    render();
    void playthox?.analytics.track("level-complete");
    void saveCheckpoint();
  });

  render();
})();
