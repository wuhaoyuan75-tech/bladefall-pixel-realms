const SAVE_KEY = "pixel-realms-save-v2";

const menuScreen = document.getElementById("menuScreen");
const gameScreen = document.getElementById("gameScreen");
const startBtn = document.getElementById("startBtn");
const continueBtn = document.getElementById("continueBtn");
const toggleHelpBtn = document.getElementById("toggleHelpBtn");
const helpBox = document.getElementById("helpBox");
const catalogPanel = document.getElementById("catalogPanel");
const pausePanel = document.getElementById("pausePanel");
const resumeBtn = document.getElementById("resumeBtn");
const saveBtn = document.getElementById("saveBtn");
const backMenuBtn = document.getElementById("backMenuBtn");
const tipText = document.getElementById("tipText");

const levelText = document.getElementById("levelText");
const hpText = document.getElementById("hpText");
const scoreText = document.getElementById("scoreText");
const weaponText = document.getElementById("weaponText");

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const view = document.createElement("canvas");
const vctx = view.getContext("2d");

const BASE_W = 480;
const BASE_H = 270;
const TILE = 8;
const WORLD_TILES_X = 1400;
const WORLD_TILES_Y = 34;
const WORLD_PX_W = WORLD_TILES_X * TILE;
const WATER_LINE = 22;

view.width = BASE_W;
view.height = BASE_H;

const TILE_AIR = 0;
const TILE_GRASS = 1;
const TILE_DIRT = 2;
const TILE_STONE = 3;
const TILE_WATER = 4;
const TILE_SAND = 5;
const TILE_TRUNK = 6;
const TILE_LEAF = 7;
const TILE_ROCK = 8;

const assets = {
  cloud: new Image(),
};
assets.cloud.src = "./assets/vendor/openpixels-master/examples/html5/clouds/cloud.png";

vctx.imageSmoothingEnabled = false;

const state = {
  scene: "menu",
  keys: new Set(),
  cameraX: 0,
  gravity: 0.24,
  tiles: new Uint8Array(WORLD_TILES_X * WORLD_TILES_Y),
  player: null,
  relic: null,
  enemies: [],
  particles: [],
  score: 0,
  kills: 0,
  level: 1,
  xp: 0,
  xpNeed: 100,
  spawnTimer: 0,
  message: "先按 E 拾取斩魔剑，再去击败怪物。",
  wave: 1,
  catalogOpen: false,
  paused: false,
  t: 0,
};

const shopItems = {
  blade: { cost: 120, name: "精钢像素刃", apply: () => (state.player.weaponBonus += 7) },
  fire: {
    cost: 220,
    name: "赤焰短剑",
    apply: () => {
      state.player.weaponBonus += 12;
      state.player.weaponColor = "#ff8754";
    },
  },
  armor: {
    cost: 160,
    name: "冒险者皮甲",
    apply: () => {
      state.player.maxHp += 30;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 30);
    },
  },
  boots: { cost: 130, name: "迅捷靴", apply: () => (state.player.speed += 0.35) },
};

function idx(tx, ty) {
  return ty * WORLD_TILES_X + tx;
}

function inMap(tx, ty) {
  return tx >= 0 && tx < WORLD_TILES_X && ty >= 0 && ty < WORLD_TILES_Y;
}

function getTile(tx, ty) {
  if (!inMap(tx, ty)) return TILE_STONE;
  return state.tiles[idx(tx, ty)];
}

function setTile(tx, ty, id) {
  if (!inMap(tx, ty)) return;
  state.tiles[idx(tx, ty)] = id;
}

function isSolidTile(id) {
  // 树木默认可穿透（装饰层），只有地形和岩石是阻挡。
  return id === TILE_GRASS || id === TILE_DIRT || id === TILE_STONE || id === TILE_SAND || id === TILE_ROCK;
}

function isWaterTile(id) {
  return id === TILE_WATER;
}

function createPlayer() {
  return {
    x: 200,
    y: 120,
    vx: 0,
    vy: 0,
    w: 12,
    h: 24,
    speed: 1.25,
    jump: 4.8,
    onGround: false,
    facing: 1,
    hp: 100,
    maxHp: 100,
    inv: 0,
    weaponReady: false,
    weaponName: "未拾取",
    weaponColor: "#e4efff",
    weaponBonus: 0,
    attackCd: 0,
    attackTick: 0,
  };
}

function createRelic() {
  const tx = 42;
  const ty = findSurfaceY(tx) - 2;
  return { x: tx * TILE + 4, y: ty * TILE, pulse: 0, picked: false };
}

function randRange(min, max) {
  return Math.random() * (max - min) + min;
}

