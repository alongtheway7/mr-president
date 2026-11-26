import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routePosition, waterGrid, waterRoute } from '../src/atlas-water.mjs';

test('fleet animation stays on ocean cells around land and leaves an inland destination offshore', () => {
  const width = 8;
  const height = 6;
  const land = new Set(['3,1', '3,2', '3,3', '3,4', '5,4', '6,4', '5,5', '6,5']);
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const position of land) {
    const [x, y] = position.split(',').map(Number);
    pixels[(y * width + x) * 4] = 0;
  }
  const grid = waterGrid(width, height, pixels, 1);
  const route = waterRoute(grid, [1.5, 2.5], [6.5, 4.5]);
  assert.ok(route.length > 2);
  for (let frame = 0; frame <= 100; frame++) {
    const [x, y] = routePosition(route, frame / 100);
    assert.equal(land.has(`${Math.floor(x)},${Math.floor(y)}`), false);
  }
  assert.equal(grid.allowed[Math.floor(route.at(-1)[1]) * grid.columns + Math.floor(route.at(-1)[0])], 1);
  assert.equal(waterRoute(waterGrid(4, 4, new Uint8ClampedArray(64), 1), [0, 0], [3, 3]), null);
});
