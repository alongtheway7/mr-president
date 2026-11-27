// The war advisor. For each war it queues at most three next steps for a player government, and the player accepts or
// denies them. Every step is an action the player could take by hand and runs through diplomacyAction, with the same
// cost and eligibility checks. The advice lives on the war, so it is saved and deleted with the war. A player may let
// the advisor act on steps left unanswered; only that setting is kept on the player.
import { aiPeaceResponse, BATTLE_STANCES, coalitionAidView, diplomacyAction, frontControl, FRONT_SECTORS, joinBlocker,
  joinWaits, PEACE_CLAUSES, SUPPORT_ACTIONS, supportChance, warExpense } from '../diplomacy.mjs';
import { formatDollars } from '../domestic.mjs';
import { INTELLIGENCE, spyPoints } from '../intelligence.mjs';
import { archiveWarIntelligence } from '../intel-reports.mjs';

const HOUR = 3_600_000;
export const ADVISOR = {
  queue: 3, log: 5,
  cooldown: 6 * HOUR, // before a denied kind of advice returns
  autoAfter: 4 * HOUR, // unanswered this long, a step is taken for a player who allows it
  rallySupport: 55,
  lowReadiness: .5, assaultReadiness: .7,
  momentum: .0025, // front movement per combat day that counts as gaining or losing ground
  lead: .02, losingLead: .05,
  chestDays: 5, lowDays: 2, // combat days of spending the treasury must cover to raise the tempo, or to keep it
  joinMood: 45, collapsing: -.4,
};
const STANCES = {
  fortify: { stance: 'fortify', title: 'Dig in', cost: 'Less war spending · fewer losses · slower push' },
  standard: { stance: 'balanced', title: 'Return to standard ops', cost: 'Normal war spending and losses' },
  assault: { stance: 'assault', title: 'Press the assault', cost: '+25% war spending · higher losses' },
  bombard: { stance: 'bombard', title: 'Combined strike', cost: '+20% war spending · more equipment losses, fewer troop losses' },
};
const ORDINALS = ['first', 'second', 'third', 'fourth'];
// Making peace and entering a war are never done for the player.
const PLAYER_ONLY = new Set(['accept-peace', 'offer-peace', 'aid']);

const sideOf = (war, id) => war.attackers.includes(id) ? 'attackers' : war.defenders.includes(id) ? 'defenders' : null;
const otherLeader = (war, side) => side === 'attackers' ? war.defender : war.attacker;
const isPrincipal = (war, id) => war.attacker === id || war.defender === id;
// How far the front has moved in our favour, from −1 to 1.
const leadOf = (war, side) => ((war.progress ?? 0) - (war.defenseProgress ?? 0)) * (side === 'attackers' ? 1 : -1);
const heldBy = (war, side) => {
  const control = frontControl(war);
  return control.side === side ? control.count : 0;
};
const nameOf = (world, id) => world.nations[id]?.name ?? id;
const sectorCount = count => `${count} sector${count === 1 ? '' : 's'}`;
const underPressure = (war, id) => (war.supportPressure?.[id] ?? 0) > (war.battleDays ?? 0);
const suggestion = (kind, key, title, reason, cost, action) => ({ id: `${kind}:${key}`, kind, title, reason, cost, action });
const offerKey = war => `${war.peaceOfferedBy}:${war.peaceOfferedAt ?? 0}`;

function termsText(world, war, terms) {
  const parts = [];
  if (terms?.count) {
    const keeper = terms.side === 'attackers' ? war.attacker : war.defender;
    parts.push(`${nameOf(world, keeper)} keeps ${sectorCount(terms.count)}`);
  } else parts.push('No territory changes hands');
  if (terms?.clause && PEACE_CLAUSES[terms.clause]) parts.push(PEACE_CLAUSES[terms.clause].name);
  return parts.join(' · ');
}

