// The World Council: one global motion each real week. Player governments and a rotating group of AI delegations
// vote; a passed resolution applies short-lived boosts until the following session's vote.
//
// world.council = { session, active, last, history, queue, immune, rotation, lastProposer }
// All council times are real milliseconds. Nothing takes effect until a session's vote has closed.
import { clearBoost, setBoost } from '../boosts.mjs';
import { domesticTime } from '../clock.mjs';
import { economyBasis } from '../domestic.mjs';
import { STATECRAFT } from '../diplomacy.mjs';
import { isShielded } from './protection.mjs';

const DAY = 86_400_000;

export const COUNCIL = {
  cycleMs: 7 * DAY,
  votingMs: 5 * DAY,
  majorSeats: 8,
  rotatingSeats: 12,
  commitStep: 5,          // influence for each extra vote
  commitMax: 50,
  lobbyCost: 8,
  lobbyLimit: 5,
  lobbyPull: 30,
  lobbyCap: 60,
  leaning: 8,             // AI delegations abstain closer to neutral than this
  proposeCost: 15,
  queueLimit: 5,
  sanctionRest: 3,        // sessions before a country can be named again
  aggressionMs: 7 * DAY,  // how long after a war a player government can still be named
};

const belief = (nation, key) => (nation.beliefs?.[key] ?? 50) - 50;

// interest() is how much an AI delegation likes a motion. values() are the boosts a passed resolution gives a government.
export const MOTIONS = {
  climate: {
    title: 'Climate accord',
    summary: 'Governments accept transition costs in return for cleaner industry.',
    effect: 'Every player government: 3% less income, +4 happiness baseline and 5% faster new research.',
    interest: (n, session) => 8 + belief(n, 'equality') * .6 + belief(n, 'liberty') * .2 - belief(n, 'nationalism') * .6 +
      (n.democratic ? 5 : 0) + (/agrarian/i.test(n.economy) ? 15 : 0) + (n.population < 1_000_000 ? 12 : 0) -
      (economyBasis(n) > session.median * 1.5 ? 18 : 0),
    values: () => ({ income: -.03, happiness: 4, research: .05 }),
  },
  science: {
    title: 'Scientific cooperation pact',
    summary: 'A shared research fund opens laboratories to foreign teams.',
    effect: 'Every player government: 10% faster new research and 1% less income.',
    interest: n => 6 + belief(n, 'liberty') * .5 - belief(n, 'tradition') * .5 +
      ((n.techLevel ?? 0) < 40 ? 15 : (n.techLevel ?? 0) > 75 ? -10 : 5),
    values: () => ({ research: .1, income: -.01 }),
  },
  arms: {
    title: 'Arms limitation accord',
    summary: 'A peace dividend for restraint and an equipment embargo on offensive wars.',
    effect: 'Countries on the attacking side of a war: 8% less combat power. Other player governments: 4% more income.',
    interest: (n, session, wars) => 5 - belief(n, 'nationalism') * .8 + (n.democratic ? 8 : -6) +
      ((n.military ?? 0) < 40 ? 15 : (n.military ?? 0) > 70 ? -18 : 0) +
      (wars.attackers.has(n.id) ? -60 : wars.defenders.has(n.id) ? 30 : 0),
    values: (n, active, wars) => wars.attackers.has(n.id) ? { combat: -.08 } : { income: .04 },
  },
  development: {
    title: 'Development fund',
    summary: 'Wealthier governments pay into a fund for the smaller half of the world economy.',
    effect: 'Player governments in the smaller half of world economies: 6% more income. Larger ones: 2% less income and +0.2 daily influence.',
    interest: (n, session) => belief(n, 'equality') * .6 - belief(n, 'nationalism') * .3 +
      (economyBasis(n) <= session.median ? 26 : -10),
    values: (n, active) => economyBasis(n) <= active.median ? { income: .06 } : { income: -.02, influence: .2 },
  },
  sanctions: {
    title: 'Sanctions',
    summary: 'The council asks every government to restrict trade with one named country.',
    effect: 'The named country: 8% less income and −3 happiness and approval baselines. Passes only with two thirds of the yes and no votes, and more than half of all voting weight including abstentions.',
    interest: sanctionInterest,
    values: () => ({ income: -.08, happiness: -3, approval: -3 }),
  },
};

