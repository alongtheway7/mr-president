import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld as createWorld, mutate, advanceWorld } from '../src/world.mjs';
import { incomeBreakdown, occupiedManpowerBonus, strategicTraits } from '../src/domestic.mjs';
import { declarationBlocker, diplomacyAction, aiPeaceResponse } from '../src/diplomacy.mjs';
import { boost } from '../src/boosts.mjs';
import { CRISES, blocStandings } from '../src/features/crises.mjs';
import { TREATY_RULES, activeTreaty } from '../src/features/treaties.mjs';

const DAY = 86_400_000;
const applyAction = (world, user, action, now) =>
  mutate(world, user, { ...action, worldId: world.id }, now);
const claimNation = (world, user, country, leader, now) =>
  applyAction(world, user, { type: 'claim', country, leader }, now);

function setupWorld(start = 1_700_000_000_000) {
  const world = createWorld(2023, start);
  const byIso = iso => Object.values(world.nations).find(n => n.isoA3 === iso);
  const byName = name => Object.values(world.nations).find(n => n.name === name);
  const us = byIso('USA');
  const uk = byIso('GBR');
  const france = byIso('CAN') ?? byName('France');
  const mexico = byIso('MEX');
  return { world, us, uk, france, mexico, start };
}

test('global crises: strain, alliance bloc contributions, containment rewards, and aftermath', () => {
  const { world, us, uk, start } = setupWorld();
  const u1 = { id: 'u1', name: 'A' };
  const u2 = { id: 'u2', name: 'B' };
  claimNation(world, u1, us.id, 'President A', start);
  claimNation(world, u2, uk.id, 'PM B', start);

  // Ally US and UK so they form an alliance bloc.
  const pair = [us.id, uk.id].sort().join('|');
  world.relations[pair] = { countries: [us.id, uk.id].sort(), status: 'allied', since: start };

  // A new world has a quiet period before its first crisis.
  advanceWorld(world, start + 30_000);
  assert.equal(world.crises.active, null);
  assert.equal(world.crises.nextAt, start + CRISES.firstDelayMs);

  // Bring the first crisis forward, then advance to trigger it.
  world.crises.nextAt = start;
  advanceWorld(world, start + 60_000);
  assert.ok(world.crises.active, 'first global crisis should start');
  assert.ok(boost(us, 'income') < 0, 'active crisis applies global income strain');

  // Give both players ample treasury and influence and contribute until contained.
  us.treasury = 1e12;
  uk.treasury = 1e12;
  us.influence = 80;
  uk.influence = 80;

  applyAction(world, u1, { type: 'crisisContribute', method: 'treasury' }, start + 120_000);
  applyAction(world, u2, { type: 'crisisContribute', method: 'treasury' }, start + 130_000);

  const standings = blocStandings(world, world.crises.active.contributions);
  assert.equal(standings.length, 1, 'allied contributors form a single alliance bloc');
  assert.equal(standings[0].members.length, 2);
  assert.equal(standings[0].points, CRISES.treasuryPoints * 2);

  // Finish containment.
  applyAction(world, u1, { type: 'crisisContribute', method: 'treasury' }, start + 140_000);
  applyAction(world, u2, { type: 'crisisContribute', method: 'treasury' }, start + 150_000);
  applyAction(world, u1, { type: 'crisisContribute', method: 'influence' }, start + 160_000);

  assert.equal(world.crises.active, null, 'crisis resolves immediately once target is reached');
  assert.equal(world.crises.history[0].contained, true);
  assert.ok(world.crises.history[0].winningBloc.members.includes(us.id));
  assert.ok(boost(us, 'income') > 0, 'contained crisis grants recovery + bloc reward boost');
  assert.ok(boost(uk, 'income') > 0, 'allied bloc member also receives bloc reward boost');

  // Next crisis left uncontained should apply lingering aftermath.
  const nextStart = world.crises.nextAt + 60_000;
  us.lastSeen = nextStart + CRISES.activeMs + 60_000;
  uk.lastSeen = nextStart + CRISES.activeMs + 60_000;
  advanceWorld(world, nextStart);
  assert.ok(world.crises.active, 'second crisis starts after cooldown');
  advanceWorld(world, nextStart + CRISES.activeMs + 60_000);
  assert.equal(world.crises.active, null, 'second crisis expires after deadline');
  assert.equal(world.crises.history[0].contained, false);
  assert.ok(boost(us, 'income') < 0, 'uncontained crisis leaves lingering aftermath penalty');
});

