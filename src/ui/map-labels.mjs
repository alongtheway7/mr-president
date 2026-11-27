// Country names. Larger and more populous countries are named first; more appear as the map zooms
// in, and no two names overlap.
import { app, svg } from './store.mjs';
import { countryShape } from './geometry.mjs';
import { shortCountryName } from './war-labels.mjs';

const MOST_LABELS = 90;

export function paintCountryLabels() {
  const layer = app.nameLayer;
  if (!layer || !app.projection) return;
  const { k, x, y } = app.transform;
  const [width, height] = app.mapSize;
  if (app.watchView) {
    layer.replaceChildren();
    return;
  }
  const scale = app.projection.scale();
  const candidates = [];
  for (const [id, geo] of app.geometry) {
    const shape = countryShape(id);
    if (!shape) continue;
    const nation = app.nations.get(id);
    const name = nation?.name ?? app.features.get(id)?.properties.historicalName;
    if (!name) continue;
    const px = shape.label[0] * k + x;
    const py = shape.label[1] * k + y;
    if (px < 0 || px > width || py < 0 || py > height) continue;
    const own = id === app.state.nationId;
    const player = Boolean(nation?.owner);
    // How wide the main landmass appears on screen, roughly.
    const size = Math.sqrt(geo.area) * scale * k;
    const text = size < name.length * 8 ? shortCountryName(name) : name;
    const weight = Math.sqrt(geo.area) * (1 + Math.log10(1 + (Number(nation?.population) || 0)) / 6);
    if (!own && !player && size < Math.min(text.length, 14) * 4.2) continue;
    candidates.push({ id, text, px, py, shape, leader: player ? nation.leader : '', rank: (own ? 2e9 : player ? 1e9 : 0) + weight });
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const placed = [];
  const nodes = [];
  for (const item of candidates) {
    const half = Math.max(item.text.length, item.leader.length * 0.85) * 3.4 + 4;
    const box = [item.px - half, item.py - 8, item.px + half, item.py + (item.leader ? 21 : 8)];
    if (placed.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
    placed.push(box);
    const node = svg('g', { class: `country-name${item.id === app.state.nationId ? ' mine' : item.leader ? ' player' : ''}`,
      transform: `translate(${item.shape.label[0]} ${item.shape.label[1]}) scale(${1 / k})` });
    const name = svg('text', { y: 4, 'text-anchor': 'middle' });
    name.textContent = item.text;
    node.append(name);
    if (item.leader) {
      const leader = svg('text', { y: 17, 'text-anchor': 'middle', class: 'country-leader' });
      leader.textContent = item.leader;
      node.append(leader);
    }
    nodes.push(node);
    if (nodes.length >= MOST_LABELS) break;
  }
  layer.replaceChildren(...nodes);
}