function acceptPeaceAdvice({ world, nation, war, side }) {
  if (!side || !isPrincipal(war, nation.id) || war.peaceOfferedBy !== otherLeader(war, side)) return null;
  const terms = war.peaceTerms;
  const control = frontControl(war);
  if (terms) {
    const needed = Math.max(terms.count ?? 0, terms.clause ? PEACE_CLAUSES[terms.clause]?.minSectors ?? 1 : 0);
    if (control.side !== terms.side || control.count < needed) return null;
  }
  const held = heldBy(war, side);
  const keeps = terms ? terms.side === side && (terms.count ?? 0) >= held : held === 0;
  const losing = leadOf(war, side) < -ADVISOR.losingLead;
  if (!keeps && !losing) return null;
  const reason = losing ? 'We are losing ground. Their terms end the war before it gets worse.'
    : held ? 'Their terms keep what we hold and end the war.' : 'We hold no enemy ground, so peace costs us nothing we have.';
  return suggestion('accept-peace', offerKey(war), 'Accept their peace offer', reason,
    `Ends the war · ${termsText(world, war, terms)}`, { type: 'acceptPeace', warId: war.id });
}

// The most we can ask for that the other side will take: ground first, then the heaviest clause.
function bestTerms(war, other, side, held) {
  if (other.owner) return { side, count: held };
  for (let count = held; count > 0; count--) {
    for (const clause of ['puppet', 'reparations', 'dmz', null]) {
      if (clause && held < PEACE_CLAUSES[clause].minSectors) continue;
      const terms = { side, count, ...(clause ? { clause } : {}) };
      if (aiPeaceResponse(war, other, terms).accepted) return terms;
    }
  }
  return null;
}

function offerPeaceAdvice({ world, nation, war, side }) {
  if (!side || !isPrincipal(war, nation.id) || war.peaceOfferedBy) return null;
  const held = heldBy(war, side);
  const aimReached = Boolean(war.aim) && side === 'attackers' && held >= war.aim.sectors;
  const falling = (war.supportTrend?.[nation.id] ?? 0) < 0;
  if (!held || !(aimReached || (held >= 2 && falling))) return null;
  const other = world.nations[otherLeader(war, side)];
  const terms = bestTerms(war, other, side, held);
  if (!terms) return null;
  const clause = terms.clause ? PEACE_CLAUSES[terms.clause].name.toLowerCase() : '';
  const situation = aimReached ? 'We have reached our war aim.' : `We hold ${sectorCount(held)} and support at home is falling.`;
  const outlook = other.owner ? 'Their leader decides whether to accept.' : `${other.name} will accept these terms now.`;
  return suggestion('offer-peace', `${terms.count}:${terms.clause ?? ''}`,
    `Offer peace and keep ${sectorCount(terms.count)}${clause ? ` with ${clause}` : ''}`, `${situation} ${outlook}`,
    `Ends the war${other.owner ? ' if they accept' : ''} · ${termsText(world, war, terms)}`,
    { type: 'offerPeace', warId: war.id, terms: 'frontline', sectors: terms.count, ...(terms.clause ? { clause: terms.clause } : {}) });
}

function rallyAdvice({ nation, war, side }) {
  const support = war.support?.[nation.id];
  if (!side || !Number.isFinite(support) || war.supportActions?.[nation.id]) return null;
  const falling = (war.supportTrend?.[nation.id] ?? 0) < 0;
  if (support >= ADVISOR.rallySupport && !falling) return null;
  const value = plan => supportChance(nation, plan) * plan.boost / plan.cost;
  const plan = SUPPORT_ACTIONS.filter(item => item.cost <= (nation.influence ?? 0)).sort((a, b) => value(b) - value(a))[0];
  if (!plan) return null;
  return suggestion('rally', plan.id, `Rally the public: ${plan.name}`,
    `Public support is ${Math.round(support)}%${falling ? ' and falling' : ''}. This is the best return on our influence.`,
    `${plan.cost} influence · ${plan.days} game day${plan.days === 1 ? '' : 's'} · ${supportChance(nation, plan)}% success · +${plan.boost} support`,
    { type: 'warSupportAction', warId: war.id, plan: plan.id });
}

// Equipment outweighs infantry, counting ships only once they are offshore.
function heavyForce(war, id) {
  const units = war.forces?.[id]?.remaining;
  if (!units) return false;
  const ships = war.battleDays >= (war.forces[id].shipsArrive ?? 0) ? units.ships ?? 0 : 0;
  return (units.tanks ?? 0) * 35 + (units.jets ?? 0) * 50 + ships * 70 > (units.troops ?? 0);
}

