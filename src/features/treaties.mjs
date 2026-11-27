// Richer bilateral treaties: non-aggression pacts, research sharing, and military access.
//
// world.treaties = { [key]: { id, type, countries: [a, b], status: 'proposed' | 'active', proposedBy, since, expiresAt, note } }
// Key format: `${type}:${left}|${right}` where [left, right] is sorted.
import { clearBoost, setBoost } from '../boosts.mjs';

const DAY = 86_400_000;

export const TREATY_RULES = {
  proposeCost: 5,
  renounceNapCost: 12,
  renounceNapApproval: 3,
  maxResearchPartners: 3,
  researchBonusPerPartner: 0.06,
  militaryAccessCombatBonus: 0.06,
  durations: {
    non_aggression: 14 * DAY,
    research_sharing: 21 * DAY,
    military_access: 21 * DAY,
  },
};

export const TREATY_TYPES = {
  non_aggression: {
    id: 'non_aggression',
    name: 'Non-aggression pact',
    summary: 'Prevents war declarations and border skirmishes between both countries for 14 real days.',
  },
  research_sharing: {
    id: 'research_sharing',
    name: 'Research sharing',
    summary: 'Grants +6% research speed to both partners (stacks up to +18% across 3 partners) for 21 real days.',
  },
  military_access: {
    id: 'military_access',
    name: 'Military access',
    summary: 'Grants transit and staging rights (+6% combat readiness when at war alongside an ally or bordering a foe) for 21 real days.',
  },
};

const pairKey = (a, b) => [a, b].sort().join('|');
export const treatyKey = (type, a, b) => `${type}:${pairKey(a, b)}`;

function atWarWith(world, a, b) {
  return (world.wars ?? []).some(w => w.status !== 'ended' && (
    (w.attackers.includes(a) && w.defenders.includes(b)) ||
    (w.defenders.includes(a) && w.attackers.includes(b))
  ));
}

function relationBetween(world, a, b) {
  return world.relations?.[pairKey(a, b)];
}

function aiAcceptsTreaty(world, nation, other, type) {
  if (atWarWith(world, nation.id, other.id)) return false;
  const rel = relationBetween(world, nation.id, other.id);
  if (rel?.status === 'rival' || rel?.rivalBy?.length) return false;
  if (rel?.status === 'allied') return true;
  if (other.occupiedBy === nation.id) return true;
  if (other.puppetOf === nation.id) return true;
  const moodDiff = Math.abs((nation.happiness ?? 55) - (other.happiness ?? 55));
  const threshold = type === 'military_access' ? 22 : type === 'research_sharing' ? 28 : 35;
  return moodDiff <= threshold;
}

export function activeTreaty(world, type, a, b, now = Date.now()) {
  const entry = world?.treaties?.[treatyKey(type, a, b)];
  if (!entry || entry.status !== 'active') return null;
  if (entry.expiresAt && entry.expiresAt <= now) return null;
  return entry;
}

// Exported for diplomacy.mjs declarationBlocker() and skirmish().
export function treatyBlocker(world, nation, other, now) {
  if (activeTreaty(world, 'non_aggression', nation.id, other.id, now)) {
    return `You have an active non-aggression pact with ${other.name}. Renounce it first.`;
  }
  return null;
}