const ROTATION = ['climate', 'science', 'arms', 'development', 'sanctions'];

export const motionTitle = (motion, targetName) => motion === 'sanctions'
  ? `Sanctions on ${targetName}` : MOTIONS[motion]?.title ?? motion;

const titleFor = (world, item) => motionTitle(item.motion, world.nations[item.target]?.name);
const pair = (left, right) => [left, right].sort().join('|');
const relationBetween = (world, left, right) => world.relations?.[pair(left, right)];

function hash(text) {
  let value = 2166136261;
  for (const character of String(text)) value = Math.imul(value ^ character.codePointAt(0), 16777619);
  return value >>> 0;
}

// Demographic and economic weight, from 3 to 18 votes.
export function clout(nation) {
  const people = Math.log10(Math.max(1, (nation.population ?? 0) / 1_000_000));
  return Math.max(3, Math.min(18, Math.round(2 + 3 * people + economyBasis(nation) / 5_000_000)));
}

// A player government also carries the political capital it holds when it first votes.
const playerWeight = nation => clout(nation) + Math.floor(Math.max(0, Math.min(100, nation.influence ?? 0)) / 20);
const delegationWeight = nation => clout(nation) + 3;
const ballotWeight = ballot => ballot.base + Math.floor(ballot.commit / COUNCIL.commitStep);

function openWars(world) {
  const attackers = new Set();
  const defenders = new Set();
  for (const war of world.wars ?? []) {
    if (war.status === 'ended') continue;
    for (const id of war.attackers) attackers.add(id);
    for (const id of war.defenders) defenders.add(id);
  }
  return { attackers, defenders };
}

function startedWar(world, id, now) {
  return (world.wars ?? []).some(war => war.attacker === id && war.result !== 'cancelled' &&
    (war.status !== 'ended' || war.endedAt > now - COUNCIL.aggressionMs));
}

// Why a country cannot be named in a sanctions motion at the given session.
export function sanctionBlocker(world, targetId, session, now) {
  const target = typeof targetId === 'string' && Object.hasOwn(world.nations, targetId) ? world.nations[targetId] : null;
  if (!target) return 'Choose a country to name in the sanctions motion.';
  if ((world.council?.immune[targetId] ?? 0) >= session) return `The council considered sanctions on ${target.name} recently and will not return to them yet.`;
  if (isShielded(world, target, now)) return `${target.name} is under new-leader protection.`;
  if (target.owner && !startedWar(world, targetId, now)) return 'A player government can be named only while its own war is open or in the seven days after it.';
  return null;
}

function sanctionInterest(n, session, wars, world) {
  const target = world.nations[session.target];
  if (!target || n.id === target.id) return -100;
  const relation = relationBetween(world, n.id, target.id);
  let score = -8;
  if (relation?.status === 'allied') score -= 60;
  if (relation?.status === 'rival') score += 45;
  if (world.economicPacts?.[pair(n.id, target.id)]?.status === 'active') score -= 15;
  if (world.sanctions?.[`${n.id}|${target.id}`]) score += 20;
  for (const war of world.wars ?? []) {
    if (war.status === 'ended') continue;
    const side = war.attackers.includes(target.id) ? war.attackers : war.defenders.includes(target.id) ? war.defenders : null;
    if (side?.includes(n.id)) score -= 60;
    else if (side && (war.attackers.includes(n.id) || war.defenders.includes(n.id))) score += 70;
  }
  if (startedWar(world, target.id, session.opensAt)) score += n.democratic ? 24 : 14;
  score += Boolean(n.democratic) === Boolean(target.democratic) ? -6 : 8;
  const distance = ['liberty', 'equality', 'tradition', 'nationalism']
    .reduce((total, key) => total + Math.abs(belief(n, key) - belief(target, key)), 0) / 4;
  return score + (distance - 15) * .5;
}

