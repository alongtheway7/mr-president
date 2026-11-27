// Combat effects drawn over the battle: fire between the units on the map, and a burst with a
// callout where a loss is reported. Everything here is tied to a unit or a report on screen.
import { app, byId, clamp } from './store.mjs';

const SIDE_COLORS = {
  attackers: { main: '#ff7d63', bright: '#ffd29d' },
  defenders: { main: '#5ccfff', bright: '#c9f3ff' },
};
const SCALE_RATE = { limited: 0.75, standard: 1, major: 1.45 };

const state = {
  raf: 0,
  lastTime: 0,
  war: null,
  target: null,
  projectiles: [],
  impacts: [],
  callouts: [],
  cooldowns: { ground: 0, ships: 0, jets: 0 },
};

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function toScreen([mx, my]) {
  const { k, x, y } = app.transform;
  return [mx * k + x, my * k + y];
}

// Screen position of each unit marker on the map, by side and unit type.
function unitPoints() {
  const points = { attackers: {}, defenders: {} };
  for (const node of app.forceLayer?.children ?? []) {
    if (node.style.display === 'none') continue;
    const { watchSide: side, unitType: type } = node.dataset;
    if (!side || !type || !points[side]) continue;
    const mx = Number(node.dataset.groundX ?? node.dataset.mapX);
    const my = Number(node.dataset.groundY ?? node.dataset.mapY);
    if (Number.isFinite(mx) && Number.isFinite(my)) points[side][type] = toScreen([mx, my]);
  }
  return points;
}

function resizeCanvas(canvas) {
  const stage = byId('map-stage');
  const width = Math.max(1, Math.round(stage.clientWidth));
  const height = Math.max(1, Math.round(stage.clientHeight));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

function spawnImpact([x, y], side, radius, life = 0.6) {
  state.impacts.push({ x, y, side, radius, age: 0, life });
  if (state.impacts.length > 32) state.impacts.shift();
}

function spawnProjectile(from, to, side, kind) {
  const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (distance < 8) return;
  const jitter = () => (Math.random() - 0.5) * 14;
  const arc = kind === 'ships' ? Math.min(95, distance * 0.32) : kind === 'jets' ? Math.min(60, distance * 0.24) : kind === 'tanks' ? 10 : 3;
  const duration = kind === 'ships' ? 1.5 : kind === 'jets' ? 0.9 : kind === 'tanks' ? 0.5 : 0.35;
  state.projectiles.push({ from, to: [to[0] + jitter(), to[1] + jitter()], side, kind, arc, age: 0, duration });
  if (state.projectiles.length > 40) state.projectiles.shift();
}

export function pushBattleCallout(text, side = null, unitType = null, isLoss = false) {
  if (!state.war || !state.target) return;
  const units = unitPoints();
  const unit = (side && unitType && units[side][unitType]) || (side && Object.values(units[side])[0]);
  const [x, y] = unit || toScreen(state.target);
  state.callouts.push({ text, side, x, y: y - 30 - (state.callouts.length % 3) * 18, age: 0, life: 2.8 });
  if (state.callouts.length > 8) state.callouts.shift();
  if (isLoss && unit) spawnImpact(unit, side === 'attackers' ? 'defenders' : 'attackers', 24, 1.1);
}

// Units exchange fire while combat is live. The pace follows the size of the battle.
function emit(dt, war) {
  if (war.status !== 'active' || war.engagement?.endedAt || !war.fightingSince) return;
  const pace = dt * (SCALE_RATE[war.engagement?.scale ?? war.scale] ?? 1);
  for (const key of Object.keys(state.cooldowns)) state.cooldowns[key] -= pace;
  const units = unitPoints();
  const targets = side => ['troops', 'tanks'].map(type => units[side][type]).filter(Boolean);
  const fire = (types, kind) => {
    for (const side of ['attackers', 'defenders']) {
      const enemies = targets(side === 'attackers' ? 'defenders' : 'attackers');
      if (!enemies.length) continue;
      for (const type of types) {
        const from = units[side][type];
        if (from) spawnProjectile(from, enemies[Math.floor(Math.random() * enemies.length)], side, kind ?? type);
      }
    }
  };
  if (state.cooldowns.ground <= 0) {
    state.cooldowns.ground = 0.7 + Math.random() * 0.6;
    fire(Math.random() < 0.5 ? ['troops'] : ['tanks']);
  }
  if (state.cooldowns.jets <= 0) {
    state.cooldowns.jets = 4 + Math.random() * 2;
    fire(['jets']);
  }
  if (state.cooldowns.ships <= 0) {
    state.cooldowns.ships = 6 + Math.random() * 4;
    // Fleets only bombard once they have arrived offshore.
    const naval = war.theater?.domains?.naval;
    if (naval?.attackersActive || naval?.defendersActive) fire(['ships']);
  }
}

function draw(ctx, dt) {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.age += dt;
    const t = clamp(p.age / p.duration, 0, 1);
    const at = u => [p.from[0] + (p.to[0] - p.from[0]) * u, p.from[1] + (p.to[1] - p.from[1]) * u - Math.sin(u * Math.PI) * p.arc];
    const [x1, y1] = at(Math.max(0, t - 0.18));
    const [x2, y2] = at(t);
    ctx.save();
    ctx.strokeStyle = SIDE_COLORS[p.side].bright;
    ctx.lineWidth = p.kind === 'ships' ? 2.8 : p.kind === 'troops' ? 1.3 : 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
    if (t >= 1) {
      spawnImpact(p.to, p.side, p.kind === 'ships' ? 18 : p.kind === 'troops' ? 6 : 12, 0.45);
      state.projectiles.splice(i, 1);
    }
  }
  for (let i = state.impacts.length - 1; i >= 0; i--) {
    const hit = state.impacts[i];
    hit.age += dt;
    const t = clamp(hit.age / hit.life, 0, 1);
    ctx.save();
    ctx.globalAlpha = (1 - t) * 0.85;
    ctx.strokeStyle = SIDE_COLORS[hit.side]?.bright ?? '#ffd580';
    ctx.lineWidth = 2 * (1 - t) + 0.6;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, hit.radius * (0.3 + t), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    if (t >= 1) state.impacts.splice(i, 1);
  }
  for (let i = state.callouts.length - 1; i >= 0; i--) {
    const c = state.callouts[i];
    c.age += dt;
    const t = clamp(c.age / c.life, 0, 1);
    const y = c.y - t * 30;
    ctx.save();
    ctx.globalAlpha = clamp(t < 0.15 ? t / 0.15 : t > 0.72 ? (1 - t) / 0.28 : 1, 0, 1);
    ctx.font = '700 11.5px Inter, system-ui, sans-serif';
    const width = ctx.measureText(c.text).width + 16;
    ctx.fillStyle = 'rgba(11, 20, 34, 0.92)';
    ctx.strokeStyle = c.side ? SIDE_COLORS[c.side].main : '#e4bd79';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(c.x - width / 2, y - 10, width, 20, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = c.side ? SIDE_COLORS[c.side].bright : '#f8e6bd';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.text, c.x, y + 0.5);
    ctx.restore();
    if (t >= 1) state.callouts.splice(i, 1);
  }
}

