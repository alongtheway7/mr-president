// Armies seen from above at night: each unit is a cluster of lights that thins as it takes losses.
// The pattern shows what it is, and the age it fights in: ranks, then columns, then trenches, then scattered groups.
export const BATTLE_ERAS = ['early', 'industrial', 'worldwar', 'modern'];
export const battleEra = year => year < 1870 ? 'early' : year < 1914 ? 'industrial' : year < 1950 ? 'worldwar' : 'modern';

const grid = (columns, rows, dx, dy) => Array.from({ length: columns * rows }, (_, index) => [(index % columns - (columns - 1) / 2) * dx, (Math.floor(index / columns) - (rows - 1) / 2) * dy]);
const scatter = (count, radius) => Array.from({ length: count }, (_, index) => {
  // A sunflower pattern: even, but without visible rows.
  const r = radius * Math.sqrt((index + .5) / count);
  const angle = index * 2.399963;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
});
const wedge = (count, dx, dy) => Array.from({ length: count }, (_, index) => {
  const step = Math.ceil(index / 2);
  return [-step * dx, (index % 2 ? 1 : -1) * step * dy];
});

const PLACES = {
  troops: { early: grid(4, 6, 4, 4), industrial: grid(3, 8, 4.5, 3.6), worldwar: grid(2, 12, 6, 2.9), modern: scatter(20, 15) },
  tanks: { early: wedge(9, 3.4, 3.8), industrial: wedge(9, 3.4, 3.8), worldwar: wedge(9, 4.2, 4.4), modern: scatter(8, 14) },
  jets: { early: [], industrial: wedge(3, 7, 7), worldwar: wedge(7, 5, 5), modern: wedge(5, 7, 6) },
  ships: { early: grid(1, 5, 0, 7), industrial: grid(1, 5, 0, 7), worldwar: grid(2, 3, 14, 8), modern: grid(2, 2, 16, 10) },
};
const SHAPE = {
  troops: () => 'M0 -1.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 1 0 0-3z',
  tanks: era => era === 'early' || era === 'industrial' ? 'M2.800 0L-2 2.200V-2.200z' : 'M2.900 0L0 2.300L-2.900 0L0 -2.300z',
  jets: () => 'M4.200 0L-2.600 3.200L-.800 0L-2.600 -3.200z',
  ships: () => 'M5 0L2.500 1.700H-4.500V-1.700H2.500z',
};

// `strength` is the share still standing. The lights that remain are the ones nearest the middle.
export function battleLights(kind, year, strength = 1) {
  const era = battleEra(year);
  const places = PLACES[kind]?.[era] ?? [];
  const lit = strength > 0 ? Math.max(1, Math.round(places.length * Math.min(1, strength))) : 0;
  const order = places.map((place, index) => [Math.hypot(...place), index]).sort((a, b) => a[0] - b[0]).map(([, index]) => index);
  const standing = new Set(order.slice(0, lit));
  return { shape: SHAPE[kind]?.(era) ?? '', lights: places.map(([x, y], index) => ({ x, y, lit: standing.has(index) })) };
}
