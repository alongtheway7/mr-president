import assert from 'node:assert/strict';
import test from 'node:test';
import { makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { advanceDiplomacy, allianceCloseness, coalitionAidView, viewPublicOutreach } from '../src/diplomacy.mjs';

const usa = 'united-states-of-america';
const japan = 'japan';
const uk = 'united-kingdom';
const now = Date.UTC(2026, 0, 2);
const hour = 3_600_000;
const player = { id: 'planner', email: 'planner@example.test' };
const ally = { id: 'ally', email: 'ally@example.test' };
const outsider = { id: 'outsider', email: 'outsider@example.test' };
const act = (world, user, type, fields, at = now) => mutate(world, user, { worldId: world.id, type, ...fields }, at);
const pair = (a, b) => [a, b].sort().join('|');

function fixture() {
  const world = makeWorld(2026, now);
  act(world, player, 'claim', { country: usa, leader: 'Planner' });
  act(world, ally, 'claim', { country: uk, leader: 'Ally' });
  act(world, outsider, 'claim', { country: 'italy', leader: 'Observer' });
  world.relations = {};
  // Evenly matched, like-minded countries put the starting alliance score at exactly 50.
  for (const id of [usa, japan]) {
    Object.assign(world.nations[id], { militaryPool: undefined, military: 60, techLevel: 60, democratic: true,
      beliefs: { liberty: 60, equality: 60, tradition: 50, nationalism: 50 } });
  }
  world.nations[usa].happiness = 48;
  world.nations[usa].spyPoints = 40;
  world.nations[japan].happiness = 40;
  const pact = other => (world.relations[pair(usa, other)] = { countries: [usa, other], status: 'allied', since: now });
  const outreach = (at = now) => viewPublicOutreach(world, world.nations[usa], at);
  const target = (id = japan, at = now) => outreach(at).targets.find(entry => entry.id === id);
  return { world, pact, outreach, target };
}

test('outreach quotes the same AI alliance threshold as the actual offer, with campaign choices and duplicate protection', () => {
  const { world, target, outreach } = fixture();
  assert.equal(target().currentScore, 50);
  assert.equal(target().afterScore, 65);
  assert.equal(target().currentAccepted, false);
  assert.equal(target().afterAccepted, true);
  assert.throws(() => act(world, player, 'proposeAlliance', { target: japan }), /declined/i);
  world.nations[japan].happiness = 24;
  assert.equal(target().afterAccepted, false);
  world.nations[japan].happiness = 40;
  act(world, player, 'foreignOutreach', { target: japan, plan: 'delegation' });
  assert.equal(world.nations[usa].spyPoints, 34);
  const campaign = outreach().campaigns.find(entry => entry.target === japan);
  assert.equal(campaign.status, 'active');
  assert.equal(campaign.endsAt, now + 12 * hour);
  assert.throws(() => act(world, player, 'foreignOutreach', { target: japan, plan: 'cultural' }));
  assert.equal(world.nations[usa].spyPoints, 34);
  act(world, player, 'proposeAlliance', { target: japan });
  assert.equal(world.relations[pair(usa, japan)].status, 'allied');
});

test('finished campaigns keep a result, earn lasting goodwill, and remove the temporary boost', () => {
  const { world, target, outreach } = fixture();
  act(world, player, 'foreignOutreach', { target: japan, plan: 'cultural' });
  const end = now + 24 * hour;
  assert.equal(target(japan, end - 1).currentScore, 65);
  advanceDiplomacy(world, now, end, () => {});
  const campaign = outreach(end).campaigns.find(entry => entry.target === japan);
  assert.equal(campaign.status, 'completed');
  assert.ok(campaign.outcome);
  assert.equal(target(japan, end).goodwill, 4);
  assert.equal(target(japan, end).currentScore, 54);
  const nextWeek = end + 7 * 24 * hour / 12;
  assert.ok(target(japan, nextWeek).goodwill < target(japan, end).goodwill);
  assert.equal(viewWorld(world, ally).publicOutreach.campaigns.length, 0);
  assert.equal(viewWorld(world, null).publicOutreach, null);
});

test('saved outreach still boosts the old deadline and does not award new campaign goodwill', () => {
  const { world, target } = fixture();
  world.outreach = { [`${usa}|${japan}`]: now + hour };
  assert.equal(target().currentScore, 65);
  assert.throws(() => act(world, player, 'foreignOutreach', { target: japan, plan: 'cultural' }));
  advanceDiplomacy(world, now, now + hour, () => {});
  assert.equal(target(japan, now + hour).currentScore, 50);
  assert.equal(target(japan, now + hour).goodwill, 0);
});

test('outreach has a goodwill cap and respects existing player-declared rivalries', () => {
  const { world, target } = fixture();
  const countries = [japan, usa];
  world.relations[pair(usa, japan)] = { countries, status: 'rival', historical: true, since: now };
  assert.equal(target().afterAccepted, true);
  world.relations[pair(usa, japan)].rivalBy = [usa];
  assert.match(target().outreachBlocker, /rivalry/i);
  assert.throws(() => act(world, player, 'foreignOutreach', { target: japan, plan: 'delegation' }), /rivalry/i);
  delete world.relations[pair(usa, japan)];

  const interval = 12 * hour;
  for (let start = now; start < now + 3 * interval; start += interval) {
    act(world, player, 'foreignOutreach', { target: japan, plan: 'delegation' }, start);
    advanceDiplomacy(world, start, start + interval, () => {});
  }
  const completedAt = now + 3 * interval;
  assert.equal(target(japan, completedAt).goodwill, 15);
  assert.match(target(japan, completedAt).outreachBlocker, /goodwill is full/i);
});

test('joint AI initiative raises closeness and the preview follows real available aid odds', () => {
  const { world, pact, target } = fixture();
  const alliance = pact(japan);
  const war = { id: 'example', attacker: usa, defender: 'russia', attackers: [usa], defenders: ['russia'], status: 'active' };
  world.wars.push(war);
  const actualOffers = () => coalitionAidView(world, war, usa).coalitionAid.find(entry => entry.id === japan).offers;
  const preview = target();
  const original = allianceCloseness(world, alliance, now);
  assert.equal(preview.closeness, original);
  assert.equal(preview.afterCloseness, original + 8);
  assert.equal(preview.aid[0].warId, 'example');
  assert.ok(preview.aid[0].after > preview.aid[0].before);
  assert.deepEqual(actualOffers(), preview.aid[0].offers.map(({ spend, before }) => ({ spend, chance: before })));
  act(world, player, 'jointOutreach', { target: japan });
  assert.equal(world.nations[usa].spyPoints, 34);
  assert.equal(allianceCloseness(world, alliance, now), preview.afterCloseness);
  assert.equal(target().aid[0].before, preview.aid[0].after);
  assert.deepEqual(actualOffers(), preview.aid[0].offers.map(({ spend, after }) => ({ spend, chance: after })));
});

test('a private player invitation can only be answered by the addressed ally, and charges once on acceptance', () => {
  const { world, pact, outreach } = fixture();
  const alliance = pact(uk);
  const original = allianceCloseness(world, alliance, now);
  act(world, player, 'jointOutreach', { target: uk });
  const [invite] = outreach().invitations;
  assert.equal(invite.status, 'pending');
  assert.equal(world.nations[usa].spyPoints, 40);
  assert.equal(viewWorld(world, ally).publicOutreach.invitations[0].id, invite.id);
  assert.equal(viewWorld(world, outsider).publicOutreach.invitations.length, 0);
  const decision = { target: usa, invitationId: invite.id, accept: true };
  assert.throws(() => act(world, outsider, 'decideJointOutreach', decision));
  act(world, ally, 'decideJointOutreach', decision);
  assert.equal(allianceCloseness(world, alliance, now), original + 8);
  assert.equal(world.nations[usa].spyPoints, 34);
  assert.equal(outreach().invitations[0].status, 'accepted');
  assert.throws(() => act(world, ally, 'decideJointOutreach', decision));
  assert.equal(world.nations[usa].spyPoints, 34);
});

test('neutral player governments receive ordinary alliance proposals and cannot be swayed with an AI campaign', () => {
  const { world, target } = fixture();
  assert.equal(target(uk).player, true);
  assert.equal(target(uk).currentScore, null);
  assert.equal(target(uk).allianceBlocker, null);
  assert.throws(() => act(world, player, 'foreignOutreach', { target: uk, plan: 'cultural' }));
  act(world, player, 'proposeAlliance', { target: uk });
  assert.equal(world.relations[pair(usa, uk)].status, 'proposed');
  assert.equal(world.nations[usa].spyPoints, 40);
});

test('declined, expired, and stale-owner joint invitations cannot change the alliance or spend points', () => {
  const { world, pact, outreach } = fixture();
  const alliance = pact(uk);
  const review = (invite, accept, at = now, user = ally) =>
    act(world, user, 'decideJointOutreach', { target: usa, invitationId: invite.id, accept }, at);
  act(world, player, 'jointOutreach', { target: uk });
  const [declined] = outreach().invitations;
  review(declined, false);
  assert.equal(outreach().invitations[0].status, 'declined');
  assert.throws(() => review(declined, true));

  const nextDay = now + 24 * hour;
  act(world, player, 'jointOutreach', { target: uk }, nextDay);
  const [expired] = outreach(nextDay).invitations;
  assert.equal(outreach(expired.endsAt).invitations[0].status, 'expired');
  assert.throws(() => review(expired, true, expired.endsAt));

  act(world, player, 'jointOutreach', { target: uk }, expired.endsAt);
  const [stale] = outreach(expired.endsAt).invitations;
  const successor = { id: 'successor', email: 'successor@example.test' };
  world.nations[uk].owner = successor.id;
  assert.equal(outreach(expired.endsAt).invitations[0].status, 'unavailable');
  assert.throws(() => review(stale, true, expired.endsAt, successor));
  assert.equal(world.nations[usa].spyPoints, 40);
  assert.equal(alliance.goodwill ?? 0, 0);
});