export function syncTreatyBoosts(world, now) {
  const treaties = Object.values(world.treaties ?? {});
  const researchCount = new Map();
  const accessPartners = new Map();

  for (const [key, entry] of Object.entries(world.treaties ?? {})) {
    const [a, b] = entry.countries ?? [];
    if (!a || !b || (entry.expiresAt && entry.expiresAt <= now)) {
      delete world.treaties[key];
      continue;
    }
    if (entry.status === 'active' && atWarWith(world, a, b)) {
      delete world.treaties[key];
      continue;
    }
    if (entry.status !== 'active') continue;
    if (entry.type === 'research_sharing') {
      researchCount.set(a, (researchCount.get(a) ?? 0) + 1);
      researchCount.set(b, (researchCount.get(b) ?? 0) + 1);
    } else if (entry.type === 'military_access') {
      (accessPartners.get(a) ?? accessPartners.set(a, []).get(a)).push(b);
      (accessPartners.get(b) ?? accessPartners.set(b, []).get(b)).push(a);
    }
  }

  for (const nation of Object.values(world.nations ?? {})) {
    const partners = Math.min(TREATY_RULES.maxResearchPartners, researchCount.get(nation.id) ?? 0);
    if (partners > 0) {
      setBoost(nation, 'treatyResearch', { research: partners * TREATY_RULES.researchBonusPerPartner }, {
        until: null,
        label: `Research sharing (${partners})`,
      });
    } else {
      clearBoost(nation, 'treatyResearch');
    }

    const activeWar = (world.wars ?? []).find(w => w.status !== 'ended' && (w.attackers.includes(nation.id) || w.defenders.includes(nation.id)));
    const grantedBy = accessPartners.get(nation.id) ?? [];
    let usefulAccess = false;
    if (activeWar && grantedBy.length) {
      const enemies = activeWar.attackers.includes(nation.id) ? activeWar.defenders : activeWar.attackers;
      const allies = activeWar.attackers.includes(nation.id) ? activeWar.attackers : activeWar.defenders;
      usefulAccess = grantedBy.some(partnerId => {
        if (allies.includes(partnerId)) return true;
        const partner = world.nations?.[partnerId];
        return enemies.some(enemyId => partner?.neighbors?.includes(enemyId));
      });
    }
    if (usefulAccess) {
      setBoost(nation, 'treatyAccess', { combat: TREATY_RULES.militaryAccessCombatBonus }, {
        until: null,
        label: 'Military access staging',
      });
    } else {
      clearBoost(nation, 'treatyAccess');
    }
  }
}

function proposeTreaty(world, nation, action, ctx) {
  const type = action.treatyType;
  const def = TREATY_TYPES[type];
  if (!def) throw new Error('Choose a valid treaty type.');
  const other = world.nations?.[action.target];
  if (!other || other.id === nation.id) throw new Error('Choose another country on the map.');
  if (atWarWith(world, nation.id, other.id)) throw new Error('You cannot sign a treaty with a country you are at war with.');
  const key = treatyKey(type, nation.id, other.id);
  const existing = world.treaties?.[key];
  if (existing?.status === 'active' && (!existing.expiresAt || existing.expiresAt > ctx.now)) {
    throw new Error(`You already have an active ${def.name.toLowerCase()} with ${other.name}.`);
  }
  if (existing?.status === 'proposed') {
    throw new Error(`A ${def.name.toLowerCase()} proposal with ${other.name} is already pending.`);
  }
  if (type === 'research_sharing') {
    const ownCount = Object.values(world.treaties ?? {}).filter(t => t.type === 'research_sharing' && t.status === 'active' && t.countries.includes(nation.id)).length;
    if (ownCount >= TREATY_RULES.maxResearchPartners) {
      throw new Error(`You can hold at most ${TREATY_RULES.maxResearchPartners} active research sharing treaties.`);
    }
  }
  if ((nation.influence ?? 0) < TREATY_RULES.proposeCost) {
    throw new Error(`You need ${TREATY_RULES.proposeCost} influence to propose a treaty.`);
  }
  nation.influence -= TREATY_RULES.proposeCost;
  world.treaties ??= {};
  const countries = [nation.id, other.id].sort();
  const duration = TREATY_RULES.durations[type];

  if (!other.owner) {
    if (!aiAcceptsTreaty(world, nation, other, type)) {
      throw new Error(`${other.name} declined your ${def.name.toLowerCase()} proposal.`);
    }
    world.treaties[key] = {
      id: key, type, countries, status: 'active', proposedBy: nation.id,
      since: ctx.now, expiresAt: ctx.now + duration,
    };
    syncTreatyBoosts(world, ctx.now);
    ctx.emit?.('diplomacy', `${nation.name} and ${other.name} signed a ${def.name.toLowerCase()}.`);
    return;
  }

  const note = typeof action.note === 'string' ? action.note.trim().slice(0, 280) : '';
  world.treaties[key] = {
    id: key, type, countries, status: 'proposed', proposedBy: nation.id,
    since: ctx.now, expiresAt: ctx.now + 7 * DAY,
    ...(note ? { note } : {}),
  };
  ctx.emit?.('diplomacy', `${nation.name} proposed a ${def.name.toLowerCase()} to ${other.name}.`);
}

