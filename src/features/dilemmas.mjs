// Timed decisions for player countries. A matter opens roughly once or twice a real day, waits 10 to 24 hours,
// and takes a mild default course if nobody answers.
import { economyBasis } from '../domestic.mjs';
import { setBoost } from '../boosts.mjs';
import { gameTimeAt } from '../clock.mjs';
import { setMark } from '../events.mjs';
import { hasTrait } from '../leaders.mjs';
import { chance, pick } from '../seeded.mjs';

// Timers run on the domestic clock: these are real hours at the default speed and shorten on faster clocks.
const HOUR = 3_600_000;
const GAME_DAY = 2 * HOUR;
const DILEMMA_TIMING = {
  firstDelay: [8 * HOUR, 12 * HOUR], // after taking office
  gap: [12 * HOUR, 18 * HOUR],       // from one opening to the next
  cooldown: 4 * HOUR,                // minimum quiet time after a matter closes
  memory: 5,                         // recent matters that are not repeated
};

// Option fields: cost and treasury are days of the country's own income; influence is spent; gain adds influence;
// happiness, approval and legislature change once; boost lasts the given number of game days.
// The option marked `fallback` applies when the window closes and must stay mild.
export const DILEMMAS = [
  {
    id: 'harvest', title: 'Harvest failure', years: [1800, 1949], hours: 18,
    body: 'Blight and poor weather have ruined crops in several provinces. Bread prices are climbing.',
    options: [
      { id: 'import', label: 'Buy grain abroad', cost: 1.5, happiness: 3, boost: { days: 6, happiness: 3 } },
      { id: 'workhouses', label: 'Fund public works for the hungry', cost: .75, approval: 2, boost: { days: 5, income: .02 } },
      { id: 'local', label: 'Leave it to local relief', fallback: true, boost: { days: 2, happiness: -2 } },
    ],
  },
  {
    id: 'cholera', title: 'Cholera outbreak', years: [1817, 1923], hours: 12,
    body: 'Cholera is spreading through crowded port districts.',
    options: [
      { id: 'sanitation', label: 'Lay new water and sewer lines', cost: 2, approval: 2, boost: { days: 10, happiness: 4 } },
      { id: 'quarantine', label: 'Quarantine the ports', happiness: -1, approval: 3, boost: { days: 3, income: -.05 } },
      { id: 'boards', label: 'Leave it to local health boards', fallback: true, boost: { days: 2, happiness: -2 } },
    ],
  },
  {
    id: 'mill-strike', title: 'Mill workers walk out', years: [1800, 1913], hours: 14,
    body: 'Spinners and weavers have stopped work over wages and hours.',
    options: [
      { id: 'mediate', label: 'Mediate a wage settlement', influence: 10, happiness: 3, boost: { days: 4, income: -.02 } },
      { id: 'constables', label: 'Send in the constables', legislature: 5, happiness: -4, boost: { days: 5, income: .03 } },
      { id: 'owners', label: 'Let owners and workers settle it', fallback: true, boost: { days: 2, income: -.02 } },
    ],
  },
  {
    id: 'railway-boom', title: 'Railway mania', years: [1830, 1914], hours: 20,
    body: 'Investors are rushing into new railway companies and asking for charters.',
    options: [
      { id: 'back', label: 'Co-invest in new lines', cost: 2, boost: { days: 12, income: .06 } },
      { id: 'tax', label: 'Tax the speculation', treasury: .75, approval: -2 },
      { id: 'watch', label: 'Let the market run', fallback: true, boost: { days: 2, income: .01 } },
    ],
  },
  {
    id: 'exposition', title: 'A great exposition', years: [1851, 1970], hours: 24,
    body: 'Industrialists propose a grand international exhibition in your capital.',
    options: [
      { id: 'host', label: 'Host the exposition', cost: 2, approval: 4, boost: { days: 10, approval: 3, income: .02 } },
      { id: 'private', label: 'License a private fair', influence: 5, happiness: 2 },
      { id: 'decline', label: 'Politely decline', fallback: true },
    ],
  },
  {
    id: 'bank-panic', title: 'Banking panic', years: [1800, 1939], hours: 10,
    body: 'Depositors are queuing outside the largest banks.',
    options: [
      { id: 'guarantee', label: 'Guarantee deposits', cost: 1.5, approval: 3, boost: { days: 6, income: .02 } },
      { id: 'fail', label: 'Let weak banks fail', legislature: 3, happiness: -3, boost: { days: 4, income: -.04 } },
      { id: 'clearing', label: 'Let the banks organise a rescue', fallback: true, boost: { days: 2, income: -.02 } },
    ],
  },
  {
    id: 'influenza', title: 'Influenza epidemic', years: [1918, 1957], hours: 12,
    body: 'A severe influenza is filling hospital wards.',
    options: [
      { id: 'hospitals', label: 'Open emergency hospitals', cost: 1.75, approval: 3, boost: { days: 6, happiness: 3 } },
      { id: 'closures', label: 'Close schools and theatres', happiness: -2, approval: 2, boost: { days: 3, income: -.04 } },
      { id: 'advice', label: 'Publish health advice', fallback: true, boost: { days: 2, happiness: -2 } },
    ],
  },
  {
    id: 'general-strike', title: 'General strike', years: [1914, 1995], hours: 16,
    body: 'The unions have called out transport, docks and industry together.',
    options: [
      { id: 'concede', label: 'Fund a national settlement', cost: 1.5, happiness: 4, boost: { days: 6, happiness: 2 } },
      { id: 'firm', label: 'Hold firm', legislature: 6, happiness: -4, boost: { days: 3, income: -.05 } },
      { id: 'arbitrate', label: 'Refer it to arbitration', fallback: true, boost: { days: 2, income: -.02 } },
    ],
  },
  {
    id: 'war-surplus', title: 'Armaments scandal', years: [1915, 1965], hours: 14,
    body: 'Reporters allege that contractors overcharged the army.',
    options: [
      { id: 'inquiry', label: 'Open a public inquiry', influence: 10, approval: 4 },
      { id: 'recover', label: 'Quietly recover the money', treasury: .75, approval: -2 },
      { id: 'committee', label: 'Leave it to a committee', fallback: true, boost: { days: 2, approval: -2 } },
    ],
  },
  {
    id: 'space', title: 'A national space program', years: [1957, 1990], hours: 24,
    body: 'Scientists ask the government to join the race into orbit.',
    options: [
      { id: 'fund', label: 'Fund the program', cost: 2, approval: 3, boost: { days: 14, research: .08 } },
      { id: 'partners', label: 'Join as a junior partner', cost: .75, boost: { days: 10, research: .04 } },
      { id: 'shelve', label: 'Shelve the proposal', fallback: true },
    ],
  },
  {
    id: 'oil-shock', title: 'Fuel price shock', years: [1950, 2200], hours: 16,
    body: 'Fuel prices have jumped and hauliers are protesting.',
    options: [
      { id: 'subsidy', label: 'Subsidise fuel', cost: 1.5, happiness: 3, boost: { days: 5, happiness: 2 } },
      { id: 'ration', label: 'Ration fuel and save', happiness: -3, boost: { days: 6, income: .03 } },
      { id: 'prices', label: 'Let prices adjust', fallback: true, boost: { days: 2, happiness: -2 } },
    ],
  },
  {
    id: 'pandemic', title: 'Fast-spreading virus', years: [1958, 2200], hours: 12,
    body: 'A new virus is spreading faster than clinics can trace it.',
    options: [
      { id: 'vaccines', label: 'Fund vaccines and clinics', cost: 2, approval: 3, boost: { days: 8, happiness: 3 } },
      { id: 'restrict', label: 'Impose temporary restrictions', happiness: -2, approval: 2, boost: { days: 3, income: -.05 } },
      { id: 'guidance', label: 'Issue public guidance', fallback: true, boost: { days: 2, happiness: -2 } },
    ],
  },
  {
    id: 'tech-boom', title: 'Technology boom', years: [1980, 2200], hours: 20,
    body: 'New technology firms are growing quickly and competing for skilled workers.',
    options: [
      { id: 'talent', label: 'Fund training and laboratories', cost: 1.5, boost: { days: 10, research: .1, income: .02 } },
      { id: 'windfall', label: 'Levy the windfall', treasury: 1, approval: -2 },
      { id: 'market', label: 'Leave it to the market', fallback: true, boost: { days: 2, income: .01 } },
    ],
  },
  {
    id: 'ransomware', title: 'Ransomware hits public services', years: [2005, 2200], hours: 10,
    body: 'Attackers have locked the records of several public agencies.',
    options: [
      { id: 'rebuild', label: 'Rebuild with stronger defenses', cost: 1.25, boost: { days: 10, counterIntel: 10 } },
      { id: 'pay', label: 'Pay quietly', cost: .5, approval: -3 },
      { id: 'backups', label: 'Restore from backups', fallback: true, boost: { days: 2, approval: -2 } },
    ],
  },
  {
    id: 'scandal', title: 'Minister under suspicion', years: [1800, 2200], hours: 12,
    body: 'A senior official is accused of steering contracts to friends.',
    options: [
      { id: 'dismiss', label: 'Dismiss the official', influence: 8, approval: 3 },
      { id: 'defend', label: 'Stand by the official', legislature: 5, approval: -4 },
      { id: 'refer', label: 'Refer it to investigators', fallback: true, boost: { days: 2, approval: -2 } },
    ],
  },
  {
    id: 'floods', title: 'Severe floods', years: [1800, 2200], hours: 10,
    body: 'Rivers have burst their banks and whole districts are cut off.',
    options: [
      { id: 'relief', label: 'Send emergency relief', cost: 1.25, happiness: 2, approval: 3 },
      { id: 'defences', label: 'Relief and new flood defences', cost: 2.5, approval: 3, boost: { days: 14, happiness: 3 } },
      { id: 'local', label: 'Let local authorities cope', fallback: true, boost: { days: 2, happiness: -2 } },
    ],
  },
  {
    id: 'exports', title: 'Export windfall', years: [1800, 2200], hours: 22,
    body: 'World prices for your main exports have surged.',
    options: [
      { id: 'bank', label: 'Bank the windfall', treasury: 1.25 },
      { id: 'share', label: 'Share it with the public', happiness: 4, boost: { days: 6, happiness: 2 } },
      { id: 'routine', label: 'Handle it as ordinary revenue', fallback: true, treasury: .25 },
    ],
  },
];

