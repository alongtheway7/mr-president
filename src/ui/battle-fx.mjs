import { app, byId, clamp, watchColors } from './store.mjs';

const SIDE_COLORS = {
  attackers: { main: '#ff7d63', bright: '#ffd29d', dark: '#5e1f18', glow: 'rgba(255, 125, 99, 0.28)', smoke: 'rgba(255, 185, 155, 0.36)' },
  defenders: { main: '#5ccfff', bright: '#c9f3ff', dark: '#103c52', glow: 'rgba(92, 207, 255, 0.28)', smoke: 'rgba(165, 224, 248, 0.36)' },
};

const SCALE_RATE = { limited: 0.75, standard: 1, major: 1.45 };

const state = {
  raf: 0,
  lastTime: 0,
  war: null,
  warId: null,
  target: null,
  nearbyTowns: [],
  bearing: 0,
  frontDisplay: 0,
  frontTarget: 0,
  squads: [],
  projectiles: [],
  impacts: [],
  wrecks: [],
  sorties: [],
  callouts: [],
  cooldowns: { troops: 0, tanks: 0, jets: 0, ships: 0, artillery: 0, kill: 1.8 },
};

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function toScreen([mx, my]) {
  const { k, x, y } = app.transform;
  return [mx * k + x, my * k + y];
}

function toMap([sx, sy]) {
  const { k, x, y } = app.transform;
  return [(sx - x) / k, (sy - y) / k];
}

function isMapPointOnLand(mx, my, war) {
  if (!app.shapes?.size) return true;
  const pt = new DOMPoint(mx, my);
  const preferred = [war?.engagement?.region, war?.defender, war?.attacker].filter(Boolean);
  for (const id of preferred) {
    if (app.shapes.get(id)?.isPointInFill(pt)) return true;
  }
  for (const [id, shape] of app.shapes) {
    if (preferred.includes(id)) continue;
    const box = shape.getBBox();
    if (mx >= box.x && mx <= box.x + box.width && my >= box.y && my <= box.y + box.height && shape.isPointInFill(pt)) {
      return true;
    }
  }
  return false;
}

function snapScreenToLand(sx, sy, fallbackObj, war) {
  const [mx, my] = toMap([sx, sy]);
  if (isMapPointOnLand(mx, my, war)) return [sx, sy];
  // Pull back toward the dry-land battle objective so tanks/troops never float over ocean
  for (const step of [0.8, 0.62, 0.45, 0.28, 0.14]) {
    const cx = fallbackObj[0] + (sx - fallbackObj[0]) * step;
    const cy = fallbackObj[1] + (sy - fallbackObj[1]) * step;
    const [cmx, cmy] = toMap([cx, cy]);
    if (isMapPointOnLand(cmx, cmy, war)) return [cx, cy];
  }
  // Try short radial offsets around the objective if needed
  for (const r of [14, 26]) {
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      const cx = fallbackObj[0] + Math.cos(ang) * r;
      const cy = fallbackObj[1] + Math.sin(ang) * r;
      const [cmx, cmy] = toMap([cx, cy]);
      if (isMapPointOnLand(cmx, cmy, war)) return [cx, cy];
    }
  }
  return fallbackObj;
}

export function computeBattleBearing(war) {
  const att = app.features.get(war.attacker)?.properties?.centroid;
  const def = app.features.get(war.defender)?.properties?.centroid;
  if (!att || !def || !app.projection) return 0;
  const [ax, ay] = app.projection(att);
  const [dx, dy] = app.projection(def);
  const dist = Math.hypot(dx - ax, dy - ay);
  if (dist < 1) return 0;
  return Math.atan2(dy - ay, dx - ax);
}

function collectUnitPoints() {
  const points = { attackers: {}, defenders: {} };
  if (!app.forceLayer) return points;
  for (const node of app.forceLayer.children) {
    if (node.style.display === 'none') continue;
    const side = node.dataset.watchSide;
    const type = node.dataset.unitType;
    if (!side || !type || !points[side]) continue;
    const mx = Number(node.dataset.groundX ?? node.dataset.mapX);
    const my = Number(node.dataset.groundY ?? node.dataset.mapY);
    if (!Number.isFinite(mx) || !Number.isFinite(my)) continue;
    points[side][type] = toScreen([mx, my]);
  }
  return points;
}

