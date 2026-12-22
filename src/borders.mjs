// Which land belongs to whom once borders have moved. Land is counted in the sectors that wars are fought over, so a
// breakaway country or a union is still made of pieces that every other rule understands. Shared with the browser.
//
// world.lands = { nationId: [[baseId, [sector, …]], …] }   only for countries whose land has changed; [] for one that is gone
// world.landVersion counts the changes; world.landKey names the arrangement they led to.

export const landOf = (world, id, count) => world.lands?.[id] ?? [[id, Array.from({ length: count }, (_, index) => index)]];
export const isAltered = (world, id) => Boolean(world.lands && Object.hasOwn(world.lands, id));

const near = (a, b) => {
  const turn = Math.abs(a[0] - b[0]);
  return Math.hypot(Math.min(turn, 360 - turn) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), a[1] - b[1]);
};
export const nearestSeed = (point, seeds) => seeds.reduce((best, seed, index) => near(point, seed) < near(point, seeds[best]) ? index : best, 0);
export const distanceBetween = near;

// The seeds, names and outline of land made of pieces of the original countries.
export function pieceGeometry(baseOf, parts) {
  const made = { seeds: [], names: [], outline: [], cities: [], area: 0, pieces: [] };
  const several = parts.length > 1;
  for (const [base, sectors] of parts) {
    const geo = baseOf(base);
    if (!geo) continue;
    const taken = new Set(sectors);
    const whole = sectors.length === geo.seeds.length;
    for (const sector of sectors) {
      made.seeds.push(geo.seeds[sector]);
      made.names.push(several ? `${geo.names[sector]} (${base.replaceAll('-', ' ').replace(/\b\p{L}/gu, letter => letter.toUpperCase())})` : geo.names[sector]);
      made.pieces.push([base, sector]);
    }
    const inside = point => whole || taken.has(nearestSeed(point, geo.seeds));
    made.outline.push(...(geo.outline ?? []).filter(inside), ...sectors.map(sector => geo.seeds[sector]));
    made.cities.push(...(geo.cities ?? []).filter(inside));
    made.area += (geo.area ?? 0) * sectors.length / geo.seeds.length;
    made.tone ??= geo.tone;
  }
  return made;
}

// Straight cuts between neighbouring seeds, in longitude and latitude.
function clip(ring, seed, other) {
  const normal = [other[0] - seed[0], other[1] - seed[1]];
  const limit = normal[0] * (seed[0] + other[0]) / 2 + normal[1] * (seed[1] + other[1]) / 2;
  const kept = [];
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    const da = a[0] * normal[0] + a[1] * normal[1] - limit;
    const db = b[0] * normal[0] + b[1] * normal[1] - limit;
    if (da <= 0) kept.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return kept.length > 2 ? kept : null;
}

// The polygons of some sectors of one original country. `home` lists the polygons that are divided; islands go whole.
export function piecePolygons(polygons, home, seeds, sectors) {
  if (sectors.length === seeds.length) return polygons;
  const mainland = new Set(home);
  const wanted = new Set(sectors);
  return polygons.flatMap((polygon, index) => {
    if (!mainland.has(index)) return wanted.has(nearestSeed(polygon[0][0], seeds)) ? [polygon] : [];
    return sectors.flatMap(sector => {
      let rings = polygon;
      for (let other = 0; other < seeds.length; other += 1) if (other !== sector) rings = rings.map(ring => ring && clip(ring, seeds[sector], seeds[other]));
      const [outer, ...holes] = rings;
      return outer ? [[outer, ...holes.filter(Boolean)].map(ring => [...ring, ring[0]])] : [];
    });
  });
}