const definitionOf = id => DILEMMAS.find(entry => entry.id === id);
const clamp = value => Math.max(0, Math.min(100, value));
function hash(text) {
  let value = 2166136261;
  for (const character of text) value = Math.imul(value ^ character.codePointAt(0), 16777619);
  return value >>> 0;
}

const within = ([low, high], seed) => low + hash(seed) % (high - low + 1);
const money = (nation, days) => Math.round(economyBasis(nation) * days);

// `at` is when the decision takes effect; `now` is the end of the simulated interval.
function applyOption(nation, definition, option, at, now) {
  const treasury = money(nation, (option.treasury ?? 0) - (option.cost ?? 0));
  if (treasury) nation.treasury = Math.max(0, nation.treasury + treasury);
  if (option.influence) nation.influence = Math.max(0, nation.influence - option.influence);
  // As with other domestic gains, an already content public has less left to give.
  for (const key of ['happiness', 'approval']) {
    const change = option[key];
    if (change) nation[key] = clamp(nation[key] + (change > 0 ? change * Math.min(1, (100 - nation[key]) / 50) : change));
  }
  if (option.legislature) nation.legislatureSupport = clamp(nation.legislatureSupport + option.legislature);
  if (option.boost) {
    const { days, ...values } = option.boost;
    const until = at + days * GAME_DAY;
    if (until > now) setBoost(nation, `dilemma:${definition.id}`, values, { until, label: definition.title });
  }
}

