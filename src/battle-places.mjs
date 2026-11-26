import mapCatalog from './map-catalog.generated.mjs';

export const sectorNames = ['Western sector', 'West-central sector', 'East-central sector', 'Eastern sector'];

export function regionalBattlePlaces(world, regions) {
  const catalog = mapCatalog.find(map => map.file === world.map?.file)?.placesByNation;
  const places = regions.flatMap(region => (catalog?.[region] ?? []).flatMap((sectorPlaces, sector) =>
    sectorPlaces.map(([name, coordinates, nearby, population]) => ({
      name, coordinates, region, sector, nearby: Boolean(nearby), population: population || 0,
    }))));
  return [...new Map(places.map(place => [place.coordinates.join(','), place])).values()];
}

export function battlePlace(world, region, sector, number) {
  const nation = world.nations[region];
  const places = mapCatalog.find(map => map.file === world.map?.file)?.placesByNation[region]?.[sector];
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
  const sector = sectorNames.findIndex(name => battle.location.startsWith(`${name}, `));
  if (sector < 0) return null;
  const country = battle.location.slice(sectorNames[sector].length + 2);
  const region = [war.attacker, war.defender].find(id => {
    const nation = world.nations[id];
    return nation && [nation.name, nation.historicalName].includes(country);
  });
  return region ? battlePlace(world, region, sector, battle.number) : null;
}