test('richer treaties: non-aggression pact, research sharing, and military access', () => {
  const { world, us, uk, france, mexico, start } = setupWorld();
  const u1 = { id: 'u1', name: 'A' };
  const u2 = { id: 'u2', name: 'B' };
  claimNation(world, u1, us.id, 'President A', start);
  claimNation(world, u2, uk.id, 'PM B', start);
  us.influence = 90;
  uk.influence = 90;

  // Non-aggression pact with AI (Mexico) signs immediately and blocks war.
  mexico.happiness = us.happiness;
  delete world.relations[[us.id, mexico.id].sort().join('|')];
  applyAction(world, u1, { type: 'proposeTreaty', target: mexico.id, treatyType: 'non_aggression' }, start + 1000);
  assert.ok(activeTreaty(world, 'non_aggression', us.id, mexico.id, start + 2000));
  const blocked = declarationBlocker(world, us, mexico, start + 2000);
  assert.match(blocked ?? '', /non-aggression/i);

  // Renouncing NAP costs influence and removes the blocker.
  const infBefore = us.influence;
  applyAction(world, u1, { type: 'endTreaty', target: mexico.id, treatyType: 'non_aggression' }, start + 3000);
  assert.equal(us.influence, infBefore - TREATY_RULES.renounceNapCost);
  assert.equal(activeTreaty(world, 'non_aggression', us.id, mexico.id, start + 4000), null);

  // Player-to-player Research Sharing requires acceptance and grants +6% research boost.
  applyAction(world, u1, { type: 'proposeTreaty', target: uk.id, treatyType: 'research_sharing' }, start + 5000);
  assert.equal(activeTreaty(world, 'research_sharing', us.id, uk.id, start + 5000), null);
  applyAction(world, u2, { type: 'acceptTreaty', target: us.id, treatyType: 'research_sharing' }, start + 6000);
  assert.ok(activeTreaty(world, 'research_sharing', us.id, uk.id, start + 6000));
  assert.equal(boost(us, 'research'), TREATY_RULES.researchBonusPerPartner);
  assert.equal(boost(uk, 'research'), TREATY_RULES.researchBonusPerPartner);

  // Military access with neighbor of enemy grants +6% combat boost during war.
  france.happiness = us.happiness;
  delete world.relations[[us.id, france.id].sort().join('|')];
  applyAction(world, u1, { type: 'proposeTreaty', target: france.id, treatyType: 'military_access' }, start + 7000);
  world.wars.push({
    id: 'w-access', attacker: us.id, defender: mexico.id,
    attackers: [us.id], defenders: [mexico.id],
    status: 'active', declaredAt: start + 7000, startsAt: start + 7000,
    progress: 0, defenseProgress: 0, battleDays: 0,
  });
  // Make France a neighbor of Mexico in this test fixture to verify staging check.
  france.neighbors = [...(france.neighbors ?? []), mexico.id];
  advanceWorld(world, start + 70_000);
  assert.equal(boost(us, 'combat'), TREATY_RULES.militaryAccessCombatBonus);
});

test('territory traits and peace options: reparations, DMZ, and puppet states', () => {
  const { world, us, mexico, france, start } = setupWorld();
  const u1 = { id: 'u1', name: 'A' };
  claimNation(world, u1, us.id, 'President A', start);

  // Partial sector holding provides proportional income and manpower bonus.
  const baseBreakdown = incomeBreakdown(us, world);
  mexico.territoryHoldings = [us.id, us.id, null, null];
  const heldBreakdown = incomeBreakdown(us, world);
  assert.ok(heldBreakdown.occupationTribute > baseBreakdown.occupationTribute, 'held sectors yield proportional income');
  assert.ok(occupiedManpowerBonus(us, world) > 0, 'held sectors contribute manpower replenishment bonus');
  assert.ok(strategicTraits(mexico).labels.length > 0, 'territories expose strategic traits');
  delete mexico.territoryHoldings;

  // Test reparations peace clause against AI.
  const repWar = {
    id: 'w-rep', attacker: us.id, defender: mexico.id,
    attackers: [us.id], defenders: [mexico.id],
    status: 'active', declaredAt: start, startsAt: start,
    progress: 0.7, defenseProgress: 0, battleDays: 30,
    support: { [mexico.id]: 20 },
  };
  world.wars.push(repWar);
  assert.equal(aiPeaceResponse(repWar, mexico, { side: 'attackers', count: 0, clause: 'reparations' }).accepted, true);
  diplomacyAction(world, us, { type: 'offerPeace', warId: repWar.id, clause: 'reparations' }, start + 1000, () => {});
  assert.equal(repWar.status, 'ended');
  assert.ok(incomeBreakdown(us, world).reparationsReceived > 0, 'victor receives war reparations');
  assert.ok(incomeBreakdown(mexico, world).reparationsPaid > 0, 'loser pays war reparations');

  // Test DMZ peace clause.
  delete world.relations[[us.id, france.id].sort().join('|')];
  const dmzWar = {
    id: 'w-dmz', attacker: us.id, defender: france.id,
    attackers: [us.id], defenders: [france.id],
    status: 'active', declaredAt: start + 2000, startsAt: start + 2000,
    progress: 0.75, defenseProgress: 0, battleDays: 30,
    support: { [france.id]: 20 },
  };
  world.wars.push(dmzWar);
  diplomacyAction(world, us, { type: 'offerPeace', warId: dmzWar.id, clause: 'dmz' }, start + 3000, () => {});
  assert.equal(dmzWar.status, 'ended');
  assert.equal(boost(france, 'combat'), -0.15, 'DMZ imposes -15% combat power');
  assert.match(declarationBlocker(world, france, us, start + 4000) ?? '', /demilitarised zone/i);

  // Test Puppet state peace clause (requires 2+ sectors).
  const puppetWar = {
    id: 'w-puppet', attacker: us.id, defender: mexico.id,
    attackers: [us.id], defenders: [mexico.id],
    status: 'active', declaredAt: start + 5000, startsAt: start + 5000,
    progress: 0.85, defenseProgress: 0, battleDays: 40,
    support: { [mexico.id]: 10 },
  };
  world.wars.push(puppetWar);
  diplomacyAction(world, us, { type: 'offerPeace', warId: puppetWar.id, clause: 'puppet' }, start + 6000, () => {});
  assert.equal(mexico.puppetOf, us.id, 'loser becomes a puppet state');
  assert.ok(incomeBreakdown(us, world).puppetTribute > 0, 'overlord collects puppet tribute');
  assert.match(declarationBlocker(world, mexico, us, start + 7000) ?? '', /puppet/i);

  // Restoring sovereignty releases puppet state.
  diplomacyAction(world, us, { type: 'releaseOccupied', target: mexico.id }, start + 8000, () => {});
  assert.equal(mexico.puppetOf, undefined);
});
