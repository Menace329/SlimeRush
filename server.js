import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { v4 as uuidv4 } from 'uuid';

const TICK_RATE = 30;
const WORLD_SIZE = 4200;
const FOOD_COUNT = 2200;
const FOOD_MASS = 1.4;
const PLAYER_START_MASS = 12;
const MAX_PLAYER_SPEED = 5.2;
const MIN_PLAYER_SPEED = 1.2;
const FRICTION = 0.90;
const EAT_FACTOR = 1.12;
const VIEW_BASE = 1000;
const VIEW_SCALE_MIN = 0.6;
const VIEW_SCALE_MAX = 1.6;

const BOT_TARGET_SWAP_TIME = 2000;
const BOT_COUNT = 14;
const EJECT_DECAY = 0.995;
const EJECT_LIFETIME = 15000;

const app = express();
app.use(express.static('client'));
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer });

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`SlimeRush server running on http://localhost:${PORT}`);
});

const players = new Map();
const foods = [];
const ejects = [];

const rng = (min, max) => Math.random() * (max - min) + min;

function randomPosition() {
  return { x: rng(-WORLD_SIZE/2, WORLD_SIZE/2), y: rng(-WORLD_SIZE/2, WORLD_SIZE/2) };
}

function makeFood() {
  const p = randomPosition();
  return { id: uuidv4(), x: p.x, y: p.y, mass: FOOD_MASS };
}

for (let i = 0; i < FOOD_COUNT; i++) foods.push(makeFood());

function massToRadius(m) { return Math.sqrt(m) * 4; }
function radiusToViewScale(r) {
  const t = Math.min(1, Math.max(0, (r - 20) / 220));
  return VIEW_SCALE_MAX - t * (VIEW_SCALE_MAX - VIEW_SCALE_MIN);
}
function massToSpeed(mass) {
  const s = MAX_PLAYER_SPEED / Math.pow(1 + mass / 90, 0.35);
  return Math.max(MIN_PLAYER_SPEED, Math.min(MAX_PLAYER_SPEED, s));
}

function send(ws, type, data) { if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: type, d: data })); }

function spawnPlayer(id, name, ws, bot=false) {
  const pos = randomPosition();
  const hue = Math.floor(rng(0, 360));
  const player = {
    id, ws: ws || null, bot, name: String(name || (bot ? 'Bot' : 'Guest')),
    x: pos.x, y: pos.y, vx: 0, vy: 0, targetX: pos.x, targetY: pos.y,
    mass: PLAYER_START_MASS, hue, alive: true, lastInputSeq: 0, lastPing: Date.now(),
    score: 0, nextBotRetargetAt: Date.now() + rng(500, BOT_TARGET_SWAP_TIME),
  };
  players.set(id, player);
  return player;
}
function removePlayer(id) { players.delete(id); }

function spawnEject(x, y, vx, vy, mass, ownerId) {
  ejects.push({ id: uuidv4(), x, y, vx, vy, mass, born: Date.now(), ownerId });
}

function distance2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx*dx + dy*dy; }

function tryEatPlayers(p) {
  const rP = massToRadius(p.mass);
  for (const q of players.values()) {
    if (!q.alive || q.id === p.id) continue;
    const rQ = massToRadius(q.mass);
    if (rP <= rQ * EAT_FACTOR) continue;
    const dist2 = distance2(p.x, p.y, q.x, q.y);
    const eatDist = (rP - rQ * 0.6);
    if (dist2 <= eatDist * eatDist) {
      p.mass += q.mass * 0.98;
      p.score = Math.max(p.score, Math.floor(p.mass));
      q.alive = false;
      if (q.ws) send(q.ws, 'dead', {});
      const pos = randomPosition();
      q.x = pos.x; q.y = pos.y; q.vx = 0; q.vy = 0; q.mass = PLAYER_START_MASS; q.alive = true;
      if (q.ws) send(q.ws, 'respawn', {});
    }
  }
}
function tryEatFood(p) {
  const rP = massToRadius(p.mass);
  for (let i = foods.length - 1; i >= 0; i--) {
    const f = foods[i];
    const dist2 = distance2(p.x, p.y, f.x, f.y);
    const eatDist = rP + 6;
    if (dist2 <= eatDist * eatDist) {
      p.mass += f.mass;
      foods[i] = makeFood();
    }
  }
}
function tryEatEjects(p) {
  const rP = massToRadius(p.mass);
  for (let i = ejects.length - 1; i >= 0; i--) {
    const e = ejects[i];
    const dist2 = distance2(p.x, p.y, e.x, e.y);
    const eatDist = rP + Math.max(4, Math.sqrt(e.mass) * 2);
    if (dist2 <= eatDist * eatDist) {
      p.mass += e.mass;
      ejects.splice(i, 1);
    }
  }
}

