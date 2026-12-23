// Global crises: now and then a pandemic, a depression or a world war strains every country until governments contain it.
//
// world.crises = { sequence, active, nextAt, history }
// All crisis timestamps are real milliseconds.
import { clearBoost, setBoost } from '../boosts.mjs';
import { domesticTime } from '../clock.mjs';
import { chance } from '../seeded.mjs';

const DAY = 86_400_000;

export const CRISES = {
  cycleMs: 14 * DAY,
  activeMs: 5 * DAY,
  firstDelayMs: 14 * DAY, // quiet time before a world's first crisis
  aftermathMs: 3 * DAY,
  target: 60,
};

const CRISIS_TYPES = {
  pandemic: {
    id: 'pandemic',
    title: 'Global Pandemic',
    summary: 'A fast-moving pathogen is straining hospitals, borders, and trade routes across the world.',
    strainLabel: 'Global Pandemic strain',
    strain: { income: -0.04, happiness: -4 },
    aftermathLabel: 'Lingering Pandemic',
    aftermath: { income: -0.02, happiness: -2 },
    rewardLabel: 'Pandemic Containment',
  },
  depression: {
    id: 'depression',
    title: 'Global Financial Depression',
    summary: 'Sovereign credit has seized and world commerce is contracting. Coordinated stimulus is needed.',
    strainLabel: 'Global Depression strain',
    strain: { income: -0.06, approval: -3 },
    aftermathLabel: 'Economic Aftershock',
    aftermath: { income: -0.03, approval: -2 },
    rewardLabel: 'Market Stabilization',
  },
  world_war: {
    id: 'world_war',
    title: 'World War Mobilization',
    summary: 'Escalating global hostilities threaten shipping lanes and regional stability. Collective security is needed.',
    strainLabel: 'Global Security Crisis',
    strain: { income: -0.03, happiness: -3, approval: -2 },
    aftermathLabel: 'Unresolved Security Crisis',
    aftermath: { income: -0.02, happiness: -2 },
    rewardLabel: 'Collective Security Dividend',
  },
};

const ROTATION = ['pandemic', 'depression', 'world_war'];

function startCrisis(world, now, emit) {
  const store = world.crises;
  store.sequence = (store.sequence ?? 0) + 1;
  const typeId = ROTATION[(store.sequence - 1) % ROTATION.length];
  const def = CRISIS_TYPES[typeId];
  store.active = {
    id: `crisis-${store.sequence}`,
    number: store.sequence,
    type: typeId,
    startedAt: now,
    endsAt: now + CRISES.activeMs,
    target: CRISES.target,
    progress: 0,
  };
  store.nextAt = store.active.endsAt + (CRISES.cycleMs - CRISES.activeMs);
  applyActiveStrain(world, store.active, now);
  emit?.('world', `Global crisis #${store.sequence}: ${def.title} has begun. Coordinate with allies to contain it.`);
}

function applyActiveStrain(world, crisis, now) {
  const def = CRISIS_TYPES[crisis.type];
  if (!def) return;
  const until = domesticTime(world, crisis.endsAt);
  for (const nation of Object.values(world.nations ?? {})) {
    if (!nation.life) continue;
    setBoost(nation, 'crisisStrain', def.strain, { until, label: def.strainLabel });
  }
}

function clearActiveStrain(world) {
  for (const nation of Object.values(world.nations ?? {})) {
    clearBoost(nation, 'crisisStrain');
  }
}

function resolveCrisis(world, now, emit) {
  const store = world.crises;
  const crisis = store.active;
  if (!crisis) return;
  const def = CRISIS_TYPES[crisis.type];
  const contained = crisis.progress >= crisis.target;
  clearActiveStrain(world);

  if (contained) {
    if (world.living) {
      // Everyone feels the relief, not only those who paid for it.
      const until = domesticTime(world, now + CRISES.aftermathMs);
      for (const nation of Object.values(world.nations)) if (nation.life) setBoost(nation, 'crisisRelief', { happiness: 3, income: 0.02 }, { until, label: def.rewardLabel });
    }
    emit?.('world', `${def.title} was contained through international effort.`);
  } else {
    const aftermathUntil = domesticTime(world, now + CRISES.aftermathMs);
    for (const nation of Object.values(world.nations ?? {})) {
      if (!nation.life) continue;
      setBoost(nation, 'crisisAftermath', def.aftermath, { until: aftermathUntil, label: def.aftermathLabel });
    }
    emit?.('world', `${def.title} was not contained in time and left a lingering global aftermath.`);
  }

  store.history = [
    {
      id: crisis.id,
      number: crisis.number,
      type: crisis.type,
      contained,
      progress: crisis.progress,
      target: crisis.target,
      endedAt: now,
    },
    ...(store.history ?? []),
  ].slice(0, 8);
  store.active = null;
  store.nextAt = now + (CRISES.cycleMs - CRISES.activeMs);
}

// AI governments work on a crisis by themselves. How well depends on the crisis and on how the world is doing.
function ownEffort(world, crisis, ctx) {
  const alive = Object.values(world.nations).filter(nation => nation.life);
  if (!alive.length) return 0;
  const prosperity = alive.reduce((sum, nation) => sum + nation.life.prosperity, 0) / alive.length;
  const luck = 0.7 + chance(`${world.id}:${crisis.id}`) * 0.7;
  const time = Math.max(0, Math.min(ctx.to, crisis.endsAt) - Math.max(ctx.from, crisis.startedAt));
  return crisis.target * luck * (0.5 + prosperity / 100) * time / CRISES.activeMs;
}

export default {
  id: 'crises',
  upgrade(world) {
    if (world.crises) return false;
    const now = world.lastTick ?? world.startedAt ?? Date.now();
    world.crises = {
      sequence: 0,
      active: null,
      nextAt: now + CRISES.firstDelayMs,
      history: [],
    };
    return true;
  },
  advance(world, ctx) {
    if (!world.crises) this.upgrade(world);
    const store = world.crises;
    if (store.active) {
      if (world.living) store.active.progress = Math.round((store.active.progress + ownEffort(world, store.active, ctx)) * 1000) / 1000;
      if (store.active.progress >= store.active.target || ctx.to >= store.active.endsAt) {
        resolveCrisis(world, Math.min(ctx.to, store.active.endsAt), ctx.emit);
      } else {
        applyActiveStrain(world, store.active, ctx.to);
      }
    }
    if (!store.active && ctx.to >= (store.nextAt ?? 0)) {
      startCrisis(world, ctx.to, ctx.emit);
    }
  },
};

// What the front page says about the crisis of the moment.
export function activeCrisis(world) {
  const { title, summary } = CRISIS_TYPES[world.crises?.active?.type] ?? {};
  return title ? { title, summary } : null;
}