function baseSurface(tx) {
  const a = Math.sin(tx * 0.012) * 4.5;
  const b = Math.sin(tx * 0.031) * 2.7;
  const c = Math.sin(tx * 0.0042) * 4.8;
  let y = 21 + a + b + c;
  const hills = [140, 290, 430, 600, 760, 910, 1080, 1260];
  hills.forEach((h, i) => {
    const d = Math.abs(tx - h);
    if (d < 65) y -= (1 - d / 65) * (6 + (i % 3) * 4);
  });
  return Math.round(y);
}

const LAKES = [
  { start: 170, end: 250, waterY: 23, depth: 7 },
  { start: 500, end: 590, waterY: 24, depth: 6 },
  { start: 780, end: 870, waterY: 23, depth: 8 },
  { start: 1110, end: 1205, waterY: 24, depth: 7 },
];

function carveLakeColumn(tx, baseY) {
  for (const lake of LAKES) {
    if (tx < lake.start || tx > lake.end) continue;
    const mid = (lake.start + lake.end) * 0.5;
    const half = (lake.end - lake.start) * 0.5;
    const ratio = Math.abs(tx - mid) / half; // 0:中心, 1:边缘

    // 边缘形成高岸，中心形成深槽，确保水被地面包裹。
    const shoreY = lake.waterY - 1;
    const floorY = Math.round(lake.waterY + 2 + (1 - ratio) * lake.depth);
    const nearEdge = ratio > 0.88;

    if (nearEdge) {
      return { surfaceY: Math.min(baseY, shoreY), lake, floorY, nearEdge };
    }
    return { surfaceY: Math.max(baseY, floorY), lake, floorY, nearEdge };
  }
  return null;
}

function generateWorld() {
  state.tiles.fill(TILE_AIR);

  for (let tx = 0; tx < WORLD_TILES_X; tx += 1) {
    let surface = baseSurface(tx);
    const lakeInfo = carveLakeColumn(tx, surface);
    if (lakeInfo) surface = lakeInfo.surfaceY;

    for (let ty = surface; ty < WORLD_TILES_Y; ty += 1) {
      if (ty === surface) {
        setTile(tx, ty, lakeInfo ? TILE_SAND : TILE_GRASS);
      } else if (ty < surface + 4) {
        setTile(tx, ty, TILE_DIRT);
      } else {
        setTile(tx, ty, TILE_STONE);
      }
    }

    // 湖盆注水：仅在湖底高于水位时填充，且被岸线包裹。
    if (lakeInfo && !lakeInfo.nearEdge && lakeInfo.floorY > lakeInfo.lake.waterY) {
      for (let ty = lakeInfo.lake.waterY; ty < lakeInfo.floorY; ty += 1) {
        setTile(tx, ty, TILE_WATER);
      }
    }
  }

  // 树木
  for (let tx = 40; tx < WORLD_TILES_X - 40; tx += 1) {
    if (Math.random() > 0.085) continue;
    const surface = findSurfaceY(tx);
    if (getTile(tx, surface) !== TILE_GRASS) continue;
    const h = 4 + Math.floor(Math.random() * 4);
    for (let i = 1; i <= h; i += 1) setTile(tx, surface - i, TILE_TRUNK);
    const crownY = surface - h - 1;
    for (let ox = -2; ox <= 2; ox += 1) {
      for (let oy = -2; oy <= 1; oy += 1) {
        if (Math.abs(ox) + Math.abs(oy) < 4) setTile(tx + ox, crownY + oy, TILE_LEAF);
      }
    }
  }

  // 岩石堆
  for (let tx = 40; tx < WORLD_TILES_X - 24; tx += 1) {
    if (Math.random() > 0.06) continue;
    const surface = findSurfaceY(tx);
    if (getTile(tx, surface) === TILE_WATER) continue;
    setTile(tx, surface - 1, TILE_ROCK);
    if (Math.random() > 0.4) setTile(tx + 1, surface - 1, TILE_ROCK);
  }
}

function findSurfaceY(tx) {
  for (let ty = 0; ty < WORLD_TILES_Y; ty += 1) {
    if (isSolidTile(getTile(tx, ty))) return ty;
  }
  return WORLD_TILES_Y - 1;
}

function isSpawnColumnSafe(tx) {
  const surface = findSurfaceY(tx);
  const groundId = getTile(tx, surface);
  if (!isSolidTile(groundId) || groundId === TILE_TRUNK) return false;
  if (surface <= 4) return false;
  // 角色头顶预留 3 格 + 左右一格余量，避免出生被树叶/岩石卡住。
  for (let ox = -1; ox <= 1; ox += 1) {
    for (let oy = 1; oy <= 4; oy += 1) {
      const id = getTile(tx + ox, surface - oy);
      if (id !== TILE_AIR && id !== TILE_WATER) return false;
    }
  }
  return true;
}

function findSafeSpawnTx() {
  for (let tx = 24; tx < 120; tx += 1) {
    if (isSpawnColumnSafe(tx)) return tx;
  }
  return 24;
}