setInterval(() => {
  const now = Date.now();

  for (const p of players.values()) {
    if (!p.alive) continue;
    const dx = p.targetX - p.x, dy = p.targetY - p.y;
    const dist = Math.sqrt(dx*dx + dy*dy) || 1;
    const speed = massToSpeed(p.mass);
    const ax = (dx / dist) * speed, ay = (dy / dist) * speed;
    p.vx = (p.vx + ax) * FRICTION;
    p.vy = (p.vy + ay) * FRICTION;
    p.x += p.vx; p.y += p.vy;
    const r = massToRadius(p.mass), half = WORLD_SIZE / 2;
    p.x = Math.max(-half + r, Math.min(half - r, p.x));
    p.y = Math.max(-half + r, Math.min(half - r, p.y));
  }

  for (let i = ejects.length - 1; i >= 0; i--) {
    const e = ejects[i];
    e.x += e.vx; e.y += e.vy;
    e.vx *= EJECT_DECAY; e.vy *= EJECT_DECAY;
    const r = Math.max(2, Math.sqrt(e.mass)*2);
    const half = WORLD_SIZE / 2;
    e.x = Math.max(-half + r, Math.min(half - r, e.x));
    e.y = Math.max(-half + r, Math.min(half - r, e.y));
    if (now - e.born > EJECT_LIFETIME) ejects.splice(i, 1);
  }

  for (const p of players.values()) { if (p.alive) { tryEatFood(p); tryEatEjects(p); } }
  for (const p of players.values()) { if (p.alive) tryEatPlayers(p); }

  // Bots
  for (const p of players.values()) {
    if (!p.bot || !p.alive) continue;
    if (now >= p.nextBotRetargetAt) {
      p.nextBotRetargetAt = now + rng(800, BOT_TARGET_SWAP_TIME);
      let nearestSmall = null, nearestBig = null, dSmall = Infinity, dBig = Infinity;
      for (const q of players.values()) {
        if (q.id === p.id || !q.alive) continue;
        const d2 = distance2(p.x, p.y, q.x, q.y);
        const rP = massToRadius(p.mass), rQ = massToRadius(q.mass);
        if (rP > rQ * EAT_FACTOR && d2 < dSmall) { dSmall = d2; nearestSmall = q; }
        else if (rQ > rP * EAT_FACTOR && d2 < dBig) { dBig = d2; nearestBig = q; }
      }
      if (nearestBig && Math.sqrt(dBig) < 600) {
        const dx = p.x - nearestBig.x, dy = p.y - nearestBig.y, mag = Math.hypot(dx, dy) || 1;
        p.targetX = p.x + (dx / mag) * 800; p.targetY = p.y + (dy / mag) * 800;
      } else if (nearestSmall) {
        p.targetX = nearestSmall.x; p.targetY = nearestSmall.y;
      } else {
        const pos = randomPosition(); p.targetX = pos.x; p.targetY = pos.y;
      }
      if (Math.random() < 0.15 && p.mass > 20) {
        const dirx = Math.sign(p.vx) || (Math.random()*2-1);
        const diry = Math.sign(p.vy) || (Math.random()*2-1);
        const mag = Math.hypot(dirx, diry) || 1;
        const ex = p.x + (dirx / mag) * (massToRadius(p.mass) + 8);
        const ey = p.y + (diry / mag) * (massToRadius(p.mass) + 8);
        spawnEject(ex, ey, (dirx/mag)*6, (diry/mag)*6, 2, p.id);
        p.mass = Math.max(PLAYER_START_MASS, p.mass - 2);
      }
    }
  }

  for (const p of players.values()) {
    if (!p.ws || p.ws.readyState !== p.ws.OPEN) continue;
    const r = massToRadius(p.mass);
    const scale = radiusToViewScale(r);
    const viewRange = VIEW_BASE * scale;

    const nearbyPlayers = [];
    for (const q of players.values()) {
      if (!q.alive) continue;
      const d2 = distance2(p.x, p.y, q.x, q.y);
      if (d2 <= (viewRange*viewRange)) {
        nearbyPlayers.push({ id: q.id, name: q.name, x: q.x, y: q.y, mass: q.mass, hue: q.hue });
      }
    }

    const nearbyFood = [];
    let sent = 0;
    for (const f of foods) {
      const d2 = distance2(p.x, p.y, f.x, f.y);
      if (d2 <= (viewRange*viewRange)) {
        nearbyFood.push({ id: f.id, x: f.x, y: f.y });
        if (++sent > 900) break;
      }
    }

    const nearbyEjects = [];
    for (const e of ejects) {
      const d2 = distance2(p.x, p.y, e.x, e.y);
      if (d2 <= (viewRange*viewRange)) nearbyEjects.push({ id: e.id, x: e.x, y: e.y, mass: e.mass });
    }

    send(p.ws, 'state', {
      now: Date.now(),
      me: { id: p.id, x: p.x, y: p.y, mass: p.mass, hue: p.hue, viewScale: scale },
      players: nearbyPlayers,
      foods: nearbyFood,
      ejects: nearbyEjects,
      worldSize: WORLD_SIZE,
      leaderboard: Array.from(players.values()).sort((a,b)=>b.mass-a.mass).slice(0,10).map(pp=>({ name: pp.name, score: Math.floor(pp.mass) }))
    });
  }
}, 1000 / TICK_RATE);

