import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFor } from '../src/profiles.mjs';
import { civicModifiers, economyMultiplier, economyTier, initDomestic } from '../src/domestic.mjs';

const now = Date.UTC(2026, 10, 22, 12);
function nationSetup(name, year = 2026) {
  const profile = profileFor(name, year);
  return { n: { ...profile, ...initDomestic(profile, now), id: name.toLowerCase(), name, historicalName: name } };
}

test('historical economy variants map onto active income multiplier tiers', () => {
  assert.equal(economyTier('Social market economy'), 'Mixed economy');
  assert.equal(economyMultiplier('Social market economy'), 1.06);
  assert.equal(economyTier('State-directed market economy'), 'Market economy');
  assert.equal(economyMultiplier('State-directed market economy'), 1.12);
  assert.equal(economyTier('Agrarian estate economy'), 'Agrarian economy');
  assert.equal(economyMultiplier('Agrarian estate economy'), 0.9);
  assert.equal(economyTier('War economy'), 'Planned economy');
  assert.equal(economyMultiplier('War economy'), 1.01);
});

test('civic beliefs and religious policy produce measurable domestic modifiers', () => {
  const { n } = nationSetup('United States of America', 2026);
  n.beliefs = { liberty: 90, equality: 90, tradition: 80, nationalism: 80 };
  n.religionPolicy = 'Secular government';
  const high = civicModifiers(n);
  assert.ok(high.researchSpeed < 1);
  assert.ok(high.influenceBonus > 0);
  assert.ok(high.unrestFactor < 1);
  assert.ok(high.swayBonus > 0);
  assert.ok(high.warRallyBonus > 0);

  n.beliefs.tradition = 10;
  n.religionPolicy = 'Buddhism'; // Mismatches majority Christianity in US 2026
  const mismatched = civicModifiers(n);
  assert.ok(mismatched.swayBonus < high.swayBonus);
  assert.ok(mismatched.unrestFactor > high.unrestFactor);
});