// One order at a time. The first reason that applies wins, and while we already follow it there is nothing to change.
function stanceAdvice({ world, nation, war, side, denied }) {
  const readiness = war.ratings?.[nation.id]?.readiness;
  if (!side || !Number.isFinite(readiness) || !war.theater) return null;
  const current = BATTLE_STANCES[war.stances?.[nation.id]] ? war.stances[nation.id] : 'balanced';
  const speed = (war.theater.speed ?? 0) * (side === 'attackers' ? 1 : -1);
  const lead = leadOf(war, side);
  const losing = speed < -ADVISOR.momentum;
  const ahead = speed > ADVISOR.momentum || (lead > ADVISOR.lead && !losing);
  const days = stance => Math.max(0, nation.treasury ?? 0) / Math.max(1, warExpense(nation, BATTLE_STANCES[stance]));
  const percent = Math.round(readiness * 100);
  const next = Math.min(heldBy(war, side), FRONT_SECTORS - 1);
  const reasons = [
    ['fortify', losing || readiness < ADVISOR.lowReadiness, losing
      ? `We are losing ground in ${nameOf(world, war.defender)}’s war. Digging in cuts our losses and steadies the front.`
      : `Our readiness is down to ${percent}%. Digging in lets us hold with fewer losses.`],
    ['standard', ['assault', 'bombard'].includes(current) && days(current) < ADVISOR.lowDays,
      `The treasury covers less than ${ADVISOR.lowDays} combat days at this tempo.`],
    ['assault', ahead && readiness >= ADVISOR.assaultReadiness && days('assault') >= ADVISOR.chestDays,
      `We hold the ${speed > ADVISOR.momentum ? 'momentum' : 'upper hand'} and our readiness is ${percent}%. Pushing now could take the ${ORDINALS[next]} sector.`],
    ['bombard', heavyForce(war, nation.id) && days('bombard') >= ADVISOR.chestDays,
      'Our strength is in tanks, aircraft and ships. A combined strike uses that weight and spares our troops.'],
  ].filter(([, applies]) => applies);
  if (reasons.length && STANCES[reasons[0][0]].stance === current) return null;
  const pick = reasons.find(([kind]) => STANCES[kind].stance !== current && !denied(kind));
  if (!pick) return null;
  const [kind, , reason] = pick;
  const { stance, title, cost } = STANCES[kind];
  return suggestion(kind, stance, title, reason, `${cost} · ${formatDollars(warExpense(nation, BATTLE_STANCES[stance]))} per combat day`,
    { type: 'setBattleStance', warId: war.id, stance });
}

function callAllyAdvice({ world, nation, war, side }) {
  if (!side) return null;
  const aid = coalitionAidView(world, war, nation.id).coalitionAid ?? [];
  const ally = aid.filter(entry => entry.status === 'available' && entry.offers.length)
    .sort((a, b) => b.closeness - a.closeness || a.id.localeCompare(b.id))[0];
  if (!ally) return null;
  // The smallest offer that makes an AI government likely to come; otherwise a free request.
  const offer = ally.offers.find(item => item.chance >= 60 && item.spend <= (nation.influence ?? 0)) ?? ally.offers[0];
  if (offer.spend > (nation.influence ?? 0)) return null;
  const name = nameOf(world, ally.id);
  const cost = ally.player ? 'Their leader decides · no influence'
    : `${offer.spend ? `${offer.spend} influence when they decide` : 'No influence'} · ${offer.chance}% chance`;
  return suggestion('call-ally', ally.id, `Ask ${name} to join`,
    `${name} is our closest ally able to join this war (closeness ${ally.closeness} / 100).`, cost,
    { type: 'callAlly', warId: war.id, target: ally.id, spend: offer.spend });
}

function pressureAdvice({ world, nation, war, side }) {
  if (!side || spyPoints(nation) < INTELLIGENCE.pressureCost) return null;
  const target = otherLeader(war, side);
  if (underPressure(war, target)) return null;
  const name = nameOf(world, target);
  return suggestion('pressure', target, `Undermine ${name}’s home front`,
    `Lower public support weakens ${name}’s army and makes their government readier to settle.`,
    `${INTELLIGENCE.pressureCost} spy points · lasts ${INTELLIGENCE.pressureDays} combat days`,
    { type: 'spyPressure', warId: war.id, target });
}

