import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, emit, makeWorld, viewWorld } from '../src/world.mjs';
import { countryDetails, enableLivingWorld } from '../src/features/living.mjs';
import { enterWorld, recordOf, riseOf, viewWatcher, WATCHER_ACTIONS, witness } from '../src/features/watcher.mjs';
import { cast, changeDevotion, settle } from '../src/watcher/acts.mjs';
import { influenceCap, influencePerDay, levelAt, MAX_LEVEL, pointsFor, rankAt, unspentPoints } from '../src/watcher/levels.mjs';
import { CERTAIN, BOOSTS, POWERS, quote } from '../src/watcher/powers.mjs';
import { attackerOdds, FATE_MOST, fateOf, SWAY_MOST, swayOf } from '../src/watcher/pushes.mjs';
import { combatPower } from '../src/battle-units.mjs';
import { callable } from '../src/people.mjs';
import { answerOffer } from '../src/watcher/rivals.mjs';
import { beginPlague } from '../src/currents/health.mjs';
import { domesticTime } from '../src/clock.mjs';
import { electionChance } from '../src/domestic.mjs';
import { setMark } from '../src/events.mjs';
import { ICONS } from '../src/ui/icons.mjs';

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
function world(temper = 'off', { points = 0, influence = 40, id = 'watched' } = {}) {
  const made = makeWorld(1980, start);
  Object.assign(made, { id, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(made);
  enterWorld(made, { points }, { temper });
  made.watcher.god.influence = influence;
  return made;
}
const say = made => (kind, message, details) => emit(made, kind, message, made.lastTick, details);
const calm = (made, id, extra = {}) => { const nation = made.nations[id]; Object.assign(nation.life, { stability: 50, prosperity: 50, traits: ['pious', 'warlike'] }, extra); return nation; };
const strong = { points: 99_999, influence: 9999 };

test('levels rise as planned and top out', () => {
  assert.deepEqual([levelAt(0).level, levelAt(39).level, levelAt(40).level, levelAt(119).level, levelAt(120).level], [1, 1, 2, 2, 3]);
  assert.equal(levelAt(400).level, 5);
  let total = 0;
  for (let level = 1; level < MAX_LEVEL; level += 1) total += pointsFor(level);
  assert.equal(levelAt(total).level, MAX_LEVEL);
  assert.deepEqual(levelAt(total + 1e6).needed, null);
  assert.deepEqual([influenceCap(1), influenceCap(30)], [300, 3000]);
  assert.deepEqual([influencePerDay(1), influencePerDay(30)], [4, 40]);
  assert.ok(influencePerDay(30) - influencePerDay(15) > influencePerDay(15) - influencePerDay(1), 'growth accelerates at higher levels');
  assert.deepEqual([1, 7, 13, 19, 25].map(level => rankAt(level).id), ['shade', 'presence', 'spirit', 'demigod', 'god']);
});

test('harder tasks cost more, for reasons that are given', () => {
  const made = world('off', strong);
  const price = (id, power, life, population, fields = {}) => {
    const nation = calm(made, id, life);
    nation.population = population;
    return quote(made, made.watcher.god, { power, target: id, ...fields });
  };
  const steady = price('france', 'sicken', {}, 30e6);
  assert.equal(steady.cost, 30);
  assert.deepEqual(steady.factors, []);
  const hard = price('france', 'stir', { stability: 80 }, 400e6);
  assert.equal(hard.cost, Math.round(10 * 2.2 * 1.4 * 1.6));
  assert.deepEqual(hard.factors.map(factor => factor.label), ['Giant country', 'Very stable', 'People are content']);
  const easy = price('france', 'stir', { stability: 20 }, 1e6);
  assert.equal(easy.cost, Math.round(10 * .7 * .8 * .8));
  assert.ok(easy.chance > hard.chance);
  // Force costs more and helps less each time.
  const [touch, push, all] = [0, 1, 2].map(boost => price('france', 'sicken', {}, 30e6, { boost }));
  assert.deepEqual([touch.cost, push.cost, all.cost], [30, 45, 60]);
  assert.ok(push.chance - touch.chance > all.chance - push.chance);
  // A favourite and a domain make it cheaper.
  made.watcher.god.favourites = [{ nation: 'france', since: 0, base: 50 }];
  made.watcher.god.domains = { life: 5 };
  assert.equal(price('france', 'sicken', {}, 30e6).cost, Math.round(30 * .8 * .85));
});

test('no power is ever certain, and none can be aimed at nonsense', () => {
  const made = world('off', { ...strong });
  made.watcher.god.domains = { crowns: 10, life: 10, earth: 10, heart: 10, war: 10 };
  for (const [power, { target, kind }] of Object.entries(POWERS)) {
    assert.ok(ICONS[POWERS[power].icon], power);
    if (target !== 'nation' || CERTAIN.has(power)) continue;
    if (power === 'peace') made.relations['france|spain'] = { countries: ['france', 'spain'], status: 'rival', since: start };
    for (const stability of [5, 50, 95]) {
      calm(made, 'france', { stability });
      if (power === 'heal') setMark(made.nations.france, 'ill', 40, domesticTime(made, start), { id: 1, message: 'Ill.' });
      if (power === 'cure') made.nations.france.life.sick = { p1: { now: .05, was: 0 } };
      else delete made.nations.france.life.sick;
      changeDevotion(made, 'france', 'you', 100);
      const terms = quote(made, made.watcher.god, { power, target: 'france', option: POWERS[power].people ? callable(made, made.nations.france)[0].name : POWERS[power].options?.[0][0], boost: BOOSTS.length - 1 });
      assert.ok(terms.chance >= .1 && terms.chance <= .95, `${power} (${kind}) has a chance of ${terms.chance}`);
      made.nations.france.marks = [];
    }
  }
  const refuse = request => quote(made, made.watcher.god, request).blocked;
  assert.match(refuse({ power: 'heal', target: 'france' }), /not ill/);
  assert.match(refuse({ power: 'smite', target: 'france' }), /Choose a power/);
  assert.match(refuse({ power: 'constructor', target: 'france' }), /Choose a power/);
  assert.match(refuse({ power: 'stir', target: 'atlantis' }), /Choose a country/);
  assert.match(refuse({ power: 'whisper', target: 'france' }), /which way/);
  assert.match(refuse({ power: 'distrust', target: 'france', other: 'france' }), /second country/);
  assert.match(refuse({ power: 'tide', war: 'none', option: 'attackers' }), /over/);
});

test('a god pays, waits, and learns; one who cannot pay or has not risen is refused', () => {
  const made = world();
  const { god } = made.watcher;
  assert.throws(() => cast(made, god, { power: 'tide', war: 'x', option: 'attackers' }, start, say(made)), /over/);
  assert.throws(() => cast(made, god, { power: 'sicken', target: 'france' }, start, say(made)), /level 3/);
  calm(made, 'france').population = 30e6;
  cast(made, god, { power: 'bless', target: 'france' }, start, say(made));
  assert.equal(god.influence, 25);
  assert.equal(god.points, 35, 'the price, and the first use of a power');
  assert.equal(made.watcher.acts[0].status, 'waiting');
  assert.throws(() => cast(made, god, { power: 'stir', target: 'france', price: 2 }, start, say(made)), /price has risen/);
  // The same thing again teaches less and does less.
  const second = quote(made, god, { power: 'bless', target: 'france' });
  assert.equal(second.tired, 1);
  assert.ok(second.chance < .7);
  god.influence = 0;
  assert.throws(() => cast(made, god, { power: 'stir', target: 'france' }, start, say(made)), /need \d+ Influence/);
  assert.equal(made.watcher.acts.length, 1);
});

test('what follows from an act carries the hand of the god who began it', () => {
  const made = world('off', { ...strong });
  const nation = calm(made, 'peru', { stability: 30 });
  const { god } = made.watcher;
  const act = cast(made, god, { power: 'blight', target: 'peru' }, start, say(made));
  act.odds = 1;
  settle(made, god, act, start, say(made));
  assert.equal(act.status, 'worked');
  const [event] = made.events;
  assert.equal(event.god, 'you');
  assert.deepEqual(event.hand, [act.id]);
  assert.match(event.why, /You blighted/);
  const mark = nation.marks.find(item => item.tag === 'hunger');
  const riot = emit(made, 'politics', 'Hungry crowds storm the granaries of Lima, Peru.', start, { level: 'story', nations: ['peru'], causes: [mark.event] });
  const reply = emit(made, 'politics', 'The leader of Peru gives in.', start, { level: 'story', nations: ['peru'], causes: [riot.id] });
  assert.deepEqual(reply.hand, [act.id], 'however long the chain');
  assert.equal(act.count, 2);
  assert.equal(act.echoes[0].message, reply.message);
  const other = emit(made, 'politics', 'Something else happens in Spain.', start, { level: 'story', nations: ['spain'] });
  assert.equal(other.hand, undefined);
});

test('every power has a story for success and for going wrong', () => {
  for (const [power, definition] of Object.entries(POWERS)) {
    if (['war', 'election', 'fate'].includes(definition.target) || CERTAIN.has(power)) continue;
    for (const [odds, backfire, status] of [[1, 0, 'worked'], [0, 1, 'backfired'], [0, 0, 'failed']]) {
      const made = world('off', { ...strong, id: `story-${power}` });
      calm(made, 'france');
      calm(made, 'spain');
      if (power === 'peace') made.relations['france|spain'] = { countries: ['france', 'spain'], status: 'rival', since: start };
      else delete made.relations['france|spain'];
      if (['divide', 'unite'].includes(power)) made.wars = [];
      if (power === 'heal') setMark(made.nations.france, 'ill', 40, domesticTime(made, start), { id: 1, message: 'Ill.' });
      if (power === 'cure') beginPlague(made, made.nations.france, domesticTime(made, start));
      const act = cast(made, made.watcher.god, { power, target: 'france', ...(definition.target === 'pair' ? { other: 'spain' } : {}), option: definition.people ? callable(made, made.nations.france)[0].name : definition.options?.[0][0] }, start, say(made));
      Object.assign(act, { odds, backfire });
      const before = made.eventSequence ?? 0;
      settle(made, made.watcher.god, act, start, say(made));
      assert.equal(act.status, status, power);
      assert.ok(act.note.length > 8);
      assert.equal((made.eventSequence ?? 0) > before, status !== 'failed', `${power} ${status}`);
      if (status !== 'failed') assert.match(made.events[0].message, /^\p{Lu}.*[.!]$/u);
    }
  }
});

test('gods can lean on wars and elections only so far, and against each other', () => {
  const war = { progress: 0, defenseProgress: 0, battleDays: 0, fates: [] };
  const even = attackerOdds(war);
  assert.ok(Math.abs(even - .5) < 1e-9);
  assert.ok(attackerOdds(war, 1, .12) > even && attackerOdds(war, 1, -.12) < even);
  war.fates = Array.from({ length: 9 }, () => ({ side: 'attackers', strength: .2 }));
  assert.equal(fateOf(war), FATE_MOST);
  assert.equal(attackerOdds(war, 1, .2), attackerOdds(war), 'a push beyond the limit does nothing');
  war.fates = [{ side: 'attackers', strength: .1 }, { side: 'defenders', strength: .1 }];
  assert.equal(fateOf(war), 0);
  assert.equal(swayOf({ sways: [{ for: 'incumbent', points: 90 }] }), SWAY_MOST);

  const made = world('off', { ...strong });
  const nation = Object.values(made.nations).find(item => item.democratic && item.nextElectionAt && item.life);
  Object.assign(nation, { candidate: true, nextElectionAt: domesticTime(made, start) + 1 });
  const before = electionChance(nation);
  const act = cast(made, made.watcher.god, { power: 'sway', target: nation.id, option: 'incumbent' }, start, say(made));
  assert.equal(act.status, 'working');
  assert.ok(swayOf(nation) > 10);
  assert.equal(electionChance(nation), before, 'the push is kept apart from what people think');
  advanceWorld(made, start + HOUR);
  assert.ok(['worked', 'failed'].includes(act.status) || ['worked', 'failed'].includes(made.watcher.acts[0].status));
  assert.equal(nation.sways, undefined);
  assert.ok(made.events.some(event => event.kind === 'election' && event.hand?.includes(act.id)));
});

test('a ward makes hostile powers of others likelier to fail', () => {
  const made = world('fierce', { ...strong });
  const rival = Object.assign(made.watcher.rivals[0], { points: 99_999, influence: 9999, favourites: [] });
  calm(made, 'france');
  const open = quote(made, rival, { power: 'stir', target: 'france' });
  assert.equal(open.cost, quote(made, { ...made.watcher.god, domains: rival.domains }, { power: 'stir', target: 'france' }).cost, 'rivals pay what the player pays');
  cast(made, made.watcher.god, { power: 'ward', target: 'france' }, start, say(made));
  assert.ok(quote(made, rival, { power: 'stir', target: 'france' }).chance < open.chance - .3);
  assert.equal(quote(made, rival, { power: 'bless', target: 'france' }).chance > .5, true, 'kindness still gets through');
});

test('favourites pay for how far they rise, whatever they were', () => {
  const income = (stability, prosperity) => {
    const made = world('off');
    const nation = calm(made, 'mali', { stability, prosperity });
    WATCHER_ACTIONS.favour(made, { nation: 'mali' }, start);
    const before = viewWatcher(made).perDay;
    nation.life.prosperity += 20;
    return viewWatcher(made).perDay - before;
  };
  assert.ok(income(20, 15) > 0);
  assert.equal(income(20, 15).toFixed(3), income(70, 70).toFixed(3));
  const made = world('off');
  WATCHER_ACTIONS.favour(made, { nation: 'mali' }, start);
  assert.throws(() => WATCHER_ACTIONS.favour(made, { nation: 'mali' }, start), /already/);
  assert.throws(() => WATCHER_ACTIONS.favour(made, { nation: 'france' }, start), /give up/);
  assert.throws(() => WATCHER_ACTIONS.favour(made, { nation: 'france', instead: 'mali' }, start), /too recently/);
  assert.throws(() => WATCHER_ACTIONS.favour(made, { nation: '__proto__' }, start), /Choose a country/);
});

test('points go into domains and come back once in four years', () => {
  const made = world('off', { points: 120 });
  const { god } = made.watcher;
  assert.equal(unspentPoints(god), 3);
  for (let index = 0; index < 3; index += 1) WATCHER_ACTIONS.domain(made, { domain: 'war' });
  assert.throws(() => WATCHER_ACTIONS.domain(made, { domain: 'war' }), /no points/);
  assert.throws(() => WATCHER_ACTIONS.domain(made, { domain: 'toString' }), /Choose a domain/);
  WATCHER_ACTIONS.respec(made, {}, start);
  assert.equal(unspentPoints(god), 3);
  WATCHER_ACTIONS.domain(made, { domain: 'faith' });
  assert.throws(() => WATCHER_ACTIONS.respec(made, {}, start), /again in/);
  assert.deepEqual(Object.keys(recordOf(god)), ['name', 'sigil', 'points', 'domains', 'used']);
});

test('rivals act, hold grudges, keep truces and stay unseen', () => {
  const made = world('fierce', { ...strong });
  const [rival] = made.watcher.rivals;
  const [{ nation }] = rival.favourites;
  calm(made, nation);
  cast(made, made.watcher.god, { power: 'stir', target: nation }, start, say(made));
  assert.ok(rival.mood < -15);
  made.watcher.offer = { from: rival.id, until: Infinity };
  answerOffer(made, true, start);
  assert.ok(rival.truceUntil > domesticTime(made, start) && rival.mood > 0);
  cast(made, made.watcher.god, { power: 'blight', target: nation }, start, say(made));
  assert.equal(rival.truceUntil, 0, 'an attack ends a truce');

  const unseen = [];
  for (let at = start + HOUR; at <= start + 48 * HOUR; at += HOUR) {
    advanceWorld(made, at);
    unseen.push(...made.events.filter(event => event.god === 'unseen'));
  }
  assert.ok(new Set(unseen.map(event => event.id)).size > 4);
  assert.ok(unseen.every(event => !event.act && !JSON.stringify(event).includes(rival.id)));
  const shown = JSON.stringify(viewWorld(made).world.watcher);
  assert.doesNotMatch(shown, /"influence":\d+.*"id":"korrin".*"influence"/);
  assert.ok(made.watcher.rivals.every(god => god.influence >= 0 && god.influence <= influenceCap(levelAt(god.points).level)));
});

test('watching pays a little, once, and never past the cap', () => {
  const made = world('off', { influence: 10 });
  for (let index = 0; index < 9; index += 1) emit(made, 'war', `Peru declared war on Chile, take ${index}.`, start, { level: 'headline', nations: ['peru'] });
  witness(made);
  assert.equal(made.watcher.god.influence, 30);
  witness(made);
  assert.equal(made.watcher.god.influence, 30);
  made.watcher.god.influence = 299;
  emit(made, 'war', 'Another.', start, { level: 'headline', nations: ['peru'] });
  witness(made);
  assert.equal(made.watcher.god.influence, 300);
  made.watcher.god.influence = 500;
  advanceWorld(made, start + HOUR);
  assert.equal(made.watcher.god.influence, 500, 'what is above the cap is not taken away');
});

test('targeted war powers start wars, draw in allies, and settle ceasefires', () => {
  const made = world('off', { ...strong });
  made.wars = [];
  calm(made, 'france');
  calm(made, 'spain');
  calm(made, 'italy');
  const drum = cast(made, made.watcher.god, { power: 'incite', target: 'france', other: 'spain' }, start, say(made));
  drum.odds = 1;
  settle(made, made.watcher.god, drum, start, say(made));
  assert.equal(drum.status, 'worked');
  const war = made.wars.find(item => item.status !== 'ended' && item.attacker === 'france' && item.defender === 'spain');
  assert.ok(war, 'France declared war on Spain');

  const callAlly = cast(made, made.watcher.god, { power: 'rally', war: war.id, target: 'italy', option: 'attackers' }, start, say(made));
  callAlly.odds = 1;
  settle(made, made.watcher.god, callAlly, start, say(made));
  assert.equal(callAlly.status, 'worked');
  assert.ok(war.attackers.includes('italy'), 'Italy joined France');

  war.progress = .45;
  const halt = cast(made, made.watcher.god, { power: 'ceasefire', war: war.id, option: 'truce' }, start, say(made));
  halt.odds = 1;
  settle(made, made.watcher.god, halt, start, say(made));
  assert.equal(halt.status, 'worked');
  assert.equal(war.status, 'ended');
  assert.ok(made.nations.spain.territoryHoldings?.includes('france'), 'captured borderlands kept under ceasefire');
});

test('nation-building powers, doctrines, and Almighty mode raise strength and capabilities', () => {
  const made = world('off', { ...strong });
  const nation = calm(made, 'peru');
  WATCHER_ACTIONS.favour(made, { nation: 'peru' }, start);
  const beforePower = combatPower(nation);
  const beforeBase = nation.life.base;
  const beforeTech = nation.techLevel;
  const beforePop = nation.population;

  for (const power of ['arm', 'fortify', 'enrich', 'enlighten', 'flourish']) {
    const act = cast(made, made.watcher.god, { power, target: 'peru' }, start, say(made));
    act.odds = 1;
    settle(made, made.watcher.god, act, start, say(made));
    assert.equal(act.status, 'worked', power);
  }
  assert.ok(combatPower(nation) > beforePower + 8, 'combat power rose significantly');
  assert.ok((nation.factories ?? 0) >= 2 && (nation.defenseLevel ?? 0) >= 1);
  assert.ok(nation.life.base > beforeBase && nation.techLevel > beforeTech && nation.population > beforePop);
  assert.ok(riseOf(made, made.watcher.god.favourites[0]) > 10, 'strength and growth count toward favourite rise');

  const details = countryDetails(made, nation);
  assert.ok(details.capabilities && details.capabilities.units.troops > 0 && details.capabilities.factories >= 2);

  // Sabotage weakens a rival's arsenal.
  const foe = calm(made, 'chile');
  const foeBefore = combatPower(foe);
  const raid = cast(made, made.watcher.god, { power: 'sabotage', target: 'chile' }, start, say(made));
  raid.odds = 1;
  settle(made, made.watcher.god, raid, start, say(made));
  assert.ok(combatPower(foe) < foeBefore);

  // Doctrines steer national focus, and Almighty mode removes fatigue and unlocks 5 favourites.
  WATCHER_ACTIONS.doctrine(made, { nation: 'peru', doctrine: 'militarize' });
  assert.equal(countryDetails(made, nation).divine.doctrine, 'militarize');
  WATCHER_ACTIONS.pace(made, { pace: 'almighty' });
  assert.equal(viewWatcher(made).slots, 5);
  assert.equal(quote(made, made.watcher.god, { power: 'arm', target: 'peru' }).tired, 0);
  WATCHER_ACTIONS.doctrine(made, { nation: 'chile', doctrine: 'fortify' });
  assert.equal(made.watcher.doctrines.chile, 'fortify');
});

test('a world nobody owns has no gods in it', () => {
  const made = makeWorld(1980, start);
  enableLivingWorld(made);
  advanceWorld(made, start + 2 * HOUR);
  assert.equal(made.watcher, undefined);
  assert.equal(viewWorld(made).world.watcher, null);
  assert.ok(made.events.every(event => !event.god && !event.hand));
});
