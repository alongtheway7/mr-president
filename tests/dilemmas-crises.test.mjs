// Matters governments answer by themselves, and the crises that reach every country.
import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, viewWorld } from '../src/world.mjs';
import { boost } from '../src/boosts.mjs';
import { CRISES } from '../src/features/crises.mjs';
import { DILEMMAS } from '../src/features/dilemmas.mjs';
import { enableLivingWorld } from '../src/features/living.mjs';

test('every default is mild and every era has matters to decide', () => {
  for (const definition of DILEMMAS) {
    assert.ok(definition.hours >= 8 && definition.hours <= 24, definition.id);
    assert.ok(definition.options.length >= 2 && definition.options.length <= 3, definition.id);
    const fallbacks = definition.options.filter(option => option.fallback);
    assert.equal(fallbacks.length, 1, definition.id);
    const [{ cost, influence, happiness, approval, legislature, treasury = 0, boost: lasting = {} }] = fallbacks;
    assert.ok(!cost && !influence && !happiness && !approval && !legislature, definition.id);
    assert.ok(treasury >= 0 && treasury <= .25, definition.id);
    assert.ok((lasting.days ?? 0) <= 2, definition.id);
    assert.ok(Math.abs(lasting.income ?? 0) <= .02, definition.id);
    assert.ok(Math.abs(lasting.happiness ?? 0) <= 2 && Math.abs(lasting.approval ?? 0) <= 2, definition.id);
  }
  for (let year = 1800; year <= 2100; year += 1) {
    const available = DILEMMAS.filter(({ years: [from, to] }) => year >= from && year <= to);
    assert.ok(available.length >= 3, `${year} offers ${available.length}`);
  }
});

test('a crisis strains every country until it is contained or runs its course', () => {
  const now = Date.UTC(2026, 0, 2);
  const world = makeWorld(2026, now);
  world.id = 'crisis';
  enableLivingWorld(world);
  world.crises.nextAt = now;
  advanceWorld(world, now + 3_600_000);
  assert.equal(world.crises.active.type, 'pandemic');
  assert.ok(boost(world.nations.france, 'happiness') < 0);
  assert.ok(viewWorld(world).world.stories.some(story => story.title === 'Global Pandemic.' && story.why));
  world.crises.active.progress = CRISES.target;
  advanceWorld(world, now + 7_200_000);
  assert.equal(world.crises.active, null);
  assert.equal(world.crises.history[0].contained, true);
  assert.ok(world.nations.france.boosts.crisisRelief && !world.nations.france.boosts.crisisStrain);
});
