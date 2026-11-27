// Construction and research queues, and standing orders. See the contract in ../features.mjs.
// Jobs always start through domesticAction, so prices and rules are those of an immediate order.
//
// nation.queue = { build: [item], research: [item], orders, running, seq, note }, items are { key, id, at }.
// world.players[userId].works counts the jobs a player has completed; it unlocks queue slots.
import { advanceDomestic, constitutionOf, domesticAction, ECONOMY_RULES, economyBasis,
  formatDollars, incomeBreakdown, projectCost, projectMaxed, researchCost, researchDuration, researchEntry, RULES } from '../domestic.mjs';
import { programCommitted, programLevel, programName } from '../programs.mjs';
import { boost } from '../boosts.mjs';
import { DEFAULT_SPEED } from '../clock.mjs';

const GAME_DAY = 86_400_000 / DEFAULT_SPEED; // domestic ms
const KINDS = ['build', 'research'];
const CREWS = 2;
const MAX_STARTS = 64;
const ETA_STEP = 5 * 60_000;

export const QUEUE_RULES = {
  // Waiting slots: a base, plus one for every `per` completed jobs up to `extra`, plus the queueSlots boost.
  build: { base: 3, per: 4, extra: 3 },
  research: { base: 1, per: 1, extra: 2 },
  happiness: { min: 30, max: 80 },
  maxReserveDays: 60,
  campaignDays: 3,
};

// Reserves are days of the country's own income.
export const ORDER_DEFAULTS = {
  happiness: { on: false, min: 55, reserve: 2 },
  reinvest: { on: false, item: 'infrastructure', reserve: 10 },
  campaign: { on: false },
};

const project = id => RULES.projects.find(entry => entry.id === id);
const entryFor = (kind, id) => kind === 'build' ? project(id) : researchEntry(id);
const nameOf = (kind, id, year) => {
  const entry = entryFor(kind, id);
  return entry?.eras ? programName(entry, year) : entry?.name ?? id;
};
const orderOf = (n, name) => ({ ...ORDER_DEFAULTS[name], ...n.queue?.orders?.[name] });
const emptyQueue = () => ({ build: [], research: [], orders: {}, running: { build: [], research: [] }, seq: 0, note: null });
const yearAt = (world, at) => new Date(Date.UTC(world.startYear, 0, 1) + (at - world.startedAt) * DEFAULT_SPEED).getUTCFullYear();
const priceOf = (n, kind, id) => kind === 'build' ? projectCost(n, project(id)) : researchCost(n, researchEntry(id));
const reserveOf = (n, order) => Math.round(economyBasis(n) * order.reserve);
const netOf = (n, world) => incomeBreakdown(n, world).net;

// Players of a campaign that was already running are credited with what their country has built.
function seedWorks(n) {
  return { build: Object.values(n.builds ?? {}).reduce((sum, count) => sum + count, 0), research: 0 };
}

function worksOf(world, n) {
  const player = world.players[n.owner] ??= {};
  return player.queueWorks ??= seedWorks(n);
}

export function queueCapacity(world, n, kind) {
  const rule = QUEUE_RULES[kind];
  const done = (world.players[n.owner]?.queueWorks ?? seedWorks(n))[kind];
  return rule.base + Math.min(rule.extra, Math.floor(done / rule.per)) + Math.floor(boost(n, 'queueSlots'));
}

// Why a job cannot start now. `drop` can never start; `wait` clears by itself.
function blocker(world, n, kind, id, at) {
  if (!entryFor(kind, id)) return { drop: 'it is no longer available' };
  if (kind === 'build') {
    if (projectMaxed(n, project(id))) return { drop: `${project(id).name.toLowerCase()} is at its highest level` };
    const running = n.projects.find(entry => entry.id === id);
    return running ? { wait: 'running', until: running.endsAt } : null;
  }
  const entry = researchEntry(id);
  if (entry.branch) {
    if (programLevel(n, entry.branch) >= entry.maxLevel) return { drop: 'the national program is at its highest level' };
    return n.research?.id === id ? { wait: 'running', until: n.research.endsAt } : null;
  }
  if (n.knownTech.includes(id)) return { drop: 'the technology is already known' };
  if (n.research?.id === id) return { drop: 'it is already being researched' };
  return entry.year > yearAt(world, at) ? { wait: 'year', year: entry.year } : null;
}

function dropImpossible(world, n, at) {
  for (const kind of KINDS) {
    n.queue[kind] = n.queue[kind].filter(item => {
      const reason = blocker(world, n, kind, item.id, at)?.drop;
      if (reason) n.queue.note = { text: `Removed ${nameOf(kind, item.id, yearAt(world, at))} from the queue: ${reason}.`, at };
      return !reason;
    });
  }
}

