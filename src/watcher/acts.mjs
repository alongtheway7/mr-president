// Using a power: paying for it, letting the world answer, and remembering what followed.
//
// world.watcher.acts = [{ id, power, target, other, option, war, cost, at, due, status, odds, title, note, echoes, count }]   the player's own
// world.watcher.touched = { eventId: [actId] }   which events the player had a hand in
import { bolsterMilitary, restoreMilitary, sabotageMilitary } from '../battle-units.mjs';
import { setBoost } from '../boosts.mjs';
import { domesticTime, gameTimeAt } from '../clock.mjs';
import { challengerOf, replaceLeader } from '../domestic.mjs';
import { clearMark, GAME_DAY, markOf, setMark } from '../events.mjs';
import { beginWave, faithName } from '../currents/faith.mjs';
import { beginPlague, capital, healPlague, illIn, plaguesNow } from '../currents/health.mjs';
import { beginPride } from '../currents/pride.mjs';
import { beginMovement, SYSTEMS } from '../currents/systems.mjs';
import { hasTrait, REAL } from '../leaders.mjs';
import { answerPlea } from './pleas.mjs';
import { chance as rollOf } from '../seeded.mjs';
import { forceEvent } from '../features/living.mjs';
import { shiftNation } from '../fortunes.mjs';
import { levelAt } from './levels.mjs';
import { LEANS, POWERS, quote, regionAround, relationBetween, SHIELD_DAYS, WARD_DAYS } from './powers.mjs';
import { divideNation, uniteNations } from '../currents/nations.mjs';
import { callTruce, declareDivineWar, interveneInWar, settleWarPeace } from '../diplomacy.mjs';
import { bend, pressureById } from '../timelines/engine.mjs';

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
  // A timeline seen through before has less left to teach.
  points *= actor.rate ?? 1;
  actor.points = Math.round((actor.points + points) * 10) / 10;
  const after = levelAt(actor.points).level;
  if (after > before && actor.id === 'you') world.watcher.rose = { level: after, at: world.lastTick };
}

