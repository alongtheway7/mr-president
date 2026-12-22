import mapCatalog from './map-catalog.generated.mjs';
import { isAltered, pieceGeometry } from './borders.mjs';
import { DEFAULT_SECTOR_NAMES, sectorOrder } from './sectors.mjs';

const catalogOf = world => mapCatalog.find(map => map.file === world.map?.file);
const geometryOf = (world, id) => {
  const base = catalogOf(world)?.geometry;
  if (!isAltered(world, id)) return base?.[id];
  // Worked out once for each change of borders.
  const key = `${world.id}|${world.landKey}|${id}`;
  if (!altered.has(key)) {
    if (altered.size > 400) altered.clear();
    altered.set(key, world.lands[id].length ? pieceGeometry(other => base?.[other], world.lands[id]) : undefined);
  }
  return altered.get(key);
};
const altered = new Map();
export const landGeometry = geometryOf;
// What each part of a country was called on the original map, whoever holds it now.
export const partNames = (world, id) => isAltered(world, id) ? world.lands[id].flatMap(([base, sectors]) => sectors.map(sector => catalogOf(world)?.geometry[base]?.names[sector])) : geometryOf(world, id)?.names ?? [];

// Towns by sector: for each, a list of [name, coordinates, nearby, population].
export function landPlaces(world, id) {
  const places = catalogOf(world)?.placesByNation;
  return isAltered(world, id) ? world.lands[id].flatMap(([base, sectors]) => sectors.map(sector => places?.[base]?.[sector] ?? [])) : places?.[id] ?? [];
}

export const sectorName = (world, region, sector) => geometryOf(world, region)?.names[sector] ?? DEFAULT_SECTOR_NAMES[sector] ?? `Sector ${sector + 1}`;

export const sectorCountOf = (world, region) => geometryOf(world, region)?.names?.length ?? DEFAULT_SECTOR_NAMES.length;

// The order in which `advancer` takes the sectors of `target`.
export const frontOrder = (world, target, advancer) => sectorOrder(geometryOf(world, target), geometryOf(world, advancer));

export function regionalBattlePlaces(world, regions) {
  const places = regions.flatMap(region => landPlaces(world, region).flatMap((sectorPlaces, sector) =>
    sectorPlaces.map(([name, coordinates, nearby, population]) => ({
      name, coordinates, region, sector, nearby: Boolean(nearby), population: population || 0,
    }))));
  return [...new Map(places.map(place => [place.coordinates.join(','), place])).values()];
}

export function battlePlace(world, region, sector, number) {
  const nation = world.nations[region];
  const places = landPlaces(world, region)[sector];
  if (!places?.length) {
    const name = nation.historicalName;
    return world.map && name && nation.centroid ? { name: `Battle in ${name}`, location: name, coordinates: nation.centroid } : null;
  }
  const [place, coordinates, nearby] = places[((number || 1) - 1) % places.length];
  return {
    name: nearby ? `Battle near ${place}` : `Battle of ${place}`,
    location: `${nearby ? 'Near ' : ''}${place}, ${nation.name}`,
    coordinates,
  };
}

export function locateLegacyBattle(world, war, battle) {
  if (battle.coordinates || !battle.location) return null;
  // Older saves named a battle only by one of the original west-to-east sectors.
  const sector = DEFAULT_SECTOR_NAMES.findIndex(name => battle.location.startsWith(`${name}, `));
  if (sector < 0) return null;
  const country = battle.location.slice(DEFAULT_SECTOR_NAMES[sector].length + 2);
  const region = [war.attacker, war.defender].find(id => {
    const nation = world.nations[id];
    return nation && [nation.name, nation.historicalName].includes(country);
  });
  return region ? battlePlace(world, region, sector, battle.number) : null;
}