function canStandAtTx(tx, bodyHeight) {
  if (tx < 1 || tx >= WORLD_TILES_X - 1) return false;
  const surface = findSurfaceY(tx);
  const needAirTiles = Math.ceil(bodyHeight / TILE) + 1;
  for (let ay = 1; ay <= needAirTiles; ay += 1) {
    const idL = getTile(tx - 1, surface - ay);
    const idC = getTile(tx, surface - ay);
    const idR = getTile(tx + 1, surface - ay);
    const blocked = (id) => id !== TILE_AIR && id !== TILE_WATER;
    if (blocked(idL) || blocked(idC) || blocked(idR)) return false;
  }
  return true;
}

function placeBodyOnNearestSafeGround(body, centerX, searchRangeTiles = 120) {
  const centerTx = Math.floor(centerX / TILE);
  for (let r = 0; r <= searchRangeTiles; r += 1) {
    const candidates = r === 0 ? [centerTx] : [centerTx - r, centerTx + r];
    for (const tx of candidates) {
      if (!canStandAtTx(tx, body.h)) continue;
      const surface = findSurfaceY(tx);
      body.x = tx * TILE + TILE * 0.5;
      body.y = surface * TILE - body.h;
      body.vx = 0;
      body.vy = 0;
      body.onGround = true;
      return true;
    }
  }
  return false;
}

function resetGame() {
  generateWorld();
  state.player = createPlayer();
  const spawnTx = findSafeSpawnTx();
  state.player.x = spawnTx * TILE + 4;
  state.player.y = (findSurfaceY(spawnTx) - 3) * TILE;
  state.relic = createRelic();
  state.enemies = [];
  state.particles = [];
  state.cameraX = 0;
  state.score = 0;
  state.kills = 0;
  state.level = 1;
  state.xp = 0;
  state.xpNeed = 100;
  state.spawnTimer = 1.6;
  state.message = "地形已块化，可按 F 挖掘方块。";
  state.wave = 1;
  state.catalogOpen = false;
  state.paused = false;
}

function showScene(scene) {
  state.scene = scene;
  menuScreen.classList.toggle("visible", scene === "menu");
  gameScreen.classList.toggle("visible", scene === "game");
}

function updateCanvasSize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  ctx.imageSmoothingEnabled = false;
}

function toggleCatalog() {
  state.catalogOpen = !state.catalogOpen;
  catalogPanel.classList.toggle("visible", state.catalogOpen);
}

function togglePause(forceValue) {
  state.paused = typeof forceValue === "boolean" ? forceValue : !state.paused;
  pausePanel.classList.toggle("visible", state.paused);
}

function saveGame() {
  const p = state.player;
  const data = {
    score: state.score,
    level: state.level,
    xp: state.xp,
    xpNeed: state.xpNeed,
    wave: state.wave,
    player: {
      x: p.x,
      y: p.y,
      hp: p.hp,
      maxHp: p.maxHp,
      speed: p.speed,
      weaponReady: p.weaponReady,
      weaponName: p.weaponName,
      weaponColor: p.weaponColor,
      weaponBonus: p.weaponBonus,
    },
    relic: state.relic,
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  state.message = "已保存（地形会在新局重建）。";
}

function loadGame() {
  try {
    const data = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!data || !data.player) return false;
    resetGame();
    state.score = data.score;
    state.level = data.level;
    state.xp = data.xp;
    state.xpNeed = data.xpNeed;
    state.wave = data.wave;
    Object.assign(state.player, data.player);
    state.relic = data.relic || createRelic();
    state.message = "已读取存档。";
    return true;
  } catch (_) {
    return false;
  }
}