// An AI delegation weighs its self-interest and politics, who moved the motion, and a national habit of its own.
function delegationScore(world, session, nation, wars) {
  let score = MOTIONS[session.motion].interest(nation, session, wars, world);
  if (session.by && session.by !== nation.id) {
    const relation = relationBetween(world, nation.id, session.by);
    if (relation?.status === 'allied') score += 20;
    if (relation?.status === 'rival') score -= 20;
    if (world.economicPacts?.[pair(nation.id, session.by)]?.status === 'active') score += 8;
  }
  return score + hash(`${nation.id}:${session.number}`) % 37 - 18;
}

// Allies listen more closely and rivals less.
function lobbyShift(world, lobbies, to) {
  let shift = 0;
  for (const lobby of lobbies) {
    if (lobby.to !== to) continue;
    const status = relationBetween(world, lobby.from, to)?.status;
    const pull = COUNCIL.lobbyPull + (status === 'allied' ? 10 : status === 'rival' ? -15 : 0);
    shift += lobby.stance === 'yes' ? pull : -pull;
  }
  return Math.max(-COUNCIL.lobbyCap, Math.min(COUNCIL.lobbyCap, shift));
}

const stanceFor = score => score >= COUNCIL.leaning ? 'yes' : score <= -COUNCIL.leaning ? 'no' : 'abstain';

function chooseSeats(world, number, target) {
  const eligible = Object.values(world.nations).filter(n => !n.owner && !n.occupiedBy && n.population !== 0);
  const majors = [...eligible].sort((a, b) => clout(b) - clout(a) || economyBasis(b) - economyBasis(a) || a.id.localeCompare(b.id))
    .slice(0, COUNCIL.majorSeats);
  const seated = new Set(majors.map(n => n.id));
  const rotating = eligible.filter(n => !seated.has(n.id))
    .map(n => [hash(`${number}:${n.id}`), n.id]).sort((a, b) => a[0] - b[0])
    .slice(0, COUNCIL.rotatingSeats).map(([, id]) => id);
  const seats = [...seated, ...rotating];
  // A named AI government always has its own seat.
  if (target && !world.nations[target].owner && !seats.includes(target)) seats[seats.length - 1] = target;
  return seats;
}

function medianIncome(world) {
  const incomes = Object.values(world.nations).map(economyBasis).sort((a, b) => a - b);
  return incomes[Math.floor(incomes.length / 2)] ?? 0;
}

// A filed player motion goes first. Nobody's motions are heard twice in a row.
function takeProposal(world, council, number, now) {
  const kept = [];
  let chosen = null;
  for (const entry of council.queue) {
    const proposer = world.nations[entry.by];
    if (!proposer?.owner) continue;
    if (entry.motion === 'sanctions' && sanctionBlocker(world, entry.target, number, now)) {
      proposer.influence = Math.min(1000, (proposer.influence ?? 0) + COUNCIL.proposeCost);
    } else if (!chosen && entry.by !== council.lastProposer) chosen = entry;
    else kept.push(entry);
  }
  council.queue = kept;
  return chosen;
}

function takeRotation(world, council, number, now) {
  for (let step = 0; step < ROTATION.length; step += 1) {
    const motion = ROTATION[council.rotation % ROTATION.length];
    council.rotation += 1;
    if (motion !== 'sanctions') return { motion };
    // The secretariat only names countries that have started a war.
    const aggressors = [...new Set((world.wars ?? []).filter(war => war.status !== 'ended').map(war => war.attacker))]
      .filter(id => !sanctionBlocker(world, id, number, now) && startedWar(world, id, now)).sort();
    if (aggressors.length) return { motion, target: aggressors[hash(`${number}`) % aggressors.length] };
  }
  return { motion: ROTATION[0] };
}

