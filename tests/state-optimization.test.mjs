import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, mutate, referenceVersion, viewReference, viewWorld } from '../src/world.mjs';
import { stripLiveMetricValues } from '../src/ui/store.mjs';

const now = Date.UTC(2026, 10, 22);
const player = { id: 'p1', email: 'p1@example.test' };

test('compact world views strip static historical reference data and reconstruct identically with viewReference', () => {
  const world = makeWorld(2026, now);
  const country = 'united-states-of-america';
  mutate(world, player, { type: 'claim', country, leader: 'Alice', worldId: world.id }, now);

  const full = viewWorld(world, player);
  const compact = viewWorld(world, player, { compact: true, includeOutreach: false });
  const reference = viewReference(world);

  assert.equal(compact.compact, true);
  assert.equal(compact.referenceVersion, referenceVersion(world));
  assert.equal(reference.referenceVersion, compact.referenceVersion);
  assert.equal(compact.publicOutreach, undefined);

  const fullBytes = Buffer.byteLength(JSON.stringify(full));
  const compactBytes = Buffer.byteLength(JSON.stringify(compact));
  assert.ok(compactBytes < fullBytes * 0.5, `expected compact payload (${compactBytes}) to be under 50% of full (${fullBytes})`);

  const compactUs = compact.world.nations.find(n => n.id === country);
  assert.equal(compactUs.historicalEvidence, undefined);
  assert.equal(compactUs.historicalNotes, undefined);

  const hydrated = { ...reference.nations[country], ...compactUs };
  const fullUs = full.world.nations.find(n => n.id === country);
  assert.deepEqual(hydrated.historicalEvidence, fullUs.historicalEvidence);
  assert.equal(hydrated.historicalNotes, fullUs.historicalNotes);
  assert.equal(hydrated.historicalName, fullUs.historicalName);
});

test('stripLiveMetricValues ignores ticking numbers and countdowns while detecting structural changes', () => {
  const first = '<div class="metric"><span>Treasury</span><strong data-live-metric="treasury">$1,200.50</strong></div><span data-countdown="1000">5m 10s</span>';
  const ticked = '<div class="metric"><span>Treasury</span><strong data-live-metric="treasury">$1,245.75</strong></div><span data-countdown="1000">4m 55s</span>';
  const changed = '<div class="metric"><span>Treasury</span><strong data-live-metric="treasury">$1,245.75</strong></div><p>New alert</p><span data-countdown="1000">4m 55s</span>';

  assert.equal(stripLiveMetricValues(first), stripLiveMetricValues(ticked));
  assert.notEqual(stripLiveMetricValues(first), stripLiveMetricValues(changed));
});