function pixelRect(x, y, w, h, color) {
  vctx.fillStyle = color;
  vctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function drawSwordModel(hiltX, hiltY, dir, tilt, bladeColor) {
  // 剑柄（以 hiltX/hiltY 作为握持锚点）
  pixelRect(hiltX - 1, hiltY, 2, 3, "#6e4b2f");
  pixelRect(hiltX - 2, hiltY - 1, 4, 1, "#9eb2da");

  // 刀身（带轮廓与高光，轮廓清晰）
  const len = 11;
  for (let i = 0; i < len; i += 1) {
    const bx = hiltX + dir * (2 + i);
    const by = hiltY - 1 + Math.round((tilt / len) * i);
    pixelRect(bx, by, 1, 1, "#1c2432"); // 轮廓
    pixelRect(bx, by - 1, 1, 1, bladeColor); // 主刃
    if (i < len - 2) pixelRect(bx, by - 2, 1, 1, "#f7fbff"); // 高光
  }
  const tipX = hiltX + dir * (2 + len);
  const tipY = hiltY - 1 + Math.round((tilt / len) * len);
  pixelRect(tipX, tipY - 1, 1, 1, "#ffffff");
}

function drawSkyAndMountains() {
  const sky = vctx.createLinearGradient(0, 0, 0, BASE_H);
  sky.addColorStop(0, "#8fd7ff");
  sky.addColorStop(0.52, "#bce8ff");
  sky.addColorStop(1, "#dff5ff");
  vctx.fillStyle = sky;
  vctx.fillRect(0, 0, BASE_W, BASE_H);

  pixelRect(BASE_W - 82, 20, 18, 18, "#ffe37a");
  pixelRect(BASE_W - 78, 24, 10, 10, "#fff5a8");

  for (let i = 0; i < BASE_W; i += 4) {
    const wx = state.cameraX * 0.24 + i;
    const y = 130 + Math.sin(wx * 0.016) * 13 + Math.sin(wx * 0.004) * 10;
    pixelRect(i, y, 4, BASE_H - y, "#8ebdd0");
  }
  for (let i = 0; i < BASE_W; i += 4) {
    const wx = state.cameraX * 0.45 + i;
    const y = 150 + Math.sin(wx * 0.021) * 16 + Math.sin(wx * 0.006) * 7;
    pixelRect(i, y, 4, BASE_H - y, "#6fa3ba");
  }

  if (assets.cloud.complete) {
    const offset = -(state.cameraX * 0.13) % 220;
    for (let i = -1; i <= 3; i += 1) {
      vctx.drawImage(assets.cloud, offset + i * 220, 26 + (i % 2) * 14, 90, 42);
    }
  }
}

function drawTile(tx, ty, id, sx, sy) {
  if (id === TILE_AIR) return;
  if (id === TILE_GRASS) {
    pixelRect(sx, sy, TILE, TILE, "#4c8f42");
    pixelRect(sx, sy, TILE, 2, "#7cc769");
    pixelRect(sx + 1, sy + 3, 1, 1, "#5ba24d");
    return;
  }
  if (id === TILE_DIRT) {
    pixelRect(sx, sy, TILE, TILE, "#7f5c3a");
    pixelRect(sx + 2, sy + 2, 1, 1, "#946b46");
    pixelRect(sx + 5, sy + 5, 1, 1, "#6f4f32");
    return;
  }
  if (id === TILE_STONE) {
    pixelRect(sx, sy, TILE, TILE, "#606b78");
    pixelRect(sx + 1, sy + 2, 2, 1, "#768291");
    pixelRect(sx + 5, sy + 4, 1, 1, "#8e98a6");
    return;
  }
  if (id === TILE_WATER) {
    pixelRect(sx, sy, TILE, TILE, "#45aee4");
    const above = getTile(tx, ty - 1);
    const wave = ((Math.floor(state.t * 8) + tx) % 2) * 1;
    // 只有水面顶层才画波纹，避免看起来像整块悬浮水墙。
    if (above !== TILE_WATER) pixelRect(sx, sy + wave, TILE, 1, "#9be9ff");
    pixelRect(sx + 2, sy + 3, 2, 1, "#77d6f7");
    return;
  }
  if (id === TILE_SAND) {
    pixelRect(sx, sy, TILE, TILE, "#d8bf78");
    pixelRect(sx + 1, sy + 1, 1, 1, "#e8d895");
    pixelRect(sx + 6, sy + 5, 1, 1, "#c8aa64");
    return;
  }
  if (id === TILE_TRUNK) {
    pixelRect(sx, sy, TILE, TILE, "#754c2a");
    pixelRect(sx + 3, sy, 1, TILE, "#8c6138");
    return;
  }
  if (id === TILE_LEAF) {
    pixelRect(sx, sy, TILE, TILE, "#3f8c48");
    pixelRect(sx + 1, sy + 2, 2, 1, "#6cbc64");
    return;
  }
  if (id === TILE_ROCK) {
    pixelRect(sx, sy, TILE, TILE, "#7a858d");
    pixelRect(sx + 2, sy + 1, 2, 1, "#98a1a9");
  }
}

function drawTerrain() {
  const startTx = Math.max(0, Math.floor(state.cameraX / TILE) - 2);
  const endTx = Math.min(WORLD_TILES_X - 1, Math.floor((state.cameraX + BASE_W) / TILE) + 2);

  for (let tx = startTx; tx <= endTx; tx += 1) {
    const sx = tx * TILE - state.cameraX;
    for (let ty = 0; ty < WORLD_TILES_Y; ty += 1) {
      const id = getTile(tx, ty);
      if (id === TILE_AIR) continue;
      drawTile(tx, ty, id, sx, ty * TILE);
    }
  }

  // 保留纯晴天地形视觉，不再叠加旧森林背景。
}

function drawRelic() {
  const r = state.relic;
  if (r.picked) return;
  r.pulse += 0.12;
  const sx = Math.round(r.x - state.cameraX);
  const sy = Math.round(r.y + Math.sin(r.pulse) * 2);
  // 光晕
  pixelRect(sx - 7, sy - 15, 14, 1, "rgba(200,230,255,0.6)");
  pixelRect(sx - 9, sy - 10, 18, 1, "rgba(180,220,255,0.45)");
  // 与手持同款剑模型，避免“拾取前旧建模”
  drawSwordModel(sx, sy - 1, 1, -9, "#d8e7ff");
}

function drawHero() {
  const p = state.player;
  const sx = Math.round(p.x - state.cameraX);
  const sy = Math.round(p.y);
  const dir = p.facing;
  // 待机时（未移动且未攻击）手臂绝对静止。
  const moving = Math.abs(p.vx) > 0.22 && p.onGround;
  const walkPhase = moving ? Math.sin(state.t * 13) : 0;
  const legA = Math.round(walkPhase * 1.8);
  const legB = -legA;
  const armWalk = moving ? Math.round(Math.sin(state.t * 13 + Math.PI) * 1.4) : 0;

  const attackDur = 0.22;
  const attacking = p.attackTick > 0;
  const atk = attacking ? 1 - p.attackTick / attackDur : 0;
  const swing = attacking ? Math.sin(atk * Math.PI) : 0;

  // 阴影
  pixelRect(sx - 8, sy + 24, 16, 2, "rgba(0,0,0,0.32)");

  // 后手臂（先画，形成前后层次）
  const backArmY = sy + 11 + (attacking ? -1 : -armWalk);
  pixelRect(sx - dir * 8, backArmY, 2, 8, "#dcb48f");
  pixelRect(sx - dir * 8, backArmY + 2, 1, 4, "#c99e79");

  // 躯干和披风
  pixelRect(sx - 6, sy + 10, 12, 12, "#3e5bb2");
  pixelRect(sx - 5, sy + 11, 10, 2, "#6080da");
  pixelRect(sx - 1, sy + 10, 2, 11, "#8ea8ea");
  pixelRect(sx - 8, sy + 11, 2, 10, "#6b4ea0");
  pixelRect(sx - 5, sy + 19, 10, 1, "#263f85");

  // 腿部
  pixelRect(sx - 4, sy + 22 + legA, 3, 4, "#2d3f7f");
  pixelRect(sx + 1, sy + 22 + legB, 3, 4, "#2d3f7f");
  pixelRect(sx - 4, sy + 26 + legA, 3, 1, "#0f1a38");
  pixelRect(sx + 1, sy + 26 + legB, 3, 1, "#0f1a38");

  // 头部和脸部细节（眼/眉/鼻/嘴）
  pixelRect(sx - 5, sy + 2, 10, 8, "#f2ccaa");
  pixelRect(sx - 6, sy + 1, 12, 2, "#9a673f"); // 头发外轮廓
  pixelRect(sx - 4, sy, 8, 1, "#7a4b31");      // 刘海
  pixelRect(sx - 4, sy + 3, 3, 1, "#141d37");  // 左眉
  pixelRect(sx + 1, sy + 3, 3, 1, "#141d37");  // 右眉
  pixelRect(sx - 4, sy + 4, 2, 2, "#0f172f");  // 左眼
  pixelRect(sx + 2, sy + 4, 2, 2, "#0f172f");  // 右眼
  pixelRect(sx - 1, sy + 5, 1, 1, "#cf9a78");  // 鼻
  pixelRect(sx - 2, sy + 7, 4, 1, "#b76363");  // 嘴

  // 前手臂（更明显，随着走路/攻击摆动）
  const frontArmY = sy + 11 + (attacking ? Math.round(-2 + atk * 3) : armWalk);
  const handX = sx + dir * 6;
  const handY = frontArmY + 6;
  pixelRect(handX, frontArmY, 2, 8, "#e5bd96");
  pixelRect(handX, frontArmY + 2, 1, 4, "#cfa27c");

  // 剑：护手+剑身+剑尖，攻击时做真实挥剑姿态
  if (p.weaponReady) {
    const hiltX = handX + dir * 1;
    const hiltY = handY;
    const tilt = attacking ? Math.round(-5 + atk * 10) : -1;
    // 统一锚点剑模型：确保剑柄始终“握在手心”
    drawSwordModel(hiltX, hiltY, dir, tilt, p.weaponColor);

    // 握剑手型：3x3 握拳 + 指节高光，覆盖在剑柄之上，确保“握住”观感。
    const gripX = hiltX - 1;
    const gripY = hiltY - 1;
    pixelRect(gripX, gripY, 3, 3, "#dfb891");
    pixelRect(gripX + 1, gripY, 1, 1, "#f0cda9");
    pixelRect(gripX + (dir > 0 ? 2 : 0), gripY + 1, 1, 1, "#c99774");
    pixelRect(gripX + 1, gripY + 2, 1, 1, "#b98562");

    // 挥剑轨迹（不是单纯闪光）
    if (attacking) {
      const trail = p.weaponColor === "#ff8754" ? "rgba(255,176,136,0.5)" : "rgba(216,231,255,0.5)";
      pixelRect(handX + dir * 4, handY - 4 + Math.round(swing * 4), 6, 1, trail);
      pixelRect(handX + dir * 7, handY - 7 + Math.round(swing * 6), 5, 1, trail);
    }
  }
}

function drawEnemy(enemy) {
  const sx = Math.round(enemy.x - state.cameraX);
  const sy = Math.round(enemy.y);
  const f = enemy.flash > 0 ? "#ff9db6" : "#85c96d";
  pixelRect(sx - 7, sy + 12, 14, 2, "rgba(0,0,0,0.3)");
  pixelRect(sx - 6, sy, 12, 11, f);
  pixelRect(sx - 5, sy + 1, 10, 2, "#a7e38e");
  pixelRect(sx - 4, sy + 4, 2, 2, "#1b2f1f");
  pixelRect(sx + 2, sy + 4, 2, 2, "#1b2f1f");
  pixelRect(sx - 1, sy + 7, 2, 1, "#37653f");
  const hpw = Math.max(1, Math.floor((enemy.hp / enemy.maxHp) * 12));
  pixelRect(sx - 6, sy - 4, 12, 1, "#22324b");
  pixelRect(sx - 6, sy - 4, hpw, 1, "#ff8ca9");
  if (enemy.ai !== "idle") pixelRect(sx - 1, sy - 8, 2, 2, "#ffdd66");
}

function drawParticles() {
  state.particles.forEach((p) => {
    const sx = Math.round(p.x - state.cameraX);
    pixelRect(sx, Math.round(p.y), 1, 1, p.color);
  });
}

function drawWorld() {
  drawSkyAndMountains();
  drawTerrain();
  drawRelic();
  state.enemies.forEach(drawEnemy);
  drawHero();
  drawParticles();
}

function rectOverlapsSolid(x, y, w, h) {
  const left = Math.floor(x / TILE);
  const right = Math.floor((x + w - 1) / TILE);
  const top = Math.floor(y / TILE);
  const bottom = Math.floor((y + h - 1) / TILE);
  for (let ty = top; ty <= bottom; ty += 1) {
    for (let tx = left; tx <= right; tx += 1) {
      if (isSolidTile(getTile(tx, ty))) return true;
    }
  }
  return false;
}

function rectInWater(x, y, w, h) {
  const left = Math.floor(x / TILE);
  const right = Math.floor((x + w - 1) / TILE);
  const top = Math.floor(y / TILE);
  const bottom = Math.floor((y + h - 1) / TILE);
  for (let ty = top; ty <= bottom; ty += 1) {
    for (let tx = left; tx <= right; tx += 1) {
      if (isWaterTile(getTile(tx, ty))) return true;
    }
  }
  return false;
}

function moveBody(body, dt) {
  // 逐轴分步推进，避免高速穿墙/穿地。
  let moveX = body.vx * 60 * dt;
  const stepX = moveX === 0 ? 0 : Math.sign(moveX) * 0.5;
  while (Math.abs(moveX) > 0) {
    const delta = Math.abs(moveX) < 0.5 ? moveX : stepX;
    body.x += delta;
    if (rectOverlapsSolid(body.x - body.w / 2, body.y, body.w, body.h)) {
      body.x -= delta;
      body.vx = 0;
      break;
    }
    moveX -= delta;
  }

  let moveY = body.vy * 60 * dt;
  const stepY = moveY === 0 ? 0 : Math.sign(moveY) * 0.5;
  body.onGround = false;
  while (Math.abs(moveY) > 0) {
    const delta = Math.abs(moveY) < 0.5 ? moveY : stepY;
    body.y += delta;
    if (rectOverlapsSolid(body.x - body.w / 2, body.y, body.w, body.h)) {
      body.y -= delta;
      if (body.vy > 0) body.onGround = true;
      body.vy = 0;
      break;
    }
    moveY -= delta;
  }

  // 容错：若因极端情况嵌入地形，强制向上脱困。
  if (rectOverlapsSolid(body.x - body.w / 2, body.y, body.w, body.h)) {
    for (let i = 0; i < 96; i += 1) {
      body.y -= 1;
      if (!rectOverlapsSolid(body.x - body.w / 2, body.y, body.w, body.h)) {
        body.vy = 0;
        body.onGround = false;
        break;
      }
    }
  }
}

function tryLevelUp() {
  while (state.xp >= state.xpNeed) {
    state.xp -= state.xpNeed;
    state.xpNeed = Math.round(state.xpNeed * 1.28);
    state.level += 1;
    state.player.maxHp += 10;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 20);
    state.player.weaponBonus += 1;
    state.message = `升级到 Lv.${state.level}！`;
  }
}

