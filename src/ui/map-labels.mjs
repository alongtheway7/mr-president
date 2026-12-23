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
    // How wide the main landmass appears on screen, roughly.
    const size = Math.sqrt(geo.area) * scale * k;
    const text = size < name.length * 8 ? shortCountryName(name) : name;
    const weight = Math.sqrt(geo.area) * (1 + Math.log10(1 + (Number(nation?.population) || 0)) / 6);
    if (size < Math.min(text.length, 14) * 4.2) continue;
    candidates.push({ text, px, py, shape, rank: weight });
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const placed = [];
  const nodes = [];
  for (const item of candidates) {
    const half = item.text.length * 3.4 + 4;
    const box = [item.px - half, item.py - 8, item.px + half, item.py + 8];
    if (placed.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
    placed.push(box);
    const node = svg('g', { class: 'country-name',
      transform: `translate(${item.shape.label[0]} ${item.shape.label[1]}) scale(${1 / k})` });
    const name = svg('text', { y: 4, 'text-anchor': 'middle' });
    name.textContent = item.text;
    node.append(name);
    nodes.push(node);
    if (nodes.length >= MOST_LABELS) break;
  }
  layer.replaceChildren(...nodes);
}