function openSession(world, council, number, opensAt) {
  council.immune = Object.fromEntries(Object.entries(council.immune).filter(([, until]) => until >= number));
  const proposal = takeProposal(world, council, number, opensAt);
  const { motion, target = null } = proposal ?? takeRotation(world, council, number, opensAt);
  council.lastProposer = proposal?.by ?? null;
  const session = {
    number, motion, target: motion === 'sanctions' ? target : null, by: proposal?.by ?? null,
    opensAt, closesAt: opensAt + COUNCIL.votingMs, closed: false, median: medianIncome(world), votes: {}, lobbies: [],
  };
  if (session.target) {
    session.targetOwner = world.nations[target].owner ?? null;
    council.immune[target] = number + COUNCIL.sanctionRest;
  }
  session.seats = chooseSeats(world, number, session.target);
  if (proposal) session.votes[proposal.by] = { vote: 'yes', base: playerWeight(world.nations[proposal.by]), commit: 0 };
  council.session = session;
  return session;
}

function createCouncil(world, now) {
  const council = { session: null, active: null, last: null, history: [], queue: [], immune: {}, rotation: 0, lastProposer: null };
  world.council = council;
  openSession(world, council, 1, now);
  return council;
}

export function tallySession(world, session) {
  const wars = openWars(world);
  const roll = [];
  for (const id of session.seats) {
    const nation = world.nations[id];
    if (!nation || nation.owner) continue;
    const score = delegationScore(world, session, nation, wars) + lobbyShift(world, session.lobbies, id);
    roll.push([id, stanceFor(score), delegationWeight(nation)]);
  }
  for (const [id, ballot] of Object.entries(session.votes)) {
    if (world.nations[id]?.owner) roll.push([id, ballot.vote, ballotWeight(ballot)]);
  }
  const total = { yes: 0, no: 0, abstain: 0 };
  for (const [, vote, weight] of roll) total[vote] += weight;
  // Sanctions name one government, so they need far more than a simple majority.
  const carried = session.motion === 'sanctions'
    ? total.yes * 3 >= (total.yes + total.no) * 2 && total.yes * 2 > total.yes + total.no + total.abstain
    : total.yes > total.no;
  return { ...total, carried, roll };
}

function closeSession(world, council, now, emit) {
  const session = council.session;
  session.closed = true;
  const { carried, ...tally } = tallySession(world, session);
  const target = world.nations[session.target];
  // A government that took office or gained protection during the vote is never penalised.
  const lapsed = Boolean(carried && target && target.owner &&
    (target.owner !== session.targetOwner || isShielded(world, target, now)));
  const passed = carried && !lapsed;
  const summary = { number: session.number, motion: session.motion, target: session.target, passed, lapsed, yes: tally.yes, no: tally.no };
  council.last = { ...summary, ...tally };
  council.history = [summary, ...council.history].slice(0, 8);
  const expiresAt = session.closesAt + COUNCIL.cycleMs;
  if (passed && now < expiresAt) {
    council.active = {
      session: session.number, motion: session.motion, target: session.target, median: session.median, expiresAt,
      ...(session.target ? { targetOwner: session.targetOwner } : {}),
    };
  }
  session.votes = {};
  session.lobbies = [];
  emit?.('diplomacy', `The World Council ${passed ? 'passed' : lapsed ? 'set aside' : 'rejected'} ${titleFor(world, session)}, ${tally.yes} votes to ${tally.no}.`);
}

// Global resolutions apply to player governments. AI countries are left alone unless they fight or are named.
function resolutionEffect(active, nation, wars) {
  if (active.motion === 'sanctions') {
    const covered = nation.id === active.target && (!nation.owner || nation.owner === active.targetOwner);
    return covered ? MOTIONS.sanctions.values() : null;
  }
  const covered = nation.owner || (active.motion === 'arms' && wars.attackers.has(nation.id));
  return covered ? MOTIONS[active.motion].values(nation, active, wars) : null;
}

function applyResolution(world, now, nations = Object.values(world.nations)) {
  const active = world.council?.active;
  const live = active && now < active.expiresAt;
  const wars = live ? openWars(world) : null;
  const until = live ? domesticTime(world, active.expiresAt) : null;
  const label = live ? `World Council: ${titleFor(world, active)}` : null;
  for (const nation of nations) {
    const values = live ? resolutionEffect(active, nation, wars) : null;
    if (!values) clearBoost(nation, 'council');
    else {
      const next = { ...values, until, label };
      if (JSON.stringify(nation.boosts?.council) !== JSON.stringify(next)) setBoost(nation, 'council', values, { until, label });
    }
  }
}

