// Registry of the systems that move a world. Each module in ./features owns its state and rules, and default-exports:
//   id        string
//   upgrade   (world) => boolean      idempotent seeding for new and running campaigns; true if changed
//   advance   (world, ctx) => void    called for every simulated interval
//
// ctx has now, from, to (real ms), virtualNow, domesticFrom, domesticTo (domestic ms), toReal(domesticMs), days (game days)
// and emit.
import { pruneBoosts } from './boosts.mjs';
import { domesticTime, realDomesticDeadline } from './clock.mjs';
import crises from './features/crises.mjs';
import currents from './features/currents.mjs';
import dilemmas from './features/dilemmas.mjs';
import history from './features/history.mjs';
import living from './features/living.mjs';
import watcher from './features/watcher.mjs';

// Order matters: history and the gods act on what the living world has just done.
const FEATURES = [living, currents, history, watcher, dilemmas, crises];

export function upgradeFeatures(world) {
  if (!world) return false;
  let changed = false;
  for (const feature of FEATURES) changed = Boolean(feature.upgrade?.(world)) || changed;
  return changed;
}

export function advanceFeatures(world, interval) {
  const ctx = { now: interval.to, virtualNow: domesticTime(world, interval.to), toReal: at => realDomesticDeadline(world, at), ...interval };
  for (const nation of Object.values(world.nations)) pruneBoosts(nation, ctx.domesticTo);
  for (const feature of FEATURES) feature.advance?.(world, ctx);
}
