import assert from 'node:assert/strict';
import test from 'node:test';
import { contestedFrontFraction, frontControl } from '../src/diplomacy.mjs';
import { watchFormations } from '../src/watch-formations.mjs';

test('formation icons disappear in 10% steps and allies update the visible baseline', () => {
  const markers = {
    home: { committed: { tanks: 380 }, deployed: { tanks: 380 } },
    ally: { committed: { tanks: 200 }, deployed: { tanks: 200 } },
    unknown: { types: ['tanks'] },
  };
  const view = (...ids) => watchFormations(markers, ids)[0];
  assert.equal(view('home').icons, 10);
  markers.home.deployed.tanks = 305;
  assert.equal(view('home').icons, 9);
  markers.home.deployed.tanks = 304;
  assert.equal(view('home').icons, 8);
  assert.equal(view('home', 'ally').committed, 580);
  assert.equal(view('home', 'ally').icons, 9);
  assert.equal(view('home', 'ally', 'unknown').remaining, 504);
  assert.deepEqual(view('home', 'ally', 'unknown').hidden, ['unknown']);
  assert.equal(view('unknown').icons, 0);
  assert.equal(view('unknown').committed, 0);
  markers.home.deployed.tanks = 0;
  assert.equal(view('home').icons, 0);
  assert.equal(view('home').committed, 380);
});

test('the contested front advances smoothly within sectors without changing capture rules', () => {
  const war = { progress: .35 };
  assert.equal(frontControl(war).count, 1);
  assert.ok(Math.abs(contestedFrontFraction(war) - .75) < 1e-10);
  war.progress = .4;
  assert.equal(frontControl(war).count, 2);
  assert.equal(contestedFrontFraction(war), 0);
  war.progress = 0;
  war.defenseProgress = .7;
  assert.equal(frontControl(war).side, 'defenders');
  assert.ok(Math.abs(contestedFrontFraction(war) - .5) < 1e-10);
  war.defenseProgress = .8;
  assert.equal(contestedFrontFraction(war), null);
});