function openFor(world, now) {
  const session = world.council?.session;
  if (!session || session.closed || now >= session.closesAt) throw new Error('Voting has closed. Wait for the next World Council session.');
  return session;
}

function spend(nation, cost) {
  if ((nation.influence ?? 0) < cost) throw new Error(`You need ${cost} influence for that.`);
  nation.influence -= cost;
}

function cleanNote(value) {
  if (value === undefined || value === null || value === '') return '';
  const note = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : null;
  if (note === null || note.length > STATECRAFT.cableNoteLength || /[\p{Cc}\p{Cf}]/u.test(note)) {
    throw new Error(`Lobbying notes must be at most ${STATECRAFT.cableNoteLength} characters.`);
  }
  return note;
}

function vote(world, nation, action, ctx) {
  const session = openFor(world, ctx.now);
  if (!['yes', 'no'].includes(action.vote)) throw new Error('Vote yes or no.');
  const extra = Number(action.spend || 0);
  const current = Object.hasOwn(session.votes, nation.id) ? session.votes[nation.id] : null;
  const committed = current?.commit ?? 0;
  if (!Number.isInteger(extra) || extra < 0 || extra % COUNCIL.commitStep || committed + extra > COUNCIL.commitMax) {
    throw new Error(`Commit influence in steps of ${COUNCIL.commitStep}, up to ${COUNCIL.commitMax} per session.`);
  }
  if (current?.vote === action.vote && !extra) throw new Error('Your delegation has already recorded that vote.');
  const base = current?.base ?? playerWeight(nation);
  if (extra) spend(nation, extra);
  session.votes[nation.id] = { vote: action.vote, base, commit: committed + extra };
}

function lobby(world, nation, action, ctx) {
  const session = openFor(world, ctx.now);
  const other = typeof action.target === 'string' && Object.hasOwn(world.nations, action.target) ? world.nations[action.target] : null;
  if (other?.owner) throw new Error('Send an ordinary diplomatic cable to lobby a player government.');
  if (!other || !session.seats.includes(other.id)) throw new Error('Choose a delegation with a seat in this session.');
  if (!['yes', 'no'].includes(action.stance)) throw new Error('Ask the delegation to vote yes or no.');
  const own = session.lobbies.filter(entry => entry.from === nation.id);
  if (own.some(entry => entry.to === other.id)) throw new Error(`You have already lobbied ${other.name} this session.`);
  if (own.length >= COUNCIL.lobbyLimit) throw new Error(`Your envoys can lobby ${COUNCIL.lobbyLimit} delegations per session.`);
  if (world.wars.some(war => war.status !== 'ended' && [[war.attackers, war.defenders], [war.defenders, war.attackers]]
    .some(([side, opposing]) => side.includes(nation.id) && opposing.includes(other.id)))) {
    throw new Error('You cannot lobby a government you are fighting.');
  }
  const note = cleanNote(action.message);
  spend(nation, COUNCIL.lobbyCost);
  session.lobbies.push({ from: nation.id, to: other.id, stance: action.stance });
  const cables = (world.cables ??= []);
  cables.unshift({
    id: crypto.randomUUID(), from: nation.id, senderName: nation.name, recipients: [other.id], scope: 'lobby', warId: null,
    message: `World Council session ${session.number}: we ask you to vote ${action.stance} on ${titleFor(world, session)}.${note ? ` ${note}` : ''}`,
    at: ctx.now,
  });
  if (cables.length > STATECRAFT.maxWorldCables) cables.length = STATECRAFT.maxWorldCables;
}

function propose(world, nation, action, ctx) {
  const council = world.council;
  if (!council) throw new Error('The World Council has not convened yet.');
  const motion = Object.hasOwn(MOTIONS, action.motion) ? action.motion : null;
  if (!motion) throw new Error('Choose a motion to file.');
  if (council.queue.some(entry => entry.by === nation.id)) throw new Error('Your government already has a motion waiting.');
  if (council.queue.length >= COUNCIL.queueLimit) throw new Error('The council agenda is full. File your motion after the next session opens.');
  const target = motion === 'sanctions' ? action.target : null;
  if (motion === 'sanctions') {
    if (target === nation.id) throw new Error('A government cannot move sanctions against itself.');
    const blocker = sanctionBlocker(world, target, council.session.number + 1, ctx.now);
    if (blocker) throw new Error(blocker);
  }
  if (council.queue.some(entry => entry.motion === motion && entry.target === target)) throw new Error('That motion is already waiting on the agenda.');
  spend(nation, COUNCIL.proposeCost);
  council.queue.push({ motion, target, by: nation.id });
}

