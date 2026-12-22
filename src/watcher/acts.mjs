// Using a power: paying for it, letting the world answer, and remembering what followed.
//
// world.watcher.acts = [{ id, power, target, other, option, war, cost, at, due, status, odds, title, note, echoes, count }]   the player's own
// world.watcher.touched = { eventId: [actId] }   which events the player had a hand in
import { domesticTime } from '../clock.mjs';
import { challengerOf } from '../domestic.mjs';
import { clearMark, GAME_DAY, setMark } from '../events.mjs';
import { hasTrait } from '../leaders.mjs';
import { chance as rollOf } from '../seeded.mjs';
import { shiftNation, forceEvent } from '../features/living.mjs';
import { levelAt } from './levels.mjs';
import { LEANS, POWERS, quote, relationBetween, WARD_DAYS } from './powers.mjs';

const ACTS_KEPT = 40;
const RECENT_KEPT = 40;
const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));
const pairKey = (a, b) => [a, b].sort().join('|');

export const actorOf = (world, id) => id === 'you' ? world.watcher.god : world.watcher.rivals.find(rival => rival.id === id);
const say = (you, yours, theirs) => you ? yours : theirs;

export function changeDevotion(world, nationId, god, amount) {
  const held = (world.watcher.devotion[nationId] ??= {});
  held[god] = Math.round(clamp((held[god] ?? 0) + amount) * 10) / 10;
  // A people has only so much devotion to give.
  const total = Object.values(held).reduce((sum, value) => sum + value, 0);
  if (total > 100) for (const id of Object.keys(held)) if (id !== god) held[id] = Math.round(held[id] * Math.max(0, 100 - held[god]) / Math.max(1, total - held[god]) * 10) / 10;
}

export function addPoints(world, actor, points) {
  const before = levelAt(actor.points).level;
  actor.points = Math.round((actor.points + points) * 10) / 10;
  const after = levelAt(actor.points).level;
  if (after > before && actor.id === 'you') world.watcher.rose = { level: after, at: world.lastTick };
}

// What the player calls an act, in their own list.
function titleOf(world, request) {
  const name = id => world.nations[id]?.name ?? id;
  const { power, target, other, option } = request;
  switch (power) {
    case 'whisper': return `Whispered to ${world.nations[target].leader} of ${name(target)}: ${LEANS[option].name.toLowerCase()}`;
    case 'stir': return `Stirred the crowd in ${name(target)}`;
    case 'soothe': return `Soothed the crowd in ${name(target)}`;
    case 'bless': return `Blessed the harvest in ${name(target)}`;
    case 'blight': return `Blighted the harvest in ${name(target)}`;
    case 'distrust': return `Sowed distrust between ${name(target)} and ${name(other)}`;
    case 'mend': return `Mended ties between ${name(target)} and ${name(other)}`;
    case 'sway': return `Swayed the election in ${name(target)} toward ${option === 'incumbent' ? world.nations[target].leader : challengerOf(world.nations[target], world)}`;
    case 'sicken': return `Struck down ${world.nations[target].leader} of ${name(target)}`;
    case 'heal': return `Healed ${world.nations[target].leader} of ${name(target)}`;
    case 'ward': return `Warded ${name(target)}`;
    default: {
      const war = world.wars.find(item => item.id === request.war);
      return `Leaned on the war for ${name(war[option === 'attackers' ? 'attacker' : 'defender'])}`;
    }
  }
}