function emitBreakParticles(px, py, color) {
  for (let i = 0; i < 7; i += 1) {
    state.particles.push({
      x: px + randRange(-3, 3),
      y: py + randRange(-3, 3),
      vx: randRange(-0.9, 0.9),
      vy: randRange(-0.9, 0.9),
      life: 20,
      color,
    });
  }
}

function digFacing() {
  const p = state.player;
  const tx = Math.floor((p.x + p.facing * 12) / TILE);
  const ty = Math.floor((p.y + 13) / TILE);
  const id = getTile(tx, ty);
  if (id === TILE_AIR || id === TILE_WATER || id === TILE_LEAF) {
    state.message = "这里没有可挖掘方块。";
    return;
  }
  setTile(tx, ty, TILE_AIR);
  const colors = {
    [TILE_GRASS]: "#7fcf6a",
    [TILE_DIRT]: "#8e6440",
    [TILE_STONE]: "#8c95a1",
    [TILE_SAND]: "#edd18e",
    [TILE_TRUNK]: "#91623d",
    [TILE_ROCK]: "#a1aab1",
  };
  emitBreakParticles(tx * TILE + 4, ty * TILE + 4, colors[id] || "#ffffff");
  state.message = "已破坏方块。";
}

function spawnEnemy() {
  const side = Math.random() < 0.5 ? -1 : 1;
  const x = state.cameraX + (side < 0 ? -120 : BASE_W + 120);
  const tx = Math.max(3, Math.min(WORLD_TILES_X - 4, Math.floor(x / TILE)));
  const sy = findSurfaceY(tx) * TILE;
  const hp = 28 + state.wave * 8;
  state.enemies.push({
    x: tx * TILE + 4,
    y: sy - 14,
    vx: 0,
    vy: 0,
    w: 12,
    h: 14,
    onGround: false,
    hp,
    maxHp: hp,
    speed: 0.52 + state.wave * 0.03,
    dmg: 8 + state.wave * 1.2,
    flash: 0,
    ai: "idle",
    patrolDir: Math.random() < 0.5 ? -1 : 1,
    patrolTimer: 0.8 + Math.random() * 1.8,
    aggroRange: 88 + Math.random() * 34,
    attackCd: 0.55,
  });
  const last = state.enemies[state.enemies.length - 1];
  placeBodyOnNearestSafeGround(last, last.x, 30);
}