function aidAdvice({ world, nation, war, side, now }) {
  const call = war.allyCalls?.[nation.id];
  if (side || call?.status !== 'considering') return null;
  const blocker = joinBlocker(world, nation, war, call.side, now);
  // A short legal wait is no reason to turn an ally down.
  if (blocker && joinWaits(world, nation, war, call.side, now)) return null;
  const name = nameOf(world, call.from);
  const trouble = blocker ? blocker
    : leadOf(war, call.side) <= ADVISOR.collapsing ? 'Their side is losing badly.'
      : (nation.happiness ?? 55) < ADVISOR.joinMood ? 'Our public is in no mood for a war.' : null;
  if (trouble) {
    return suggestion('aid', 'decline', `Stay out of ${name}’s war`, `${name} asked for our help. ${trouble}`,
      `${name}’s request is declined`, { type: 'declineAlly', warId: war.id });
  }
  return suggestion('aid', 'join', `Join ${name}’s war`, `${name} asked for our help, their front can still be held and our public can bear it.`,
    'Our forces enter the war · war spending and losses begin', { type: 'joinWar', warId: war.id, side: call.side });
}

// Highest priority first. Each rule returns one suggestion or nothing.
const RULES = [acceptPeaceAdvice, offerPeaceAdvice, rallyAdvice, stanceAdvice, callAllyAdvice, pressureAdvice, aidAdvice];

// Reads only. Kinds the player denied recently are left out.
export function adviseWar(world, nation, war, now) {
  if (war.status === 'ended') return [];
  const cooldowns = war.advice?.[nation.id]?.denied ?? {};
  const denied = kind => cooldowns[kind] > now;
  const situation = { world, nation, war, now, side: sideOf(war, nation.id), denied };
  return RULES.flatMap(rule => {
    const result = rule(situation);
    return result && !denied(result.kind) ? [result] : [];
  });
}

// Whether the step could still be taken at all. Cost and eligibility are left to the action itself.
function stillApplies(world, nation, war, item) {
  const side = sideOf(war, nation.id);
  const { action } = item;
  switch (item.kind) {
    case 'accept-peace': return Boolean(side) && war.peaceOfferedBy === otherLeader(war, side) && item.id === `accept-peace:${offerKey(war)}`;
    case 'offer-peace': return Boolean(side) && !war.peaceOfferedBy && heldBy(war, side) >= action.sectors;
    case 'rally': return Boolean(side) && !war.supportActions?.[nation.id];
    case 'call-ally': return Boolean(coalitionAidView(world, war, nation.id).coalitionAid?.some(entry => entry.id === action.target && entry.status === 'available'));
    case 'pressure': return Boolean(side) && !underPressure(war, action.target);
    case 'aid': return !side && war.allyCalls?.[nation.id]?.status === 'considering';
    default: return Boolean(side) && (war.stances?.[nation.id] ?? 'balanced') !== action.stance;
  }
}

// A government sees only the advice written for it, never a predecessor's.
const stateFor = (war, nation) => war.advice?.[nation.id]?.owner === nation.owner ? war.advice[nation.id] : null;

// Brings one war's queue up to date. Suggestions that stay keep their text and the time they first appeared.
export function refreshAdvice(world, nation, war, now) {
  let state = stateFor(war, nation);
  if (war.status === 'ended') {
    if (state?.items.length) state.items = [];
    return state;
  }
  if (!state && war.advice?.[nation.id]) delete war.advice[nation.id];
  const side = sideOf(war, nation.id);
  if (!state && !side && war.allyCalls?.[nation.id]?.status !== 'considering') return null;
  // A new offer from the other side is worth hearing about even after an earlier one was denied.
  const offer = side && war.peaceOfferedBy === otherLeader(war, side) ? offerKey(war) : null;
  if (state && offer && state.offer !== offer) delete state.denied['accept-peace'];
  const items = adviseWar(world, nation, war, now).slice(0, ADVISOR.queue);
  if (!state) {
    if (!items.length) return null;
    state = (war.advice ??= {})[nation.id] = { owner: nation.owner, items: [], denied: {}, log: [] };
  }
  if (offer) state.offer = offer;
  else delete state.offer;
  for (const [kind, until] of Object.entries(state.denied)) {
    if (until <= now) delete state.denied[kind];
  }
  state.items = items.map(item => state.items.find(queued => queued.id === item.id) ?? { ...item, createdAt: now });
  return state;
}

function refreshNation(world, nation, now) {
  for (const war of world.wars ?? []) refreshAdvice(world, nation, war, now);
}

// Since when this government has let the advisor act, or null.
function autoSince(world, nation) {
  const setting = world.players?.[nation.owner]?.advisorAuto;
  return setting?.nationId === nation.id ? setting.since : null;
}