function resizeCanvas(canvas) {
  const stage = byId('map-stage');
  if (!stage) return null;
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

function seedSquads(war) {
  state.squads = [];
  const scaleCount = (war.engagement?.scale ?? war.scale) === 'major' ? 4 : 3;
  for (const side of ['attackers', 'defenders']) {
    const hasArmor = side === 'attackers'
      ? war.theater?.domains?.armor?.attackersActive
      : war.theater?.domains?.armor?.defendersActive;
    for (let lane = 0; lane < scaleCount; lane++) {
      const t = scaleCount === 1 ? 0 : (lane / (scaleCount - 1)) * 2 - 1; // -1 .. 1 along front
      state.squads.push({
        side,
        kind: hasArmor && lane % 2 === 1 ? 'tanks' : 'troops',
        laneT: t * 0.78,
        depth: 26 + (lane % 2) * 14,
        phase: Math.random() * Math.PI * 2,
        hp: 1,
        alive: true,
        respawn: 0,
        hitFlash: 0,
      });
    }
  }
}

function squadScreenPos(sq, frontCenter, bearing, momentum, nowSec, obj = frontCenter, war = state.war) {
  const cos = Math.cos(bearing);
  const sin = Math.sin(bearing);
  const perpX = -sin;
  const perpY = cos;
  const sideSign = sq.side === 'attackers' ? -1 : 1;
  // Squads press forward or fall back dynamically with front momentum & tactical oscillation
  const push = momentum * 18 + Math.sin(nowSec * 1.15 + sq.phase) * 7;
  const along = sideSign * sq.depth + push;
  const span = 122;
  const lateral = sq.laneT * span + Math.cos(nowSec * 0.7 + sq.phase) * 5;
  const rawX = frontCenter[0] + cos * along + perpX * lateral;
  const rawY = frontCenter[1] + sin * along + perpY * lateral;
  return snapScreenToLand(rawX, rawY, obj, war);
}

function spawnImpact(x, y, side, radius = 12, kind = 'burst') {
  state.impacts.push({ x, y, side, radius, kind, age: 0, life: kind === 'destruction' ? 1.35 : kind === 'shell' ? 0.85 : 0.45 });
  if (state.impacts.length > 56) state.impacts.shift();
}

function spawnWreck(x, y, side, kind) {
  state.wrecks.push({ x, y, side, kind, age: 0, life: 7.5 });
  if (state.wrecks.length > 18) state.wrecks.shift();
}

function destroySquad(sq, pos) {
  sq.alive = false;
  sq.hp = 0;
  sq.respawn = 4.2 + Math.random() * 2.5;
  spawnImpact(pos[0], pos[1], sq.side === 'attackers' ? 'defenders' : 'attackers', sq.kind === 'tanks' ? 26 : 19, 'destruction');
  spawnWreck(pos[0], pos[1], sq.side, sq.kind);
}

function spawnProjectile(from, to, side, kind) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dist = Math.hypot(dx, dy);
  if (dist < 8) return;
  const jitter = (Math.random() - 0.5) * (kind === 'troops' ? 16 : 12);
  const perpX = -dy / dist;
  const perpY = dx / dist;
  const tx = to[0] + perpX * jitter;
  const ty = to[1] + perpY * jitter;
  const arc = kind === 'naval' ? Math.min(95, dist * 0.32) : kind === 'artillery' ? Math.min(54, dist * 0.24) : kind === 'tanks' ? 10 : 3;
  const duration = kind === 'naval' ? 1.55 : kind === 'artillery' ? 0.92 : kind === 'tanks' ? 0.48 : 0.32;
  state.projectiles.push({
    sx: from[0], sy: from[1], tx, ty, side, kind, arc, age: 0, duration,
  });
  if (state.projectiles.length > 72) state.projectiles.shift();
}

function spawnSortie(side, objective, bearing, enemyPoint) {
  const dir = side === 'attackers' ? 1 : -1;
  const cos = Math.cos(bearing);
  const sin = Math.sin(bearing);
  const perpX = -sin;
  const perpY = cos;
  const flank = (Math.random() - 0.5) * 165;
  const start = [
    objective[0] - dir * cos * 240 + perpX * flank,
    objective[1] - dir * sin * 240 + perpY * flank,
  ];
  const focus = enemyPoint ?? objective;
  const ctrl = [
    focus[0] + perpX * (flank * 0.35 + (Math.random() > 0.5 ? 36 : -36)),
    focus[1] + perpY * (flank * 0.35 + (Math.random() > 0.5 ? 36 : -36)),
  ];
  const end = [
    objective[0] + dir * cos * 240 - perpX * (flank * 0.5),
    objective[1] + dir * sin * 240 - perpY * (flank * 0.5),
  ];
  state.sorties.push({
    side, start, ctrl, end, age: 0, duration: 5.4 + Math.random() * 1.8,
    strikeAt: 0.48 + Math.random() * 0.12, struck: false, trail: [],
  });
  if (state.sorties.length > 6) state.sorties.shift();
}