// What the player calls an act, in their own list.
export function titleOf(world, request) {
  const name = id => world.nations[id]?.name ?? id;
  const { power, target, other, option } = request;
  switch (power) {
    case 'whisper': return `Whispered to ${world.nations[target].leader} of ${name(target)}: ${LEANS[option].name.toLowerCase()}`;
    case 'stir': return `Stirred the crowd in ${name(target)}`;
    case 'call': return `Called ${option} to power in ${name(target)}`;
    case 'soothe': return `Soothed the crowd in ${name(target)}`;
    case 'bless': return `Blessed the harvest in ${name(target)}`;
    case 'blight': return `Blighted the harvest in ${name(target)}`;
    case 'distrust': return `Sowed distrust between ${name(target)} and ${name(other)}`;
    case 'mend': return `Mended ties between ${name(target)} and ${name(other)}`;
    case 'sway': return `Swayed the election in ${name(target)} toward ${option === 'incumbent' ? world.nations[target].leader : challengerOf(world.nations[target], world)}`;
    case 'sicken': return `Struck down ${world.nations[target].leader} of ${name(target)}`;
    case 'heal': return `Healed ${world.nations[target].leader} of ${name(target)}`;
    case 'ward': return `Warded ${name(target)}`;
    case 'rainbow': return `Began a Rainbow Awakening in ${name(target)}`;
    case 'cure': return `Fought the plague in ${name(target)}`;
    case 'plague': return `Loosed a plague in ${name(target)}`;
    case 'prophet': return `Raised a prophet of ${faithName(world, option)} in ${name(target)}`;
    case 'regime': return `Planted the idea of ${SYSTEMS[option]} in ${name(target)}`;
    case 'death': return `Reached for ${world.nations[target].leader} of ${name(target)}`;
    case 'fate': return `Leaned ${option} history: ${pressureById(world, request.fate).title}`;
    case 'muse': return `Sent a muse to ${name(target)}`;
    case 'shield': return `Shielded ${world.nations[target].leader} of ${name(target)}`;
    case 'topple': return `Moved against ${world.nations[target].leader} of ${name(target)}`;
    case 'sight': return `Looked for other gods in ${name(target)}`;
    case 'cataclysm': return `Called down ${option === 'eruption' ? 'fire' : option === 'great-storm' ? 'the sea' : 'an earthquake'} on ${name(target)}`;
    case 'peace': return `Willed a Great Peace around ${name(target)}`;
    case 'hatred': return `Willed a Great Hatred around ${name(target)}`;
    case 'divide': return `Set out to split ${name(target)}`;
    case 'unite': return `Set out to unite ${name(target)} and ${name(other)}`;
    case 'arm': return `Forged an arsenal in ${name(target)}`;
    case 'fortify': return `Drilled the legions of ${name(target)}`;
    case 'enrich': return `Opened a vein of wealth in ${name(target)}`;
    case 'enlighten': return `Sparked a breakthrough in ${name(target)}`;
    case 'flourish': return `Swelled the cities of ${name(target)}`;
    case 'sabotage': return `Struck at the arsenals of ${name(target)}`;
    case 'incite': return `Beat the drums of war: ${name(target)} against ${name(other)}`;
    case 'rally': {
      const war = world.wars.find(item => item.id === request.war);
      const sideName = war ? name(war[option === 'attackers' ? 'attacker' : 'defender']) : option;
      return `Called ${name(target)} into war on ${sideName}’s side`;
    }
    case 'ceasefire': {
      const war = world.wars.find(item => item.id === request.war);
      return war ? `Demanded a ceasefire between ${name(war.attacker)} and ${name(war.defender)}` : 'Demanded a ceasefire';
    }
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
  const key = request.fate ?? (request.war ? (power.ally ? `${request.war}:${request.target}` : request.war) : request.target);
  actor.recent = [{ power: request.power, target: key, at: now }, ...(actor.recent ?? [])].slice(0, RECENT_KEPT);
  const act = {
    id: `${actor.id}-${watcher.sequence = (watcher.sequence ?? 0) + 1}`, by: actor.id, power: request.power, target: terms.target, option: request.option ?? null,
    ...(request.other ? { other: request.other } : {}), ...(request.war ? { war: request.war } : {}), ...(request.fate ? { fate: request.fate } : {}), cost: terms.cost, at: real, due: now + terms.days * GAME_DAY,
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
  if (you) {
    rememberSlight(world, act, power, now);
    answerPlea(world, act, now);
  }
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
  if (event) act.event = event.id;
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

  if (act.power === 'fate') {
    bend(world, act.fate, act.option === 'with' ? act.strength : -act.strength);
    return finish(act, 'working', 'History has felt it. You will know when the day comes.', null);
  }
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
  // Borders or wars move while a power is on its way.
  if (['rally', 'ceasefire'].includes(act.power) && !world.wars.some(item => item.id === act.war && item.status !== 'ended')) {
    return finish(act, 'missed', 'The war ended first.');
  }
  if (!nation?.life || (act.other && !other?.life)) return finish(act, 'missed', 'There is no such country any more.');
  if (act.power === 'shield') {
    nation.shield = { until: now + SHIELD_DAYS * GAME_DAY, by: act.by };
    changeDevotion(world, nation.id, act.by, 3);
    return finish(act, 'worked', `Out of reach for ${SHIELD_DAYS} days.`, tell('government', `${nation.leader} of ${nation.name} seems to walk between raindrops.`, { level: 'murmur' }));
  }
  if (act.power === 'sight') return finish(act, 'worked', whoTouched(world, nation, real));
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

// Names the gods behind what has happened to a country lately.
const DEEDS = { tide: 'leaned on its war', sway: 'swayed its voters', whisper: 'whispered to its leader', stir: 'stirred its crowds', soothe: 'calmed its crowds', bless: 'blessed its fields', blight: 'blighted its fields', distrust: 'poisoned its friendships', mend: 'mended its friendships',
  sicken: 'struck its leader ill', heal: 'healed its leader', ward: 'warded it', rainbow: 'made it dance', cure: 'lifted its plague', plague: 'loosed a plague there', prophet: 'sent it a prophet', regime: 'planted a movement', death: 'reached for its leader', muse: 'sent it a muse', shield: 'shielded its leader',
  topple: 'moved against its leader', cataclysm: 'broke its cities', peace: 'willed it to peace', hatred: 'willed it to hatred', divide: 'tried to split it', unite: 'tried to unite it with another',
  arm: 'forged its arsenals', fortify: 'drilled its legions', enrich: 'opened wealth there', enlighten: 'sparked inventions there', flourish: 'swelled its cities', sabotage: 'sabotaged its depots', incite: 'beat the drums of war there', rally: 'drew it into war', ceasefire: 'silenced its guns' };
export function whoTouched(world, nation, real) {
  const span = 180 * GAME_DAY * 12 / (world.speed ?? 12);
  const found = world.watcher.rivals.flatMap(rival => {
    const wars = new Set(world.wars.filter(war => [...war.attackers, ...war.defenders].includes(nation.id)).map(war => war.id));
    const deeds = [...new Set((rival.acts ?? []).filter(act => real - act.at < span && (act.target === nation.id || act.other === nation.id || wars.has(act.war)) && !['failed', 'missed'].includes(act.status)).map(act => DEEDS[act.power]))];
    return deeds.length ? [`${rival.id[0].toUpperCase()}${rival.id.slice(1)} ${deeds.slice(0, 3).join(' and ')}.`] : [];
  });
  return found.length ? found.join(' ') : `No other god has touched ${nation.name} in half a year.`;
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
  sicken: ({ world, nation, real, emit, act, why }) => forceEvent(world, 'leader-ill', nation, real, emit, details(act, { why: nation.life.spared ? why(`You sent ${nation.leader} to rest.`, 'Nobody gives a reason.') : why(`You struck ${nation.leader} down.`, 'The doctors find no cause.') })),
  call({ world, nation, act, now, tell, why, shift, force }) {
    if (!REAL.callUp(world, nation, act.option)) return null;
    const votes = nation.democratic && nation.nextElectionAt;
    const event = tell('politics', votes ? `${act.option} announces a run for the highest office in ${nation.name}, and the vote is brought forward.` : `Half of ${nation.name} is suddenly talking about ${act.option}, and what they would do in the palace.`,
      { why: why('You put the thought in their head.', 'They say it came to them in the bath.'), type: 'called', level: 'headline' });
    if (votes) {
      nation.nextElectionAt = Math.min(nation.nextElectionAt, now + 75 * GAME_DAY);
      (nation.sways ??= []).push({ by: act.by, for: 'challenger', points: Math.round(14 * force), event: event?.id, polls: nation.nextElectionAt, loud: false });
    } else shift({ approval: -14, stability: -7 });
    return event;
  },
  rainbow({ world, nation, act, tell, why, shift, force }) {
    shift({ happiness: 6 });
    const event = tell('culture', `Overnight, every lamp post in ${nation.name} is wearing a feather boa. Nobody takes them down.`, { why: why('You woke something wonderful.', 'Nobody knows who hung them.'), type: 'pride' });
    beginPride(world, nation, 6.5 * force, event, act.by);
    return event;
  },
  cure({ world, nation, tell, why, shift }) {
    const plague = healPlague(world, nation);
    shift({ happiness: 6, stability: 3 });
    return tell('health', plague ? `The wards of ${nation.name} empty almost overnight. ${capital(plague.name)} is losing.` : `The sick of ${nation.name} are already on their feet.`, { why: why('You lifted the sickness.', 'The doctors cannot explain it.') });
  },
  prophet({ world, nation, act, tell, why, force }) {
    const event = tell('faith', `A stranger speaks in the market of ${nation.name}, and by evening the whole city is repeating it.`, { why: why(`You sent them to speak of ${faithName(world, act.option)}.`, 'Nobody saw them arrive.'), tags: ['faith'], type: 'prophet' });
    beginWave(world, nation, act.option, 5 * force, event, act.by);
    return event;
  },
  plague({ world, nation, act, now, tell, why, force }) {
    const plague = beginPlague(world, nation, now, { god: act.by, force: .6 + .4 * force });
    if (!plague) return null;
    const event = tell('health', `${capital(plague.name)} appears in ${nation.name}. No doctor there has seen it before.`, { why: why('You let it loose.', 'Nobody can say where it came from.'), type: 'plague-begins', level: 'headline' });
    plague.event = event?.id ?? null;
    return event;
  },
  regime({ world, nation, act, now, tell, why, force }) {
    const event = tell('politics', `Students in ${nation.name} stay up all night talking about ${SYSTEMS[act.option]}.`, { why: why('You planted the idea.', 'Everyone thinks it was their own idea.'), type: 'movement' });
    beginMovement(world, nation, act.option, .62 * (.5 + .5 * force) + (act.extra ?? 0), event, now, act.by);
    return event;
  },
  death({ world, nation, act, now, real, emit, tell, why }) {
    if (markOf(nation, 'ill', now)) return forceEvent(world, 'leader-dies', nation, real, emit, details(act, { why: nation.life.spared ? why('You told them it was enough.', 'Nobody saw it coming.') : why('You closed their eyes.', 'The doctors had been hopeful.') }));
    const { leader } = nation;
    const { spared } = nation.life;
    const loved = !spared && hasTrait(nation, 'beloved');
    const next = replaceLeader(nation, world, now, { keepParty: true });
    const event = tell('government', spared ? `${leader} of ${nation.name} puts down the pen, hands over the keys and moves to the seaside. ${next} is called from bed to take the oath.` : `A staircase gives way under ${leader} of ${nation.name}. ${next} is called from bed to take the oath.`, { why: spared ? why('You made the sea sound lovely.', 'They had never mentioned the sea before.') : why('You reached for them.', 'The staircase had been inspected that morning.'), type: 'leader-dies', level: 'headline', tags: ['vacant'] });
    setMark(nation, 'vacant', 70, now, event);
    if (loved) setMark(nation, 'martyr', 200, now, event);
    return event;
  },
  heal: ({ world, nation, real, emit, act, why }) => forceEvent(world, 'leader-recovers', nation, real, emit, details(act, { why: why(`You healed ${nation.leader}.`, 'The doctors call it a miracle.') })),
  muse({ world, nation, real, emit, act, why, shift }) {
    shift({ prosperity: 7, happiness: 9, stability: 4 });
    nation.techLevel = Math.min(100, (nation.techLevel ?? 0) + 2);
    return forceEvent(world, 'art', nation, real, emit, details(act, { why: why('You sent a muse.', 'Nobody can say why it happened here.') }));
  },
  topple({ world, nation, act, real, emit, why }) {
    const how = !nation.democratic || nation.life.stability < 32 ? 'coup' : 'resignation';
    return forceEvent(world, how, nation, real, emit, details(act, { why: why('You pulled the chair away.', 'Their friends all left on the same evening.') }));
  },
  cataclysm: ({ world, nation, real, emit, act, why }) => forceEvent(world, act.option, nation, real, emit, details(act, { level: 'headline', why: why('You called it down.', 'There was no warning.') })),
  peace({ world, nation, real, emit, tell, why, act }) {
    const region = regionAround(world, nation);
    const ids = new Set(region.map(item => item.id));
    for (const war of world.wars) if (war.status !== 'ended' && ids.has(war.attacker) && ids.has(war.defender)) callTruce(world, war, real, (kind, message) => emit(kind, message, { at: real }));
    for (const [key, entry] of Object.entries(world.relations)) if (entry.status === 'rival' && entry.countries.every(id => ids.has(id))) { delete world.relations[key]; (world.relationOverrides ??= {})[key] = true; }
    for (const item of region) { shiftNation(item, { stability: 9, happiness: 7 }); clearMark(item, 'clash'); if (item !== nation) changeDevotion(world, item.id, act.by, 3); }
    return tell('diplomacy', `From ${nation.name} to every border around it, soldiers put down their rifles and go home.`, { level: 'headline', type: 'great-peace', nations: region.map(item => item.id), why: why('You willed it.', 'Nobody gave the order.') });
  },
  hatred({ world, nation, now, real, tell, why }) {
    const region = regionAround(world, nation);
    const event = tell('war', `An old song about old wrongs is heard in ${nation.name} and in every country around it. By morning nobody is on speaking terms.`, { level: 'headline', type: 'great-hatred', nations: region.map(item => item.id), why: why('You willed it.', 'Nobody knows who wrote the song.'), tags: ['clash'] });
    region.forEach((item, index) => {
      for (const other of region.slice(index + 1)) if (rollOf(`${world.id}:hate:${item.id}:${other.id}:${now}`) < .7 && !relationBetween(world, item.id, other.id)?.historical) relate(world, item, other, 'rival', real);
      setMark(item, 'clash', 200, now, event);
      shiftNation(item, { stability: -5, happiness: -5 });
    });
    return event;
  },
  divide({ world, nation, now, real, tell, why }) {
    world.landAt = now;
    const born = divideNation(world, nation, now);
    if (!born) return null;
    relate(world, nation, born, 'rival', real);
    const event = tell('borders', `${born.name} declares independence from ${nation.name}. By nightfall it has a flag, an anthem and a border.`, { level: 'epoch', type: 'secession', nations: [born.id, nation.id], why: why('You drew the line.', 'Everyone had the same dream about a river.'), tags: ['newborn'] });
    shiftNation(nation, { stability: -8, happiness: -8, approval: -12 });
    setMark(nation, 'clash', 160, now, event);
    setMark(born, 'newborn', 260, now, event);
    return event;
  },
  unite({ world, nation, other, now, tell, why }) {
    const [one, two] = [nation.name, other.name];
    const name = uniteNations(world, nation, other);
    if (!name) return null;
    world.landAt = now;
    shiftNation(nation, { stability: 9, happiness: 10, approval: 10 });
    return tell('borders', `${one} and ${two} wake up as one country. The new passports say ${name}.`, { level: 'epoch', type: 'union', why: why('You joined their hands.', 'Nobody can remember who proposed it.') });
  },
  arm({ world, nation, now, real, tell, why, force }) {
    const year = new Date(gameTimeAt(world, real)).getUTCFullYear() || world.startYear || 2026;
    nation.military = Math.min(100, Math.round(((nation.military ?? 10) + 7 * force) * 10) / 10);
    nation.factories = Math.min(80, (nation.factories ?? 0) + Math.max(1, Math.round(2 * force)));
    nation.builds = { ...nation.builds, factory: (nation.builds?.factory ?? 0) + 1 };
    bolsterMilitary(nation, year, .32 * force, .14 * force);
    setBoost(nation, 'divine:arm', { combat: Math.round(.08 * force * 100) / 100 }, { until: now + 75 * GAME_DAY, label: 'New arsenals' });
    return tell('construction', `Foundries and shipyards roar day and night across ${nation.name} as new regiments take the field.`, { why: why('You lit the forges.', 'Steel pours faster than anyone expected.') });
  },
  fortify({ nation, now, tell, why, shift, force }) {
    nation.defenseLevel = Math.min(10, (nation.defenseLevel ?? 0) + (force >= .75 ? 2 : 1));
    restoreMilitary(nation, .3 * force);
    if (nation.beliefs) nation.beliefs.nationalism = Math.min(100, (nation.beliefs.nationalism ?? 50) + Math.round(5 * force));
    shift({ stability: 6, approval: 3 });
    setBoost(nation, 'divine:fortify', { combat: Math.round(.12 * force * 100) / 100 }, { until: now + 90 * GAME_DAY, label: 'Drilled legions' });
    return tell('war', `The armies of ${nation.name} drill in lockstep and fortify every frontier pass.`, { why: why('You steadied their ranks.', 'Old generals say they have never seen sharper discipline.') });
  },
  enrich({ nation, now, tell, why, shift, force }) {
    nation.life.base = Math.min(96, Math.round((nation.life.base + 7 * force) * 10) / 10);
    nation.income = Math.round(Math.max(10, nation.income || 10) * (1 + .09 * force));
    nation.treasury = Math.max(0, (nation.treasury ?? 0) + Math.round((nation.income || 20) * 6 * force));
    nation.builds = { ...nation.builds, infrastructure: (nation.builds?.infrastructure ?? 0) + 1 };
    shift({ prosperity: 11, happiness: 5 });
    const event = tell('economy', `New veins of ore, busy ports and fresh roads lift the fortunes of ${nation.name} for good.`, { why: why('You opened the earth’s wealth.', 'Prospectors and merchants struck luck in the same season.'), tags: ['boom'] });
    clearMark(nation, 'slump');
    setMark(nation, 'boom', 100, now, event);
    return event;
  },
  enlighten({ world, nation, real, tell, why, shift, force }) {
    const year = new Date(gameTimeAt(world, real)).getUTCFullYear() || world.startYear || 2026;
    nation.techLevel = Math.min(100, Math.round(((nation.techLevel ?? 20) + Math.max(2, 7 * force)) * 10) / 10);
    nation.builds = { ...nation.builds, schools: (nation.builds?.schools ?? 0) + 1 };
    bolsterMilitary(nation, year, .12 * force, .04 * force);
    shift({ prosperity: 5, happiness: 4 });
    return tell('research', `Engineers and scholars in ${nation.name} unveil inventions years ahead of their time.`, { why: why('You whispered the formula.', 'Three workshops reached the same answer overnight.') });
  },
  flourish({ world, nation, real, tell, why, shift, force }) {
    const year = new Date(gameTimeAt(world, real)).getUTCFullYear() || world.startYear || 2026;
    const added = Math.max(250_000, Math.round((nation.population ?? 1_000_000) * .11 * force));
    nation.population = (nation.population ?? 0) + added;
    nation.life.base = Math.min(96, Math.round((nation.life.base + 3 * force) * 10) / 10);
    bolsterMilitary(nation, year, .15 * force, .08 * force);
    shift({ prosperity: 6, happiness: 7 });
    return tell('culture', `Towns across ${nation.name} swell with thriving families, busy markets and new neighbourhoods.`, { why: why('You blessed its hearths.', 'Every train and harbour brings hopeful newcomers.') });
  },
  sabotage({ nation, now, tell, why, shift, force }) {
    sabotageMilitary(nation, .22 * force);
    if ((nation.defenseLevel ?? 0) > 0) nation.defenseLevel = Math.max(0, nation.defenseLevel - 1);
    setBoost(nation, 'divine:sabotage', { combat: -Math.round(.14 * force * 100) / 100 }, { until: now + 60 * GAME_DAY, label: 'Ruined depots' });
    shift({ stability: -5, approval: -4 });
    return tell('war', `Fires sweep through fuel depots and munition yards across ${nation.name}, leaving regiments short of arms.`, { why: why('You struck their arsenals.', 'Every watchman swears the gates were locked.') });
  },
  incite({ world, nation, other, act, now, real, emit, why }) {
    setMark(nation, 'clash', 90, now, null);
    if (nation.beliefs) nation.beliefs.nationalism = Math.min(100, (nation.beliefs.nationalism ?? 50) + 5);
    return declareDivineWar(world, nation, other, real, emit, details(act, { why: why(`You beat the drums of war in ${nation.name}.`, `Border tempers between ${nation.name} and ${other.name} snapped overnight.`) }));
  },
  rally({ world, nation, act, real, emit, why }) {
    const war = world.wars.find(item => item.id === act.war && item.status !== 'ended');
    if (!war) return null;
    const joined = interveneInWar(world, nation, war, act.option, real, emit, details(act, { why: why(`You called ${nation.name} to the front.`, `${nation.name} decided it could no longer stand aside.`) }));
    if (joined) changeDevotion(world, war[act.option === 'attackers' ? 'attacker' : 'defender'], act.by, 4);
    return joined;
  },
  ceasefire({ world, act, real, emit, why }) {
    const war = world.wars.find(item => item.id === act.war && item.status !== 'ended');
    if (!war) return null;
    const settled = settleWarPeace(world, war, act.option === 'white', real, emit, details(act, { why: why('You silenced the guns.', 'Both commands ordered a halt at the same hour.') }));
    for (const id of [war.attacker, war.defender]) if (world.nations[id]?.life) changeDevotion(world, id, act.by, 4);
    return settled;
  },
};
const BACKFIRE = {
  whisper({ nation, tell, why }) {
    if (nation.life.spared) return tell('politics', `${nation.leader} of ${nation.name} has a strange dream, and does the opposite of what it said.`, { why: why('You were overheard.') });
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
  call: ({ nation, act, tell, why }) => tell('culture', `${act.option} is asked about politics in ${nation.name}, laughs, and goes back to work.`, { why: why('They did not hear you.') }),
  sicken: ({ nation, tell, why, shift }) => (shift({ approval: 14, stability: 4 }), tell('government', nation.life.spared ? `${nation.leader} of ${nation.name} takes one day off, comes back, and is adored for it.` : `${nation.leader} of ${nation.name} collapses at a parade, stands up again and is adored for it.`, { why: why('Your blow did not land.', 'The doctors find no cause.') })),
  rainbow({ world, nation, act, now, tell, why, shift }) {
    shift({ stability: -9, approval: -4 });
    const event = tell('politics', `Half of ${nation.name} hangs out rainbow flags, and the other half writes to the newspapers.`, { why: why('It came too fast for some.', 'Nobody knows who hung the first one.'), tags: ['unrest'], type: 'pushback' });
    setMark(nation, 'unrest', 60, now, event);
    beginPride(world, nation, 2.2, event, act.by);
    return event;
  },
  cure({ world, nation, tell, why }) {
    const plague = plaguesNow(world).find(item => nation.life.sick?.[item.id]);
    if (plague) plague.spread *= 1.12;
    return tell('health', `The sickness in ${nation.name} seems to vanish, and returns a week later, worse.`, { why: why('It learned from you.') });
  },
  prophet({ nation, tell, why, shift }) {
    const held = nation.life.faith;
    if (held) held.roots[held.top] = Math.min(100, (held.roots[held.top] ?? 0) + 8);
    shift({ stability: 3 });
    return tell('faith', `A preacher is laughed out of ${nation.name}, and the old faith is dearer than ever.`, { why: why('Your prophet forgot the middle part.') });
  },
  plague({ world, nation, act, now, tell, why }) {
    const dear = Object.entries(world.watcher.devotion).filter(([id, held]) => held[act.by] >= 10 && id !== nation.id && world.nations[id].life && !illIn(world.nations[id])).sort((a, b) => b[1][act.by] - a[1][act.by])[0]?.[0];
    const place = world.nations[dear] ?? nation;
    const plague = beginPlague(world, place, now, { god: act.by });
    if (!plague) return null;
    const event = tell('health', `${capital(plague.name)} appears in ${place.name}. No doctor there has seen it before.`, { why: why(dear ? 'It went where you are loved.' : 'It got away from you.'), nations: [place.id], type: 'plague-begins', level: 'headline' });
    plague.event = event?.id ?? null;
    return event;
  },
  regime({ world, nation, act, now, tell, why }) {
    const options = Object.keys(SYSTEMS).filter(id => id !== act.option && id !== nation.government);
    const to = options[Math.floor(rollOf(`${world.id}:act:${act.id}:wrong`) * options.length)];
    const event = tell('politics', `Students in ${nation.name} stay up all night talking about ${SYSTEMS[to]}.`, { why: why('You were misheard.', 'Everyone thinks it was their own idea.'), type: 'movement' });
    beginMovement(world, nation, to, .5, event, now, act.by);
    return event;
  },
  death({ nation, tell, why, shift }) {
    if (!hasTrait(nation, 'beloved')) nation.life.traits = ['beloved', nation.life.traits.find(id => !['corrupt', 'paranoid'].includes(id)) ?? 'reckless'];
    shift({ approval: 16, stability: 6 });
    if (nation.life.spared) return tell('government', `${nation.leader} of ${nation.name} drafts a farewell speech, reads it twice and tears it up. The crowd cheers for an hour.`, { why: why('You reached for them, and missed.', 'Nobody knows who wrote the draft.') });
    return tell('government', `${nation.leader} of ${nation.name} walks out of a burning train without a scratch. People call it a sign.`, { why: why('You reached for them, and missed.', 'Nobody can explain it.') });
  },
  heal({ nation, tell, why }) {
    nation.life.traits = [nation.life.traits[0] === 'reckless' ? 'warlike' : 'reckless', nation.life.traits[0]];
    clearMark(nation, 'ill');
    return tell('government', `${nation.leader} of ${nation.name} recovers, and fears nothing any more.`, { why: why('Your cure changed them.', 'The doctors are uneasy.') });
  },
};
Object.assign(BACKFIRE, {
  muse({ world, nation, now, tell, why, shift }) {
    shift({ happiness: 3 });
    const event = tell('culture', `${nation.name} talks of nothing but its own genius, and its neighbours have had enough.`, { why: why('Your muse was a little loud.', 'Nobody asked for so much poetry.'), tags: ['jealous'] });
    for (const other of regionAround(world, nation).slice(1, 5)) setMark(other, 'jealous', 90, now, event);
    return event;
  },
  topple({ nation, tell, why, shift }) {
    if (!hasTrait(nation, nation.life.spared ? 'stubborn' : 'paranoid')) nation.life.traits = [nation.life.traits[0], nation.life.spared ? 'stubborn' : 'paranoid'];
    shift({ stability: 6, happiness: -9 });
    return tell('politics', `${nation.leader} of ${nation.name} reads out the names of the plotters at dinner. They are all at the table.`, { why: why('Your plot was found out.', 'Nobody knows whose plot it was.') });
  },
  cataclysm({ world, nation, now, real, tell, why, shift }) {
    shift({ prosperity: -6, happiness: -3 });
    const friends = regionAround(world, nation).slice(1).filter(other => relationBetween(world, nation.id, other.id)?.status === 'rival').slice(0, 4);
    for (const other of friends) relate(world, nation, other, null, real);
    const event = tell('disaster', `The disaster in ${nation.name} brings help from every side${friends.length ? `. ${friends[0].name}, an old enemy, is the first to arrive` : ''}.`, { why: why('It was smaller than you hoped, and kinder.', 'There was no warning.'), tags: ['disaster'] });
    setMark(nation, 'disaster', 50, now, event);
    return event;
  },
  peace: ({ nation, tell, why, shift }) => (shift({ stability: -5 }), tell('diplomacy', `Every country around ${nation.name} offers peace on the same morning, so nobody believes it.`, { why: why('It was too much, too soon.', 'It smelled of a trick.') })),
  hatred({ world, nation, real, tell, why }) {
    const region = regionAround(world, nation).slice(1, 5);
    for (const other of region) if (relationBetween(world, nation.id, other.id)?.status !== 'allied') relate(world, nation, other, 'allied', real);
    return tell('diplomacy', `${nation.name} and its neighbours sit down to find out who is turning them against each other, and get along rather well.`, { why: why('They noticed.', 'Somebody had been careless.') });
  },
  divide({ nation, now, tell, why, shift }) {
    shift({ stability: -26, prosperity: -12, happiness: -14 });
    const event = tell('revolution', `Civil war in ${nation.name}. Brothers dig trenches across the same field, and the country does not break.`, { level: 'headline', type: 'civil-war', why: why('It tore, but it did not part.', 'It had been coming for years, people say now.'), tags: ['unrest'] });
    setMark(nation, 'unrest', 150, now, event);
    return event;
  },
  unite({ world, nation, other, now, real, tell, why }) {
    relate(world, nation, other, 'rival', real);
    const event = tell('diplomacy', `${nation.name} and ${other.name} get as far as the signing table, and then the inkwells fly.`, { why: why('You hurried them.', 'Nobody will say who threw the first one.'), tags: ['clash'] });
    for (const side of [nation, other]) setMark(side, 'clash', 120, now, event);
    return event;
  },
  arm: ({ nation, tell, why, shift }) => (shift({ prosperity: -5, approval: -5 }), tell('economy', `Costly new arsenals in ${nation.name} stall in workshops and drain the treasury.`, { why: why('Your iron cracked in the mould.') })),
  fortify({ nation, now, tell, why, shift }) {
    shift({ happiness: -7, approval: -6 });
    const event = tell('politics', `Harsh drill and conscription orders spark protests outside the barracks of ${nation.name}.`, { why: why('You pushed the recruits too hard.'), tags: ['unrest'] });
    setMark(nation, 'unrest', 45, now, event);
    return event;
  },
  enrich({ nation, now, tell, why, shift }) {
    shift({ prosperity: -6, happiness: -4 });
    const event = tell('economy', `A frenzy over rumoured riches in ${nation.name} collapses and leaves investors empty-handed.`, { why: why('The vein ran dry.'), tags: ['slump'] });
    setMark(nation, 'slump', 55, now, event);
    return event;
  },
  enlighten: ({ nation, tell, why, shift }) => (shift({ stability: -5, happiness: -4 }), tell('research', `A celebrated experiment in ${nation.name} goes awry in public and sets the academy arguing.`, { why: why('The spark leapt too far.') })),
  flourish: ({ nation, tell, why, shift }) => (shift({ stability: -5, happiness: -5 }), tell('politics', `Crowded districts in ${nation.name} outgrow their water and housing, stirring grumbling in the streets.`, { why: why('The cities grew faster than their walls.') })),
  sabotage({ nation, tell, why, shift }) {
    nation.defenseLevel = Math.min(10, (nation.defenseLevel ?? 0) + 1);
    shift({ approval: 6, stability: 4 });
    return tell('war', `Sentries in ${nation.name} foil a raid on the armouries and double every guard along the frontier.`, { why: why('The watchmen were awake.') });
  },
  incite({ nation, other, now, tell, why, shift }) {
    shift({ approval: -8, stability: -6 });
    other.defenseLevel = Math.min(10, (other.defenseLevel ?? 0) + 1);
    const event = tell('politics', `Generals in ${nation.name} balk at marching on ${other.name}, and crowds gather to demand peace.`, { why: why('Your war cry rang hollow.'), tags: ['unrest'] });
    setMark(nation, 'unrest', 50, now, event);
    return event;
  },
  rally: ({ nation, tell, why, shift }) => (shift({ approval: -6, stability: -5 }), tell('politics', `Lawmakers and officers in ${nation.name} refuse to march into someone else’s war.`, { why: why('They would not answer the call.') })),
  ceasefire({ world, act, tell, why }) {
    const war = world.wars.find(item => item.id === act.war && item.status !== 'ended');
    return tell('war', war ? `Peace envoys between ${world.nations[war.attacker].name} and ${world.nations[war.defender].name} walk out in fury, and the shelling resumes.` : `Talks of a truce collapse before the ink dries.`, { why: why('Neither side trusted the truce.'), ...(war ? { nations: [war.attacker, war.defender] } : {}) });
  },
});
const FAILURE = {};

// Pushes on wars and elections end with them.
export function closePushes(world) {
  for (const act of [...world.watcher.acts, ...world.watcher.rivals.flatMap(rival => rival.acts ?? [])]) {
    if (act.status !== 'working') continue;
    if (act.power === 'fate') {
      const done = world.timeline?.done[act.fate];
      if (done || !world.timeline?.running) finish(act, !done ? 'faded' : done.went === (act.option === 'with') ? 'worked' : 'failed', !done ? 'The story ended first.' : done.went ? 'It happened here too.' : 'It did not happen here.');
      if (act.status === 'worked') addPoints(world, actorOf(world, act.by), act.cost * .25);
      continue;
    }
    if (act.power === 'tide') {
      const war = world.wars.find(item => item.id === act.war);
      if (war && war.status !== 'ended') continue;
      const side = war?.settlement?.count || war?.settlement?.clause ? war.settlement.side : war?.result;
      finish(act, side === act.option ? 'worked' : ['attackers', 'defenders'].includes(side) ? 'failed' : 'faded', side === act.option ? 'Your side won the war.' : ['attackers', 'defenders'].includes(side) ? 'The other side won regardless.' : 'The war ended without a winner.');
    } else {
      const nation = world.nations[act.target];
      if (!nation?.life) { finish(act, 'faded', 'There is no such country any more.'); continue; }
      if (nation.sways?.some(sway => sway.by === act.by) && !nation.occupiedBy) continue;
      const result = nation.lastElection;
      const won = result?.won === (act.option === 'incumbent');
      finish(act, !result || result.at < act.at ? 'faded' : won ? 'worked' : 'failed', !result || result.at < act.at ? 'The election never came.' : won ? `${result.name} won, as you wished.` : `${result.name} won anyway.`);
    }
    if (act.status === 'worked') addPoints(world, actorOf(world, act.by), act.cost * .25);
  }
}