// When a step will be taken unasked, or null. Time from before the setting was switched on does not count.
function autoAt(item, since) {
  return since === null || PLAYER_ONLY.has(item.kind) ? null : Math.max(item.createdAt, since) + ADVISOR.autoAfter;
}

export function viewWarAdvice(world, war, nation) {
  const state = nation?.owner ? stateFor(war, nation) : null;
  if (!state) return undefined;
  const since = autoSince(world, nation);
  return {
    items: war.status === 'ended' ? [] : state.items.map(({ action: _action, ...item }) => {
      const at = autoAt(item, since);
      return at === null ? item : { ...item, autoAt: at };
    }),
    log: state.log,
  };
}

function record(state, item, result, now, extra = {}) {
  state.log = [{ id: item.id, kind: item.kind, title: item.title, result, at: now, ...extra }, ...state.log].slice(0, ADVISOR.log);
  state.items = state.items.filter(queued => queued.id !== item.id);
}

// Runs a queued step. A refusal by the action itself is logged for the player instead of being thrown away with the save.
function carryOut(world, nation, war, item, ctx, extra = {}) {
  const state = war.advice[nation.id];
  let message = null;
  try {
    diplomacyAction(world, nation, { ...item.action }, ctx.now, ctx.emit, ctx.queueMail);
  } catch (error) {
    if (error.name !== 'Error') throw error;
    message = error.message;
  }
  if (message) {
    state.denied[item.kind] = ctx.now + ADVISOR.cooldown;
    record(state, item, 'failed', ctx.now, { ...extra, message });
  } else record(state, item, 'accepted', ctx.now, extra);
  if (war.status === 'ended') archiveWarIntelligence(world, ctx.virtualNow, ctx.now, new Set([war.id]));
  refreshAdvice(world, nation, war, ctx.now);
}

// Takes the steps that have waited long enough. Each decision can change the queue, so it is read again every time.
function actAlone(world, nation, war, ctx) {
  const since = autoSince(world, nation);
  if (since === null || war.status === 'ended') return;
  const waiting = (stateFor(war, nation)?.items ?? []).filter(item => {
    const at = autoAt(item, since);
    return at !== null && at <= ctx.now;
  });
  for (const { id } of waiting) {
    const item = war.advice[nation.id].items.find(entry => entry.id === id);
    if (item && stillApplies(world, nation, war, item)) carryOut(world, nation, war, item, ctx, { auto: true });
  }
}

function queued(world, nation, action) {
  const war = world.wars.find(entry => entry.id === action.warId && entry.status !== 'ended');
  if (!war) throw new Error('That war has ended or could not be found.');
  const item = stateFor(war, nation)?.items.find(entry => entry.id === action.adviceId);
  if (!item) throw new Error('That advice is out of date. Your advisor has moved on.');
  return { war, item };
}

export default {
  id: 'warAdvisor',

  actions: {
    acceptAdvice(world, nation, action, ctx) {
      const { war, item } = queued(world, nation, action);
      if (!stillApplies(world, nation, war, item)) throw new Error('That advice is out of date. Your advisor has moved on.');
      carryOut(world, nation, war, item, ctx);
    },

    denyAdvice(world, nation, action, ctx) {
      const { war, item } = queued(world, nation, action);
      const state = war.advice[nation.id];
      state.denied[item.kind] = ctx.now + ADVISOR.cooldown;
      record(state, item, 'denied', ctx.now);
      refreshAdvice(world, nation, war, ctx.now);
    },

    advisorAuto(world, nation, action, ctx) {
      const player = world.players[nation.owner] ??= {};
      if (![true, 'true'].includes(action.enabled)) delete player.advisorAuto;
      else if (autoSince(world, nation) === null) player.advisorAuto = { nationId: nation.id, since: ctx.now };
    },
  },

  advance(world, ctx) {
    for (const nation of Object.values(world.nations)) {
      if (!nation.owner) continue;
      refreshNation(world, nation, ctx.now);
      for (const war of world.wars ?? []) actAlone(world, nation, war, ctx);
    }
  },

  view(world, nation) {
    return nation?.owner ? { auto: autoSince(world, nation) !== null } : null;
  },

  release(world, nation) {
    delete world.players[nation.owner]?.advisorAuto;
  },

  // Runs after every sign-in and decision, so new wars and changed orders are advised on at once.
  presence(world, user, nation, ctx) {
    if (nation && nation.owner === user.id) refreshNation(world, nation, ctx.now);
  },
};