function hitEnemy(enemy, damage) {
  enemy.hp -= damage;
  enemy.flash = 0.14;
  emitBreakParticles(enemy.x, enemy.y, "#ffc0cf");
  if (enemy.hp <= 0) {
    state.score += 22 + state.wave * 2;
    state.kills += 1;
    state.xp += 18;
    if (state.kills % 12 === 0) {
      state.wave += 1;
      state.message = `波次提升到 ${state.wave}，敌人更强了。`;
    }
    tryLevelUp();
  }
}

function playerAttack() {
  const p = state.player;
  if (!p.weaponReady || p.attackCd > 0) return;
  p.attackCd = 0.34;
  p.attackTick = 0.22;
  const range = 30;
  const base = 14 + p.weaponBonus;
  state.enemies.forEach((enemy) => {
    const dx = enemy.x - p.x;
    const dy = enemy.y - p.y;
    const validSide = p.facing > 0 ? dx > 0 : dx < 0;
    if (Math.abs(dx) < range && Math.abs(dy) < 18 && validSide) {
      enemy.ai = "chase";
      hitEnemy(enemy, base);
    }
  });
  state.enemies = state.enemies.filter((e) => e.hp > 0);
}

function pickupRelic() {
  const p = state.player;
  const r = state.relic;
  if (r.picked) return;
  if (Math.abs(p.x - r.x) < 26 && Math.abs(p.y - r.y) < 28) {
    r.picked = true;
    p.weaponReady = true;
    p.weaponName = "斩魔剑";
    p.weaponBonus += 3;
    state.message = "已拾取斩魔剑，攻击已解锁。";
  } else {
    state.message = "靠近神器再按 E。";
  }
}