export function pushBattleCallout(text, side = null, unitType = null, isLoss = false) {
  if (!state.war || !state.target) return;
  const units = collectUnitPoints();
  const anchor = (side && unitType && units[side]?.[unitType])
    || (side && Object.values(units[side] ?? {})[0])
    || toScreen(state.target);
  const offset = (state.callouts.length % 3) * 18;
  state.callouts.push({
    text, side, x: anchor[0] + (Math.random() - 0.5) * 18, y: anchor[1] - 24 - offset,
    age: 0, life: 2.8,
  });
  if (state.callouts.length > 10) state.callouts.shift();

  // Trigger an immediate visual destruction burst on a matching frontline squad when losses report!
  if (isLoss && side) {
    const candidate = state.squads.find(sq => sq.alive && sq.side === side && (!unitType || sq.kind === unitType))
      ?? state.squads.find(sq => sq.alive && sq.side === side);
    if (candidate) {
      const obj = toScreen(state.target);
      const frontCenter = computeFrontCenter(obj, state.bearing, state.war);
      const pos = squadScreenPos(candidate, frontCenter, state.bearing, state.war.theater?.momentum ?? 0, performance.now() / 1000);
      destroySquad(candidate, pos);
    }
  }
}

function computeFrontCenter(obj, bearing, war) {
  const cos = Math.cos(bearing);
  const sin = Math.sin(bearing);
  const momentum = war.theater?.momentum ?? 0;
  // Combine actual front movement delta with live momentum so the battle line visibly pushes back and forth
  const shift = clamp(state.frontDisplay * 220 + momentum * 18, -56, 56);
  return [obj[0] + cos * shift, obj[1] + sin * shift];
}

