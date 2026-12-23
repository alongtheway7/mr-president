import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFor } from '../src/profiles.mjs';
import { advanceDomestic, initDomestic } from '../src/domestic.mjs';

const REAL_DAY = 7_200_000;
const now = Date.UTC(2026, 10, 22, 21);

function setup(name) {
  const profile = profileFor(name, 1800);
  const n = { ...profile, ...initDomestic(profile, now), id: name.toLowerCase(), name, historicalName: name };
  const world = { startYear: 1800, startedAt: now };
  const events = [];
  return { n, events, tick: (from, to, active) => advanceDomestic(n, world, from, to, active, (kind, message) => events.push({ kind, message })) };
}

test('an autonomous AI investment is queued only while the world is active', () => {
  const { n, tick, events } = setup('France');
  n.treasury = n.income * 100;
  tick(now, now + REAL_DAY, false);
  assert.equal(n.projects.length, 0);
  tick(now + REAL_DAY, now + 2 * REAL_DAY, true);
  assert.equal(n.projects.length, 1);
  tick(now + 2 * REAL_DAY, now + 8 * REAL_DAY, false);
  assert.equal(n.projects.length, 0);
  assert.equal(events.length, 0);
});