function update(dt) {
  if (state.scene !== "game" || state.paused || state.catalogOpen) return;
  state.t += dt;
  const p = state.player;
  p.attackCd = Math.max(0, p.attackCd - dt);
  p.attackTick = Math.max(0, p.attackTick - dt);
  p.inv = Math.max(0, p.inv - dt);

  let move = 0;
  if (state.keys.has("a")) move -= 1;
  if (state.keys.has("d")) move += 1;
  p.vx = move * p.speed;
  if (move !== 0) p.facing = move > 0 ? 1 : -1;

  const inWater = rectInWater(p.x - p.w / 2, p.y, p.w, p.h);
  const gravityMul = inWater ? 0.35 : 1;
  p.vy += state.gravity * gravityMul;
  p.vy = Math.min(p.vy, inWater ? 2.2 : 6.2);

  if ((state.keys.has("w") || state.keys.has(" ")) && p.onGround) {
    p.vy = -p.jump;
    p.onGround = false;
  } else if ((state.keys.has("w") || state.keys.has(" ")) && inWater) {
    p.vy -= 0.12;
  }

  if (inWater) p.vx *= 0.72;
  moveBody(p, dt);

  p.x = Math.max(16, Math.min(WORLD_PX_W - 16, p.x));
  state.cameraX = Math.max(0, Math.min(WORLD_PX_W - BASE_W, p.x - BASE_W * 0.38));

  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    spawnEnemy();
    state.spawnTimer = Math.max(0.42, 1.25 - state.wave * 0.06);
  }

  state.enemies.forEach((e) => {
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const dist = Math.hypot(dx, dy);
    e.patrolTimer -= dt;
    e.attackCd -= dt;

    if (e.ai === "idle") {
      if (e.patrolTimer <= 0) {
        e.patrolDir *= -1;
        e.patrolTimer = 1 + Math.random() * 2;
      }
      e.vx = e.patrolDir * e.speed * 0.45;
      if (dist < e.aggroRange) e.ai = "alert";
    } else if (e.ai === "alert") {
      if (dist < e.aggroRange * 0.82) e.ai = "chase";
      else if (dist > e.aggroRange * 1.9) e.ai = "idle";
      e.vx = Math.sign(dx || 1) * e.speed * 0.25;
    } else {
      e.vx = Math.sign(dx || 1) * e.speed;
      if (dist > e.aggroRange * 2.5) e.ai = "idle";
    }

    const enemyInWater = rectInWater(e.x - e.w / 2, e.y, e.w, e.h);
    e.vy += state.gravity * (enemyInWater ? 0.45 : 1);
    e.vy = Math.min(e.vy, enemyInWater ? 2 : 5.8);
    if (enemyInWater) e.vx *= 0.7;
    moveBody(e, dt);

    e.flash = Math.max(0, e.flash - dt);

    if (e.ai === "chase" && dist < 16 && p.inv <= 0 && e.attackCd <= 0) {
      p.hp -= e.dmg;
      p.inv = 0.52;
      e.attackCd = 0.7;
      state.message = "你受到伤害，注意走位。";
      if (p.hp <= 0) {
        p.hp = p.maxHp;
        const fallbackX = Math.max(90, p.x - 120);
        if (!placeBodyOnNearestSafeGround(p, fallbackX, 140)) {
          p.x = Math.max(90, p.x - 120);
          p.y = Math.max(10, p.y - 80);
          p.vx = 0;
          p.vy = 0;
        }
        state.score = Math.max(0, state.score - 80);
        state.message = "你倒下后复活，损失了部分积分。";
      }
    }
  });

  state.particles.forEach((pt) => {
    pt.life -= 1;
    pt.x += pt.vx;
    pt.y += pt.vy;
  });
  state.particles = state.particles.filter((pt) => pt.life > 0);
}

