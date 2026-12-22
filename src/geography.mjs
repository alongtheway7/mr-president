// Whether two countries are close enough to skirmish or to threaten one another: a shared border,
// or nearby map centres where borders are not recorded.
export function nearby(left, right) {
  if (Array.isArray(left.neighbors) && Array.isArray(right.neighbors)) {
    return left.neighbors.includes(right.id) || right.neighbors.includes(left.id);
  }
  if (!left.centroid?.every(Number.isFinite) || !right.centroid?.every(Number.isFinite)) return false;
  const rad = Math.PI / 180;
  const [longitude, latitude] = left.centroid.map(coordinate => coordinate * rad);
  const [targetLongitude, targetLatitude] = right.centroid.map(coordinate => coordinate * rad);
  const distance = Math.sin((targetLatitude - latitude) / 2) ** 2 +
    Math.cos(latitude) * Math.cos(targetLatitude) * Math.sin((targetLongitude - longitude) / 2) ** 2;
  return distance <= Math.sin((11 * rad) / 2) ** 2;
}

// Borders do not move, so each world's neighbours are worked out once per load.
const cache = new Map();
export function neighboursOf(world, nation) {
  const key = `${world.map?.file}|${nation.id}`;
  if (!cache.has(key)) cache.set(key, Object.values(world.nations).filter(other => other.id !== nation.id && nearby(nation, other)).map(other => other.id));
  return cache.get(key).map(id => world.nations[id]).filter(Boolean);
}