wss.on('connection', (ws) => {
  const id = uuidv4();
  let player = spawnPlayer(id, 'Guest', ws, false);
  send(ws, 'hello', { id, worldSize: WORLD_SIZE });

  ws.on('message', (msg) => {
    try {
      const { t, d } = JSON.parse(msg);
      if (t === 'join') {
        const name = (d?.name || 'Guest').toString().slice(0, 16);
        player.name = name;
        player.hue = Math.floor(Math.random() * 360);
      } else if (t === 'input') {
        if (typeof d?.x === 'number' && typeof d?.y === 'number') {
          player.targetX = d.x; player.targetY = d.y;
          if (typeof d.seq === 'number') player.lastInputSeq = d.seq;
        }
      } else if (t === 'split') {
        if (player.mass > 24) {
          const dirx = Math.sign(player.targetX - player.x) || 1;
          const diry = Math.sign(player.targetY - player.y) || 0;
          const mag = Math.hypot(dirx, diry) || 1;
          const eMass = player.mass * 0.35;
          const offset = massToRadius(player.mass) + 12;
          const ex = player.x + (dirx/mag) * offset;
          const ey = player.y + (diry/mag) * offset;
          spawnEject(ex, ey, (dirx/mag)*12, (diry/mag)*12, eMass, player.id);
          player.mass *= 0.65;
          player.vx += (dirx/mag) * 10; player.vy += (diry/mag) * 10;
        }
      } else if (t === 'feed') {
        if (player.mass > 14) {
          const dirx = Math.sign(player.targetX - player.x) || 1;
          const diry = Math.sign(player.targetY - player.y) || 0;
          const mag = Math.hypot(dirx, diry) || 1;
          const offset = massToRadius(player.mass) + 6;
          const ex = player.x + (dirx/mag) * offset;
          const ey = player.y + (diry/mag) * offset;
          spawnEject(ex, ey, (dirx/mag)*8, (diry/mag)*8, 2.2, player.id);
          player.mass -= 2.2;
        }
      }
    } catch {}
  });

  ws.on('close', () => { removePlayer(id); });
});

function ensureBots() {
  let currentBots = Array.from(players.values()).filter(p => p.bot).length;
  let nextIndex = currentBots + 1;
  while (currentBots < BOT_COUNT) {
    const id = uuidv4();
    const bot = spawnPlayer(id, `Bot${nextIndex}`, null, true);
    bot.hue = Math.floor(Math.random() * 360);
    currentBots++; nextIndex++;
  }
}
ensureBots();
setInterval(ensureBots, 5000);