// Spends the Influence and sets the power in motion. Throws when it cannot be done.
export function cast(world, actor, request, real, emit) {
  const terms = quote(world, actor, request, real);
  if (terms.blocked) throw new Error(terms.blocked);
  // The world moves while a player decides. Nobody pays much more than they agreed to.
  if (Number.isFinite(request.price) && terms.cost > request.price * 1.15 + 1) throw new Error(`The price has risen to ${terms.cost}. Look again before you act.`);
  const now = domesticTime(world, real);
  const you = actor.id === 'you';
  const power = POWERS[request.power];
  const { watcher } = world;
  actor.influence = Math.round((actor.influence - terms.cost) * 100) / 100;
  const key = request.war ?? request.target;
  actor.recent = [{ power: request.power, target: key, at: now }, ...(actor.recent ?? [])].slice(0, RECENT_KEPT);
  const act = {
    id: `${actor.id}-${watcher.sequence = (watcher.sequence ?? 0) + 1}`, by: actor.id, power: request.power, target: terms.target, option: request.option ?? null,
    ...(request.other ? { other: request.other } : {}), ...(request.war ? { war: request.war } : {}), cost: terms.cost, at: real, due: now + terms.days * GAME_DAY,
    status: 'waiting', odds: terms.chance ?? terms.shift.after, backfire: terms.backfire, tired: terms.tired, title: titleOf(world, request), echoes: [], count: 0,
  };
  if (terms.shift) Object.assign(act, { before: terms.shift.before, strength: terms.shift.strength });
  addPoints(world, actor, terms.cost * .6 ** terms.tired);
  if (!(actor.used ??= []).includes(request.power)) {
    actor.used.push(request.power);
    addPoints(world, actor, 20); // The first use of each power teaches the most.
  }
  if (you) watcher.acts = [act, ...watcher.acts].slice(0, ACTS_KEPT);
  else actor.acts = [act, ...(actor.acts ?? [])].slice(0, 12);
  if (!you && power.kind === 'harm' && watcher.god.favourites.some(item => item.nation === terms.target)) actor.crossed = now;
  if (you) rememberSlight(world, act, power, now);
  if (!terms.days) settle(world, actor, act, real, emit);
  return act;
}

// Rivals notice when a favourite of theirs is hurt or helped.
function rememberSlight(world, act, power, now) {
  for (const rival of world.watcher.rivals) {
    const cares = rival.favourites.some(item => [act.target, act.other].includes(item.nation));
    if (!cares || power.kind === 'either') continue;
    rival.mood = clamp(rival.mood + (power.kind === 'harm' ? -22 : 9), -100, 100);
    if (power.kind === 'harm' && rival.truceUntil > now) { rival.truceUntil = 0; rival.mood = clamp(rival.mood - 25, -100, 100); }
  }
}

function details(act, extra = {}) {
  return { god: act.by === 'you' ? 'you' : 'unseen', ...(act.by === 'you' ? { act: act.id } : {}), ...extra };
}

function finish(act, status, note, event) {
  act.status = status;
  act.note = note;
  if (event && act.by === 'you') act.event = event.id;
}

// The world answers.
export function settle(world, actor, act, real, emit) {
  const now = domesticTime(world, real);
  const nation = world.nations[act.target];
  const you = act.by === 'you';
  const other = world.nations[act.other];
  const force = .6 ** (act.tired ?? 0);
  const roll = rollOf(`${world.id}:act:${act.id}:${act.power}`);
  const tell = (kind, message, extra) => emit(kind, message, { level: 'story', nations: [nation.id, ...(other ? [other.id] : [])], at: real, ...details(act, extra) });
  const why = (yours, theirs = 'Nobody can say what set it off.') => say(you, yours, theirs);

  if (act.power === 'tide') {
    const war = world.wars.find(item => item.id === act.war && item.status !== 'ended');
    if (!war) return finish(act, 'missed', 'The war ended first.');
    const side = world.nations[act.option === 'attackers' ? war.attacker : war.defender];
    const event = tell('war', `The wind turns at the front, and ${side.name} feels it first.`, { why: why('You leaned on the war.', 'Soldiers on both sides swear something passed over them.'), nations: [side.id, act.option === 'attackers' ? war.defender : war.attacker] });
    (war.fates ??= []).push({ by: act.by, side: act.option, strength: act.strength, event: event?.id });
    changeDevotion(world, side.id, act.by, 3);
    return finish(act, 'working', 'At work for as long as the war lasts.', event);
  }
  if (act.power === 'sway') {
    if (!nation.nextElectionAt) return finish(act, 'missed', 'There is no longer an election.');
    const favoured = act.option === 'incumbent' ? nation.leader : challengerOf(nation, world);
    const event = tell('politics', `${favoured} is suddenly the talk of ${nation.name}.`, { why: why('You moved the crowd’s heart.', 'The polls moved overnight.') });
    (nation.sways ??= []).push({ by: act.by, for: act.option, points: act.strength, event: event?.id, polls: nation.nextElectionAt, loud: act.before < .2 });
    if (act.option === 'incumbent') nation.candidate = true;
    return finish(act, 'working', 'At work until polling day.', event);
  }
  if (act.power === 'ward') {
    nation.ward = { until: now + WARD_DAYS * GAME_DAY, by: act.by };
    changeDevotion(world, nation.id, act.by, 5);
    const event = tell('faith', `A stillness settles over ${nation.name}.`, { level: 'murmur' });
    return finish(act, 'worked', `Guarded for ${WARD_DAYS} days.`, event);
  }

  const worked = roll < act.odds;
  const backfired = !worked && rollOf(`${world.id}:act:${act.id}:backfire`) < act.backfire;
  const shift = (changes, target = nation) => shiftNation(target, Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value * force])));
  const event = (worked ? SUCCESS : backfired ? BACKFIRE : FAILURE)[act.power]?.({ world, nation, other, act, now, real, emit, tell, why, shift, force, you });
  if (worked) {
    addPoints(world, actor, act.cost * .25 * force);
    if (POWERS[act.power].kind === 'help') changeDevotion(world, nation.id, act.by, 8 * force);
    else if (act.power === 'whisper') changeDevotion(world, nation.id, act.by, 2);
  }
  return finish(act, worked ? 'worked' : backfired ? 'backfired' : 'failed',
    worked ? event?.message ?? 'It took hold.' : backfired ? event?.message ?? POWERS[act.power].risk : 'The world shrugged it off.', event || null);
}