function close(nation, option, at, defaulted) {
  const { key } = nation.dilemma;
  nation.dilemmaLog = [...(nation.dilemmaLog ?? []), { key, option: option.id, defaulted, at }].slice(-DILEMMA_TIMING.memory);
  nation.dilemmaNextAt = Math.max(nation.dilemmaNextAt ?? 0, at + DILEMMA_TIMING.cooldown);
  delete nation.dilemma;
}

function open(world, nation, ctx) {
  const year = new Date(gameTimeAt(world, ctx.now)).getUTCFullYear();
  const eligible = DILEMMAS.filter(({ years: [from, to] }) => year >= from && year <= to);
  const recent = new Set((nation.dilemmaLog ?? []).map(entry => entry.key));
  const fresh = eligible.filter(entry => !recent.has(entry.id));
  const choices = fresh.length ? fresh : eligible;
  if (!choices.length) return;
  const at = ctx.domesticTo;
  const seed = `${world.id}:${nation.id}:${at}`;
  const definition = choices[hash(seed) % choices.length];
  nation.dilemma = { id: `${definition.id}:${Math.round(at)}`, key: definition.id, openedAt: at, expiresAt: at + definition.hours * HOUR };
  nation.dilemmaNextAt = at + within(DILEMMA_TIMING.gap, `${seed}:next`);
}

