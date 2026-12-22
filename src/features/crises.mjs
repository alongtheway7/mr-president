// Global Crises: recurring world emergencies (pandemics, depressions, world wars) requiring coordinated effort,
// with shared recovery rewards and extra rewards for the leading alliance bloc.
//
// world.crises = { sequence, active, nextAt, history }
// All crisis timestamps are real milliseconds.
import { clearBoost, setBoost } from '../boosts.mjs';
import { domesticTime } from '../clock.mjs';
import { chance } from '../seeded.mjs';
import { economyBasis, formatDollars } from '../domestic.mjs';

const DAY = 86_400_000;

export const CRISES = {
  cycleMs: 14 * DAY,
  activeMs: 5 * DAY,
  firstDelayMs: 14 * DAY, // quiet time before a world's first crisis
  rewardMs: 5 * DAY,
  aftermathMs: 3 * DAY,
  maxContributions: 3,
  treasuryDays: 2,
  influenceCost: 12,
  treasuryPoints: 20,
  influencePoints: 16,
  baseTarget: 60,
  perPlayerTarget: 25,
  blocBonusInfluence: 15,
};

export const CRISIS_TYPES = {
  pandemic: {
    id: 'pandemic',
    title: 'Global Pandemic',
    summary: 'A fast-moving pathogen is straining hospitals, borders, and trade routes across the world.',
    strainLabel: 'Global Pandemic strain',
    strain: { income: -0.04, happiness: -4 },
    aftermathLabel: 'Lingering Pandemic',
    aftermath: { income: -0.02, happiness: -2 },
    rewardLabel: 'Pandemic Containment',
    reward: { income: 0.05, happiness: 4, influence: 0.15 },
    blocLabel: 'Global Health Leadership',
    blocReward: { income: 0.04, research: 0.06, approval: 4 },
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
    reward: { income: 0.06, approval: 4, influence: 0.15 },
    blocLabel: 'Financial Recovery Bloc',
    blocReward: { income: 0.05, build: 0.06, approval: 4 },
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
    reward: { income: 0.04, happiness: 3, combat: 0.05, influence: 0.15 },
    blocLabel: 'Coalition Security Leadership',
    blocReward: { income: 0.04, combat: 0.06, approval: 4 },
  },
};

const ROTATION = ['pandemic', 'depression', 'world_war'];

function playerCount(world) {
  return Object.values(world.nations ?? {}).filter(n => n.owner).length;
}

function targetFor(world) {
  return Math.max(CRISES.baseTarget, CRISES.baseTarget + Math.max(0, playerCount(world) - 1) * CRISES.perPlayerTarget);
}

function alliesOf(world, nationId) {
  const allies = new Set([nationId]);
  for (const rel of Object.values(world.relations ?? {})) {
    if (rel.status === 'allied' && rel.countries?.includes(nationId)) {
      for (const id of rel.countries) allies.add(id);
    }
  }
  return allies;
}

// Compute alliance bloc standings from recorded contributions.
// Each bloc is anchored by the highest-contributing member and includes its active allies who contributed.
export function blocStandings(world, contributions = {}) {
  const entries = Object.entries(contributions)
    .filter(([, record]) => (record?.points ?? 0) > 0)
    .sort((a, b) => b[1].points - a[1].points || a[0].localeCompare(b[0]));
  const assigned = new Set();
  const blocs = [];
  for (const [leaderId] of entries) {
    if (assigned.has(leaderId)) continue;
    const allies = alliesOf(world, leaderId);
    const members = entries
      .map(([id]) => id)
      .filter(id => !assigned.has(id) && (id === leaderId || allies.has(id)));
    for (const id of members) assigned.add(id);
    const points = members.reduce((sum, id) => sum + (contributions[id]?.points ?? 0), 0);
    const leaderName = world.nations?.[leaderId]?.name ?? leaderId;
    const name = members.length > 1 ? `${leaderName} Coalition` : leaderName;
    blocs.push({ leaderId, name, members, points });
  }
  return blocs.sort((a, b) => b.points - a.points || a.leaderId.localeCompare(b.leaderId));
}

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
    target: targetFor(world),
    progress: 0,
    contributions: {},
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
    if (!nation.owner && !nation.life) continue;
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
  const blocs = blocStandings(world, crisis.contributions);
  const winningBloc = contained && blocs.length ? blocs[0] : null;
  clearActiveStrain(world);

  if (contained) {
    if (world.living) {
      // Everyone feels the relief, not only those who paid for it.
      const until = domesticTime(world, now + CRISES.aftermathMs);
      for (const nation of Object.values(world.nations)) if (nation.life) setBoost(nation, 'crisisRelief', { happiness: 3, income: 0.02 }, { until, label: def.rewardLabel });
    }
    const rewardUntil = domesticTime(world, now + CRISES.rewardMs);
    const winningMembers = new Set(winningBloc?.members ?? []);
    for (const [id, record] of Object.entries(crisis.contributions)) {
      if ((record?.points ?? 0) <= 0) continue;
      const nation = world.nations?.[id];
      if (!nation) continue;
      setBoost(nation, 'crisisReward', def.reward, { until: rewardUntil, label: def.rewardLabel });
      if (winningMembers.has(id)) {
        setBoost(nation, 'crisisBloc', def.blocReward, { until: rewardUntil, label: def.blocLabel });
        nation.influence = Math.min(1000, (nation.influence ?? 0) + CRISES.blocBonusInfluence);
      }
    }
    const blocNote = winningBloc
      ? ` ${winningBloc.name} led the response and earned the alliance bloc reward.`
      : '';
    emit?.('world', `${def.title} was contained through international effort.${blocNote}`);
  } else {
    const aftermathUntil = domesticTime(world, now + CRISES.aftermathMs);
    for (const nation of Object.values(world.nations ?? {})) {
      if (!nation.owner && !nation.life) continue;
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
      winningBloc: winningBloc ? { name: winningBloc.name, members: winningBloc.members, points: winningBloc.points } : null,
    },
    ...(store.history ?? []),
  ].slice(0, 8);
  store.active = null;
  store.nextAt = now + (CRISES.cycleMs - CRISES.activeMs);
}

