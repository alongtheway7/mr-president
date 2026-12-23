const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));

// Moves the fortunes of a country, within bounds.
export function shiftNation(nation, { prosperity = 0, stability = 0, happiness = 0, approval = 0, legislature = 0, population = 0 }) {
  if (nation.life) {
    nation.life.prosperity = clamp(nation.life.prosperity + prosperity, 2, 98);
    nation.life.stability = clamp(nation.life.stability + stability);
  }
  nation.happiness = clamp(nation.happiness + happiness);
  nation.approval = clamp(nation.approval + approval);
  nation.legislatureSupport = clamp(nation.legislatureSupport + legislature);
  if (population && nation.population > 0) nation.population = Math.max(1, Math.round(nation.population * (1 + population)));
}