// The earliest domestic time at which the treasury held `need`, working back from the balance at `to`.
function affordableAt(world, n, need, to) {
  if (n.treasury < need) return null;
  const net = netOf(n, world);
  return net > 0 ? to - (n.treasury - need) / net * GAME_DAY : -Infinity;
}

function researchSaving(world, n, to) {
  return !n.research && n.queue.research.some(item =>
    !blocker(world, n, 'research', item.id, to) && n.treasury < priceOf(n, 'research', item.id));
}

// The job a free slot should take: the happiness order, then the player's queue, then surplus reinvestment.
// `busy` holds when the same job, finished earlier in this interval, was out of the way.
function candidate(world, n, kind, freeAt, to, busy) {
  const startAt = (since, need) => {
    const affordable = affordableAt(world, n, need, to);
    return affordable === null ? null : Math.min(to, Math.max(freeAt, since, affordable));
  };
  const standing = (name, id) => {
    const order = orderOf(n, name);
    if (blocker(world, n, 'build', id, to)) return null;
    const at = startAt(Math.max(order.at ?? freeAt, busy[id] ?? freeAt), priceOf(n, 'build', id) + reserveOf(n, order));
    return at === null ? null : { id, at };
  };
  // A job that was still under way when this slot fell idle only takes it if nothing else can.
  let later = null;
  if (kind === 'build' && orderOf(n, 'happiness').on && n.happiness < orderOf(n, 'happiness').min) {
    const job = standing('happiness', 'services');
    if (job && (busy.services ?? freeAt) <= freeAt) return job;
    later = job;
  }
  for (const item of n.queue[kind]) {
    if (blocker(world, n, kind, item.id, Math.max(freeAt, item.at))) continue;
    const ready = busy[item.id] ?? freeAt;
    const at = startAt(Math.max(item.at, ready), priceOf(n, kind, item.id));
    if (at === null) {
      // The first job short of money keeps its place while income can still pay for it.
      if (netOf(n, world) > 0) return later;
    } else if (ready > freeAt) later ??= { item, id: item.id, at };
    else return { item, id: item.id, at };
  }
  if (later) return later;
  if (kind === 'build' && orderOf(n, 'reinvest').on && !n.queue.build.length && !researchSaving(world, n, to)) {
    return standing('reinvest', orderOf(n, 'reinvest').item);
  }
  return null;
}

// Fills free slots in order of time. `free` lists, per kind, when each idle slot became idle. Over a long
// interval a job is started in the past, completed by the domestic rules, and its slot used again.
function startJobs(world, n, free, to, emit, busy = {}) {
  dropImpossible(world, n, to);
  for (let round = 0; round < MAX_STARTS; round += 1) {
    const [job] = KINDS.flatMap(kind => {
      if (!free[kind].length) return [];
      const freeAt = Math.min(...free[kind]);
      const next = candidate(world, n, kind, freeAt, to, busy);
      return next ? [{ ...next, kind, freeAt }] : [];
    }).sort((a, b) => a.at - b.at);
    if (!job) return;
    const action = job.kind === 'build' ? { type: 'invest', project: job.id } : { type: 'research', tech: job.id };
    try {
      domesticAction(n, world, action, job.at, emit);
    } catch (error) {
      // A refusal here must never stop the world clock. Show it instead.
      n.queue.note = { text: `${nameOf(job.kind, job.id, yearAt(world, to))} could not start: ${error.message}`, at: to };
      return;
    }
    if (job.item) n.queue[job.kind] = n.queue[job.kind].filter(item => item !== job.item);
    free[job.kind].splice(free[job.kind].indexOf(job.freeAt), 1);
    const { endsAt } = job.kind === 'build' ? n.projects.at(-1) : n.research;
    if (endsAt <= to) {
      advanceDomestic(n, world, to - 1, to, false, emit);
      worksOf(world, n)[job.kind] += 1;
      free[job.kind].push(endsAt);
      busy[job.id] = endsAt;
      dropImpossible(world, n, to);
    }
  }
}

// `finished` holds the jobs completed since the last look; other idle slots count from `since`.
function freeSlots(n, since, finished = { build: [], research: [] }) {
  const slots = (count, jobs) => {
    const times = jobs.map(job => Math.max(since, job.endsAt)).sort((a, b) => a - b).slice(0, count);
    return [...times, ...Array(Math.max(0, count - times.length)).fill(since)];
  };
  return {
    build: slots(Math.max(0, CREWS - n.projects.length), finished.build),
    research: slots(n.research ? 0 : 1, finished.research),
  };
}