function view(world, nation, ctx) {
  const council = world.council;
  if (!council) return null;
  const { session, active, last } = council;
  const open = !session.closed && ctx.now < session.closesAt;
  const data = {
    session: {
      number: session.number, motion: session.motion, target: session.target, by: session.by, open,
      closesAt: session.closesAt, nextAt: session.opensAt + COUNCIL.cycleMs,
    },
    active: active && ctx.now < active.expiresAt
      ? { session: active.session, motion: active.motion, target: active.target, until: active.expiresAt } : null,
    last: last && (nation ? last : { ...last, roll: undefined }),
    history: council.history,
  };
  if (!nation) return data;
  const own = Object.hasOwn(session.votes, nation.id) ? session.votes[nation.id] : null;
  const lobbies = session.lobbies.filter(entry => entry.from === nation.id);
  const wars = openWars(world);
  const next = session.number + 1;
  // Only the viewer's own lobbying moves the reported leanings, so other governments' approaches stay private.
  const seats = !open ? [] : session.seats.flatMap(id => {
    const other = world.nations[id];
    if (!other || other.owner) return [];
    const stance = stanceFor(delegationScore(world, session, other, wars) + lobbyShift(world, lobbies, id));
    return [{ id, weight: delegationWeight(other), stance, lobbied: lobbies.find(entry => entry.to === id)?.stance }];
  });
  const closedTargets = Object.values(world.nations)
    .filter(other => other.id !== nation.id && (other.owner || (council.immune[other.id] ?? 0) >= next))
    .filter(other => sanctionBlocker(world, other.id, next, ctx.now)).map(other => other.id);
  return {
    ...data,
    own: {
      vote: own?.vote ?? null, commit: own?.commit ?? 0,
      weight: own ? ballotWeight(own) : playerWeight(nation),
      lobbiesLeft: Math.max(0, COUNCIL.lobbyLimit - lobbies.length),
    },
    seats,
    // The named government learns how many approaches are being made for its sanctions, but not by whom.
    approaches: open && session.target === nation.id
      ? session.lobbies.filter(entry => entry.stance === 'yes').length : 0,
    queue: council.queue,
    closedTargets,
  };
}

export default {
  id: 'council',
  actions: { councilVote: vote, councilLobby: lobby, councilPropose: propose },
  upgrade(world) {
    if (!world || world.council) return false;
    createCouncil(world, world.lastTick);
    return true;
  },
  advance(world, ctx) {
    const council = world.council ?? createCouncil(world, ctx.from);
    if (council.active && ctx.now >= council.active.expiresAt) council.active = null;
    const session = council.session;
    if (!session.closed && ctx.now >= session.closesAt) closeSession(world, council, ctx.now, ctx.emit);
    const scheduled = session.opensAt + COUNCIL.cycleMs;
    if (ctx.now >= scheduled) {
      // After a long gap the next vote starts now, so that nobody misses a voting window already under way.
      const next = openSession(world, council, session.number + 1, ctx.now - scheduled > DAY ? ctx.now : scheduled);
      ctx.emit?.('diplomacy', `World Council session ${next.number} opened voting on ${titleFor(world, next)}.`);
    }
    applyResolution(world, ctx.now);
  },
  view,
  claim(world, nation, ctx) {
    applyResolution(world, ctx.now, [nation]);
  },
  release(world, nation) {
    const council = world.council;
    if (!council) return;
    delete council.session.votes[nation.id];
    council.session.lobbies = council.session.lobbies.filter(entry => entry.from !== nation.id);
    council.queue = council.queue.filter(entry => entry.by !== nation.id);
  },
};
