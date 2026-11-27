// The territories (4 sectors for most countries, 50 states for the modern US) and the order in which an advancing
// army takes them. Indices are fixed places on the map; the order depends on where the attack comes from.
import { geoDistance } from 'd3-geo';

export const DEFAULT_SECTOR_NAMES = ['Western sector', 'West-central sector', 'East-central sector', 'Eastern sector'];
const DEFAULT_ORDER = [0, 1, 2, 3];
const DEFAULT_THRESHOLDS = [.2, .4, .6, .8];

export function sectorThresholdsFor(count = 4) {
  if (!count || count === 4) return DEFAULT_THRESHOLDS;
  return Array.from({ length: count }, (_, i) => Number((((i + 1) * 0.98) / count).toFixed(5)));
}

export function sectorUnit(count = 4, plural = true) {
  if (count === 50) return plural ? 'states' : 'state';
  return plural ? 'sectors' : 'sector';
}

// Nearest first: each sector's distance to the closest point on the advancing country's outline.
export function sectorOrder(target, advancer) {
  if (!target?.seeds?.length) return [...DEFAULT_ORDER];
  const indices = target.seeds.map((_, i) => i);
  if (!advancer?.outline?.length) return indices;
  const reach = target.seeds.map(seed => Math.min(...advancer.outline.map(point => geoDistance(seed, point))));
  return indices.sort((a, b) => reach[a] - reach[b] || a - b);
}
