// Registry for the idle-loop and long-term-goal systems. Each module in ./features owns its state and rules.
//
// A module default-exports any of:
//   id        string, also the key of its slice in the state payload (payload.features[id])
//   actions   { [actionType]: (world, nation, action, ctx) => void }   throw Error to refuse
//   upgrade   (world) => boolean          idempotent seeding for new and running campaigns; true if changed
//   advance   (world, ctx) => void        called for every simulated interval
//   view      (world, nation, ctx) => any  nation is null for visitors; return only what that player may see
//   presence  (world, user, nation, ctx) => void   a signed-in player is here; nation.lastSeen is still the previous visit
//   claim     (world, nation, ctx) => void         a player has just taken office
//   release   (world, nation, ctx) => void         a player is leaving; nation.owner is still set
//
// ctx always has now (real ms), virtualNow (domestic ms) and toReal(domesticMs).
// advance also gets from, to (real), domesticFrom, domesticTo, days (game days), emit and active(nation).
// actions also get user, emit and queueMail. claim and release get emit.
import { pruneBoosts } from './boosts.mjs';
import { domesticTime, realDomesticDeadline } from './clock.mjs';
import protection from './features/protection.mjs';
import reputation from './features/reputation.mjs';
import queues from './features/queues.mjs';
import dilemmas from './features/dilemmas.mjs';
import council from './features/council.mjs';
import espionage from './features/espionage.mjs';
import warAdvisor from './features/war-advisor.mjs';
import deskAdvisors from './features/desk-advisors.mjs';
import legacy from './features/legacy.mjs';
import seasons from './features/seasons.mjs';
import agenda from './features/agenda.mjs';
import notifications from './features/notifications.mjs';
import returnReport from './features/return-report.mjs';
import crises from './features/crises.mjs';
import living from './features/living.mjs';
import currents from './features/currents.mjs';
import watcher from './features/watcher.mjs';
import history from './features/history.mjs';
import treaties from './features/treaties.mjs';

// Order matters in advance: the war advisor sees this interval's spy points and treaties; notifications sees finished
// queues; the return report comes last so that it sees everything else.
export const FEATURES = [living, currents, history, watcher, protection, reputation, queues, dilemmas, council, crises, treaties, espionage, warAdvisor, deskAdvisors, legacy, seasons, agenda, notifications, returnReport];

// Built on first use, because feature modules and the core rules import each other.
let handlers = null;
function actionHandlers() {
  if (handlers) return handlers;
  handlers = new Map();
  for (const feature of FEATURES) {
    for (const [type, handler] of Object.entries(feature.actions ?? {})) {
      if (handlers.has(type)) throw new Error(`Two features handle the ${type} action.`);
      handlers.set(type, handler);
    }
  }
  return handlers;
}

export const isFeatureAction = type => actionHandlers().has(type);

function context(world, now, extra = {}) {
  return { now, virtualNow: domesticTime(world, now), toReal: at => realDomesticDeadline(world, at), ...extra };
}

export function upgradeFeatures(world) {
  if (!world) return false;
  let changed = false;
  for (const feature of FEATURES) changed = Boolean(feature.upgrade?.(world)) || changed;
  return changed;
}

export function advanceFeatures(world, interval) {
  const ctx = context(world, interval.to, interval);
  for (const nation of Object.values(world.nations)) pruneBoosts(nation, ctx.domesticTo);
  for (const feature of FEATURES) feature.advance?.(world, ctx);
}

export function featureAction(world, nation, action, now, extra) {
  actionHandlers().get(action.type)(world, nation, action, context(world, now, extra));
}

export function featureViews(world, nation, now) {
  const ctx = context(world, now);
  return Object.fromEntries(FEATURES.filter(feature => feature.view)
    .map(feature => [feature.id, feature.view(world, nation ?? null, ctx)]));
}

export function featurePresence(world, user, nation, now) {
  const ctx = context(world, now);
  for (const feature of FEATURES) feature.presence?.(world, user, nation, ctx);
}

export function featureClaim(world, nation, now, emit) {
  const ctx = context(world, now, { emit });
  for (const feature of FEATURES) feature.claim?.(world, nation, ctx);
}

export function featureRelease(world, nation, now, emit) {
  const ctx = context(world, now, { emit });
  for (const feature of FEATURES) feature.release?.(world, nation, ctx);
}