function renderFrame(nowMs) {
  const canvas = byId('battle-fx-canvas');
  if (!canvas || !app.watchView || !state.war || !state.target) {
    stopBattleFx();
    return;
  }
  const sized = resizeCanvas(canvas);
  if (!sized) return;
  sized.ctx.clearRect(0, 0, sized.width, sized.height);
  const dt = state.lastTime ? Math.min(0.08, (nowMs - state.lastTime) / 1000) : 0.016;
  state.lastTime = nowMs;
  emit(dt, state.war);
  draw(sized.ctx, dt);
  state.raf = requestAnimationFrame(renderFrame);
}

export function syncBattleFx(war, target) {
  const canvas = byId('battle-fx-canvas');
  if (!canvas) return;
  // With reduced motion the map's units and battle log carry the same information.
  if (!war || !target || !app.watchView || reducedMotion()) {
    stopBattleFx();
    return;
  }
  canvas.hidden = false;
  if (state.war?.id !== war.id) {
    state.projectiles.length = 0;
    state.impacts.length = 0;
    state.callouts.length = 0;
  }
  state.war = war;
  state.target = target;
  if (!state.raf) {
    state.lastTime = 0;
    state.raf = requestAnimationFrame(renderFrame);
  }
}

export function stopBattleFx() {
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  state.lastTime = 0;
  state.war = null;
  state.target = null;
  state.projectiles.length = 0;
  state.impacts.length = 0;
  state.callouts.length = 0;
  const canvas = byId('battle-fx-canvas');
  if (canvas) {
    canvas.hidden = true;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }
}

// The direction from the attacker's heartland to the defender's, in screen space.
export function computeBattleBearing(war) {
  const att = app.features.get(war.attacker)?.properties?.centroid;
  const def = app.features.get(war.defender)?.properties?.centroid;
  if (!att || !def || !app.projection) return 0;
  const [ax, ay] = app.projection(att);
  const [dx, dy] = app.projection(def);
  return Math.hypot(dx - ax, dy - ay) < 1 ? 0 : Math.atan2(dy - ay, dx - ax);
}