// Remembers what is under way, so that a later interval knows when each slot became free.
function snapshot(n) {
  const brief = ({ id, endsAt }) => ({ id, endsAt });
  n.queue.running = { build: n.projects.map(brief), research: n.research ? [brief(n.research)] : [] };
}

function campaignBlocker(world, n, now) {
  if (!n.democratic || !n.nextElectionAt) return 'none';
  if (n.candidate) return 'candidate';
  if (constitutionOf(n).us && yearAt(world, now) >= 1951 && n.terms >= 1) return 'limit';
  if (n.nextElectionAt - now > QUEUE_RULES.campaignDays * GAME_DAY) return 'early';
  return n.influence < RULES.campaignCost ? 'influence' : null;
}

function standForElection(world, n, now, emit) {
  if (orderOf(n, 'campaign').on && !campaignBlocker(world, n, now)) domesticAction(n, world, { type: 'campaign' }, now, emit);
}

// Applies a player's change immediately.
function apply(world, n, ctx) {
  startJobs(world, n, freeSlots(n, ctx.virtualNow), ctx.virtualNow, ctx.emit);
  standForElection(world, n, ctx.virtualNow, ctx.emit);
  snapshot(n);
}

function findItem(n, key) {
  for (const kind of KINDS) {
    const index = n.queue?.[kind].findIndex(item => item.key === Number(key)) ?? -1;
    if (index >= 0) return { kind, index };
  }
  throw new Error('That job is no longer in the queue.');
}

function wholeNumber(value, low, high, message) {
  const number = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  if (!Number.isInteger(number) || number < low || number > high) throw new Error(message);
  return number;
}

const actions = {
  queueAdd(world, n, action, ctx) {
    const { kind, item: id } = action;
    if (!KINDS.includes(kind)) throw new Error('Choose the construction or the research queue.');
    const entry = entryFor(kind, id);
    if (!entry) throw new Error(kind === 'build' ? 'Choose a project to queue.' : 'Choose a technology to queue.');
    const waiting = n.queue?.[kind] ?? [];
    const capacity = queueCapacity(world, n, kind);
    if (waiting.length >= capacity) {
      throw new Error(`The ${kind === 'build' ? 'construction' : 'research'} queue is full (${capacity} waiting slots).`);
    }
    if (kind === 'research' && entry.branch) {
      // A national program may be lined up several times, one level each.
      if (programCommitted(n, entry) + waiting.filter(item => item.id === id).length >= entry.maxLevel) {
        throw new Error('That national program cannot be raised any further.');
      }
    } else if (kind === 'research') {
      if (n.knownTech.includes(id)) throw new Error('This technology is already available in your country.');
      if (n.research?.id === id || waiting.some(item => item.id === id)) throw new Error('That technology is already lined up.');
      if (entry.year > yearAt(world, ctx.virtualNow)) throw new Error(`This technology becomes available in ${entry.year}.`);
    } else if (id === 'defense') {
      const planned = (n.defenseLevel ?? 0) + [...n.projects, ...waiting].filter(job => job.id === id).length;
      if (planned >= ECONOMY_RULES.maxDefenseLevel) throw new Error('Defense readiness cannot be raised any further.');
    } else if (entry.maxLevel && (n.builds?.[id] ?? 0) + waiting.filter(item => item.id === id).length >= entry.maxLevel) {
      throw new Error(`${entry.name} cannot be raised any further.`);
    }
    const queue = n.queue ??= emptyQueue();
    queue.note = null;
    queue.seq += 1;
    queue[kind].push({ key: queue.seq, id, at: ctx.virtualNow });
    apply(world, n, ctx);
  },
  queueRemove(world, n, action, ctx) {
    const { kind, index } = findItem(n, action.key);
    n.queue[kind].splice(index, 1);
    n.queue.note = null;
    apply(world, n, ctx);
  },
  queueMove(world, n, action, ctx) {
    const { kind, index } = findItem(n, action.key);
    const step = action.move === 'up' ? -1 : action.move === 'down' ? 1 : 0;
    const list = n.queue[kind];
    if (!step || !list[index + step]) throw new Error('That job cannot move further.');
    [list[index], list[index + step]] = [list[index + step], list[index]];
    apply(world, n, ctx);
  },
  queueOrder(world, n, action, ctx) {
    const name = action.order;
    if (!Object.hasOwn(ORDER_DEFAULTS, name)) throw new Error('Choose a standing order.');
    if (!['on', 'off'].includes(action.enabled)) throw new Error('Switch the standing order on or off.');
    const order = { ...orderOf(n, name), on: action.enabled === 'on', at: ctx.virtualNow };
    if ('reserve' in ORDER_DEFAULTS[name] && action.reserve !== undefined) {
      order.reserve = wholeNumber(action.reserve, 0, QUEUE_RULES.maxReserveDays,
        `Keep a reserve of 0 to ${QUEUE_RULES.maxReserveDays} days of income.`);
    }
    if (name === 'happiness' && action.min !== undefined) {
      const { min, max } = QUEUE_RULES.happiness;
      order.min = wholeNumber(action.min, min, max, `Choose a happiness level from ${min} to ${max}.`);
    }
    if (name === 'reinvest' && action.item !== undefined) {
      if (!project(action.item)) throw new Error('Choose a project to reinvest in.');
      order.item = action.item;
    }
    n.queue ??= emptyQueue();
    n.queue.orders[name] = order;
    apply(world, n, ctx);
  },
};

