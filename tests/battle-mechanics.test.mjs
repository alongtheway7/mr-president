import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceDiplomacy, BATTLE_STANCES, battlePhaseAt, diplomacyAction } from '../src/diplomacy.mjs';
import { computeCombinedArms } from '../src/battle-units.mjs';
import { battleArt } from '../src/battle-art.mjs';
import { makeWorld, mutate, viewWorld } from '../src/world.mjs';

const hour = 3_600_000;
const start = Date.UTC(2026, 0, 2);

test('battle art defines directional vector artwork for all four military arms', () => {
  for (const kind of ['troops', 'tanks', 'jets', 'ships']) {
    assert.ok(Array.isArray(battleArt[kind]) && battleArt[kind].length >= 4, `Expected multi-path art for ${kind}`);
  }
});

test('battle phases progress across an engagement combat day', () => {
  assert.equal(battlePhaseAt(0).id, 'recon');
  assert.equal(battlePhaseAt(0.5).id, 'assault');
  assert.equal(battlePhaseAt(0.9).id, 'exploitation');
});

test('combined arms gives air and armor dominance real power and targeted attrition effects', () => {
  const world = {
    nations: {
      alpha: { id: 'alpha', name: 'Alpha', techLevel: 80 },
      beta: { id: 'beta', name: 'Beta', techLevel: 40 },
    },
  };
  const war = {
    attackers: ['alpha'],
    defenders: ['beta'],
    forces: {
      alpha: { initial: { troops: 10000, tanks: 300, jets: 180, ships: 50 }, remaining: { troops: 10000, tanks: 300, jets: 180, ships: 50 }, shipsArrive: 2 },
      beta: { initial: { troops: 10000, tanks: 0, jets: 0, ships: 0 }, remaining: { troops: 10000, tanks: 0, jets: 0, ships: 0 }, shipsArrive: 2 },
    },
  };
  const early = computeCombinedArms(world, war, 0.5);
  assert.equal(early.domains.air.leader, 'attackers');
  assert.equal(early.domains.armor.leader, 'attackers');
  assert.equal(early.domains.naval.leader, 'none');
  assert.equal(early.domains.naval.attackersSailing, true);
  assert.ok(early.powerFactor.attackers > 1.1);
  assert.ok(early.powerFactor.defenders < 0.92);
  // Unopposed jets & ships take far lower attrition than enemy troops under air/armor dominance
  assert.ok(early.lossMultipliers.attackers.jets < 0.5);
  assert.ok(early.lossMultipliers.attackers.ships < 0.25);
  assert.ok(early.lossMultipliers.defenders.troops > 1.25);

  const arrived = computeCombinedArms(world, war, 2.5);
  assert.equal(arrived.domains.naval.leader, 'attackers');
  assert.equal(arrived.domains.naval.attackersActive, true);
  assert.ok(arrived.powerFactor.attackers >= early.powerFactor.attackers);
});

test('tactical stances alter push speed, casualties, and war spending and log timeline events', () => {
  const runScenario = stance => {
    const world = makeWorld(2026, start);
    const us = world.nations['united-states-of-america'];
    const ru = world.nations.russia;
    us.owner = 'player-us';
    us.treasury = 1e12;
    const emit = () => {};
    diplomacyAction(world, us, { type: 'declareWar', target: ru.id }, start, emit);
    const [war] = world.wars;
    advanceDiplomacy(world, start, start + 15 * 60_000, emit);
    if (stance !== 'balanced') {
      diplomacyAction(world, us, { type: 'setBattleStance', warId: war.id, stance }, start + 15 * 60_000, emit);
    }
    advanceDiplomacy(world, start + 15 * 60_000, start + 3 * hour, emit);
    return { war, us };
  };

  const balanced = runScenario('balanced');
  const assault = runScenario('assault');
  const fortify = runScenario('fortify');

  const frontOf = scenario => scenario.war.progress - scenario.war.defenseProgress;
  assert.ok(BATTLE_STANCES.assault && BATTLE_STANCES.fortify && BATTLE_STANCES.bombard);
  assert.ok(frontOf(assault) > frontOf(balanced), 'Press assault should shift the front more favorably for the attacker than balanced');
  assert.ok(frontOf(fortify) < frontOf(balanced), 'Dig in should push less aggressively on offense than balanced');
  assert.ok(assault.war.casualties['united-states-of-america'] > balanced.war.casualties['united-states-of-america'], 'Press assault should suffer more casualties');
  assert.ok(assault.war.spent['united-states-of-america'] > balanced.war.spent['united-states-of-america'], 'Press assault should cost more');
  assert.ok(fortify.war.casualties['united-states-of-america'] < balanced.war.casualties['united-states-of-america'], 'Dig in should suffer fewer casualties');
  assert.ok(fortify.war.spent['united-states-of-america'] < balanced.war.spent['united-states-of-america'], 'Dig in should cost less');

  const events = [assault.war.engagement, ...(assault.war.battles ?? [])].flatMap(b => b?.timeline ?? []);
  assert.ok(events.some(e => e.type === 'stance' && e.stance === 'assault'), 'Stance change should be logged to engagement timeline');
});

test('viewWar exposes causal theater telemetry and own stance without leaking hidden enemy numbers', () => {
  const world = makeWorld(2026, start);
  const user = { id: 'president', email: 'p@example.test' };
  mutate(world, user, { worldId: world.id, type: 'claim', country: 'united-states-of-america', leader: 'President' }, start);
  mutate(world, user, { worldId: world.id, type: 'declareWar', target: 'russia' }, start);
  advanceDiplomacy(world, start, start + hour, () => {});
  mutate(world, user, { worldId: world.id, type: 'setBattleStance', warId: world.wars[0].id, stance: 'bombard' }, start + hour);
  advanceDiplomacy(world, start + hour, start + 5 * hour, () => {});

  const view = viewWorld(world, user).world.wars[0];
  assert.equal(view.ownStance, 'bombard');
  assert.ok(view.theater);
  assert.ok(view.theater.phase?.label);
  assert.ok(view.theater.summary?.length > 10);
  assert.equal(view.theater.domains.air.ratio, undefined, 'Exact domain ratios must not leak');
  assert.equal(view.ratings.russia, undefined, 'Un-reconned enemy ratings remain hidden');
  assert.ok(view.ratings['united-states-of-america']?.armsFactor > 0, 'Own combat drivers are visible');
  assert.equal(view.unitMarkers.russia.deployed, undefined, 'Un-reconned exact enemy counts remain hidden');
  assert.ok(view.unitMarkers.russia.estimated?.troops > 0, 'High-intelligence US receives immediate estimated enemy counts');
  assert.ok(view.unitMarkers.russia.estimateMargin > 0, 'Estimated margin is provided alongside estimates');

  // Verify fleet arrival event recorded after 2+ combat days (5 real hours at 12x = 2.5 battle days)
  const timeline = [view.engagement, ...(view.battles ?? [])].flatMap(b => b?.timeline ?? []);
  assert.ok(timeline.some(e => e.type === 'fleet'), 'Naval arrival should be recorded in battle timeline');
});
