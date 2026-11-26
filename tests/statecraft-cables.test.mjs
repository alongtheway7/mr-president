import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { frontControl, lendLeaseAmount, STATECRAFT } from '../src/diplomacy.mjs';
import { incomeBreakdown } from '../src/domestic.mjs';

const now = Date.UTC(2026, 0, 2);
const hour = 3_600_000;
const p1 = { id: 'p1', email: 'p1@example.test' };
const p2 = { id: 'p2', email: 'p2@example.test' };
const p3 = { id: 'p3', email: 'p3@example.test' };
const run = (world, user, type, fields = {}, at = now) => mutate(world, user, { worldId: world.id, type, ...fields }, at, () => 'pending');

test('diplomatic cables are private, rate-limited, support coalition dispatches, and track unread state', () => {
  const world = makeWorld(2026, now);
  run(world, p1, 'claim', { country: 'united-states-of-america', leader: 'Alice' });
  run(world, p2, 'claim', { country: 'canada', leader: 'Bob' });
  run(world, p3, 'claim', { country: 'france', leader: 'Cara' });

  run(world, p1, 'sendCable', { target: 'canada', message: 'Coordinate northern defense.' }, now);
  assert.throws(() => run(world, p1, 'sendCable', { target: 'canada', message: 'Too fast.' }, now + 2000), /Wait a few seconds/);

  const bobView = viewWorld(world, p2);
  const caraView = viewWorld(world, p3);
  assert.equal(bobView.cables.unread, 1);
  assert.equal(bobView.cables.items[0].message, 'Coordinate northern defense.');
  assert.equal(caraView.cables.items.length, 0);

  run(world, p2, 'readCables', { cableId: bobView.cables.items[0].id }, now + 5000);
  assert.equal(viewWorld(world, p2).cables.unread, 0);

  // Coalition dispatch inside an active war reaches coalition partner only.
  run(world, p1, 'declareWar', { target: 'russia' }, now + 15_000);
  const [war] = world.wars;
  run(world, p2, 'joinWar', { warId: war.id, side: 'attackers' }, now + 16_000);
  run(world, p1, 'sendCable', { warId: war.id, message: 'Hold the western flank.' }, now + 20_000);
  assert.equal(viewWorld(world, p2).cables.unread, 1);
  assert.equal(viewWorld(world, p2).cables.items[0].scope, 'coalition');
  assert.equal(viewWorld(world, p3).cables.items.length, 0);
});

test('trade agreements, sanctions, and wartime lend-lease affect income, replenishment, and diplomacy', () => {
  const world = makeWorld(2026, now);
  run(world, p1, 'claim', { country: 'united-states-of-america', leader: 'Alice' });
  run(world, p2, 'claim', { country: 'canada', leader: 'Bob' });
  const us = world.nations['united-states-of-america'];
  const canada = world.nations.canada;

  const baseIncomeUs = incomeBreakdown(us, world).effective;
  run(world, p1, 'proposeTrade', { target: 'canada' });
  run(world, p2, 'acceptTrade', { target: 'united-states-of-america' });
  assert.ok(incomeBreakdown(us, world).effective > baseIncomeUs, 'trade agreement boosts effective income');

  // Wartime lend-lease transfers treasury and speeds replenishment.
  run(world, p2, 'declareWar', { target: 'russia' });
  const canadaBeforeTreasury = canada.treasury;
  const usBeforeTreasury = us.treasury;
  canada.militaryPool.available.troops -= 1000;
  const troopsBefore = canada.militaryPool.available.troops;
  const shipment = lendLeaseAmount(us, 2);
  assert.equal(shipment, us.economyBasis * 2);
  run(world, p1, 'sendLendLease', { target: 'canada', days: 2 });
  assert.equal(us.treasury, usBeforeTreasury - shipment);
  assert.equal(canada.treasury, canadaBeforeTreasury + shipment);
  assert.equal(viewWorld(world, p2).statecraft.lendLeaseActive, true);
  assert.throws(() => run(world, p1, 'sendLendLease', { target: 'canada', days: 5 }), /3 game days/);
  advanceWorld(world, now + 30_000);
  assert.ok(canada.militaryPool.available.troops > troopsBefore);

  // Sanctions cancel trade and penalize target & sender income.
  run(world, p1, 'breakAlliance', { target: 'canada' }, now + 35_000);
  const beforeSanctionCanada = incomeBreakdown(canada, world).effective;
  run(world, p1, 'imposeSanctions', { target: 'canada' }, now + 36_000);
  assert.ok(incomeBreakdown(canada, world).effective < beforeSanctionCanada);
  assert.equal(viewWorld(world, p1).statecraft.trade.length, 0);
  run(world, p1, 'liftSanctions', { target: 'canada' }, now + 37_000);
  assert.equal(viewWorld(world, p1).statecraft.sanctions.length, 0);
});

test('occupation yields tribute and upkeep, supports sovereignty release, and peace supports partial sectors and notes', () => {
  const world = makeWorld(2026, now);
  run(world, p1, 'claim', { country: 'united-states-of-america', leader: 'Alice' });
  run(world, p2, 'claim', { country: 'mexico', leader: 'Diego' });
  const us = world.nations['united-states-of-america'];
  const mexico = world.nations.mexico;
  delete mexico.shieldUntil; // Mexico is declared on below, so it is not a protected newcomer here.

  const baseIncomeUs = incomeBreakdown(us, world).effective;
  const baseIncomeMx = incomeBreakdown(mexico, world).effective;
  mexico.occupiedBy = us.id;
  assert.ok(incomeBreakdown(us, world).occupationTribute > 0);
  assert.ok(incomeBreakdown(us, world).effective > baseIncomeUs);
  assert.ok(incomeBreakdown(mexico, world).effective < baseIncomeMx);
  assert.equal(viewWorld(world, p1).statecraft.occupied[0].id, 'mexico');

  const approvalBefore = us.approval;
  run(world, p1, 'releaseOccupied', { target: 'mexico' });
  assert.equal(mexico.occupiedBy, undefined);
  assert.ok(us.approval > approvalBefore);

  // Partial sector peace offer + note
  run(world, p1, 'declareWar', { target: 'mexico' }, now + hour);
  const [war] = world.wars;
  delete war.noticePending;
  war.status = 'active';
  war.progress = 0.5; // 2 sectors held
  assert.equal(frontControl(war).count, 2);
  assert.throws(() => run(world, p1, 'offerPeace', { warId: war.id, terms: 'frontline', sectors: 3 }, now + 2 * hour), /between 1 and 2/);
  run(world, p1, 'offerPeace', { warId: war.id, terms: 'frontline', sectors: 1, note: 'Return one sector for peace.' }, now + 2 * hour);
  assert.equal(war.peaceTerms.count, 1);
  assert.equal(war.peaceNote, 'Return one sector for peace.');
  assert.equal(viewWorld(world, p2).cables.items[0].scope, 'peace');

  run(world, p2, 'acceptPeace', { warId: war.id }, now + 3 * hour);
  assert.equal(war.status, 'ended');
  assert.equal(mexico.territoryHoldings.filter(id => id === us.id).length, 1);
});

test('STATECRAFT constants are well-formed', () => {
  assert.deepEqual(STATECRAFT.lendLeaseDays, [2, 5, 10]);
  assert.equal(STATECRAFT.tradeMaxPartners, 5);
});