const relate = (world, a, b, status, real) => {
  const key = pairKey(a.id, b.id);
  if (status) world.relations[key] = { countries: [a.id, b.id].sort(), status, since: real, ...(status === 'rival' ? { rivalBy: [a.id] } : {}) };
  else delete world.relations[key];
  (world.relationOverrides ??= {})[key] = true;
};

const SUCCESS = {
  whisper({ nation, act, now, tell }) {
    const event = tell('politics', `${nation.leader} of ${nation.name} wakes in the night with a new idea.`, { level: 'murmur' });
    nation.life.lean = { to: act.option, until: now + 90 * GAME_DAY, event: event?.id ?? null };
    return event;
  },
  stir({ world, nation, real, emit, act, why, shift }) {
    shift({ stability: -9, happiness: -5 });
    return forceEvent(world, 'protest', nation, real, emit, details(act, { why: why('You stirred the crowd.') }));
  },
  soothe({ nation, tell, why, shift }) {
    shift({ stability: 14, happiness: 6, approval: 3 });
    clearMark(nation, 'unrest');
    return tell('culture', `The anger goes out of ${nation.name}, and shops open their shutters again.`, { why: why('You soothed the crowd.', 'Nobody can say what changed.') });
  },
  bless({ nation, now, tell, why, shift }) {
    shift({ prosperity: 13, happiness: 6 });
    const event = tell('economy', `The fields of ${nation.name} give more than anyone can remember.`, { why: why('You blessed the harvest.', 'Farmers thank the sky.'), tags: ['boom'] });
    clearMark(nation, 'drought');
    clearMark(nation, 'hunger');
    setMark(nation, 'boom', 90, now, event);
    return event;
  },
  blight({ nation, now, tell, why, shift }) {
    shift({ prosperity: -13, happiness: -7, stability: -4 });
    const event = tell('disaster', `Black rot spreads through the fields of ${nation.name}.`, { why: why('You blighted the harvest.', 'The seed was good, and the rain came on time.'), tags: ['hunger'] });
    setMark(nation, 'hunger', 80, now, event);
    return event;
  },
  distrust({ world, nation, other, now, real, tell, why }) {
    relate(world, nation, other, 'rival', real);
    const event = tell('diplomacy', `A forged letter turns ${nation.name} and ${other.name} against each other.`, { why: why('You sowed distrust.', 'Nobody knows who wrote it.'), tags: ['clash'] });
    for (const side of [nation, other]) setMark(side, 'clash', 90, now, event);
    return event;
  },
  mend({ world, nation, other, real, tell, why, act }) {
    const feud = relationBetween(world, nation.id, other.id)?.status === 'rival';
    relate(world, nation, other, feud ? null : 'allied', real);
    for (const side of [nation, other]) clearMark(side, 'clash');
    changeDevotion(world, other.id, act.by, 4);
    return tell('diplomacy', feud ? `${nation.name} and ${other.name} bury an old quarrel.` : `${nation.name} and ${other.name} sign a pact of friendship.`, { why: why('You mended ties between them.', 'Their envoys dreamt the same dream.') });
  },
  sicken: ({ world, nation, real, emit, act, why }) => forceEvent(world, 'leader-ill', nation, real, emit, details(act, { why: why(`You struck ${nation.leader} down.`, 'The doctors find no cause.') })),
  heal: ({ world, nation, real, emit, act, why }) => forceEvent(world, 'leader-recovers', nation, real, emit, details(act, { why: why(`You healed ${nation.leader}.`, 'The doctors call it a miracle.') })),
};
const BACKFIRE = {
  whisper({ nation, tell, why }) {
    if (!hasTrait(nation, 'paranoid')) nation.life.traits = [nation.life.traits[0], 'paranoid'];
    return tell('politics', `${nation.leader} of ${nation.name} hears voices, and has the palace searched.`, { why: why('You were overheard.') });
  },
  stir: ({ nation, tell, why, shift }) => (shift({ approval: 8, stability: 6 }), tell('politics', `A crowd gathers against ${nation.leader} in ${nation.name}, and ends up cheering.`, { why: why('Your anger did not catch.', 'Nobody is sure who called them out.') })),
  soothe: ({ nation, now, tell, why, shift }) => { shift({ stability: -6 }); const event = tell('politics', `The quiet in ${nation.name} is taken for weakness, and its rivals grow bold.`, { why: why('Your calm was misread.'), tags: ['unrest'] }); setMark(nation, 'unrest', 40, now, event); return event; },
  bless: ({ nation, now, tell, why, shift }) => { shift({ prosperity: -6 }); const event = tell('economy', `So much grain floods the markets of ${nation.name} that prices collapse.`, { why: why('Your blessing was too generous.'), tags: ['slump'] }); setMark(nation, 'slump', 60, now, event); return event; },
  blight: ({ nation, tell, why, shift }) => (shift({ happiness: 5, stability: 5 }), tell('diplomacy', `Neighbours share their grain with ${nation.name} before anyone goes hungry.`, { why: why('Your blight brought them together.') })),
  distrust({ world, nation, other, real, tell, why }) {
    relate(world, nation, other, 'allied', real);
    return tell('diplomacy', `${nation.name} and ${other.name} uncover a plot to divide them, and sign an alliance.`, { why: why('Your forgery was found out.', 'Nobody knows whose plot it was.') });
  },
  mend({ world, nation, other, now, real, tell, why }) {
    relate(world, nation, other, 'rival', real);
    const event = tell('diplomacy', `Peace talks between ${nation.name} and ${other.name} end in a thrown glass.`, { why: why('Your goodwill curdled.'), tags: ['clash'] });
    for (const side of [nation, other]) setMark(side, 'clash', 60, now, event);
    return event;
  },
  sicken: ({ nation, tell, why, shift }) => (shift({ approval: 14, stability: 4 }), tell('government', `${nation.leader} of ${nation.name} collapses at a parade, stands up again and is adored for it.`, { why: why('Your blow did not land.', 'The doctors find no cause.') })),
  heal({ nation, tell, why }) {
    nation.life.traits = [nation.life.traits[0] === 'reckless' ? 'warlike' : 'reckless', nation.life.traits[0]];
    clearMark(nation, 'ill');
    return tell('government', `${nation.leader} of ${nation.name} recovers, and fears nothing any more.`, { why: why('Your cure changed them.', 'The doctors are uneasy.') });
  },
};
const FAILURE = {};

