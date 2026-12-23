import assert from 'node:assert/strict';
import test from 'node:test';
import { battlePhaseAt } from '../src/diplomacy.mjs';
import { computeCombinedArms } from '../src/battle-units.mjs';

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