// AI governments work on a crisis by themselves. How well depends on the crisis and on how the world is doing.
function ownEffort(world, crisis, ctx) {
  const alive = Object.values(world.nations).filter(nation => nation.life && !nation.owner);
  if (!alive.length) return 0;
  const prosperity = alive.reduce((sum, nation) => sum + nation.life.prosperity, 0) / alive.length;
  const luck = 0.7 + chance(`${world.id}:${crisis.id}`) * 0.7;
  const time = Math.max(0, Math.min(ctx.to, crisis.endsAt) - Math.max(ctx.from, crisis.startedAt));
  return crisis.target * luck * (0.5 + prosperity / 100) * time / CRISES.activeMs;
}

export function contributionTreasuryCost(nation) {
  return Math.max(100, Math.round(economyBasis(nation) * CRISES.treasuryDays));
}

function contribute(world, nation, action, ctx) {
  const crisis = world.crises?.active;
  if (!crisis) throw new Error('There is no active global crisis right now.');
  const method = action.method === 'influence' ? 'influence' : 'treasury';
  const entry = (crisis.contributions[nation.id] ??= { count: 0, points: 0, treasury: 0, influence: 0 });
  if (entry.count >= CRISES.maxContributions) {
    throw new Error(`You have already contributed the maximum ${CRISES.maxContributions} times to this crisis.`);
  }

  let points = 0;
  if (method === 'treasury') {
    const cost = contributionTreasuryCost(nation);
    if ((nation.treasury ?? 0) < cost) throw new Error(`You need ${formatDollars(cost)} to fund this crisis response.`);
    nation.treasury -= cost;
    entry.treasury += cost;
    points = CRISES.treasuryPoints;
  } else {
    const cost = CRISES.influenceCost;
    if ((nation.influence ?? 0) < cost) throw new Error(`You need ${cost} influence to coordinate this crisis response.`);
    nation.influence -= cost;
    entry.influence += cost;
    points = CRISES.influencePoints;
  }

  entry.count += 1;
  entry.points += points;
  crisis.progress += points;
  const def = CRISIS_TYPES[crisis.type];
  ctx.emit?.('world', `${nation.name} contributed ${method === 'treasury' ? 'emergency funds' : 'diplomatic coordination'} to combat the ${def.title}.`);

  if (crisis.progress >= crisis.target) {
    resolveCrisis(world, ctx.now, ctx.emit);
  }
}

export default {
  id: 'crises',
  actions: {
    crisisContribute: contribute,
  },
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
  claim(world, nation, ctx) {
    if (world.crises?.active) {
      const def = CRISIS_TYPES[world.crises.active.type];
      if (def) setBoost(nation, 'crisisStrain', def.strain, { until: domesticTime(world, world.crises.active.endsAt), label: def.strainLabel });
    }
  },
  view(world, nation) {
    const store = world.crises;
    if (!store) return null;
    const active = store.active ? {
      ...store.active,
      title: CRISIS_TYPES[store.active.type]?.title ?? store.active.type,
      summary: CRISIS_TYPES[store.active.type]?.summary ?? '',
      blocs: blocStandings(world, store.active.contributions).slice(0, 6),
      own: nation ? (store.active.contributions[nation.id] ?? { count: 0, points: 0, treasury: 0, influence: 0 }) : null,
      treasuryCost: nation ? contributionTreasuryCost(nation) : null,
      influenceCost: CRISES.influenceCost,
      maxContributions: CRISES.maxContributions,
    } : null;
    return {
      active,
      nextAt: store.nextAt ?? null,
      history: (store.history ?? []).slice(0, 5),
    };
  },
};