function advance(world, ctx) {
  for (const n of Object.values(world.nations)) {
    if (!n.owner || !ctx.active(n)) continue;
    const { running } = n.queue ??= emptyQueue();
    const underWay = [...n.projects, ...(n.research ? [n.research] : [])];
    const done = job => job.endsAt <= ctx.domesticTo && !underWay.some(entry => entry.id === job.id && entry.endsAt === job.endsAt);
    const finished = Object.fromEntries(KINDS.map(kind => [kind, running[kind].filter(done)]));
    for (const kind of KINDS) if (finished[kind].length) worksOf(world, n)[kind] += finished[kind].length;
    const busy = Object.fromEntries(finished.build.map(job => [job.id, job.endsAt]));
    startJobs(world, n, freeSlots(n, ctx.domesticFrom, finished), ctx.domesticTo, ctx.emit, busy);
    standForElection(world, n, ctx.domesticTo, ctx.emit);
    snapshot(n);
  }
}

// ---- What the owner sees ----

function etaFor(world, n, need, ctx) {
  const net = netOf(n, world);
  if (net <= 0) return null;
  const real = ctx.toReal(ctx.virtualNow + Math.max(0, need - n.treasury) / net * GAME_DAY);
  return Math.ceil(real / ETA_STEP) * ETA_STEP;
}

function slotWait(n, kind, ctx) {
  if (kind === 'research') return n.research ? { text: 'Waiting for current research', at: ctx.toReal(n.research.endsAt) } : null;
  return n.projects.length >= CREWS
    ? { text: 'Waiting for a free construction crew', at: ctx.toReal(Math.min(...n.projects.map(entry => entry.endsAt))) } : null;
}

function moneyWait(world, n, need, ctx, text) {
  const at = etaFor(world, n, need, ctx);
  return at === null ? { text: `${text}. Upkeep currently takes all income`, stuck: true } : { text, at };
}

function jobDuration(n, kind, id, level) {
  if (kind === 'research') return researchDuration(n, researchEntry(id), level) * GAME_DAY;
  const minister = id === 'defense' && n.cabinet.some(member => member.role === 'defense') ? 0.75 : 1;
  return project(id).days * minister * (1 - boost(n, 'build')) * GAME_DAY;
}