function drawTacticalBackdrop(ctx, obj, bearing, war, nowSec) {
  const [ox, oy] = obj;
  const theater = war.theater;
  const momentum = theater?.momentum ?? 0;
  const active = war.status === 'active' && !war.engagement?.endedAt;
  const cos = Math.cos(bearing);
  const sin = Math.sin(bearing);
  const perpX = -sin;
  const perpY = cos;
  const [fx, fy] = computeFrontCenter(obj, bearing, war);

  ctx.save();
  // Subtle road / supply corridors linking the battle objective to nearby towns in the theater
  if (state.nearbyTowns.length) {
    ctx.strokeStyle = 'rgba(170, 200, 224, 0.17)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 5]);
    for (const townPoint of state.nearbyTowns.slice(0, 5)) {
      const [tx, ty] = toScreen(townPoint);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // Subtle tactical range rings around objective
  for (const r of [40, 88, 140]) {
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.strokeStyle = r === 40 ? 'rgba(228, 189, 121, 0.24)' : 'rgba(130, 178, 210, 0.1)';
    ctx.lineWidth = 1;
    ctx.setLineDash(r === 88 ? [4, 6] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Dual-faction pressure glow on each side of the moving frontline
  const attGrad = ctx.createRadialGradient(fx - cos * 48, fy - sin * 48, 8, fx - cos * 48, fy - sin * 48, 130);
  attGrad.addColorStop(0, 'rgba(255, 118, 92, 0.18)');
  attGrad.addColorStop(1, 'rgba(255, 118, 92, 0)');
  ctx.fillStyle = attGrad;
  ctx.beginPath();
  ctx.arc(fx - cos * 48, fy - sin * 48, 130, 0, Math.PI * 2);
  ctx.fill();

  const defGrad = ctx.createRadialGradient(fx + cos * 48, fy + sin * 48, 8, fx + cos * 48, fy + sin * 48, 130);
  defGrad.addColorStop(0, 'rgba(84, 202, 255, 0.18)');
  defGrad.addColorStop(1, 'rgba(84, 202, 255, 0)');
  ctx.fillStyle = defGrad;
  ctx.beginPath();
  ctx.arc(fx + cos * 48, fy + sin * 48, 130, 0, Math.PI * 2);
  ctx.fill();

  // Steady segmented pressure indicators (the solid stepped front line is painted directly on the SVG territory)
  const span = 136;

  // Entrenchment arcs when defenders dig in
  if (theater?.stances?.defenders === 'fortify') {
    ctx.strokeStyle = 'rgba(130, 224, 255, 0.65)';
    ctx.lineWidth = 2;
    for (const t of [-0.7, -0.35, 0, 0.35, 0.7]) {
      const bx = fx + perpX * (t * span) + cos * 12;
      const by = fy + perpY * (t * span) + sin * 12;
      ctx.beginPath();
      ctx.moveTo(bx - perpX * 7, by - perpY * 7);
      ctx.lineTo(bx + cos * 6, by + sin * 6);
      ctx.lineTo(bx + perpX * 7, by + perpY * 7);
      ctx.stroke();
    }
  }

  // Animated directional push chevrons along multiple frontline areas
  if (active && Math.abs(momentum) >= 0.04) {
    const dir = momentum > 0 ? 1 : -1;
    const color = momentum > 0 ? watchColors.attackers : watchColors.defenders;
    const pulse = (nowSec * 0.85) % 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const lane of [-0.52, 0, 0.52]) {
      const p = (pulse + Math.abs(lane)) % 1;
      const alpha = Math.sin(p * Math.PI) * 0.82;
      const dist = -26 + p * 60;
      const cx = fx + perpX * (lane * span) + cos * dist * dir;
      const cy = fy + perpY * (lane * span) + sin * dist * dir;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.rotate(bearing + (dir < 0 ? Math.PI : 0));
      ctx.beginPath();
      ctx.moveTo(-6, -6.5);
      ctx.lineTo(3, 0);
      ctx.lineTo(-6, 6.5);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
  return [fx, fy];
}

function drawSquadsAndWrecks(ctx, dt, obj, frontCenter, bearing, momentum, nowSec) {
  // Smoking craters / destroyed wreckage marks on the ground
  for (let i = state.wrecks.length - 1; i >= 0; i--) {
    const w = state.wrecks[i];
    w.age += dt;
    const t = clamp(w.age / w.life, 0, 1);
    const alpha = 1 - t;
    ctx.save();
    ctx.globalAlpha = alpha * 0.72;
    // Scorched crater
    ctx.fillStyle = '#090d14';
    ctx.beginPath();
    ctx.arc(w.x, w.y, w.kind === 'tanks' ? 6.5 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    // Glowing ember core fading out
    if (t < 0.45) {
      ctx.fillStyle = '#ff9257';
      ctx.globalAlpha = (1 - t / 0.45) * 0.8;
      ctx.beginPath();
      ctx.arc(w.x, w.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Rising smoke plume
    ctx.fillStyle = 'rgba(180, 195, 212, 0.34)';
    ctx.globalAlpha = alpha * 0.45;
    ctx.beginPath();
    ctx.arc(w.x + Math.sin(nowSec * 2 + i) * 3, w.y - 6 - t * 22, 4 + t * 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (t >= 1) state.wrecks.splice(i, 1);
  }

  // Active frontline combat squads maneuvering & taking hits
  const cos = Math.cos(bearing);
  const attackFacesRight = cos >= 0;
  for (const sq of state.squads) {
    if (!sq.alive) {
      sq.respawn -= dt;
      if (sq.respawn <= 0) {
        sq.alive = true;
        sq.hp = 1;
        sq.hitFlash = 0;
      }
      continue;
    }
    if (sq.hitFlash > 0) sq.hitFlash = Math.max(0, sq.hitFlash - dt * 3);
    const [x, y] = squadScreenPos(sq, frontCenter, bearing, momentum, nowSec, obj, state.war);
    const palette = SIDE_COLORS[sq.side];
    const facing = sq.side === 'attackers' ? (attackFacesRight ? 1 : -1) : (attackFacesRight ? -1 : 1);

    ctx.save();
    ctx.translate(x, y);
    const radius = sq.kind === 'tanks' ? 13 : 12;
    // Crisp tactical badge backing with subtle outer shadow
    ctx.fillStyle = 'rgba(7, 15, 27, 0.86)';
    ctx.strokeStyle = sq.hitFlash > 0 ? '#ffffff' : palette.main;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Detailed facing unit icon (tank or rifle squad)
    ctx.save();
    ctx.scale(facing, 1);
    const bodyColor = sq.hitFlash > 0 ? '#fff6dd' : palette.main;
    const accentColor = sq.hitFlash > 0 ? '#ffffff' : palette.bright;
    if (sq.kind === 'tanks') {
      // Armored tracks & road wheels
      ctx.fillStyle = '#0e1b2b';
      ctx.beginPath();
      ctx.roundRect(-8.5, 1.4, 15.5, 4.4, 2.2);
      ctx.fill();
      ctx.fillStyle = '#8fa7c0';
      for (const wx of [-6.2, -2.8, 0.6, 4.0]) {
        ctx.beginPath();
        ctx.arc(wx, 3.6, 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
      // Sloped armored hull
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.moveTo(-8, 1.6);
      ctx.lineTo(-5.5, -1.8);
      ctx.lineTo(4.8, -1.8);
      ctx.lineTo(8.2, 1.6);
      ctx.closePath();
      ctx.fill();
      // Turret
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.moveTo(-4.4, -1.7);
      ctx.lineTo(-2.5, -5.0);
      ctx.lineTo(2.8, -5.0);
      ctx.lineTo(4.2, -1.7);
      ctx.closePath();
      ctx.fill();
      // Main cannon barrel + muzzle brake
      ctx.fillStyle = '#eef5ff';
      ctx.fillRect(3.4, -4.1, 6.8, 1.5);
      ctx.fillRect(9.4, -4.6, 1.6, 2.5);
    } else {
      // Rear rifleman (staggered)
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(-3.6, -4.2, 2.1, 0, Math.PI * 2); // helmet
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5.6, -1.6);
      ctx.lineTo(-1.4, -1.6);
      ctx.lineTo(-0.8, 3.2);
      ctx.lineTo(-2.3, 6.2);
      ctx.lineTo(-3.6, 3.4);
      ctx.lineTo(-4.9, 6.2);
      ctx.lineTo(-6.2, 3.2);
      ctx.closePath();
      ctx.fill();
      // Lead point soldier
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(2.2, -3.5, 2.25, 0, Math.PI * 2); // helmet
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0.0, -0.8);
      ctx.lineTo(4.6, -0.8);
      ctx.lineTo(5.2, 3.8);
      ctx.lineTo(3.6, 6.8);
      ctx.lineTo(2.2, 4.0);
      ctx.lineTo(0.8, 6.8);
      ctx.lineTo(-0.5, 3.8);
      ctx.closePath();
      ctx.fill();
      // Aimed rifles pointing toward the enemy
      ctx.fillStyle = '#eef5ff';
      ctx.fillRect(-1.2, -0.6, 6.8, 1.15);
      ctx.fillRect(3.2, 0.4, 7.2, 1.3);
    }
    ctx.restore();

    // Crisp health bar above squad
    const barW = 18;
    const barY = -radius - 5.5;
    ctx.fillStyle = 'rgba(7, 13, 22, 0.88)';
    ctx.fillRect(-barW / 2 - 1, barY - 1, barW + 2, 4.6);
    ctx.fillStyle = sq.hp > 0.5 ? palette.main : sq.hp > 0.25 ? '#f5c26b' : '#ff5f57';
    ctx.fillRect(-barW / 2, barY, barW * clamp(sq.hp, 0, 1), 2.6);
    ctx.restore();
  }
}

function updateAndEmit(dt, war, obj, frontCenter, bearing, units, nowSec) {
  if (war.status !== 'active' || war.engagement?.endedAt || !war.fightingSince) return;
  const scaleMult = SCALE_RATE[war.engagement?.scale ?? war.scale] ?? 1;
  const phaseId = war.theater?.phase?.id ?? 'assault';
  const domains = war.theater?.domains;
  const stances = war.theater?.stances ?? {};
  const momentum = war.theater?.momentum ?? 0;

  const pace = scaleMult * (phaseId === 'assault' ? 1.28 : phaseId === 'recon' ? 0.95 : 1.08);
  state.cooldowns.troops -= dt * pace;
  state.cooldowns.tanks -= dt * pace;
  state.cooldowns.jets -= dt * scaleMult;
  state.cooldowns.ships -= dt * scaleMult;
  state.cooldowns.artillery -= dt * (phaseId === 'recon' ? 1.4 : 0.9) * scaleMult;
  state.cooldowns.kill -= dt * pace;

  const aliveFor = side => state.squads.filter(sq => sq.alive && sq.side === side);

  // Frontline squad-vs-squad rifle & tank exchanges across multiple areas
  if (state.cooldowns.troops <= 0) {
    state.cooldowns.troops = 0.28 + Math.random() * 0.24;
    for (const side of ['attackers', 'defenders']) {
      const friendlies = aliveFor(side);
      const enemies = aliveFor(side === 'attackers' ? 'defenders' : 'attackers');
      if (!friendlies.length || !enemies.length) continue;
      const shooter = friendlies[Math.floor(Math.random() * friendlies.length)];
      const targetSq = enemies.reduce((best, cur) =>
        Math.abs(cur.laneT - shooter.laneT) < Math.abs(best.laneT - shooter.laneT) ? cur : best, enemies[0]);
      const from = squadScreenPos(shooter, frontCenter, bearing, momentum, nowSec, obj, war);
      const to = squadScreenPos(targetSq, frontCenter, bearing, momentum, nowSec, obj, war);
      spawnProjectile(from, to, side, shooter.kind);
      if (shooter.kind === 'tanks') spawnImpact(from[0], from[1], side, 8, 'muzzle');
      targetSq.hitFlash = 1;
      targetSq.hp = Math.max(0.08, targetSq.hp - (shooter.kind === 'tanks' ? 0.22 : 0.12));
    }
  }

  // Visible squad destruction as attrition mounts along the front!
  if (state.cooldowns.kill <= 0) {
    state.cooldowns.kill = 2.6 + Math.random() * 2.2;
    const losingBias = momentum > 0.08 ? 0.65 : momentum < -0.08 ? 0.35 : 0.5;
    const victimSide = Math.random() < losingBias ? 'defenders' : 'attackers';
    const candidates = aliveFor(victimSide).sort((a, b) => a.hp - b.hp);
    const victim = candidates[0];
    if (victim) {
      const pos = squadScreenPos(victim, frontCenter, bearing, momentum, nowSec, obj, war);
      destroySquad(victim, pos);
    }
  }

  // Heavy artillery & tank fire from rear main formations into contested line
  if (state.cooldowns.artillery <= 0) {
    state.cooldowns.artillery = 1.45 + Math.random() * 0.85;
    for (const side of ['attackers', 'defenders']) {
      const origin = units[side]?.tanks || units[side]?.troops;
      const enemies = aliveFor(side === 'attackers' ? 'defenders' : 'attackers');
      if (!origin || !enemies.length) continue;
      const targetSq = enemies[Math.floor(Math.random() * enemies.length)];
      const to = squadScreenPos(targetSq, frontCenter, bearing, momentum, nowSec, obj, war);
      if (phaseId === 'recon' || stances[side] === 'bombard' || Math.random() < 0.55) {
        spawnProjectile(origin, to, side, 'artillery');
      }
    }
  }

  // Air sorties sweeping slowly over enemy frontline squads
  if (state.cooldowns.jets <= 0) {
    state.cooldowns.jets = phaseId === 'recon' ? 3.4 : 4.4 + Math.random() * 1.6;
    const air = domains?.air;
    for (const side of ['attackers', 'defenders']) {
      const activeSide = side === 'attackers' ? air?.attackersActive : air?.defendersActive;
      if (!activeSide && !units[side]?.jets) continue;
      const enemies = aliveFor(side === 'attackers' ? 'defenders' : 'attackers');
      const strikeSq = enemies.length ? enemies[Math.floor(Math.random() * enemies.length)] : null;
      const strikeTarget = strikeSq ? squadScreenPos(strikeSq, frontCenter, bearing, momentum, nowSec, obj, war) : obj;
      spawnSortie(side, obj, bearing, strikeTarget);
    }
  }

  // Occasional offshore naval bombardment salvos
  if (state.cooldowns.ships <= 0) {
    state.cooldowns.ships = 6.8 + Math.random() * 3.8;
    const naval = domains?.naval;
    for (const side of ['attackers', 'defenders']) {
      const arrived = side === 'attackers' ? naval?.attackersActive : naval?.defendersActive;
      if (!arrived) continue;
      const shipPt = units[side]?.ships;
      if (shipPt) {
        spawnProjectile(shipPt, frontCenter, side, 'naval');
        spawnImpact(shipPt[0], shipPt[1], side, 11, 'muzzle');
      }
    }
  }
}

function drawEffects(ctx, dt) {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.age += dt;
    const t = clamp(p.age / p.duration, 0, 1);
    const prevT = Math.max(0, t - (p.kind === 'troops' ? 0.2 : 0.15));
    const pos = u => [
      p.sx + (p.tx - p.sx) * u,
      p.sy + (p.ty - p.sy) * u - Math.sin(u * Math.PI) * p.arc,
    ];
    const [x1, y1] = pos(prevT);
    const [x2, y2] = pos(t);
    const palette = SIDE_COLORS[p.side];

    ctx.save();
    ctx.strokeStyle = p.kind === 'troops' ? palette.bright : palette.main;
    ctx.lineWidth = p.kind === 'naval' ? 3 : p.kind === 'artillery' ? 2.4 : p.kind === 'tanks' ? 2.1 : 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.fillStyle = '#fff9e6';
    ctx.beginPath();
    ctx.arc(x2, y2, p.kind === 'troops' ? 1.4 : 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (t >= 1) {
      spawnImpact(p.tx, p.ty, p.side, p.kind === 'naval' ? 22 : p.kind === 'artillery' ? 17 : p.kind === 'tanks' ? 13 : 6,
        p.kind === 'troops' ? 'spark' : 'shell');
      state.projectiles.splice(i, 1);
    }
  }

  for (let i = state.impacts.length - 1; i >= 0; i--) {
    const imp = state.impacts[i];
    imp.age += dt;
    const t = clamp(imp.age / imp.life, 0, 1);
    const palette = SIDE_COLORS[imp.side] ?? SIDE_COLORS.attackers;
    ctx.save();
    if (imp.kind === 'destruction') {
      // Dramatic unit-destroyed fireball + double shockwave + debris sparks
      ctx.globalAlpha = (1 - t) * 0.92;
      ctx.strokeStyle = '#ffd580';
      ctx.lineWidth = 2.6 * (1 - t) + 0.6;
      ctx.beginPath();
      ctx.arc(imp.x, imp.y, imp.radius * (0.25 + t * 1.25), 0, Math.PI * 2);
      ctx.stroke();

      if (t < 0.42) {
        const ft = t / 0.42;
        const grad = ctx.createRadialGradient(imp.x, imp.y, 1, imp.x, imp.y, imp.radius * (0.4 + ft * 0.6));
        grad.addColorStop(0, '#fff7d6');
        grad.addColorStop(0.5, '#ff8e47');
        grad.addColorStop(1, 'rgba(255, 80, 40, 0)');
        ctx.fillStyle = grad;
        ctx.globalAlpha = 1 - ft * 0.6;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, imp.radius * (0.4 + ft * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(180, 195, 210, 0.45)';
        ctx.globalAlpha = (1 - t) * 0.7;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y - (t - 0.42) * 24, imp.radius * (0.35 + t * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (imp.kind === 'muzzle') {
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = '#ffe29a';
      ctx.beginPath();
      ctx.arc(imp.x, imp.y, imp.radius * (0.5 + t * 0.7), 0, Math.PI * 2);
      ctx.fill();
    } else if (imp.kind === 'shell') {
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.strokeStyle = palette.bright;
      ctx.lineWidth = 2 * (1 - t) + 0.5;
      ctx.beginPath();
      ctx.arc(imp.x, imp.y, imp.radius * (0.3 + t * 1.1), 0, Math.PI * 2);
      ctx.stroke();
      if (t < 0.35) {
        ctx.fillStyle = '#fff2c2';
        ctx.globalAlpha = 1 - t / 0.35;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, imp.radius * 0.45, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = palette.smoke;
        ctx.globalAlpha = (1 - t) * 0.6;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y - (t - 0.35) * 18, imp.radius * (0.4 + t * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = palette.bright;
      ctx.beginPath();
      ctx.arc(imp.x, imp.y, imp.radius * (1 - t * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    if (t >= 1) state.impacts.splice(i, 1);
  }

  for (let i = state.sorties.length - 1; i >= 0; i--) {
    const s = state.sorties[i];
    s.age += dt;
    const t = clamp(s.age / s.duration, 0, 1);
    const inv = 1 - t;
    const x = inv * inv * s.start[0] + 2 * inv * t * s.ctrl[0] + t * t * s.end[0];
    const y = inv * inv * s.start[1] + 2 * inv * t * s.ctrl[1] + t * t * s.end[1];
    const dx = 2 * inv * (s.ctrl[0] - s.start[0]) + 2 * t * (s.end[0] - s.ctrl[0]);
    const dy = 2 * inv * (s.ctrl[1] - s.start[1]) + 2 * t * (s.end[1] - s.ctrl[1]);
    const heading = Math.atan2(dy, dx);
    s.trail.push([x, y]);
    if (s.trail.length > 26) s.trail.shift();

    if (!s.struck && t >= s.strikeAt) {
      s.struck = true;
      spawnImpact(x, y, s.side, 20, 'shell');
    }

    const palette = SIDE_COLORS[s.side];
    const alpha = Math.sin(t * Math.PI);
    ctx.save();
    if (s.trail.length > 1) {
      ctx.beginPath();
      s.trail.forEach(([tx, ty], idx) => (idx === 0 ? ctx.moveTo(tx, ty) : ctx.lineTo(tx, ty)));
      ctx.strokeStyle = palette.bright;
      ctx.globalAlpha = alpha * 0.42;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = alpha * 0.96;
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.fillStyle = palette.main;
    ctx.strokeStyle = '#09131f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-4, -8);
    ctx.lineTo(-2, -2);
    ctx.lineTo(-9, -3.5);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-9, 3.5);
    ctx.lineTo(-2, 2);
    ctx.lineTo(-4, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (t >= 1) state.sorties.splice(i, 1);
  }

  for (let i = state.callouts.length - 1; i >= 0; i--) {
    const c = state.callouts[i];
    c.age += dt;
    const t = clamp(c.age / c.life, 0, 1);
    const y = c.y - t * 30;
    const alpha = t < 0.15 ? t / 0.15 : t > 0.72 ? (1 - t) / 0.28 : 1;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = '700 11.5px Inter, system-ui, sans-serif';
    const textWidth = ctx.measureText(c.text).width;
    const boxW = textWidth + 16;
    const boxH = 20;
    ctx.fillStyle = 'rgba(11, 20, 34, 0.92)';
    ctx.strokeStyle = c.side ? SIDE_COLORS[c.side].main : '#e4bd79';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(c.x - boxW / 2, y - boxH / 2, boxW, boxH, 5);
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
  const { ctx, width, height } = sized;
  ctx.clearRect(0, 0, width, height);

  const dt = state.lastTime ? Math.min(0.08, (nowMs - state.lastTime) / 1000) : 0.016;
  state.lastTime = nowMs;
  // Smoothly interpolate front shift so pushes & counterattacks glide visibly
  state.frontDisplay += (state.frontTarget - state.frontDisplay) * Math.min(1, dt * 3.5);

  const nowSec = nowMs / 1000;
  const obj = toScreen(state.target);
  const frontCenter = drawTacticalBackdrop(ctx, obj, state.bearing, state.war, nowSec);
  const momentum = state.war.theater?.momentum ?? 0;

  if (!reducedMotion()) {
    const units = collectUnitPoints();
    updateAndEmit(dt, state.war, obj, frontCenter, state.bearing, units, nowSec);
    drawSquadsAndWrecks(ctx, dt, obj, frontCenter, state.bearing, momentum, nowSec);
    drawEffects(ctx, dt);
    state.raf = requestAnimationFrame(renderFrame);
  } else {
    drawSquadsAndWrecks(ctx, 0, obj, frontCenter, state.bearing, momentum, 0);
  }
}

export function syncBattleFx(war, target, nearbyTowns = []) {
  const canvas = byId('battle-fx-canvas');
  if (!canvas) return;
  if (!war || !target || !app.watchView) {
    stopBattleFx();
    return;
  }
  canvas.hidden = false;
  const reset = state.warId !== war.id || !state.squads.length;
  state.war = war;
  state.warId = war.id;
  state.target = target;
  state.nearbyTowns = nearbyTowns;
  state.bearing = computeBattleBearing(war);
  const anchorFront = app.watchView.anchorFront ?? 0;
  state.frontTarget = ((war.progress ?? 0) - (war.defenseProgress ?? 0)) - anchorFront;
  if (reset) {
    state.frontDisplay = state.frontTarget;
    seedSquads(war);
  }
  if (reducedMotion()) {
    cancelAnimationFrame(state.raf);
    state.raf = 0;
    renderFrame(performance.now());
  } else if (!state.raf) {
    state.lastTime = 0;
    state.raf = requestAnimationFrame(renderFrame);
  }
}

export function stopBattleFx() {
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  state.lastTime = 0;
  state.war = null;
  state.warId = null;
  state.target = null;
  state.nearbyTowns = [];
  state.squads.length = 0;
  state.projectiles.length = 0;
  state.impacts.length = 0;
  state.wrecks.length = 0;
  state.sorties.length = 0;
  state.callouts.length = 0;
  const canvas = byId('battle-fx-canvas');
  if (canvas) {
    canvas.hidden = true;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  }
}