// Pushes on wars and elections end with them.
export function closePushes(world) {
  for (const act of [...world.watcher.acts, ...world.watcher.rivals.flatMap(rival => rival.acts ?? [])]) {
    if (act.status !== 'working') continue;
    if (act.power === 'tide') {
      const war = world.wars.find(item => item.id === act.war);
      if (war && war.status !== 'ended') continue;
      const side = war?.settlement?.count || war?.settlement?.clause ? war.settlement.side : war?.result;
      finish(act, side === act.option ? 'worked' : ['attackers', 'defenders'].includes(side) ? 'failed' : 'faded', side === act.option ? 'Your side won the war.' : ['attackers', 'defenders'].includes(side) ? 'The other side won regardless.' : 'The war ended without a winner.');
    } else {
      const nation = world.nations[act.target];
      if (nation.sways?.some(sway => sway.by === act.by) && !nation.occupiedBy) continue;
      const result = nation.lastElection;
      const won = result?.won === (act.option === 'incumbent');
      finish(act, !result || result.at < act.at ? 'faded' : won ? 'worked' : 'failed', !result || result.at < act.at ? 'The election never came.' : won ? `${result.name} won, as you wished.` : `${result.name} won anyway.`);
    }
    if (act.status === 'worked') addPoints(world, actorOf(world, act.by), act.cost * .25);
  }
}