function render() {
  drawWorld();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(view, 0, 0, canvas.width, canvas.height);

  levelText.textContent = state.level;
  hpText.textContent = `${Math.round(state.player.hp)}/${state.player.maxHp}`;
  scoreText.textContent = Math.round(state.score);
  weaponText.textContent = state.player.weaponName;
  tipText.textContent = state.message;
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

function openFullscreen() {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

window.addEventListener("resize", updateCanvasSize);
window.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  state.keys.add(key);
  if (state.scene !== "game") return;
  if (key === "j") playerAttack();
  if (key === "f") digFacing();
  if (key === "e") pickupRelic();
  if (key === "b") toggleCatalog();
  if (key === "escape") togglePause();
});
window.addEventListener("keyup", (e) => state.keys.delete(e.key.toLowerCase()));

toggleHelpBtn.addEventListener("click", () => helpBox.classList.toggle("visible"));

startBtn.addEventListener("click", () => {
  resetGame();
  showScene("game");
  openFullscreen();
});

continueBtn.addEventListener("click", () => {
  resetGame();
  if (!loadGame()) state.message = "没有找到存档，已为你开始新游戏。";
  showScene("game");
  openFullscreen();
});

resumeBtn.addEventListener("click", () => togglePause(false));
saveBtn.addEventListener("click", saveGame);
backMenuBtn.addEventListener("click", () => {
  togglePause(false);
  showScene("menu");
});

document.querySelectorAll(".shop-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const item = shopItems[btn.dataset.item];
    if (!item) return;
    if (state.score < item.cost) {
      state.message = "积分不足。";
      return;
    }
    state.score -= item.cost;
    item.apply();
    state.player.weaponName = item.name.includes("剑") ? item.name : state.player.weaponName;
    state.message = `已兑换 ${item.name}`;
  });
});

updateCanvasSize();
resetGame();
showScene("menu");
requestAnimationFrame(loop);
