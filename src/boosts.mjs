// Lasting or timed modifiers that features attach to a nation. The core rules read them through boost().
// Stored as nation.boosts[source] = { label, until, income, happiness, ... }. `until` is domestic time or null.
export const BOOST_LIMITS = {
  income: [-0.5, 0.5],        // share added to effective daily income
  happiness: [-20, 20],       // points added to the happiness baseline
  approval: [-20, 20],        // points added to the approval baseline
  influence: [-1, 1.5],       // influence per game day
  research: [-0.3, 0.3],      // share of research time saved
  build: [-0.3, 0.3],         // share of construction time saved
  combat: [-0.2, 0.2],        // share added to combat power
  queueSlots: [0, 4],         // extra build and research queue slots
  counterIntel: [0, 60],      // percentage points against hostile espionage
};

export function setBoost(nation, source, values, { until = null, label = source } = {}) {
  nation.boosts = { ...nation.boosts, [source]: { ...values, until, label } };
}

export function clearBoost(nation, source) {
  if (!nation.boosts || !Object.hasOwn(nation.boosts, source)) return;
  const { [source]: _removed, ...rest } = nation.boosts;
  nation.boosts = rest;
}

export function boost(nation, key) {
  const entries = Object.values(nation?.boosts ?? {});
  if (!entries.length) return 0;
  const total = entries.reduce((sum, entry) => sum + (Number(entry[key]) || 0), 0);
  const [low, high] = BOOST_LIMITS[key] ?? [-Infinity, Infinity];
  return Math.max(low, Math.min(high, total));
}

export function pruneBoosts(nation, domesticNow) {
  for (const [source, entry] of Object.entries(nation.boosts ?? {})) {
    if (entry.until !== null && entry.until <= domesticNow) clearBoost(nation, source);
  }
}
