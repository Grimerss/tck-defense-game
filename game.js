(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;   // 1120
  const H = canvas.height;  // 640

  const ARENA = {
    left: 42,
    right: W - 42,
    top: 126,
    bottom: H - 28,
  };

  // Load sprite atlas from embedded data URL
  const atlasImg = new Image();
  let atlasReady = false;
  atlasImg.onload = () => {
    atlasReady = true;
    renderPortraits();
    if (game.state === "menu") drawFrame();
  };
  atlasImg.src = window.SPRITE_ATLAS_DATA_URL;

  const META = window.SPRITE_META;

  function drawSprite(targetCtx, charKey, animName, frameIdx, x, y, scale = 0.72, flipX = false, alpha = 1) {
    if (!atlasReady) return;
    const row = META.chars[charKey];
    const frames = META.anims[animName] || META.anims.idle;
    const col = frames[Math.floor(frameIdx) % frames.length];
    const sx = col * META.cellW;
    const sy = row * META.cellH;
    const dw = META.cellW * scale;
    const dh = META.cellH * scale;

    targetCtx.save();
    targetCtx.imageSmoothingEnabled = false;
    targetCtx.globalAlpha = alpha;
    targetCtx.translate(Math.round(x), Math.round(y));
    if (flipX) targetCtx.scale(-1, 1);
    targetCtx.drawImage(atlasImg, sx, sy, META.cellW, META.cellH, -dw / 2, -dh + 4, dw, dh);
    targetCtx.restore();
  }

  function renderPortraits() {
    document.querySelectorAll(".portrait-canvas, .mini-portrait").forEach((c) => {
      const pctx = c.getContext("2d");
      pctx.clearRect(0, 0, c.width, c.height);
      const charKey = c.dataset.char;
      const isMini = c.classList.contains("mini-portrait");
      drawSprite(pctx, charKey, "idle", 0, c.width / 2, c.height - 2, isMini ? 0.44 : 0.66, false, 1);
    });
  }

  // Wave definitions (3, 4, or 5 waves; TCK bots spawn gradually by 3-4)
  const WAVE_TEMPLATES = [
    { groups: [3, 3],           interval: 5.2, hp: 72,  speed: 108, dmg: 12, label: "Разведка во дворе" },
    { groups: [3, 4, 3],        interval: 4.8, hp: 82,  speed: 118, dmg: 14, label: "Заход с двух сторон" },
    { groups: [4, 3, 4],        interval: 4.5, hp: 92,  speed: 126, dmg: 15, label: "Плотный рейд" },
    { groups: [4, 4, 3, 4],     interval: 4.2, hp: 102, speed: 134, dmg: 16, label: "Облава со всех арок" },
    { groups: [4, 4, 4, 4, 4],  interval: 3.9, hp: 112, speed: 142, dmg: 18, label: "Финальный штурм!" },
  ];

  const PICK_CONFIG = {
    tanker: {
      heroIdx: 0,
      btnText: "ИГРАТЬ ЗА ГРИШУ",
      controlsHtml: `
        <span><kbd>WASD</kbd> / <kbd>↑↓←→</kbd> движение</span>
        <span><kbd>ЛКМ</kbd> / <kbd>Пробел</kbd> граната</span>
        <span><kbd>ПКМ</kbd> / <kbd>E</kbd> бетон Богдана</span>
        <span><kbd>Shift</kbd> рывок</span>
        <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> сменить героя</span>
      `,
    },
    curly: {
      heroIdx: 1,
      btnText: "ИГРАТЬ ЗА ВАЛЕРУ",
      controlsHtml: `
        <span><kbd>WASD</kbd> / <kbd>↑↓←→</kbd> убегать</span>
        <span><kbd>ЛКМ</kbd> / <kbd>Пробел</kbd> / <kbd>Shift</kbd> прыжок-уворот</span>
        <span><kbd>ПКМ</kbd> / <kbd>E</kbd> позвать гранату Гриши</span>
        <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> сменить героя</span>
      `,
    },
    longhair: {
      heroIdx: 2,
      btnText: "ИГРАТЬ ЗА БОГДАНА",
      controlsHtml: `
        <span><kbd>WASD</kbd> / <kbd>↑↓←→</kbd> движение</span>
        <span><kbd>ЛКМ</kbd> / <kbd>Пробел</kbd> залить бетон + блок</span>
        <span><kbd>ПКМ</kbd> / <kbd>E</kbd> толчок-оглушение</span>
        <span><kbd>Shift</kbd> рывок</span>
        <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> сменить героя</span>
      `,
    },
  };

  const STATIC_OBSTACLES = [
    { x: 560, y: 370, rx: 38, ry: 18, kind: "bench" },
  ];

  const QUIPS = {
    tanker:   ["Лови гранату!", "Огонь!", "Прикрою!", "В укрытие!", "Бабах!"],
    curly:    ["Бегууу!", "Не сегодня!", "Пацаны, прикройте!", "Я просто за хлебом!", "Не догонишь!"],
    longhair: ["Тут бетон!", "Куда прёшь?!", "Мешаю раствор!", "Тормози!", "Не пройдёшь!"],
    tck:      ["Повестка!", "Гражданин, стой!", "Документики!", "Куда побежал?!", "Остановитесь!"],
  };

  const keys = {};
  const mouse = { x: W * 0.65, y: H * 0.55, down: false, rightDown: false };
  const joy = { active: false, pointerId: null, dx: 0, dy: 0 };

  const isTouchDevice =
    (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0;
  let touchControlsEnabled = isTouchDevice || window.innerWidth <= 860;

  function syncTouchMode() {
    document.body.classList.toggle("touch-on", touchControlsEnabled);
    const btn = document.getElementById("btn-touch-toggle");
    if (btn) btn.classList.toggle("active", touchControlsEnabled);
  }

  const game = {
    state: "menu", // menu | playing | paused | win | lose
    selectedPick: "tanker", // tanker | curly | longhair
    totalWaves: 4,
    waveIndex: 0,
    wavePhase: "spawning",
    waveTimer: 0,
    spawnQueue: [],
    nextSpawnTimer: 0,
    nextSpawnCount: 0,
    nextSpawnEdge: "right",
    bannerText: "",
    bannerSub: "",
    bannerTimer: 0,
    activeHeroIdx: 0, // 0=Grisha, 1=Valera, 2=Bogdan
    heroes: [],
    enemies: [],
    grenades: [],
    puddles: [],
    blocks: [],
    craters: [],
    particles: [],
    popups: [],
    speeches: [],
    warnings: [],
    shake: 0,
    time: 0,
    stats: {
      kills: 0,
      grenadesThrown: 0,
      concretePoured: 0,
      wavesCleared: 0,
    },
  };

  function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function say(entity, list, chance = 1) {
    if (Math.random() > chance || entity.quipCd > 0) return;
    entity.quipCd = rand(2.6, 5.0);
    game.speeches.push({ entity, text: pick(list), life: 1.65, maxLife: 1.65 });
  }

  function addPopup(x, y, text, color = "#fff", size = 15) {
    game.popups.push({ x, y, text, color, size, vy: -38, life: 0.9, maxLife: 0.9 });
  }

  function spawnParticles(x, y, count, opts = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = rand(opts.minSpd ?? 40, opts.maxSpd ?? 180);
      game.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.75 - rand(20, opts.up ?? 90),
        g: opts.g ?? 260,
        size: rand(opts.minSize ?? 3, opts.maxSize ?? 7),
        color: Array.isArray(opts.color) ? pick(opts.color) : (opts.color || "#fbbf24"),
        life: rand(opts.minLife ?? 0.25, opts.maxLife ?? 0.65),
        maxLife: 0.65,
      });
    }
  }

  function createHeroes() {
    return [
      {
        id: "tanker",
        name: "Гриша",
        char: "tanker",
        x: 340,
        y: 350,
        vx: 0,
        vy: 0,
        radius: 20,
        hp: 130,
        maxHp: 130,
        speed: 175,
        facing: 1,
        anim: "idle",
        animTime: 0,
        cd: 0,
        maxCd: 0.85,
        dashCd: 0,
        dashTime: 0,
        downedTimer: 0,
        hurtTimer: 0,
        quipCd: 0,
        throwAnim: 0,
      },
      {
        id: "curly",
        name: "Валера",
        char: "curly",
        x: 470,
        y: 290,
        vx: 0,
        vy: 0,
        radius: 19,
        hp: 100,
        maxHp: 100,
        speed: 222,
        facing: 1,
        anim: "idle",
        animTime: 0,
        cd: 0,
        maxCd: 1.5,
        dashCd: 0,
        dashTime: 0,
        downedTimer: 0,
        hurtTimer: 0,
        quipCd: 0,
        wanderAngle: 0,
        wanderTimer: 0,
      },
      {
        id: "longhair",
        name: "Богдан",
        char: "longhair",
        x: 425,
        y: 430,
        vx: 0,
        vy: 0,
        radius: 22,
        hp: 155,
        maxHp: 155,
        speed: 182,
        facing: 1,
        anim: "idle",
        animTime: 0,
        cd: 0,
        maxCd: 2.3,
        shoveCd: 0,
        dashCd: 0,
        dashTime: 0,
        downedTimer: 0,
        hurtTimer: 0,
        quipCd: 0,
        actionAnim: 0,
      },
    ];
  }

  function showBanner(text, sub = "", dur = 2.4) {
    game.bannerText = text;
    game.bannerSub = sub;
    game.bannerTimer = dur;
  }

  function startWave(index) {
    game.waveIndex = index;
    const tpl = WAVE_TEMPLATES[index];
    game.spawnQueue = tpl.groups.slice();
    game.wavePhase = "spawning";
    game.nextSpawnTimer = 0.9;
    game.nextSpawnCount = game.spawnQueue[0];
    game.nextSpawnEdge = pick(["left", "right", "bottom"]);
    showBanner(`ВОЛНА ${index + 1} ИЗ ${game.totalWaves}`, tpl.label, 2.4);
  }

  function spawnTCKGroup(count, edge) {
    const tpl = WAVE_TEMPLATES[game.waveIndex];
    SFX.spawnGroup();

    const edges = game.waveIndex >= 2 && Math.random() < 0.45
      ? [edge, edge === "left" ? "right" : "left"]
      : [edge];

    for (let i = 0; i < count; i++) {
      const e = edges[i % edges.length];
      let x, y;
      if (e === "left") {
        x = ARENA.left - 18 - (i * 12);
        y = rand(ARENA.top + 30, ARENA.bottom - 30);
      } else if (e === "right") {
        x = ARENA.right + 18 + (i * 12);
        y = rand(ARENA.top + 30, ARENA.bottom - 30);
      } else {
        x = rand(ARENA.left + 80, ARENA.right - 80);
        y = ARENA.bottom + 24 + (i * 8);
      }

      game.warnings.push({
        edge: e,
        x: clamp(x, 60, W - 60),
        y: clamp(y, ARENA.top + 20, ARENA.bottom - 20),
        life: 1.1,
      });

      game.enemies.push({
        x,
        y,
        vx: 0,
        vy: 0,
        kbx: 0,
        kby: 0,
        radius: 21,
        hp: tpl.hp + rand(-6, 8),
        maxHp: tpl.hp + 8,
        speed: tpl.speed + rand(-8, 12),
        dmg: tpl.dmg,
        facing: x > W / 2 ? -1 : 1,
        anim: "run",
        animTime: Math.random() * 5,
        attackCd: rand(0.2, 0.7),
        swingAnim: 0,
        stunTimer: 0,
        slowTimer: 0,
        hurtTimer: 0,
        quipCd: rand(0.5, 2.5),
        preferValera: Math.random() < 0.72,
      });
    }

    if (game.enemies.length > 0) {
      say(game.enemies[game.enemies.length - 1], QUIPS.tck, 0.75);
    }
  }

  function throwGrenade(hero, tx, ty) {
    if (hero.cd > 0 || hero.downedTimer > 0) return false;
    const maxRange = 410;
    let dx = tx - hero.x;
    let dy = ty - hero.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > maxRange) {
      dx = (dx / d) * maxRange;
      dy = (dy / d) * maxRange;
    }
    const targetX = clamp(hero.x + dx, ARENA.left, ARENA.right);
    const targetY = clamp(hero.y + dy, ARENA.top, ARENA.bottom);

    hero.cd = hero.maxCd;
    hero.throwAnim = 0.28;
    hero.facing = targetX >= hero.x ? 1 : -1;
    game.stats.grenadesThrown++;
    SFX.throwGrenade();
    say(hero, QUIPS.tanker, 0.35);

    const flightTime = clamp(dist(hero.x, hero.y, targetX, targetY) / 470, 0.32, 0.78);
    game.grenades.push({
      sx: hero.x + hero.facing * 12,
      sy: hero.y - 34,
      x: hero.x + hero.facing * 12,
      y: hero.y - 34,
      tx: targetX,
      ty: targetY,
      t: 0,
      flightTime,
      fuse: 0.22,
      bounced: false,
      radius: 108,
      damage: 58,
    });
    return true;
  }

  function explodeGrenade(g) {
    SFX.explode();
    game.shake = Math.min(18, game.shake + 11);

    game.craters.push({ x: g.tx, y: g.ty, r: rand(26, 36), alpha: 0.55 });
    if (game.craters.length > 18) game.craters.shift();

    game.particles.push({
      ring: true,
      x: g.tx,
      y: g.ty,
      r: 12,
      maxR: g.radius,
      life: 0.28,
      maxLife: 0.28,
      color: "#fbbf24",
    });
    spawnParticles(g.tx, g.ty - 10, 26, {
      color: ["#fde047", "#fb923c", "#ef4444", "#475569", "#1e293b"],
      minSpd: 60,
      maxSpd: 260,
      minSize: 4,
      maxSize: 10,
      up: 140,
      minLife: 0.25,
      maxLife: 0.65,
    });

    let hits = 0;
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i];
      const d = dist(g.tx, g.ty, e.x, e.y);
      if (d <= g.radius + e.radius) {
        hits++;
        const falloff = 1 - Math.max(0, d - 25) / (g.radius + 35) * 0.45;
        const dmg = Math.round(g.damage * falloff);
        e.hp -= dmg;
        e.hurtTimer = 0.2;
        e.stunTimer = Math.max(e.stunTimer, 0.35);

        const ang = Math.atan2(e.y - g.ty, e.x - g.tx);
        const kb = 360 * falloff;
        e.kbx += Math.cos(ang) * kb;
        e.kby += Math.sin(ang) * kb;

        addPopup(e.x, e.y - 54, `-${dmg}`, "#fde047", 16);

        if (e.hp <= 0) {
          knockOutEnemy(i);
        }
      }
    }
    if (hits >= 3) {
      addPopup(g.tx, g.ty - 64, `КОМБО x${hits}!`, "#fb923c", 18);
    }
  }

  function knockOutEnemy(idx) {
    const e = game.enemies[idx];
    game.enemies.splice(idx, 1);
    game.stats.kills++;
    SFX.ko();
    spawnParticles(e.x, e.y - 24, 14, {
      color: ["#cbd5e1", "#94a3b8", "#fef08a"],
      minSpd: 40,
      maxSpd: 150,
      minSize: 3,
      maxSize: 7,
    });
    addPopup(e.x, e.y - 68, "ОТБИТ!", "#4ade80", 14);
  }

  function pourConcrete(hero, tx, ty) {
    if (hero.cd > 0 || hero.downedTimer > 0) return false;
    const maxReach = 240;
    let dx = tx - hero.x;
    let dy = ty - hero.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > maxReach) {
      dx = (dx / d) * maxReach;
      dy = (dy / d) * maxReach;
    }
    const px = clamp(hero.x + dx, ARENA.left + 30, ARENA.right - 30);
    const py = clamp(hero.y + dy, ARENA.top + 20, ARENA.bottom - 20);

    hero.cd = hero.maxCd;
    hero.actionAnim = 0.35;
    hero.facing = px >= hero.x ? 1 : -1;
    game.stats.concretePoured++;
    SFX.concrete();
    say(hero, QUIPS.longhair, 0.55);

    game.puddles.push({
      x: px,
      y: py,
      rx: 68,
      ry: 40,
      life: 7.5,
      maxLife: 7.5,
    });
    if (game.puddles.length > 6) game.puddles.shift();

    game.blocks.push({
      x: px,
      y: py,
      rx: 24,
      ry: 14,
      hp: 65,
      maxHp: 65,
      life: 9.0,
    });
    if (game.blocks.length > 4) game.blocks.shift();

    spawnParticles(px, py - 6, 16, {
      color: ["#94a3b8", "#cbd5e1", "#64748b", "#475569"],
      minSpd: 35,
      maxSpd: 140,
      minSize: 4,
      maxSize: 8,
      up: 70,
    });
    addPopup(px, py - 30, "БЕТОН!", "#cbd5e1", 14);

    for (const e of game.enemies) {
      const ed = dist(px, py, e.x, e.y);
      if (ed < 84) {
        e.slowTimer = Math.max(e.slowTimer, 2.2);
        e.stunTimer = Math.max(e.stunTimer, 0.45);
        const ang = Math.atan2(e.y - py, e.x - px);
        e.kbx += Math.cos(ang) * 170;
        e.kby += Math.sin(ang) * 170;
      }
    }
    return true;
  }

  function bogdanShove(hero, forceVisual = false) {
    if (hero.shoveCd > 0 || hero.downedTimer > 0) return false;
    let shoved = 0;
    for (const e of game.enemies) {
      const d = dist(hero.x, hero.y, e.x, e.y);
      if (d < 84) {
        shoved++;
        const ang = Math.atan2(e.y - hero.y, e.x - hero.x);
        e.kbx += Math.cos(ang) * 310;
        e.kby += Math.sin(ang) * 310;
        e.stunTimer = Math.max(e.stunTimer, 0.7);
        e.hp -= 14;
        e.hurtTimer = 0.16;
        addPopup(e.x, e.y - 50, "СТОП!", "#93c5fd", 13);
      }
    }
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      if (game.enemies[i].hp <= 0) knockOutEnemy(i);
    }
    if (shoved > 0 || forceVisual) {
      hero.shoveCd = 1.15;
      hero.actionAnim = 0.28;
      SFX.shove();
      say(hero, QUIPS.longhair, 0.45);
      game.particles.push({
        ring: true,
        x: hero.x,
        y: hero.y - 12,
        r: 14,
        maxR: 84,
        life: 0.22,
        maxLife: 0.22,
        color: "#93c5fd",
      });
      return true;
    }
    return false;
  }

  function triggerDash(hero, dirX, dirY) {
    if (hero.dashCd > 0 || hero.downedTimer > 0) return false;
    const len = Math.hypot(dirX, dirY);
    const nx = len > 0.1 ? dirX / len : hero.facing;
    const ny = len > 0.1 ? dirY / len : 0;
    hero.dashCd = hero.id === "curly" ? 1.45 : 2.1;
    hero.dashTime = 0.25;
    hero.vx = nx * (hero.speed * 2.55);
    hero.vy = ny * (hero.speed * 2.55);
    if (Math.abs(nx) > 0.1) hero.facing = nx > 0 ? 1 : -1;
    SFX.dash();
    spawnParticles(hero.x, hero.y - 6, 8, {
      color: ["#e2e8f0", "#94a3b8"],
      minSpd: 20,
      maxSpd: 75,
      minSize: 3,
      maxSize: 6,
      up: 35,
    });
    return true;
  }

  function nearestEnemy(x, y, maxDist = Infinity) {
    let best = null;
    let bestD = maxDist;
    for (const e of game.enemies) {
      const d = dist(x, y, e.x, e.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  function updateHeroAI(hero, dt) {
    const valera = game.heroes[1];
    const grisha = game.heroes[0];

    if (hero.id === "curly") {
      let fx = 0, fy = 0;
      let nearestD = Infinity;
      for (const e of game.enemies) {
        const dx = hero.x - e.x;
        const dy = hero.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < nearestD) nearestD = d;
        if (d < 290) {
          const w = Math.pow((290 - d) / 290, 1.8) * 3.4;
          fx += (dx / d) * w;
          fy += (dy / d) * w;
        }
      }
      const margin = 125;
      if (hero.x < ARENA.left + margin)   fx += ((ARENA.left + margin - hero.x) / margin) * 2.6;
      if (hero.x > ARENA.right - margin)  fx -= ((hero.x - (ARENA.right - margin)) / margin) * 2.6;
      if (hero.y < ARENA.top + margin)    fy += ((ARENA.top + margin - hero.y) / margin) * 2.6;
      if (hero.y > ARENA.bottom - margin) fy -= ((hero.y - (ARENA.bottom - margin)) / margin) * 2.6;

      if (nearestD < 260) {
        const cx = W / 2 - hero.x;
        const cy = (ARENA.top + ARENA.bottom) / 2 - hero.y;
        fx += (cx / 600) * 0.65;
        fy += (cy / 400) * 0.65;
      } else {
        hero.wanderTimer -= dt;
        if (hero.wanderTimer <= 0) {
          hero.wanderTimer = rand(1.2, 2.4);
          hero.wanderAngle = Math.atan2(grisha.y - hero.y, grisha.x - hero.x) + rand(-1.0, 1.0);
        }
        if (dist(hero.x, hero.y, grisha.x, grisha.y) > 120) {
          fx += Math.cos(hero.wanderAngle) * 0.55;
          fy += Math.sin(hero.wanderAngle) * 0.55;
        }
      }

      const len = Math.hypot(fx, fy);
      if (len > 0.15) {
        const nx = fx / len;
        const ny = fy / len;
        if (nearestD < 68 && hero.dashCd <= 0) {
          triggerDash(hero, nx, ny);
          say(hero, QUIPS.curly, 0.7);
          return;
        }
        hero.vx = nx * hero.speed;
        hero.vy = ny * hero.speed;
        if (nearestD < 170) say(hero, QUIPS.curly, 0.015);
      } else {
        hero.vx *= 0.8;
        hero.vy *= 0.8;
      }
      return;
    }

    if (hero.id === "longhair") {
      const threat = nearestEnemy(valera.x, valera.y, 650) || nearestEnemy(hero.x, hero.y, 700);
      if (threat) {
        const ix = threat.x * 0.68 + valera.x * 0.32;
        const iy = threat.y * 0.68 + valera.y * 0.32;
        const dx = ix - hero.x;
        const dy = iy - hero.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > 26) {
          hero.vx = (dx / d) * hero.speed;
          hero.vy = (dy / d) * hero.speed;
        } else {
          hero.vx *= 0.7;
          hero.vy *= 0.7;
        }
        if (hero.cd <= 0 && dist(hero.x, hero.y, threat.x, threat.y) < 195) {
          const leadX = threat.x + (valera.x - threat.x) * 0.25;
          const leadY = threat.y + (valera.y - threat.y) * 0.25;
          pourConcrete(hero, leadX, leadY);
        }
        if (hero.shoveCd <= 0 && dist(hero.x, hero.y, threat.x, threat.y) < 68) {
          bogdanShove(hero);
        }
      } else {
        const dx = (valera.x - 65) - hero.x;
        const dy = (valera.y + 30) - hero.y;
        const d = Math.hypot(dx, dy);
        if (d > 40) {
          hero.vx = (dx / d) * hero.speed * 0.75;
          hero.vy = (dy / d) * hero.speed * 0.75;
        } else {
          hero.vx *= 0.8;
          hero.vy *= 0.8;
        }
      }
      return;
    }

    if (hero.id === "tanker") {
      const threat = nearestEnemy(hero.x, hero.y, 750);
      if (threat) {
        const d = dist(hero.x, hero.y, threat.x, threat.y);
        if (d < 165) {
          const ang = Math.atan2(hero.y - threat.y, hero.x - threat.x);
          hero.vx = Math.cos(ang) * hero.speed;
          hero.vy = Math.sin(ang) * hero.speed;
        } else if (d > 320) {
          const ang = Math.atan2(threat.y - hero.y, threat.x - hero.x);
          hero.vx = Math.cos(ang) * hero.speed * 0.8;
          hero.vy = Math.sin(ang) * hero.speed * 0.8;
        } else {
          hero.vx *= 0.82;
          hero.vy *= 0.82;
        }

        if (hero.cd <= 0 && d < 400) {
          let bestTarget = threat;
          let bestScore = -1;
          for (const e of game.enemies) {
            if (dist(hero.x, hero.y, e.x, e.y) > 400) continue;
            let nearby = 0;
            for (const other of game.enemies) {
              if (dist(e.x, e.y, other.x, other.y) < 105) nearby++;
            }
            if (e.slowTimer > 0) nearby += 1.2;
            if (nearby > bestScore) {
              bestScore = nearby;
              bestTarget = e;
            }
          }
          throwGrenade(hero, bestTarget.x + bestTarget.vx * 0.25, bestTarget.y + bestTarget.vy * 0.25);
        }
      } else {
        hero.vx *= 0.8;
        hero.vy *= 0.8;
      }
    }
  }

  function resolveCircleObstacle(ent, ox, oy, rx, ry) {
    const dx = ent.x - ox;
    const dy = ent.y - oy;
    const nx = dx / (rx + ent.radius * 0.65);
    const ny = dy / (ry + ent.radius * 0.65);
    const d = Math.hypot(nx, ny);
    if (d < 1 && d > 0.0001) {
      const push = 1 - d;
      ent.x += (nx / d) * push * (rx + ent.radius * 0.65);
      ent.y += (ny / d) * push * (ry + ent.radius * 0.65);
      return true;
    }
    return false;
  }

  function getMoveInput() {
    let ix = 0, iy = 0;
    if (keys["KeyW"] || keys["ArrowUp"]) iy -= 1;
    if (keys["KeyS"] || keys["ArrowDown"]) iy += 1;
    if (keys["KeyA"] || keys["ArrowLeft"]) ix -= 1;
    if (keys["KeyD"] || keys["ArrowRight"]) ix += 1;
    if (ix === 0 && iy === 0 && joy.active) {
      ix = joy.dx;
      iy = joy.dy;
    }
    return { ix, iy };
  }

  function update(dt) {
    if (game.state !== "playing") return;
    game.time += dt;
    if (game.shake > 0) game.shake = Math.max(0, game.shake - 38 * dt);
    if (game.bannerTimer > 0) game.bannerTimer = Math.max(0, game.bannerTimer - dt);

    // Wave spawning logic
    if (game.wavePhase === "spawning") {
      game.nextSpawnTimer -= dt;
      if (game.nextSpawnTimer <= 0) {
        const count = game.spawnQueue.shift();
        spawnTCKGroup(count, game.nextSpawnEdge);
        if (game.spawnQueue.length > 0) {
          const tpl = WAVE_TEMPLATES[game.waveIndex];
          game.nextSpawnTimer = tpl.interval;
          game.nextSpawnCount = game.spawnQueue[0];
          game.nextSpawnEdge = pick(["left", "right", "bottom"]);
        } else {
          game.wavePhase = "fighting";
          game.nextSpawnCount = 0;
        }
      }
    } else if (game.wavePhase === "fighting") {
      if (game.enemies.length === 0) {
        game.stats.wavesCleared = game.waveIndex + 1;
        if (game.waveIndex + 1 >= game.totalWaves) {
          endGame(true);
          return;
        } else {
          game.wavePhase = "between";
          game.waveTimer = 3.0;
          SFX.waveClear();
          showBanner(`ВОЛНА ${game.waveIndex + 1} ОТБИТА!`, "Передышка • Команда лечится +30 HP", 2.8);
          for (const h of game.heroes) {
            h.downedTimer = 0;
            h.hp = Math.min(h.maxHp, h.hp + 30);
            addPopup(h.x, h.y - 56, "+30 HP", "#4ade80", 14);
          }
        }
      }
    } else if (game.wavePhase === "between") {
      game.waveTimer -= dt;
      if (game.waveTimer <= 0) {
        startWave(game.waveIndex + 1);
      }
    }

    // Update heroes
    for (let i = 0; i < game.heroes.length; i++) {
      const h = game.heroes[i];
      if (h.cd > 0) h.cd = Math.max(0, h.cd - dt);
      if (h.shoveCd > 0) h.shoveCd = Math.max(0, h.shoveCd - dt);
      if (h.dashCd > 0) h.dashCd = Math.max(0, h.dashCd - dt);
      if (h.hurtTimer > 0) h.hurtTimer = Math.max(0, h.hurtTimer - dt);
      if (h.quipCd > 0) h.quipCd = Math.max(0, h.quipCd - dt);
      if (h.throwAnim > 0) h.throwAnim = Math.max(0, h.throwAnim - dt);
      if (h.actionAnim > 0) h.actionAnim = Math.max(0, h.actionAnim - dt);

      if (h.downedTimer > 0) {
        h.downedTimer -= dt;
        h.vx *= 0.8;
        h.vy *= 0.8;
        h.anim = "crouch";
        h.animTime += dt * 4;
        if (h.downedTimer <= 0) {
          h.hp = Math.round(h.maxHp * 0.5);
          addPopup(h.x, h.y - 52, "В СТРОЮ!", "#38bdf8", 14);
        }
        continue;
      }

      if (h.dashTime > 0) {
        h.dashTime -= dt;
      } else if (i === game.activeHeroIdx) {
        const { ix, iy } = getMoveInput();
        const len = Math.hypot(ix, iy);
        if (len > 0.08) {
          const mag = Math.min(1, len);
          h.vx = (ix / len) * h.speed * mag;
          h.vy = (iy / len) * h.speed * mag;
        } else {
          h.vx *= 0.72;
          h.vy *= 0.72;
        }
        if (mouse.down) {
          performPrimaryAction(mouse.x, mouse.y);
        }
      } else {
        updateHeroAI(h, dt);
      }

      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.x = clamp(h.x, ARENA.left, ARENA.right);
      h.y = clamp(h.y, ARENA.top, ARENA.bottom);

      for (const obs of STATIC_OBSTACLES) {
        resolveCircleObstacle(h, obs.x, obs.y, obs.rx, obs.ry);
      }

      const spd = Math.hypot(h.vx, h.vy);
      if (Math.abs(h.vx) > 8) h.facing = h.vx > 0 ? 1 : -1;

      if (h.dashTime > 0 || h.throwAnim > 0 || h.actionAnim > 0) {
        h.anim = "jump";
        h.animTime += dt * 11;
      } else if (spd > 135) {
        h.anim = "run";
        h.animTime += dt * 10;
      } else if (spd > 20) {
        h.anim = "walk";
        h.animTime += dt * 8;
      } else {
        h.anim = "idle";
        h.animTime += dt * 4.5;
      }
    }

    // Separate heroes slightly
    for (let i = 0; i < game.heroes.length; i++) {
      for (let j = i + 1; j < game.heroes.length; j++) {
        const a = game.heroes[i], b = game.heroes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 32) {
          const p = (32 - d) * 0.35;
          a.x -= (dx / d) * p;
          a.y -= (dy / d) * p;
          b.x += (dx / d) * p;
          b.y += (dy / d) * p;
        }
      }
    }

    // Concrete puddles & blocks
    for (let i = game.puddles.length - 1; i >= 0; i--) {
      game.puddles[i].life -= dt;
      if (game.puddles[i].life <= 0) game.puddles.splice(i, 1);
    }
    for (let i = game.blocks.length - 1; i >= 0; i--) {
      game.blocks[i].life -= dt;
      if (game.blocks[i].life <= 0 || game.blocks[i].hp <= 0) {
        spawnParticles(game.blocks[i].x, game.blocks[i].y - 6, 8, { color: ["#94a3b8", "#64748b"] });
        game.blocks.splice(i, 1);
      }
    }

    // Grenades
    for (let i = game.grenades.length - 1; i >= 0; i--) {
      const g = game.grenades[i];
      g.t += dt;
      if (g.t < g.flightTime) {
        const p = g.t / g.flightTime;
        g.x = g.sx + (g.tx - g.sx) * p;
        g.y = g.sy + (g.ty - g.sy) * p - Math.sin(p * Math.PI) * 92;
      } else {
        if (!g.bounced) {
          g.bounced = true;
          SFX.bounce();
        }
        const bp = Math.min(1, (g.t - g.flightTime) / g.fuse);
        g.x = g.tx;
        g.y = g.ty - Math.sin(bp * Math.PI) * 16;
        if (g.t >= g.flightTime + g.fuse) {
          explodeGrenade(g);
          game.grenades.splice(i, 1);
        }
      }
    }

    // Update TCK bot enemies
    const valera = game.heroes[1];
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i];
      if (e.attackCd > 0) e.attackCd -= dt;
      if (e.swingAnim > 0) e.swingAnim -= dt;
      if (e.stunTimer > 0) e.stunTimer -= dt;
      if (e.slowTimer > 0) e.slowTimer -= dt;
      if (e.hurtTimer > 0) e.hurtTimer -= dt;
      if (e.quipCd > 0) e.quipCd -= dt;

      let inConcrete = false;
      for (const p of game.puddles) {
        const nx = (e.x - p.x) / p.rx;
        const ny = (e.y - p.y) / p.ry;
        if (nx * nx + ny * ny <= 1) {
          inConcrete = true;
          e.slowTimer = Math.max(e.slowTimer, 0.35);
          break;
        }
      }

      e.kbx *= Math.pow(0.015, dt);
      e.kby *= Math.pow(0.015, dt);
      const speedMult = (inConcrete || e.slowTimer > 0) ? 0.38 : 1.0;

      if (e.stunTimer > 0) {
        e.vx = 0;
        e.vy = 0;
        e.anim = "crouch";
        e.animTime += dt * 5;
      } else {
        let target = valera;
        if (!e.preferValera || dist(e.x, e.y, valera.x, valera.y) > 220) {
          let bestD = Infinity;
          for (const h of game.heroes) {
            if (h.downedTimer > 0) continue;
            const bonus = h.id === "curly" ? -45 : (h.id === "longhair" ? -15 : 0);
            const d = dist(e.x, e.y, h.x, h.y) + bonus;
            if (d < bestD) {
              bestD = d;
              target = h;
            }
          }
        }

        const dx = target.x - e.x;
        const dy = target.y - e.y;
        const d = Math.hypot(dx, dy) || 1;

        if (d > 32) {
          e.vx = (dx / d) * e.speed * speedMult;
          e.vy = (dy / d) * e.speed * speedMult;
        } else {
          e.vx *= 0.6;
          e.vy *= 0.6;
        }

        if (d <= 44 && e.attackCd <= 0 && target.downedTimer <= 0) {
          e.attackCd = 0.95;
          e.swingAnim = 0.28;
          SFX.hit();
          say(e, QUIPS.tck, 0.28);

          if (target.dashTime <= 0) {
            target.hp = Math.max(0, target.hp - e.dmg);
            target.hurtTimer = 0.22;
            game.shake = Math.min(12, game.shake + 4);
            addPopup(target.x, target.y - 54, `-${e.dmg}`, "#f87171", 15);

            if (target.hp <= 0) {
              if (target.id === "curly") {
                endGame(false, "ТЦК догнали и скрутили Валеру!");
                return;
              } else {
                target.downedTimer = 5.5;
                addPopup(target.x, target.y - 68, "ОГЛУШЁН (5с)", "#ef4444", 14);
                if (game.heroes[game.activeHeroIdx]?.downedTimer > 0) {
                  const standingIdx = game.heroes.findIndex((h) => h.downedTimer <= 0);
                  if (standingIdx >= 0) selectHero(standingIdx);
                }
              }
            }
          } else {
            addPopup(target.x, target.y - 54, "УВОРОТ!", "#38bdf8", 14);
          }
        }

        if (Math.abs(dx) > 4) e.facing = dx > 0 ? 1 : -1;
        if (e.swingAnim > 0) {
          e.anim = "jump";
          e.animTime += dt * 12;
        } else if (speedMult < 0.7) {
          e.anim = "walk";
          e.animTime += dt * 5;
        } else {
          e.anim = "run";
          e.animTime += dt * 9.5;
        }
      }

      e.x += (e.vx + e.kbx) * dt;
      e.y += (e.vy + e.kby) * dt;

      if (e.x > ARENA.left + 8 && e.x < ARENA.right - 8) e.x = clamp(e.x, ARENA.left, ARENA.right);
      if (e.y > ARENA.top + 8 && e.y < ARENA.bottom - 8) e.y = clamp(e.y, ARENA.top, ARENA.bottom);

      for (const obs of STATIC_OBSTACLES) {
        resolveCircleObstacle(e, obs.x, obs.y, obs.rx, obs.ry);
      }
      for (const blk of game.blocks) {
        if (resolveCircleObstacle(e, blk.x, blk.y, blk.rx, blk.ry)) {
          blk.hp -= 16 * dt;
        }
      }
    }

    // Separate overlapping TCK
    for (let i = 0; i < game.enemies.length; i++) {
      for (let j = i + 1; j < game.enemies.length; j++) {
        const a = game.enemies[i], b = game.enemies[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 30) {
          const p = (30 - d) * 0.4;
          a.x -= (dx / d) * p;
          a.y -= (dy / d) * p;
          b.x += (dx / d) * p;
          b.y += (dy / d) * p;
        }
      }
    }

    // Particles, popups, speeches, warnings
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.life -= dt;
      if (p.life <= 0) { game.particles.splice(i, 1); continue; }
      if (p.ring) p.r = p.maxR * (1 - p.life / p.maxLife);
      else { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; }
    }
    for (let i = game.popups.length - 1; i >= 0; i--) {
      const p = game.popups[i];
      p.life -= dt;
      p.y += p.vy * dt;
      if (p.life <= 0) game.popups.splice(i, 1);
    }
    for (let i = game.speeches.length - 1; i >= 0; i--) {
      game.speeches[i].life -= dt;
      if (game.speeches[i].life <= 0) game.speeches.splice(i, 1);
    }
    for (let i = game.warnings.length - 1; i >= 0; i--) {
      game.warnings[i].life -= dt;
      if (game.warnings[i].life <= 0) game.warnings.splice(i, 1);
    }

    updateHUD();
  }

  function performPrimaryAction(tx, ty) {
    const hero = game.heroes[game.activeHeroIdx];
    if (!hero || hero.downedTimer > 0) return;

    if (hero.id === "tanker") {
      throwGrenade(hero, tx, ty);
    } else if (hero.id === "longhair") {
      pourConcrete(hero, tx, ty);
    } else if (hero.id === "curly") {
      if (triggerDash(hero, tx - hero.x, ty - hero.y)) {
        say(hero, QUIPS.curly, 0.55);
      }
    }
  }

  function performSecondaryAction(tx, ty) {
    const hero = game.heroes[game.activeHeroIdx];
    if (!hero) return;

    if (hero.id === "tanker") {
      pourConcrete(game.heroes[2], tx, ty);
    } else if (hero.id === "longhair") {
      bogdanShove(hero, true);
    } else if (hero.id === "curly") {
      if (!throwGrenade(game.heroes[0], tx, ty)) {
        pourConcrete(game.heroes[2], tx, ty);
      }
    }
  }

  function drawCourtyard() {
    ctx.fillStyle = "#3a434e";
    ctx.fillRect(0, 0, W, 108);

    ctx.strokeStyle = "#2b323b";
    ctx.lineWidth = 2;
    for (let x = 0; x < W; x += 112) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 108); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, 54); ctx.lineTo(W, 54); ctx.stroke();

    for (let i = 0; i < 10; i++) {
      const bx = i * 112;
      if (i === 2 || i === 7) {
        ctx.fillStyle = "#242b33"; ctx.fillRect(bx + 26, 48, 60, 60);
        ctx.fillStyle = "#525e6c"; ctx.fillRect(bx + 18, 42, 76, 8);
        ctx.fillStyle = "#374151"; ctx.fillRect(bx + 34, 54, 44, 54);
        ctx.fillStyle = "#fbbf24"; ctx.fillRect(bx + 52, 45, 8, 3);
      } else {
        const lit = (i % 3 === 1);
        ctx.fillStyle = "#1f262e"; ctx.fillRect(bx + 28, 14, 56, 30);
        ctx.fillStyle = lit ? "#6b5d3b" : "#2e3c4c";
        ctx.fillRect(bx + 32, 18, 22, 22); ctx.fillRect(bx + 58, 18, 22, 22);
        ctx.fillStyle = "#1f262e"; ctx.fillRect(bx + 28, 62, 56, 30);
        ctx.fillStyle = !lit && i % 2 === 0 ? "#5a5036" : "#293544";
        ctx.fillRect(bx + 32, 66, 22, 22); ctx.fillRect(bx + 58, 66, 22, 22);
      }
    }

    ctx.fillStyle = "#6c747e"; ctx.fillRect(0, 108, W, 18);
    ctx.fillStyle = "#525a63"; ctx.fillRect(0, 124, W, 4);

    ctx.fillStyle = "#3b4149"; ctx.fillRect(0, 128, W, H - 128);
    ctx.fillStyle = "#353b42";
    ctx.fillRect(60, 165, 210, 120);
    ctx.fillRect(720, 340, 260, 140);
    ctx.fillRect(260, 440, 190, 90);

    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.lineWidth = 3;
    ctx.strokeRect(110, 175, W - 220, H - 245);
    ctx.beginPath(); ctx.arc(W / 2, 370, 74, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = "#2f5d3a";
    ctx.fillRect(0, 128, 28, H - 128);
    ctx.fillRect(W - 28, 128, 28, H - 128);
    ctx.fillRect(0, H - 18, W, 18);

    const bushSpots = [
      [20, 155], [20, 290], [20, 470], [20, 590],
      [W - 20, 160], [W - 20, 310], [W - 20, 490], [W - 20, 600],
      [180, H - 12], [430, H - 12], [710, H - 12], [950, H - 12],
    ];
    for (const [bx, by] of bushSpots) {
      ctx.fillStyle = "#1f4728"; ctx.beginPath(); ctx.arc(bx, by, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#2d6338"; ctx.beginPath(); ctx.arc(bx - 5, by - 4, 14, 0, Math.PI * 2); ctx.fill();
    }

    for (const c of game.craters) {
      ctx.save();
      ctx.globalAlpha = c.alpha;
      ctx.fillStyle = "#181c20";
      ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r, c.r * 0.58, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#262c32"; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }

    for (const p of game.puddles) {
      const fade = Math.min(1, p.life / 1.2);
      ctx.save();
      ctx.globalAlpha = 0.85 * fade;
      ctx.fillStyle = "#64748b";
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath(); ctx.ellipse(p.x - 4, p.y - 2, p.rx * 0.82, p.ry * 0.78, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#475569";
      for (let k = 0; k < 6; k++) {
        const a = k * 1.1;
        ctx.fillRect(p.x + Math.cos(a) * p.rx * 0.45, p.y + Math.sin(a) * p.ry * 0.45, 5, 3);
      }
      ctx.restore();
    }
  }

  function drawAimGuide() {
    if (game.state !== "playing") return;
    const h = game.heroes[game.activeHeroIdx];
    if (!h || h.downedTimer > 0) return;

    if (h.id === "tanker") {
      const maxRange = 410;
      let dx = mouse.x - h.x, dy = mouse.y - h.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > maxRange) { dx = (dx / d) * maxRange; dy = (dy / d) * maxRange; }
      const tx = clamp(h.x + dx, ARENA.left, ARENA.right);
      const ty = clamp(h.y + dy, ARENA.top, ARENA.bottom);

      ctx.save();
      ctx.strokeStyle = h.cd <= 0 ? "rgba(251, 191, 36, 0.55)" : "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.ellipse(tx, ty, 98, 60, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      for (let s = 0; s <= 10; s++) {
        const p = s / 10;
        const ax = h.x + (tx - h.x) * p;
        const ay = (h.y - 30) + (ty - (h.y - 30)) * p - Math.sin(p * Math.PI) * 75;
        if (s === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
      }
      ctx.stroke();
      ctx.restore();
    } else if (h.id === "longhair") {
      const maxReach = 240;
      let dx = mouse.x - h.x, dy = mouse.y - h.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > maxReach) { dx = (dx / d) * maxReach; dy = (dy / d) * maxReach; }
      const px = clamp(h.x + dx, ARENA.left + 30, ARENA.right - 30);
      const py = clamp(h.y + dy, ARENA.top + 20, ARENA.bottom - 20);
      ctx.save();
      ctx.strokeStyle = h.cd <= 0 ? "rgba(148, 163, 184, 0.7)" : "rgba(148, 163, 184, 0.22)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.ellipse(px, py, 68, 40, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawBench(obs) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath(); ctx.ellipse(obs.x, obs.y + 8, obs.rx + 4, obs.ry * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(obs.x - 30, obs.y - 4, 6, 14); ctx.fillRect(obs.x + 24, obs.y - 4, 6, 14);
    ctx.fillStyle = "#92400e"; ctx.fillRect(obs.x - 36, obs.y - 12, 72, 10);
    ctx.fillStyle = "#b45309"; ctx.fillRect(obs.x - 36, obs.y - 24, 72, 9);
    ctx.restore();
  }

  function drawConcreteBlock(blk) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath(); ctx.ellipse(blk.x, blk.y + 6, blk.rx + 2, blk.ry * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#94a3b8"; ctx.fillRect(blk.x - 22, blk.y - 18, 44, 22);
    ctx.fillStyle = "#cbd5e1"; ctx.fillRect(blk.x - 22, blk.y - 24, 44, 8);
    ctx.fillStyle = "#64748b";
    ctx.fillRect(blk.x - 16, blk.y - 22, 11, 4); ctx.fillRect(blk.x + 5, blk.y - 22, 11, 4);
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 2; ctx.strokeRect(blk.x - 22, blk.y - 24, 44, 28);
    ctx.restore();
  }

  function drawEntityBar(x, y, ratio, color, w = 44) {
    ctx.fillStyle = "rgba(10, 14, 20, 0.75)";
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 7);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y, Math.max(0, w * clamp(ratio, 0, 1)), 5);
  }

  function drawFrame() {
    ctx.save();
    if (game.shake > 0.2) {
      ctx.translate(rand(-game.shake, game.shake), rand(-game.shake, game.shake));
    }

    drawCourtyard();
    drawAimGuide();

    const renderList = [];
    for (const obs of STATIC_OBSTACLES) renderList.push({ y: obs.y, draw: () => drawBench(obs) });
    for (const blk of game.blocks) renderList.push({ y: blk.y, draw: () => drawConcreteBlock(blk) });

    for (let i = 0; i < game.heroes.length; i++) {
      const h = game.heroes[i];
      const isActive = i === game.activeHeroIdx && game.state === "playing";
      renderList.push({
        y: h.y,
        draw: () => {
          ctx.fillStyle = "rgba(0,0,0,0.38)";
          ctx.beginPath(); ctx.ellipse(h.x, h.y + 2, 22, 9, 0, 0, Math.PI * 2); ctx.fill();

          if (isActive) {
            ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.ellipse(h.x, h.y + 2, 26, 11, 0, 0, Math.PI * 2); ctx.stroke();
          } else if (h.id === "curly") {
            ctx.strokeStyle = "rgba(253, 224, 71, 0.55)";
            ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.ellipse(h.x, h.y + 2, 25, 10, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
          }

          const jumpLift = h.dashTime > 0 ? Math.sin((h.dashTime / 0.25) * Math.PI) * 18 : 0;
          const flashAlpha = h.hurtTimer > 0 && Math.floor(h.hurtTimer * 30) % 2 === 0 ? 0.55 : 1;
          drawSprite(ctx, h.char, h.anim, h.animTime, h.x, h.y - jumpLift, 0.72, h.facing < 0, flashAlpha);

          ctx.font = "bold 12px sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "rgba(0,0,0,0.65)";
          ctx.fillText(h.name, h.x + 1, h.y - 97);
          ctx.fillStyle = h.id === "curly" ? "#fde047" : (isActive ? "#fbbf24" : "#e2e8f0");
          ctx.fillText(h.name, h.x, h.y - 98);

          const hpRatio = h.downedTimer > 0 ? (1 - h.downedTimer / 5.5) : (h.hp / h.maxHp);
          const barCol = h.downedTimer > 0 ? "#38bdf8" : (hpRatio < 0.35 ? "#ef4444" : "#22c55e");
          drawEntityBar(h.x, h.y - 93, hpRatio, barCol, 46);
        },
      });
    }

    for (const e of game.enemies) {
      renderList.push({
        y: e.y,
        draw: () => {
          ctx.fillStyle = "rgba(0,0,0,0.38)";
          ctx.beginPath(); ctx.ellipse(e.x, e.y + 2, 22, 9, 0, 0, Math.PI * 2); ctx.fill();

          if (e.slowTimer > 0) {
            ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
            ctx.beginPath(); ctx.ellipse(e.x, e.y + 2, 24, 10, 0, 0, Math.PI * 2); ctx.fill();
          }

          const flashAlpha = e.hurtTimer > 0 && Math.floor(e.hurtTimer * 35) % 2 === 0 ? 0.45 : 1;
          drawSprite(ctx, "tck", e.anim, e.animTime, e.x, e.y, 0.72, e.facing < 0, flashAlpha);

          if (e.hp < e.maxHp) {
            drawEntityBar(e.x, e.y - 96, e.hp / e.maxHp, "#ef4444", 38);
          }
          if (e.stunTimer > 0) {
            ctx.font = "bold 12px sans-serif";
            ctx.textAlign = "center";
            ctx.fillStyle = "#fde047";
            ctx.fillText("★ ★", e.x, e.y - 104);
          }
        },
      });
    }

    for (const g of game.grenades) {
      renderList.push({
        y: g.ty + 1,
        draw: () => {
          const p = Math.min(1, g.t / g.flightTime);
          const sx = g.sx + (g.tx - g.sx) * p;
          const sy = g.sy + 34 + (g.ty - (g.sy + 34)) * p;

          ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
          ctx.beginPath(); ctx.ellipse(g.tx, g.ty, g.radius * 0.9, g.radius * 0.55, 0, 0, Math.PI * 2); ctx.fill();

          ctx.fillStyle = "rgba(0,0,0,0.4)";
          ctx.beginPath(); ctx.ellipse(sx, sy, 8, 4, 0, 0, Math.PI * 2); ctx.fill();

          ctx.save();
          ctx.translate(g.x, g.y);
          ctx.rotate(g.t * 10);
          ctx.fillStyle = "#3f6212";
          ctx.beginPath(); ctx.ellipse(0, 0, 7, 9, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#1a2e05"; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = Math.floor(g.t * 20) % 2 === 0 ? "#fde047" : "#ef4444";
          ctx.fillRect(-2, -12, 4, 4);
          ctx.restore();
        },
      });
    }

    renderList.sort((a, b) => a.y - b.y);
    for (const item of renderList) item.draw();

    for (const p of game.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      if (p.ring) {
        ctx.strokeStyle = p.color; ctx.lineWidth = 5 * a;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r, p.r * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.restore();
    }

    for (const s of game.speeches) {
      if (!s.entity) continue;
      const a = clamp(s.life / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = "bold 12px sans-serif";
      const tw = ctx.measureText(s.text).width;
      const bx = clamp(s.entity.x, tw / 2 + 12, W - tw / 2 - 12);
      const by = s.entity.y - 118;
      ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
      ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(bx - tw / 2 - 8, by - 14, tw + 16, 22, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#0f172a"; ctx.textAlign = "center";
      ctx.fillText(s.text, bx, by + 1);
      ctx.restore();
    }

    for (const p of game.popups) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / 0.35, 0, 1);
      ctx.font = `900 ${p.size}px sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }

    for (const w of game.warnings) {
      const a = Math.abs(Math.sin(w.life * 10));
      ctx.save();
      ctx.globalAlpha = 0.85 * a;
      ctx.fillStyle = "#ef4444";
      ctx.font = "900 18px sans-serif";
      ctx.textAlign = "center";
      const txt = w.edge === "left" ? "▶ ТЦК!" : (w.edge === "right" ? "ТЦК! ◀" : "▲ ТЦК!");
      ctx.fillText(txt, clamp(w.x, 55, W - 55), clamp(w.y, ARENA.top + 25, ARENA.bottom - 10));
      ctx.restore();
    }

    if (game.bannerTimer > 0) {
      const a = Math.min(1, game.bannerTimer * 1.8);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = "rgba(12, 18, 26, 0.84)";
      ctx.fillRect(W / 2 - 250, 150, 500, 72);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 250, 150, 500, 72);
      ctx.textAlign = "center";
      ctx.font = "900 24px sans-serif";
      ctx.fillStyle = "#fbbf24";
      ctx.fillText(game.bannerText, W / 2, 184);
      if (game.bannerSub) {
        ctx.font = "600 13px sans-serif";
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(game.bannerSub, W / 2, 208);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  // HUD
  const hudWave = document.getElementById("hud-wave");
  const hudEnemies = document.getElementById("hud-enemies");
  const hudSpawn = document.getElementById("hud-spawn");
  const hudKills = document.getElementById("hud-kills");

  function updateHUD() {
    const remainingQueued = game.spawnQueue.reduce((s, n) => s + n, 0);
    hudWave.textContent = `${Math.min(game.waveIndex + 1, game.totalWaves)} / ${game.totalWaves}`;
    hudEnemies.textContent = `${game.enemies.length + remainingQueued}`;
    hudKills.textContent = `${game.stats.kills}`;

    if (game.wavePhase === "spawning" && game.nextSpawnCount > 0) {
      hudSpawn.textContent = `+${game.nextSpawnCount} через ${Math.max(0, game.nextSpawnTimer).toFixed(1)}с`;
    } else if (game.wavePhase === "between") {
      hudSpawn.textContent = `Волна через ${Math.max(0, game.waveTimer).toFixed(1)}с`;
    } else {
      hudSpawn.textContent = "Все вышли";
    }

    for (let i = 0; i < game.heroes.length; i++) {
      const h = game.heroes[i];
      const hpEl = document.getElementById(`hp-${i}`);
      const cdEl = document.getElementById(`cd-${i}`);
      const cardEl = document.getElementById(`card-${i}`);
      const hpPct = (h.hp / h.maxHp) * 100;
      hpEl.style.width = `${hpPct}%`;
      hpEl.classList.toggle("low", hpPct < 35);
      const cdRatio = h.id === "curly" ? 1 - h.dashCd / 1.45 : 1 - h.cd / h.maxCd;
      cdEl.style.width = `${clamp(cdRatio, 0, 1) * 100}%`;
      cardEl.classList.toggle("downed", h.downedTimer > 0);
    }
  }

  function selectHero(idx) {
    if (idx < 0 || idx >= game.heroes.length) return;
    game.activeHeroIdx = idx;
    document.querySelectorAll(".hero-card[data-hero]").forEach((el, i) => {
      el.classList.toggle("active", i === idx);
    });
    const tipBox = document.getElementById("tip-box");
    const tips = [
      "<strong>Гриша:</strong> <kbd>ЛКМ</kbd> / <kbd>Пробел</kbd> — бросок гранаты! <kbd>ПКМ</kbd> / <kbd>E</kbd> — Богдан зальёт бетон.",
      "<strong>Валера:</strong> Ты самый быстрый! <kbd>ЛКМ</kbd> / <kbd>Shift</kbd> — прыжок-уворот, <kbd>ПКМ</kbd> / <kbd>E</kbd> — позвать гранату Гриши.",
      "<strong>Богдан:</strong> <kbd>ЛКМ</kbd> / <kbd>Пробел</kbd> — залить бетон с блоком! <kbd>ПКМ</kbd> / <kbd>E</kbd> — круговой толчок-оглушение.",
    ];
    tipBox.innerHTML = tips[idx];

    // Update mobile touch button labels to match active hero
    const touchMeta = [
      { pi: "💣", pl: "Граната", si: "🧱", sl: "Бетон" },
      { pi: "🏃", pl: "Прыжок",  si: "💣", sl: "Граната" },
      { pi: "🧱", pl: "Бетон",   si: "💥", sl: "Толчок" },
    ][idx];
    if (touchMeta) {
      document.getElementById("touch-pri-icon").textContent = touchMeta.pi;
      document.getElementById("touch-pri-label").textContent = touchMeta.pl;
      document.getElementById("touch-sec-icon").textContent = touchMeta.si;
      document.getElementById("touch-sec-label").textContent = touchMeta.sl;
    }
  }

  function setStartSelection(pickKey) {
    if (!PICK_CONFIG[pickKey]) return;
    game.selectedPick = pickKey;
    document.querySelectorAll(".roster-card[data-pick]").forEach((card) => {
      const isSel = card.dataset.pick === pickKey;
      card.classList.toggle("selected", isSel);
      const badge = card.querySelector(".pick-badge");
      if (badge) badge.textContent = isSel ? "ВЫБРАН" : "ВЫБРАТЬ";
    });
    const cfg = PICK_CONFIG[pickKey];
    document.getElementById("btn-start").textContent = cfg.btnText;
    document.getElementById("start-controls-hint").innerHTML = cfg.controlsHtml;
  }

  function startNewGame() {
    game.state = "playing";
    game.heroes = createHeroes();
    game.enemies = [];
    game.grenades = [];
    game.puddles = [];
    game.blocks = [];
    game.craters = [];
    game.particles = [];
    game.popups = [];
    game.speeches = [];
    game.warnings = [];
    game.shake = 0;
    game.time = 0;
    game.stats = { kills: 0, grenadesThrown: 0, concretePoured: 0, wavesCleared: 0 };

    const cfg = PICK_CONFIG[game.selectedPick] || PICK_CONFIG.tanker;
    selectHero(cfg.heroIdx);
    startWave(0);
    setOverlay(null);
    updateHUD();
  }

  function endGame(won, reason = "") {
    game.state = won ? "win" : "lose";
    if (won) SFX.victory();
    else SFX.gameOver();

    const badge = document.getElementById("end-badge");
    const title = document.getElementById("end-title");
    const desc = document.getElementById("end-desc");
    const stats = document.getElementById("end-stats");

    badge.textContent = won ? "ПОБЕДА" : "ПОРАЖЕНИЕ";
    badge.className = "badge " + (won ? "win" : "lose");
    title.textContent = won ? "ВСЕ ВОЛНЫ ОТБИТЫ!" : "ВАЛЕРУ СКРУТИЛИ!";
    desc.textContent = won
      ? `Гриша, Валера и Богдан выдержали все ${game.totalWaves} волны и отстояли двор!`
      : (reason || "ТЦК прорвались через оборону. Попробуй ещё раз!");
    stats.innerHTML = `
      <div class="stat-item"><span>Отбито волн</span><strong>${game.stats.wavesCleared} / ${game.totalWaves}</strong></div>
      <div class="stat-item"><span>ТЦК отбито</span><strong>${game.stats.kills}</strong></div>
      <div class="stat-item"><span>Брошено гранат</span><strong>${game.stats.grenadesThrown}</strong></div>
      <div class="stat-item"><span>Залито бетона</span><strong>${game.stats.concretePoured}</strong></div>
    `;
    setOverlay("overlay-end");
  }

  function setOverlay(id) {
    document.querySelectorAll(".overlay").forEach((el) => {
      el.classList.toggle("visible", el.id === id);
    });
  }

  function togglePause() {
    if (game.state === "playing") {
      game.state = "paused";
      setOverlay("overlay-pause");
    } else if (game.state === "paused") {
      game.state = "playing";
      setOverlay(null);
    }
  }

  function canvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  canvas.addEventListener("mousemove", (e) => {
    const p = canvasCoords(e);
    mouse.x = p.x;
    mouse.y = p.y;
  });

  canvas.addEventListener("mousedown", (e) => {
    const p = canvasCoords(e);
    mouse.x = p.x;
    mouse.y = p.y;
    if (game.state !== "playing") return;
    if (e.button === 0) {
      mouse.down = true;
      performPrimaryAction(mouse.x, mouse.y);
    } else if (e.button === 2) {
      mouse.rightDown = true;
      performSecondaryAction(mouse.x, mouse.y);
    }
  });

  window.addEventListener("mouseup", (e) => {
    if (e.button === 0) mouse.down = false;
    if (e.button === 2) mouse.rightDown = false;
  });

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // Direct tap-to-aim on canvas for mobile touch screens
  canvas.addEventListener("touchstart", (e) => {
    if (game.state !== "playing") return;
    e.preventDefault();
    const t = e.changedTouches[0];
    if (!t) return;
    const p = canvasCoords(t);
    mouse.x = p.x;
    mouse.y = p.y;
    performPrimaryAction(p.x, p.y);
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    if (game.state !== "playing") return;
    e.preventDefault();
    const t = e.changedTouches[0];
    if (!t) return;
    const p = canvasCoords(t);
    mouse.x = p.x;
    mouse.y = p.y;
  }, { passive: false });

  // Multi-touch Virtual Joystick
  const joyZone = document.getElementById("joystick-zone");
  const joyBase = document.getElementById("joystick-base");
  const joyKnob = document.getElementById("joystick-knob");

  function updateJoystickFromPoint(clientX, clientY) {
    const rect = joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      dx = (dx / d) * maxR;
      dy = (dy / d) * maxR;
    }
    joy.dx = dx / maxR;
    joy.dy = dy / maxR;
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function resetJoystick() {
    joy.active = false;
    joy.pointerId = null;
    joy.dx = 0;
    joy.dy = 0;
    joyKnob.style.transform = "translate(0px, 0px)";
  }

  joyZone.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    joy.active = true;
    joy.pointerId = e.pointerId;
    joyZone.setPointerCapture(e.pointerId);
    updateJoystickFromPoint(e.clientX, e.clientY);
  });

  joyZone.addEventListener("pointermove", (e) => {
    if (!joy.active || e.pointerId !== joy.pointerId) return;
    e.preventDefault();
    updateJoystickFromPoint(e.clientX, e.clientY);
  });

  joyZone.addEventListener("pointerup", (e) => {
    if (e.pointerId === joy.pointerId) resetJoystick();
  });
  joyZone.addEventListener("pointercancel", (e) => {
    if (e.pointerId === joy.pointerId) resetJoystick();
  });

  // Smart auto-target helper for mobile action buttons
  function smartTargetForHero(hero) {
    const near = nearestEnemy(hero.x, hero.y, 450);
    if (near) {
      return { x: near.x + near.vx * 0.2, y: near.y + near.vy * 0.2 };
    }
    if (joy.active && Math.hypot(joy.dx, joy.dy) > 0.15) {
      return { x: hero.x + joy.dx * 160, y: hero.y + joy.dy * 160 };
    }
    return { x: hero.x + hero.facing * 160, y: hero.y };
  }

  function bindTouchButton(id, handler) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.classList.add("pressed");
      if (game.state === "playing") handler();
    });
    const release = () => el.classList.remove("pressed");
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("pointerleave", release);
  }

  bindTouchButton("touch-primary", () => {
    const h = game.heroes[game.activeHeroIdx];
    if (!h) return;
    if (h.id === "curly") {
      // Jump in joystick direction or away from nearest TCK
      if (joy.active && Math.hypot(joy.dx, joy.dy) > 0.15) {
        triggerDash(h, joy.dx, joy.dy);
      } else {
        const near = nearestEnemy(h.x, h.y, 350);
        const dx = near ? (h.x - near.x) : h.facing;
        const dy = near ? (h.y - near.y) : 0;
        triggerDash(h, dx, dy);
      }
      say(h, QUIPS.curly, 0.55);
    } else {
      const t = smartTargetForHero(h);
      mouse.x = t.x;
      mouse.y = t.y;
      performPrimaryAction(t.x, t.y);
    }
  });

  bindTouchButton("touch-secondary", () => {
    const h = game.heroes[game.activeHeroIdx];
    if (!h) return;
    const t = smartTargetForHero(h);
    performSecondaryAction(t.x, t.y);
  });

  bindTouchButton("touch-dash", () => {
    const h = game.heroes[game.activeHeroIdx];
    if (!h) return;
    if (joy.active && Math.hypot(joy.dx, joy.dy) > 0.15) {
      triggerDash(h, joy.dx, joy.dy);
    } else {
      const near = nearestEnemy(h.x, h.y, 320);
      const dx = near ? (h.x - near.x) : h.facing;
      const dy = near ? (h.y - near.y) : 0;
      triggerDash(h, dx, dy);
    }
  });

  let touchManuallyToggled = false;
  document.getElementById("btn-touch-toggle").addEventListener("click", () => {
    touchManuallyToggled = true;
    touchControlsEnabled = !touchControlsEnabled;
    syncTouchMode();
  });

  window.addEventListener("resize", () => {
    if (!touchManuallyToggled) {
      touchControlsEnabled = isTouchDevice || window.innerWidth <= 860;
      syncTouchMode();
    }
  });

  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (e.code === "KeyP" || e.code === "Escape") {
      if (game.state === "playing" || game.state === "paused") togglePause();
    } else if (e.code === "KeyM") {
      const m = SFX.toggleMute();
      document.getElementById("btn-sound").textContent = m ? "🔇" : "🔊";
    }
    if (game.state !== "playing") return;

    if (e.code === "Digit1") selectHero(0);
    if (e.code === "Digit2") selectHero(1);
    if (e.code === "Digit3") selectHero(2);

    if (e.code === "Space") {
      e.preventDefault();
      const h = game.heroes[game.activeHeroIdx];
      const near = nearestEnemy(h.x, h.y, 420);
      performPrimaryAction(near ? near.x : mouse.x, near ? near.y : mouse.y);
    }
    if (e.code === "KeyE") {
      performSecondaryAction(mouse.x, mouse.y);
    }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "KeyQ") {
      const h = game.heroes[game.activeHeroIdx];
      if (!h) return;
      const { ix, iy } = getMoveInput();
      const dx = (ix === 0 && iy === 0) ? (mouse.x - h.x) : ix;
      const dy = (ix === 0 && iy === 0) ? (mouse.y - h.y) : iy;
      triggerDash(h, dx, dy);
    }
  });

  window.addEventListener("keyup", (e) => { keys[e.code] = false; });

  // Roster selection on start screen (3 heroes only; TCK is bot-only)
  document.querySelectorAll(".roster-card[data-pick]").forEach((card) => {
    card.addEventListener("click", () => setStartSelection(card.dataset.pick));
  });

  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      game.totalWaves = Number(btn.dataset.waves);
    });
  });

  document.querySelectorAll(".hero-card[data-hero]").forEach((card) => {
    card.addEventListener("click", () => {
      if (game.state === "playing") {
        selectHero(Number(card.dataset.hero));
      }
    });
  });

  document.getElementById("btn-start").addEventListener("click", startNewGame);
  document.getElementById("btn-resume").addEventListener("click", togglePause);
  document.getElementById("btn-restart-pause").addEventListener("click", startNewGame);
  document.getElementById("btn-menu-pause").addEventListener("click", () => {
    game.state = "menu";
    setOverlay("overlay-start");
  });
  document.getElementById("btn-restart").addEventListener("click", startNewGame);
  document.getElementById("btn-menu").addEventListener("click", () => {
    game.state = "menu";
    setOverlay("overlay-start");
  });
  document.getElementById("btn-pause").addEventListener("click", togglePause);
  document.getElementById("btn-sound").addEventListener("click", () => {
    const m = SFX.toggleMute();
    document.getElementById("btn-sound").textContent = m ? "🔇" : "🔊";
  });

  let lastTs = performance.now();
  function loop(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    drawFrame();
    requestAnimationFrame(loop);
  }

  game.heroes = createHeroes();
  setStartSelection("tanker");
  syncTouchMode();
  requestAnimationFrame(loop);
})();
