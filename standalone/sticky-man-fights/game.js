(() => {
  "use strict";

  const LEVELS = [
    {
      name: "Rooftop Warm-Up",
      place: "SUNSET DISTRICT",
      rounds: 2,
      enemy: "Street Rookie",
      sky: ["#202b52", "#4c3158", "#e38369"],
    },
    {
      name: "Market Mayhem",
      place: "OLD TOWN",
      rounds: 2,
      enemy: "Market Bruiser",
      sky: ["#26344f", "#65445a", "#e99b70"],
    },
    {
      name: "Neon Alley",
      place: "NIGHT MARKET",
      rounds: 3,
      enemy: "Alley Ace",
      sky: ["#172a4c", "#493f71", "#d57281"],
    },
    {
      name: "Bridge Brawl",
      place: "RIVER CROSSING",
      rounds: 2,
      enemy: "Iron Guard",
      sky: ["#1e3052", "#515274", "#d9877b"],
    },
    {
      name: "Champion's Ring",
      place: "THE MAIN EVENT",
      rounds: 1,
      enemy: "The Stick Boss",
      sky: ["#191c3d", "#49335e", "#bc675e"],
    },
  ];
  const WIDTH = 960;
  const HEIGHT = 540;
  const GROUND_Y = 425;
  const STORAGE_KEY = "sticky-man-fights:progress:v1";
  const ALLOWED_GAMEZ_ORIGINS = new Set(["https://gamez-psi.vercel.app"]);
  const canvas = document.querySelector("#game-canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const stage = document.querySelector("#game-stage");
  const overlay = document.querySelector("#overlay");
  const overlayCard = document.querySelector("#overlay-card");
  const touchControls = document.querySelector("#touch-controls");
  const keys = new Set();
  const touch = { left: false, right: false, block: false };
  let unlockedLevel = 1;
  let selectedLevel = 1;
  let bestScore = 0;
  let previousTime = 0;
  let hudElapsed = 0;
  let previousStatus = "menu";
  let pixelRatio = 1;
  let gamezBridgeAvailable = false;
  let gamezOrigin = null;
  let gamezBridgeToken = null;
  let gamezSaveTimer = 0;

  const model = {
    status: "menu",
    level: 1,
    wave: 1,
    player: makePlayer(),
    enemy: makeEnemy(1, 1),
    score: 0,
    elapsed: 0,
    transition: 0,
  };

  function makePlayer(health = 100) {
    return {
      x: 245,
      jumpY: 0,
      jumpVelocity: 0,
      health,
      maxHealth: 100,
      facing: 1,
      attackTimer: 0,
      attackCooldown: 0,
      attackLanded: false,
      stun: 0,
      hitFlash: 0,
      blocking: false,
      stride: 0,
      damage: 25,
      speed: 255,
      isBoss: false,
    };
  }

  function enemyStats(levelNumber, waveNumber) {
    const isBoss = levelNumber === LEVELS.length;
    return {
      maxHealth: isBoss ? 205 : 70 + levelNumber * 13 + (waveNumber - 1) * 10,
      damage: isBoss ? 15 : 6 + levelNumber * 2,
      speed: 95 + levelNumber * 8,
      isBoss,
    };
  }

  function makeEnemy(levelNumber, waveNumber, health) {
    const stats = enemyStats(levelNumber, waveNumber);
    return {
      x: 715,
      jumpY: 0,
      jumpVelocity: 0,
      health: health ?? stats.maxHealth,
      maxHealth: stats.maxHealth,
      facing: -1,
      attackTimer: 0,
      attackCooldown: 0.8,
      attackLanded: false,
      stun: 0,
      hitFlash: 0,
      blocking: false,
      stride: 0,
      damage: stats.damage,
      speed: stats.speed,
      isBoss: stats.isBoss,
    };
  }

  function newFight(
    levelNumber,
    waveNumber = 1,
    score = 0,
    playerHealth = 100,
  ) {
    return {
      status: "fighting",
      level: levelNumber,
      wave: waveNumber,
      player: makePlayer(playerHealth),
      enemy: makeEnemy(levelNumber, waveNumber),
      score,
      elapsed: 0,
      transition: 0,
    };
  }

  function readProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
      if (
        Number.isInteger(saved.unlockedLevel) &&
        saved.unlockedLevel >= 1 &&
        saved.unlockedLevel <= LEVELS.length
      ) {
        unlockedLevel = saved.unlockedLevel;
        selectedLevel = unlockedLevel;
      }
      if (Number.isFinite(saved.bestScore) && saved.bestScore >= 0)
        bestScore = Math.floor(saved.bestScore);
    } catch {
      // Private browsing or blocked storage should never prevent a new run.
    }
    renderSaveStatus();
  }

  function currentCheckpoint() {
    return {
      unlockedLevel,
      bestScore,
      lastCompletedLevel: Math.max(0, unlockedLevel - 1),
    };
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentCheckpoint()));
    } catch {
      // The current run remains playable if local storage is unavailable.
    }
    if (gamezBridgeAvailable) {
      clearTimeout(gamezSaveTimer);
      gamezSaveTimer = window.setTimeout(() => void syncCheckpoint(), 500);
    }
    renderSaveStatus();
  }

  function rememberBestScore() {
    if (model.score <= bestScore) return;
    bestScore = Math.floor(model.score);
    saveProgress();
  }

  function renderSaveStatus(message) {
    const status = document.querySelector("#checkpoint-status");
    const button = document.querySelector("#sync-checkpoint");
    const instructions = document.querySelector("#checkpoint-help");
    if (!status || !button || !instructions) return;
    button.hidden = !gamezBridgeAvailable;
    instructions.hidden = gamezBridgeAvailable;
    if (message) {
      status.textContent = message;
    } else if (!gamezBridgeAvailable) {
      status.textContent = "Progress saves in this browser only. Sign in on the PlayThox game page to sync it to your account.";
    } else {
      status.textContent = "Connected to PlayThox. Checkpoints are sent to your PlayThox player session and kept in this browser.";
    }
  }

  function syncCheckpoint() {
    if (!gamezBridgeAvailable || !gamezOrigin) return;
    window.parent.postMessage({
      channel: "gamez",
      type: "gamez:session:save",
      state: currentCheckpoint(),
      score: bestScore,
      playedSeconds: Math.floor(model.elapsed),
      ...(gamezBridgeToken ? { bridgeToken: gamezBridgeToken } : {}),
    }, gamezOrigin);
    renderSaveStatus("Checkpoint sent to PlayThox. Browser progress is saved on this device too.");
  }

  function receiveGamezMessage(event) {
    if (
      window.parent === window ||
      event.source !== window.parent ||
      !ALLOWED_GAMEZ_ORIGINS.has(event.origin)
    ) return;
    const message = event.data;
    if (!message || typeof message !== "object" || Array.isArray(message)) return;
    if (
      message.channel !== "gamez" ||
      message.type !== "gamez:session:restore" ||
      message.version !== 1
    ) return;

    const token = typeof message.bridgeToken === "string" && message.bridgeToken.length >= 32
      ? message.bridgeToken
      : null;
    if (message.bridgeToken !== undefined && !token) return;

    gamezBridgeAvailable = true;
    gamezOrigin = event.origin;
    gamezBridgeToken = token;

    const remoteState = message.state;
    if (remoteState && typeof remoteState === "object" && !Array.isArray(remoteState)) {
      const restoredUnlocked = remoteState.unlockedLevel;
      const restoredScore = remoteState.bestScore;
      if (Number.isInteger(restoredUnlocked) && restoredUnlocked >= 1 && restoredUnlocked <= LEVELS.length) {
        unlockedLevel = Math.max(unlockedLevel, restoredUnlocked);
        selectedLevel = unlockedLevel;
      }
      if (Number.isFinite(restoredScore) && restoredScore >= 0) {
        bestScore = Math.max(bestScore, Math.floor(restoredScore));
      }
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentCheckpoint()));
    } catch {
      // A private browser can still play; PlayThox will retain the account save.
    }
    window.parent.postMessage({
      channel: "gamez",
      type: "gamez:session:ready",
      ...(gamezBridgeToken ? { bridgeToken: gamezBridgeToken } : {}),
    }, gamezOrigin);
    saveProgress();
    renderSaveStatus("PlayThox save bridge connected. Checkpoints save locally and can sync through your PlayThox account.");
    renderMenu(Math.min(unlockedLevel, selectedLevel));
  }

  function announce(message) {
    document.querySelector("#live-status").textContent = message;
  }

  function clearInputs() {
    keys.clear();
    touch.left = false;
    touch.right = false;
    touch.block = false;
  }

  function focusStage() {
    stage.focus({ preventScroll: true });
  }

  function startLevel(levelNumber, carryScore = false) {
    const safeLevel = Math.max(
      1,
      Math.min(unlockedLevel, Math.min(LEVELS.length, Math.floor(levelNumber))),
    );
    const next = newFight(safeLevel, 1, carryScore ? model.score : 0);
    Object.assign(model, next);
    selectedLevel = safeLevel;
    clearInputs();
    overlay.hidden = true;
    touchControls.hidden = false;
    updateHud();
    focusStage();
    announce(`Level ${safeLevel}, ${LEVELS[safeLevel - 1].name}. Fight!`);
  }

  function renderMenu(levelNumber = selectedLevel) {
    model.status = "menu";
    selectedLevel = Math.max(
      1,
      Math.min(unlockedLevel, Math.floor(levelNumber)),
    );
    touchControls.hidden = true;
    overlay.hidden = false;
    overlayCard.className = "overlay-card menu-card";
    overlayCard.innerHTML = `
      <span class="overlay-kicker">FIVE-LEVEL CAMPAIGN</span>
      <h2>Pick a fight.<br><em>Make a legend.</em></h2>
      <p>Read the rhythm, dodge the swing, and punch your way through five arenas.</p>
      <div class="level-select" id="level-select" aria-label="Choose an unlocked level"></div>
      <span class="selected-level" id="selected-level-label"></span>
      <button class="start-button" id="start-fight" type="button"><span aria-hidden="true">▶</span> Start fight</button>
      <span class="key-hint">A / D MOVE <i></i> J PUNCH <i></i> K BLOCK <i></i> W JUMP</span>
    `;
    const selector = overlayCard.querySelector("#level-select");
    LEVELS.forEach((level, index) => {
      const number = index + 1;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `level-button${number === selectedLevel ? " selected" : ""}`;
      button.disabled = number > unlockedLevel;
      button.textContent = button.disabled
        ? "···"
        : String(number).padStart(2, "0");
      button.setAttribute(
        "aria-label",
        button.disabled
          ? `Level ${number}, locked`
          : `Select level ${number}: ${level.name}`,
      );
      button.setAttribute("aria-pressed", String(number === selectedLevel));
      button.addEventListener("click", () => renderMenu(number));
      selector.append(button);
    });
    overlayCard.querySelector("#selected-level-label").textContent =
      LEVELS[selectedLevel - 1].place;
    overlayCard
      .querySelector("#start-fight")
      .addEventListener("click", () => startLevel(selectedLevel));
    announce("Choose an unlocked arena to begin.");
  }

  function adSlotPlaceholder(placement) {
    return `
      <aside class="sample-ad-slot" aria-label="Sample advertisement placement">
        <span>AD SPACE · SAMPLE ONLY</span>
        <strong>Future intermission slot</strong>
        <small>${placement} · no ad is loaded or tracked.</small>
      </aside>
    `;
  }

  function renderResult(kind) {
    touchControls.hidden = true;
    overlay.hidden = false;
    overlayCard.className = "overlay-card result-card";
    if (kind === "level-clear") {
      const nextLevel = model.level + 1;
      overlayCard.innerHTML = `
        <span class="overlay-kicker">LEVEL CLEARED</span>
        <h2>Nice work,<br><em>fighter.</em></h2>
        <p>${LEVELS[model.level - 1].name} is yours. Level ${nextLevel} is now unlocked.</p>
        ${adSlotPlaceholder("After level clear, before the next level")}
        <button class="start-button" id="next-level" type="button"><span aria-hidden="true">➜</span> Next level</button>
        <button class="quiet-button" id="choose-level" type="button">Choose another level</button>
      `;
      overlayCard
        .querySelector("#next-level")
        .addEventListener("click", () => startLevel(nextLevel, true));
      overlayCard
        .querySelector("#choose-level")
        .addEventListener("click", () => renderMenu(nextLevel));
      announce(`Level ${model.level} cleared. Level ${nextLevel} unlocked.`);
    } else if (kind === "defeat") {
      overlayCard.innerHTML = `
        <span class="overlay-kicker warm">KNOCKED DOWN · LEVEL ${model.level}</span>
        <h2>Shake it off.<br><em>Run it back.</em></h2>
        <p>You made it to round ${model.wave}. Block the heavy swings, then look for your opening.</p>
        ${adSlotPlaceholder("After defeat, before retry or level select")}
        <button class="start-button" id="retry-level" type="button"><span aria-hidden="true">↻</span> Retry level</button>
        <button class="quiet-button" id="choose-level" type="button">Level select</button>
      `;
      overlayCard
        .querySelector("#retry-level")
        .addEventListener("click", () => startLevel(model.level));
      overlayCard
        .querySelector("#choose-level")
        .addEventListener("click", () =>
          renderMenu(Math.min(unlockedLevel, model.level)),
        );
      announce(
        `Knocked down on level ${model.level}. Retry or choose an unlocked level.`,
      );
    } else {
      overlayCard.innerHTML = `
        <span class="overlay-kicker">ARENA CHAMPION</span>
        <h2>The whole arena<br><em>knows your name.</em></h2>
        <p>You cleared all five levels with a score of ${Math.floor(model.score)}. Want a rematch?</p>
        ${adSlotPlaceholder("After campaign completion, before rematch")}
        <button class="start-button" id="rematch-boss" type="button"><span aria-hidden="true">↻</span> Rematch the boss</button>
        <button class="quiet-button" id="choose-level" type="button">Level select</button>
      `;
      overlayCard
        .querySelector("#rematch-boss")
        .addEventListener("click", () => startLevel(LEVELS.length, true));
      overlayCard
        .querySelector("#choose-level")
        .addEventListener("click", () => renderMenu(unlockedLevel));
      announce("Arena champion. All five levels cleared.");
    }
    focusStage();
  }

  function updateHud() {
    const level = LEVELS[model.level - 1];
    const player = model.player;
    const enemy = model.enemy;
    document.querySelector("#player-health-value").textContent = String(
      Math.max(0, Math.ceil(player.health)),
    );
    document.querySelector("#player-health-bar").style.width =
      `${clamp((player.health / player.maxHealth) * 100, 0, 100)}%`;
    document.querySelector("#enemy-health-value").textContent = String(
      Math.max(0, Math.ceil(enemy.health)),
    );
    document.querySelector("#enemy-health-bar").style.width =
      `${clamp((enemy.health / enemy.maxHealth) * 100, 0, 100)}%`;
    document.querySelector("#enemy-name").textContent = enemy.isBoss
      ? "THE STICK BOSS"
      : `${level.enemy.toUpperCase()} ${model.wave}`;
    document.querySelector("#level-round-label").textContent =
      `LEVEL ${String(model.level).padStart(2, "0")} · ROUND ${model.wave}/${level.rounds}`;
    document.querySelector("#level-name").textContent = level.name;
    document.querySelector("#score-value").textContent = String(
      Math.floor(model.score),
    );
    document.querySelector("#best-value").textContent = String(bestScore);
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function drawFighter(actor, color, isEnemy, time) {
    const feet = GROUND_Y + actor.jumpY;
    const moving = Math.abs(actor.stride) > 0.03;
    const step = moving ? Math.sin(time * 13) * 9 : 0;
    const attacking = actor.attackTimer > 0;
    const lineWidth = actor.isBoss ? 12 : 10;

    context.save();
    context.translate(actor.x, feet);
    context.scale(actor.facing, 1);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = actor.hitFlash > 0 ? "#fff7dd" : color;
    context.fillStyle = actor.hitFlash > 0 ? "#fff7dd" : color;
    context.lineWidth = lineWidth;
    context.shadowColor = color;
    context.shadowBlur = attacking ? 23 : 12;

    context.beginPath();
    context.arc(0, -112, actor.isBoss ? 23 : 19, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;

    context.beginPath();
    context.moveTo(0, -91);
    context.lineTo(0, -45);
    context.moveTo(0, -77);
    if (actor.blocking && !isEnemy) {
      context.lineTo(18, -96);
      context.moveTo(0, -77);
      context.lineTo(31, -90);
      context.moveTo(18, -96);
      context.lineTo(34, -111);
      context.moveTo(31, -90);
      context.lineTo(42, -107);
    } else if (attacking) {
      context.lineTo(18, -67);
      context.lineTo(53, -70);
      context.moveTo(0, -77);
      context.lineTo(-19, -59);
      context.lineTo(-30, -41);
    } else {
      context.lineTo(19, -59 + step * 0.18);
      context.lineTo(28, -39 + step * 0.18);
      context.moveTo(0, -77);
      context.lineTo(-18, -59 - step * 0.18);
      context.lineTo(-28, -39 - step * 0.18);
    }
    context.moveTo(0, -45);
    context.lineTo(-19 + step, -19);
    context.lineTo(-29 + step, 0);
    context.moveTo(0, -45);
    context.lineTo(18 - step, -19);
    context.lineTo(29 - step, 0);
    context.stroke();

    if (attacking && !actor.attackLanded) {
      context.strokeStyle = isEnemy
        ? "rgba(255,179,133,.4)"
        : "rgba(167,248,255,.46)";
      context.lineWidth = 5;
      context.beginPath();
      context.arc(28, -71, 31, -0.85, 0.65);
      context.stroke();
    }
    if (actor.blocking && !isEnemy) {
      context.strokeStyle = "rgba(173,250,243,.55)";
      context.lineWidth = 3;
      context.beginPath();
      context.arc(4, -78, 47, -1.16, 0.18);
      context.stroke();
    }
    context.restore();
  }

  function drawArena(state) {
    const level = LEVELS[state.level - 1];
    const isBossLevel = state.level === LEVELS.length;
    const sky = context.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, level.sky[0]);
    sky.addColorStop(0.56, level.sky[1]);
    sky.addColorStop(1, level.sky[2]);
    context.fillStyle = sky;
    context.fillRect(0, 0, WIDTH, HEIGHT);

    const sunX = isBossLevel ? 480 : 700 - state.level * 45;
    const sunGlow = context.createRadialGradient(sunX, 190, 12, sunX, 190, 165);
    sunGlow.addColorStop(0, "rgba(255,207,132,.8)");
    sunGlow.addColorStop(1, "rgba(255,151,120,0)");
    context.fillStyle = sunGlow;
    context.fillRect(sunX - 180, 10, 360, 360);
    context.fillStyle = "rgba(255,194,122,.66)";
    context.beginPath();
    context.arc(sunX, 205, 93, Math.PI, Math.PI * 2);
    context.fill();
    for (let stripe = 0; stripe < 5; stripe += 1) {
      context.fillStyle = "rgba(84,50,79,.2)";
      context.fillRect(sunX - 100, 157 + stripe * 21, 200, 7);
    }

    const buildings = [
      { x: 0, width: 108, height: 143 },
      { x: 118, width: 74, height: 204 },
      { x: 203, width: 113, height: 117 },
      { x: 628, width: 98, height: 148 },
      { x: 739, width: 93, height: 224 },
      { x: 839, width: 121, height: 130 },
    ];
    buildings.forEach((building, index) => {
      context.fillStyle =
        index % 2 ? "rgba(32,35,68,.56)" : "rgba(46,38,74,.61)";
      context.fillRect(
        building.x,
        GROUND_Y - building.height,
        building.width,
        building.height,
      );
      for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 3; column += 1) {
          if ((row + column + index) % 2 === 0) {
            context.fillStyle = "rgba(255,210,145,.33)";
            context.fillRect(
              building.x + 14 + column * 27,
              GROUND_Y - building.height + 25 + row * 31,
              9,
              12,
            );
          }
        }
      }
    });

    const floor = context.createLinearGradient(0, GROUND_Y, 0, HEIGHT);
    floor.addColorStop(0, "#53394f");
    floor.addColorStop(1, "#1c223c");
    context.fillStyle = floor;
    context.fillRect(0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y);
    context.strokeStyle = "rgba(255,189,132,.54)";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(0, GROUND_Y);
    context.lineTo(WIDTH, GROUND_Y);
    context.stroke();
    context.strokeStyle = "rgba(255,198,144,.11)";
    context.lineWidth = 1;
    for (let x = -200; x < 1200; x += 70) {
      context.beginPath();
      context.moveTo(WIDTH / 2, GROUND_Y);
      context.lineTo(x, HEIGHT);
      context.stroke();
    }
    for (let y = GROUND_Y + 34; y < HEIGHT; y += 35) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(WIDTH, y);
      context.stroke();
    }

    context.save();
    context.textAlign = "center";
    context.fillStyle = "rgba(255,237,198,.6)";
    context.font = "800 12px system-ui, sans-serif";
    context.fillText(level.place, WIDTH / 2, 88);
    context.restore();

    [state.player, state.enemy].forEach((actor) => {
      const shadow = context.createRadialGradient(
        actor.x,
        GROUND_Y + 4,
        2,
        actor.x,
        GROUND_Y + 4,
        66,
      );
      shadow.addColorStop(0, "rgba(7,11,28,.54)");
      shadow.addColorStop(1, "rgba(7,11,28,0)");
      context.fillStyle = shadow;
      context.beginPath();
      context.ellipse(actor.x, GROUND_Y + 4, 66, 15, 0, 0, Math.PI * 2);
      context.fill();
    });

    drawFighter(state.player, "#a8f5f2", false, state.elapsed);
    drawFighter(
      state.enemy,
      state.enemy.isBoss ? "#ffbd79" : "#ff8d78",
      true,
      state.elapsed,
    );
    if (state.status === "intermission") {
      context.save();
      context.textAlign = "center";
      context.fillStyle = "rgba(255,244,217,.83)";
      context.font = "900 16px system-ui, sans-serif";
      context.fillText("NEXT CHALLENGER", WIDTH / 2, 147);
      context.restore();
    }
  }

  function tryHit(attacker, target, attackerIsPlayer) {
    if (
      Math.abs(attacker.x - target.x) > 112 ||
      Math.abs(attacker.jumpY - target.jumpY) > 54
    )
      return;
    if (attackerIsPlayer) {
      target.health = Math.max(0, target.health - attacker.damage);
      target.stun = 0.17;
      target.hitFlash = 0.13;
      model.score += 10;
    } else {
      const damage = target.blocking
        ? Math.max(2, Math.ceil(attacker.damage * 0.18))
        : attacker.damage;
      target.health = Math.max(0, target.health - damage);
      target.stun = target.blocking ? 0.04 : 0.19;
      target.hitFlash = 0.13;
    }
  }

  function updateActor(actor, delta) {
    actor.attackCooldown = Math.max(0, actor.attackCooldown - delta);
    actor.stun = Math.max(0, actor.stun - delta);
    actor.hitFlash = Math.max(0, actor.hitFlash - delta);
    if (actor.attackTimer > 0)
      actor.attackTimer = Math.max(0, actor.attackTimer - delta);
    if (actor.jumpY < 0 || actor.jumpVelocity < 0) {
      actor.jumpY += actor.jumpVelocity * delta;
      actor.jumpVelocity += 1320 * delta;
      if (actor.jumpY > 0) {
        actor.jumpY = 0;
        actor.jumpVelocity = 0;
      }
    }
  }

  function updateFight(delta) {
    const player = model.player;
    const enemy = model.enemy;
    updateActor(player, delta);
    updateActor(enemy, delta);

    const movingLeft = keys.has("KeyA") || keys.has("ArrowLeft") || touch.left;
    const movingRight =
      keys.has("KeyD") || keys.has("ArrowRight") || touch.right;
    player.blocking = (keys.has("KeyK") || touch.block) && player.stun <= 0;
    const movement = Number(movingRight) - Number(movingLeft);
    if (movement && player.stun <= 0) {
      player.x = clamp(
        player.x + movement * (player.blocking ? 140 : player.speed) * delta,
        72,
        888,
      );
      player.facing = movement > 0 ? 1 : -1;
      player.stride = movement;
    } else {
      player.stride *= Math.max(0, 1 - delta * 12);
    }

    if (
      player.attackTimer > 0 &&
      !player.attackLanded &&
      player.attackTimer <= 0.13
    ) {
      player.attackLanded = true;
      tryHit(player, enemy, true);
    }

    const distance = player.x - enemy.x;
    enemy.facing = distance >= 0 ? 1 : -1;
    enemy.stride = 0;
    if (enemy.stun <= 0 && enemy.health > 0) {
      if (Math.abs(distance) > 103) {
        enemy.x += enemy.facing * enemy.speed * delta;
        enemy.stride = enemy.facing;
      } else if (enemy.attackCooldown <= 0 && enemy.attackTimer <= 0) {
        enemy.attackTimer = 0.31;
        enemy.attackCooldown = enemy.isBoss
          ? 1.08
          : Math.max(0.88, 1.32 - model.level * 0.06);
        enemy.attackLanded = false;
      }
    }
    if (
      enemy.attackTimer > 0 &&
      !enemy.attackLanded &&
      enemy.attackTimer <= 0.17
    ) {
      enemy.attackLanded = true;
      tryHit(enemy, player, false);
    }

    if (player.health <= 0) {
      model.status = "defeat";
      return;
    }
    if (enemy.health <= 0) {
      model.score += 60 + model.level * 20;
      if (model.wave < LEVELS[model.level - 1].rounds) {
        model.status = "intermission";
        model.transition = 1.05;
      } else if (model.level === LEVELS.length) {
        model.status = "victory";
      } else {
        model.status = "level-clear";
      }
    }
  }

  function update(delta) {
    model.elapsed += model.status === "fighting" ? delta : 0;
    if (model.status === "fighting") updateFight(delta);
    else if (model.status === "intermission") {
      model.transition -= delta;
      if (model.transition <= 0) {
        model.wave += 1;
        model.player.health = Math.min(
          model.player.maxHealth,
          model.player.health + 24,
        );
        model.enemy = makeEnemy(model.level, model.wave);
        model.status = "fighting";
        announce(
          `Round ${model.wave} of ${LEVELS[model.level - 1].rounds}. Fight!`,
        );
      }
    }

    if (model.status !== previousStatus) {
      previousStatus = model.status;
      if (model.status === "level-clear") {
        unlockedLevel = Math.max(
          unlockedLevel,
          Math.min(LEVELS.length, model.level + 1),
        );
        selectedLevel = model.level + 1;
        rememberBestScore();
        saveProgress();
        renderResult("level-clear");
      } else if (model.status === "defeat") {
        rememberBestScore();
        clearInputs();
        renderResult("defeat");
      } else if (model.status === "victory") {
        rememberBestScore();
        saveProgress();
        clearInputs();
        renderResult("victory");
      } else if (model.status === "intermission") {
        touchControls.hidden = true;
        announce(
          `Round ${model.wave} cleared. Get ready for the next challenger.`,
        );
      } else if (model.status === "fighting") {
        touchControls.hidden = false;
      }
    }

    hudElapsed += delta;
    if (model.status !== "menu" && hudElapsed >= 0.12) {
      hudElapsed = 0;
      updateHud();
    }
  }

  function punch() {
    if (
      model.status !== "fighting" ||
      model.player.attackCooldown > 0 ||
      model.player.blocking
    )
      return;
    model.player.attackTimer = 0.24;
    model.player.attackCooldown = 0.43;
    model.player.attackLanded = false;
  }

  function jump() {
    if (
      model.status !== "fighting" ||
      model.player.jumpY < -1 ||
      model.player.blocking ||
      model.player.stun > 0
    )
      return;
    model.player.jumpVelocity = -510;
  }

  function resizeCanvas() {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WIDTH * pixelRatio;
    canvas.height = HEIGHT * pixelRatio;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function frame(timestamp) {
    const delta = previousTime
      ? clamp((timestamp - previousTime) / 1000, 0, 0.035)
      : 0;
    previousTime = timestamp;
    update(delta);
    drawArena(model);
    window.requestAnimationFrame(frame);
  }

  stage.addEventListener("keydown", (event) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(event.code))
      event.preventDefault();
    keys.add(event.code);
    if (!event.repeat && event.code === "KeyJ") punch();
    if (!event.repeat && ["KeyW", "ArrowUp", "Space"].includes(event.code))
      jump();
  });
  stage.addEventListener("keyup", (event) => keys.delete(event.code));
  stage.addEventListener("blur", clearInputs);
  window.addEventListener("blur", clearInputs);
  canvas.addEventListener("click", punch);
  window.addEventListener("resize", resizeCanvas);

  touchControls.querySelectorAll("[data-hold]").forEach((button) => {
    const action = button.dataset.hold;
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      focusStage();
      touch[action] = true;
      button.setPointerCapture(event.pointerId);
    });
    const release = (event) => {
      touch[action] = false;
      if (button.hasPointerCapture(event.pointerId))
        button.releasePointerCapture(event.pointerId);
    };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", () => {
      touch[action] = false;
    });
  });
  touchControls.querySelectorAll("[data-press]").forEach((button) => {
    button.addEventListener("click", () => {
      focusStage();
      if (button.dataset.press === "jump") jump();
      if (button.dataset.press === "punch") punch();
    });
  });

  window.addEventListener("message", receiveGamezMessage);
  document.querySelector("#sync-checkpoint").addEventListener("click", syncCheckpoint);

  document
    .querySelector("#fullscreen-button")
    .addEventListener("click", async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.querySelector("#game-frame").requestFullscreen();
      } catch {
        // Fullscreen is optional; the responsive arena remains playable inline.
      }
    });
  document.addEventListener("fullscreenchange", () => {
    const button = document.querySelector("#fullscreen-button");
    const isFullscreen =
      document.fullscreenElement === document.querySelector("#game-frame");
    button.setAttribute(
      "aria-label",
      isFullscreen ? "Exit full screen" : "Play in full screen",
    );
    button.title = isFullscreen ? "Exit full screen" : "Play in full screen";
    button.querySelector("b").textContent = isFullscreen
      ? "EXIT FULL SCREEN"
      : "FULL SCREEN";
  });

  readProgress();
  updateHud();
  renderMenu(selectedLevel);
  resizeCanvas();
  window.requestAnimationFrame(frame);
})();
