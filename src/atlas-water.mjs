// Visual waypoints on the game's projected atlas. This grid only drives sprites.
function neighbors(index, columns, size) {
  const x = index % columns;
  return [
    x > 0 ? index - 1 : -1, x + 1 < columns ? index + 1 : -1,
    index - columns, index + columns < size ? index + columns : -1,
  ];
}

const MIN_SEA = 12;

function waterRegions(water, columns) {
  const seen = new Uint8Array(water.length);
  const queue = new Int32Array(water.length);
  const regions = [];
  for (let tile = 0; tile < water.length; tile++) {
    if (!water[tile] || seen[tile]) continue;
    let tail = 1;
    queue[0] = tile;
    seen[tile] = 1;
    for (let head = 0; head < tail; head++) {
      for (const next of neighbors(queue[head], columns, water.length)) {
        if (next < 0 || !water[next] || seen[next]) continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
    regions.push(queue.slice(0, tail));
  }
  return regions;
}

// With `every`, each stretch of water of a useful size counts, not only the largest. A close view
// often shows seas that connect somewhere out of frame.
export function waterGrid(width, height, rgba, cell = 6, { every = false } = {}) {
  const columns = Math.floor(width / cell);
  const rows = Math.floor(height / cell);
  if (!columns || !rows) return null;
  const water = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const left = column * cell;
      const top = row * cell;
      let clear = true;
      for (let y = top; y < top + cell && clear; y++) {
        for (let x = left; x < left + cell; x++) {
          const offset = (y * width + x) * 4;
          if (rgba[offset] < 254 || rgba[offset + 3] < 254) {
            clear = false;
            break;
          }
        }
      }
      water[row * columns + column] = Number(clear);
    }
  }
  const regions = waterRegions(water, columns);
  const largest = regions.reduce((best, region) => region.length > best.length ? region : best, []);
  const ocean = every ? regions.filter(region => region.length >= MIN_SEA).flatMap(region => [...region]) : largest;
  const allowed = new Uint8Array(water.length);
  const region = new Int32Array(water.length).fill(-1);
  regions.forEach((cells, id) => { for (const index of cells) region[index] = id; });
  for (const index of ocean) allowed[index] = 1;
  return { ocean, allowed, columns, cell, region };
}

function center(grid, index) {
  return [((index % grid.columns) + .5) * grid.cell, (Math.floor(index / grid.columns) + .5) * grid.cell];
}

function nearestWater(grid, point, usable = () => true) {
  let result = -1;
  let closest = Infinity;
  for (const index of grid.ocean) {
    if (!usable(index)) continue;
    const [x, y] = center(grid, index);
    const distance = (x - point[0]) ** 2 + (y - point[1]) ** 2;
    if (distance >= closest) continue;
    closest = distance;
    result = index;
  }
  return result;
}

export function waterRoute(grid, origin, destination) {
  if (!grid?.ocean.length) return null;
  const first = nearestWater(grid, origin);
  const end = nearestWater(grid, destination);
  const previous = new Int32Array(grid.allowed.length).fill(-1);
  const queue = new Int32Array(grid.allowed.length);
  queue[0] = first;
  previous[first] = first;
  let tail = 1;
  for (let head = 0; head < tail && previous[end] < 0; head++) {
    for (const next of neighbors(queue[head], grid.columns, grid.allowed.length)) {
      if (next < 0 || !grid.allowed[next] || previous[next] >= 0) continue;
      previous[next] = queue[head];
      queue[tail++] = next;
    }
  }
  if (previous[end] < 0) return null;
  const points = [center(grid, end)];
  for (let index = end; index !== first;) {
    index = previous[index];
    points.push(center(grid, index));
  }
  return points.reverse();
}

// A fleet's approach to a berth near `target`, entering from the side facing `origin` and keeping
// `spacing` clear of berths already taken.
export function berthRoute(grid, origin, target, taken = [], spacing = 70) {
  if (!grid?.ocean.length) return null;
  const clear = index => taken.every(([x, y]) => {
    const [cx, cy] = center(grid, index);
    return Math.hypot(cx - x, cy - y) >= spacing;
  });
  const berth = nearestWater(grid, target, clear);
  if (berth < 0) return null;
  const entry = nearestWater(grid, origin, index => grid.region[index] === grid.region[berth]);
  return waterRoute(grid, center(grid, entry), center(grid, berth));
}

export function routePosition(route, progress) {
  if (!route?.length) return null;
  const last = route.length - 1;
  const offset = Math.max(0, Math.min(1, progress)) * last;
  const step = Math.floor(offset);
  const start = route[step];
  const finish = route[Math.min(last, step + 1)];
  return start.map((value, i) => value + (finish[i] - value) * (offset - step));
}