const AI_GAP = [90 * GAME_DAY, 200 * GAME_DAY];
const LEAVES = { harvest: 'hunger', cholera: 'sickness', influenza: 'sickness', pandemic: 'sickness', 'bank-panic': 'slump', 'mill-strike': 'unrest',
  'general-strike': 'unrest', 'war-surplus': 'scandal', 'railway-boom': 'boom', 'tech-boom': 'boom' };

// AI governments face the same matters less often and answer according to their leader.
function decideAlone(world, nation, ctx) {
  const at = ctx.domesticTo;
  if (!Number.isFinite(nation.dilemmaNextAt)) nation.dilemmaNextAt = at + chance(`${world.id}:${nation.id}:first`) * AI_GAP[1];
  if (at < nation.dilemmaNextAt || nation.occupiedBy) return;
  open(world, nation, ctx);
  const definition = nation.dilemma && definitionOf(nation.dilemma.key);
  const key = `${world.id}:${nation.id}:${nation.dilemmaNextAt}`;
  if (definition) {
    const able = definition.options.filter(option => money(nation, option.cost ?? 0) <= nation.treasury && (option.influence ?? 0) <= nation.influence);
    const idle = hasTrait(nation, 'corrupt') || hasTrait(nation, 'reckless') ? 0.6 : 0.2;
    const active = able.filter(option => !option.fallback);
    const option = active.length && chance(`${key}:act`) >= idle ? pick(active, chance(`${key}:option`)) : definition.options.find(entry => entry.fallback);
    applyOption(nation, definition, option, at, at);
    close(nation, option, at, Boolean(option.fallback));
    const event = ctx.emit('politics', `${definition.title} in ${nation.name}. ${nation.life?.spared ? 'The government' : nation.leader}'s answer: ${option.label.charAt(0).toLowerCase()}${option.label.slice(1)}.`,
      { type: `dilemma-${definition.id}`, level: 'murmur', nations: [nation.id] });
    if (option.fallback && LEAVES[definition.id]) setMark(nation, LEAVES[definition.id], 60, at, event);
  }
  nation.dilemmaNextAt = at + within(AI_GAP, `${key}:next`);
}

export default {
  id: 'dilemmas',
  advance(world, ctx) {
    for (const nation of Object.values(world.nations)) if (nation.life) decideAlone(world, nation, ctx);
  },
};