function acceptTreaty(world, nation, action, ctx) {
  const type = action.treatyType;
  const def = TREATY_TYPES[type];
  if (!def) throw new Error('Unknown treaty type.');
  const other = world.nations?.[action.target];
  if (!other || other.id === nation.id) throw new Error('Choose a valid country.');
  const key = treatyKey(type, nation.id, other.id);
  const entry = world.treaties?.[key];
  if (!entry || entry.status !== 'proposed' || entry.proposedBy !== other.id) {
    throw new Error('There is no incoming treaty proposal from that country.');
  }
  if (atWarWith(world, nation.id, other.id)) {
    delete world.treaties[key];
    throw new Error('Cannot accept a treaty while at war.');
  }
  entry.status = 'active';
  entry.since = ctx.now;
  entry.expiresAt = ctx.now + TREATY_RULES.durations[type];
  delete entry.note;
  syncTreatyBoosts(world, ctx.now);
  ctx.emit?.('diplomacy', `${nation.name} and ${other.name} signed a ${def.name.toLowerCase()}.`);
}

function endTreaty(world, nation, action, ctx) {
  const type = action.treatyType;
  const def = TREATY_TYPES[type];
  if (!def) throw new Error('Unknown treaty type.');
  const other = world.nations?.[action.target];
  if (!other || other.id === nation.id) throw new Error('Choose a valid country.');
  const key = treatyKey(type, nation.id, other.id);
  const entry = world.treaties?.[key];
  if (!entry) throw new Error('No such treaty exists.');

  if (entry.status === 'active' && type === 'non_aggression') {
    if ((nation.influence ?? 0) < TREATY_RULES.renounceNapCost) {
      throw new Error(`Renouncing a non-aggression pact costs ${TREATY_RULES.renounceNapCost} influence.`);
    }
    nation.influence -= TREATY_RULES.renounceNapCost;
    nation.approval = Math.max(0, (nation.approval ?? 50) - TREATY_RULES.renounceNapApproval);
    delete world.treaties[key];
    ctx.emit?.('diplomacy', `${nation.name} renounced its non-aggression pact with ${other.name}.`);
    return;
  }

  const wasActive = entry.status === 'active';
  delete world.treaties[key];
  syncTreatyBoosts(world, ctx.now);
  if (wasActive) ctx.emit?.('diplomacy', `${nation.name} ended its ${def.name.toLowerCase()} with ${other.name}.`);
}

export default {
  id: 'treaties',
  actions: {
    proposeTreaty,
    acceptTreaty,
    endTreaty,
  },
  upgrade(world) {
    if (world.treaties) return false;
    world.treaties = {};
    return true;
  },
  advance(world, ctx) {
    if (!world.treaties) world.treaties = {};
    syncTreatyBoosts(world, ctx.to);
  },
  view(world, nation, ctx) {
    if (!nation) return null;
    const mine = Object.values(world.treaties ?? {})
      .filter(t => t.countries?.includes(nation.id) && (!t.expiresAt || t.expiresAt > ctx.now))
      .map(t => ({
        ...t,
        partner: t.countries.find(id => id !== nation.id),
      }));
    return {
      items: mine,
      incoming: mine.filter(t => t.status === 'proposed' && t.proposedBy !== nation.id),
    };
  },
};
