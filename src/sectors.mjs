// The four sectors of a country, and the order in which an advancing army takes them.
// Sector numbers are fixed places on the map; the order depends on where the attack comes from.
import { geoDistance } from 'd3-geo';

export const DEFAULT_SECTOR_NAMES = ['Western sector', 'West-central sector', 'East-central sector', 'Eastern sector'];
const DEFAULT_ORDER = [0, 1, 2, 3];

// Nearest first: each sector's distance to the closest point on the advancing country's outline.
export function sectorOrder(target, advancer) {
  if (!target?.seeds || !advancer?.outline?.length) return [...DEFAULT_ORDER];
  const reach = target.seeds.map(seed => Math.min(...advancer.outline.map(point => geoDistance(seed, point))));
  return [...DEFAULT_ORDER].sort((a, b) => reach[a] - reach[b] || a - b);
}