function queueView(world, n, kind, ctx) {
  const waiting = n.queue?.[kind] ?? [];
  const rule = QUEUE_RULES[kind];
  const done = (world.players[n.owner]?.queueWorks ?? seedWorks(n))[kind];
  const builds = { ...n.builds };
  const levels = { ...n.programs };
  const current = n.research && researchEntry(n.research.id);
  if (current?.branch) levels[current.branch] = (levels[current.branch] ?? 0) + 1;
  let saving = null;
  let duration = 0;
  const items = waiting.map(({ key, id }) => {
    const entry = entryFor(kind, id);
    if (!entry) return { key, id, cost: 0, status: { text: 'No longer available. It will be removed' } };
    // Later copies of a permanent project or program cost more, so price each one after those ahead of it.
    const level = entry.branch ? levels[entry.branch] ?? 0 : 0;
    const cost = kind === 'build' ? priceOf({ ...n, builds }, kind, id) : researchCost(n, entry, level);
    const price = kind === 'build' ? priceOf(n, kind, id) : cost;
    if (kind === 'build' && !entry.repeatable) builds[id] = (builds[id] ?? 0) + 1;
    if (entry.branch) levels[entry.branch] = level + 1;
    duration += jobDuration(n, kind, id, level);
    const blocked = blocker(world, n, kind, id, ctx.virtualNow);
    let status;
    if (blocked?.drop) status = { text: `Will be removed: ${blocked.drop}` };
    else if (blocked?.wait === 'running') {
      const text = kind === 'build' ? 'Waiting: this project is already under construction' : 'Waiting for the current level to finish';
      status = { text, at: ctx.toReal(blocked.until) };
    }
    else if (blocked?.wait === 'year') status = { text: `Waiting until ${blocked.year}` };
    else if (saving) status = { text: `Waiting behind ${saving}, which is saving up` };
    else if (n.treasury < price) {
      const funds = moneyWait(world, n, price, ctx, 'Waiting for funds');
      const slot = slotWait(n, kind, ctx);
      if (!funds.stuck) saving = nameOf(kind, id, yearAt(world, ctx.virtualNow));
      status = !funds.stuck && slot?.at >= funds.at ? slot : funds;
    } else status = slotWait(n, kind, ctx) ?? { text: 'Starts at the next update' };
    return { key, id, cost, status };
  });
  const perSlot = duration / (kind === 'build' ? CREWS : 1);
  return {
    items,
    capacity: queueCapacity(world, n, kind),
    // Real hours of waiting work at the current clock.
    hours: Math.round((ctx.toReal(ctx.virtualNow + perSlot) - ctx.toReal(ctx.virtualNow)) / 3_600_000),
    nextSlotIn: Math.floor(done / rule.per) < rule.extra ? rule.per - (done % rule.per) : null,
  };
}

function orderStatus(world, n, name, order, ctx) {
  if (!order.on) return { text: 'Off' };
  const now = ctx.virtualNow;
  if (name === 'campaign') {
    const reason = campaignBlocker(world, n, now);
    if (reason === 'none') return { text: 'Your government holds no competitive elections' };
    if (reason === 'candidate') return { text: 'Your candidacy is active' };
    if (reason === 'limit') return { text: 'You have reached the term limit' };
    if (reason === 'early') return { text: 'Will announce your candidacy', at: ctx.toReal(n.nextElectionAt - QUEUE_RULES.campaignDays * GAME_DAY) };
    return { text: reason ? `Waiting for ${RULES.campaignCost} influence` : 'Announces at the next update' };
  }
  const id = name === 'happiness' ? 'services' : order.item;
  const running = n.projects.find(entry => entry.id === id);
  if (name === 'happiness') {
    if (running) return { text: 'Public services are under way', at: ctx.toReal(running.endsAt) };
    if (n.happiness >= order.min) return { text: `Watching. Public services start when happiness is below ${order.min}%` };
  } else {
    if (n.queue.build.length) return { text: 'Waiting for the construction queue to empty' };
    if (researchSaving(world, n, now)) return { text: 'Waiting while queued research saves up' };
    const blocked = blocker(world, n, 'build', id, now);
    if (blocked?.drop) return { text: `Cannot start: ${blocked.drop}` };
    if (running) return { text: 'This project is under way', at: ctx.toReal(running.endsAt) };
  }
  const need = priceOf(n, 'build', id) + reserveOf(n, order);
  if (n.treasury < need) return moneyWait(world, n, need, ctx, `Waiting until the treasury holds ${formatDollars(need)} (price and reserve)`);
  return slotWait(n, 'build', ctx) ?? { text: 'Starts at the next update' };
}

function view(world, n, ctx) {
  if (!n) return null;
  return {
    build: queueView(world, n, 'build', ctx),
    research: queueView(world, n, 'research', ctx),
    orders: Object.fromEntries(Object.keys(ORDER_DEFAULTS).map(name => {
      const { at, ...order } = orderOf(n, name);
      return [name, { ...order, status: orderStatus(world, n, name, order, ctx) }];
    })),
    note: n.queue?.note?.text ?? null,
  };
}

export default {
  id: 'queues',
  actions,
  upgrade(world) {
    const missing = Object.values(world.nations).filter(n => n.owner && !world.players[n.owner]?.queueWorks);
    for (const n of missing) worksOf(world, n);
    return missing.length > 0;
  },
  advance,
  view,
  // Runs after every player action, including immediate construction and research.
  presence(_world, _user, n) {
    if (n?.queue) snapshot(n);
  },
  claim(world, n) {
    // A new office starts without the orders of an earlier one. Slots already earned stay with the player.
    (world.players[n.owner] ??= {}).queueWorks ??= { build: 0, research: 0 };
    n.queue = emptyQueue();
    snapshot(n);
  },
  release(_world, n) {
    delete n.queue;
  },
};
