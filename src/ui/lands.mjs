// The map as it stands now: the countries of the atlas, less what they have lost, plus those born since.
import { distanceBetween, pieceGeometry, piecePolygons } from '../borders.mjs';
import { clearGeometry, landOutline } from './geometry.mjs';
import { app } from './store.mjs';
import { tones } from './tokens.mjs';

// Rebuilds the land when borders have moved. Returns true if anything changed.
export function applyLands() {
  const { lands, landKey, id: world } = app.state.world ?? {};
  const key = `${app.mapFile}|${lands ? `${world}|${landKey}` : ''}`;
  if (app.landKey === key || !app.base) return false;
  app.landKey = key;
  app.features = new Map(app.base.features);
  app.geometry = new Map(app.base.geometry);
  clearGeometry();
  for (const [id, parts] of Object.entries(lands ?? {})) {
    app.features.delete(id);
    app.geometry.delete(id);
    if (!parts.length) continue;
    const made = pieceGeometry(base => app.base.geometry.get(base), parts);
    if (!made.seeds.length) continue;
    // The name sits on real ground, as near the middle as there is any.
    const middle = [0, 1].map(axis => made.seeds.reduce((sum, seed) => sum + seed[axis], 0) / made.seeds.length);
    const label = made.seeds.reduce((best, seed) => distanceBetween(seed, middle) < distanceBetween(best, middle) ? seed : best);
    const own = app.base.geometry.has(id);
    const tone = own ? app.base.geometry.get(id).tone : ((made.tone ?? 0) + 3) % tones.length;
    app.geometry.set(id, { ...made, tone, label: own && parts.some(([base, sectors]) => base === id && sectors.length === app.base.geometry.get(id).seeds.length) ? app.base.geometry.get(id).label : label });
    const name = app.nations.get(id)?.name ?? id;
    const coordinates = parts.flatMap(([base, sectors]) => {
      const { type, coordinates: polygons } = app.base.features.get(base).geometry;
      const geo = app.base.geometry.get(base);
      const drawn = geo.subdivisions && app.subdivisions.get(geo.subdivisions);
      // Real borders are used where the atlas has them.
      if (drawn) return sectors.flatMap(sector => { const { type: kind, coordinates: rings } = drawn[sector].geometry; return kind === 'Polygon' ? [rings] : rings; });
      return piecePolygons(type === 'Polygon' ? [polygons] : polygons, geo.home, geo.seeds, sectors);
    });
    app.features.set(id, { type: 'Feature', properties: { ...app.base.features.get(id)?.properties, id, name, historicalName: app.base.features.get(id)?.properties.historicalName ?? name, playable: true, centroid: label }, geometry: { type: 'MultiPolygon', coordinates } });
  }
  return true;
}

// What to draw for a country: its ground, and its outline where that is not simply the edge of the ground.
export function drawnLand(id, path) {
  return app.geometry.get(id)?.pieces ? landOutline(id) : { fill: path(app.features.get(id)), edge: null };
}
