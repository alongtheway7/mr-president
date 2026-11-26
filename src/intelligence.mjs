export const INTELLIGENCE = { initial: 6, cap: 60, outreachCost: 6, pressureCost: 8, pressureDays: 5 };
export const INTEL_DAY = 7_200_000;
export const INTEL_CATEGORIES = { troops: 'Troops', equipment: 'Equipment', losses: 'Losses', reinforcements: 'Reinforcements', readiness: 'Readiness' };
export const INTEL_SPY_ASSIGNMENTS = {
  troops: { operation: 'Roll Call', objective: 'Estimate the troops deployed by the rival.', use: 'Check troop strength in the War Room and the opposing coalition’s Watch Battle card.' },
  equipment: { operation: 'Iron Ledger', objective: 'Find out how many tanks, aircraft, and ships the rival still has deployed.', use: 'Check equipment in the opposing coalition’s Watch Battle card and the War Room.' },
  losses: { operation: 'Aftermath', objective: 'Find out what the rival has lost in combat.', use: 'Read confirmed losses in battle reports and Watch Battle as coverage improves.' },
  reinforcements: { operation: 'New Arrivals', objective: 'Report reinforcing formations and ships still on the way.', use: 'See reported reinforcements alongside the rival’s battle figures.' },
  readiness: { operation: 'Readiness Check', objective: 'Assess the rival’s effective power and unit readiness.', use: 'Compare battle power in the War Room and readiness in Watch Battle.' },
  recon: { operation: 'Field Report', objective: 'Investigate all five wartime categories during a temporary assignment.' },
};
export const COVERAGE_MAX = 3;
export const LIVE_INTEL_LEVEL = 7;
export const COUNTERINTEL = { cost: 10, days: 3, cooldown: 7 };
export const INTEL_MISSIONS = [
  { id: 'training', name: 'Train intelligence analysts', cost: 6, days: 3, gain: 1, chance: 85 },
  { id: 'liaison', name: 'Build diplomatic contacts', cost: 9, days: 5, gain: 2, chance: 75 },
  { id: 'network', name: 'Expand the intelligence network', cost: 13, days: 7, gain: 3, chance: 65 },
  { id: 'recon', name: 'Reconnaissance report', cost: 8, days: 2, gain: 0, chance: 65 },
  { id: 'coverage', name: 'Develop rival coverage', cost: 8, days: 2, gain: 0, chance: 80 },
];
export const INTEL_PROGRAMS = {
  training: { maxCompletions: 3, perk: 'Narrows estimated report margins by up to 2 percentage points.' },
  liaison: { maxCompletions: 3, perk: 'Improves coverage mission odds by up to 4 percentage points and shortens those missions by 0.15 game days.' },
  network: { maxCompletions: 3, perk: 'Shortens counterintelligence delays against your reports by 0.25 game days.' },
};
export const INTEL_FOCUS_COOLDOWN_DAYS = 7;
export const INTEL_AGENCY_FOCUSES = {
  analysis: { name: 'Analysis', perk: 'Reduces estimated report error by 5 percentage points with a 4% minimum error margin.' },
  coverage: { name: 'Foreign Coverage', perk: 'Improves coverage mission odds by up to 8 percentage points and shortens those missions by half a game day.' },
  counterintelligence: { name: 'Counterintelligence', perk: 'Shortens counterintelligence delays against your reports by 0.75 game days.' },
};

export const intelligenceLevel = nation => nation.intelligenceLevel ?? 0;
export const intelCoverage = (nation, target, category) => nation.intelFiles?.[target]?.coverage?.[category] ?? 0;
export const hasIntelAdvisor = nation => nation?.cabinet?.some(member => member.role === 'intelligence') ?? false;
const activeFocus = (nation, focus) => intelligenceLevel(nation) >= 10 && nation.intelAgencyFocus === focus;
const completedPrograms = (nation, id) => Math.min(INTEL_PROGRAMS[id].maxCompletions, nation.intelPrograms?.[id] ?? 0);

export function seedNationalIntelligence(world) {
  if (!world || world.intelSeeded) return false;
  for (const nation of Object.values(world.nations)) {
    const year = world.startYear;
    const major = ['USA', 'GBR', 'FRA', 'RUS', 'SUN', 'CHN'].includes(nation.isoA3) ||
      ['united-states', 'united-states-of-america'].includes(nation.id);
    const baseline = year < 1870 ? 1 : year < 1914 ? 2 : year < 1945 ? (major ? 4 : 2)
      : year < 1990 ? (major ? 6 : 3) : major ? 8 : Math.min(6, 3 + Math.floor((nation.techLevel ?? 0) / 25));
    nation.intelligenceLevel = Math.min(10, baseline + intelligenceLevel(nation));
  }
  world.intelSeeded = true;
  return true;
}

export function spyRate(nation) {
  return Math.min(5, 1 + Math.floor(((nation.military ?? 0) + (nation.techLevel ?? 0)) / 45)) + intelligenceLevel(nation);
}

export function spyPoints(nation) {
  return nation.spyPoints ?? INTELLIGENCE.initial;
}

export function intelChance(nation, mission) {
  const coverageBonus = mission.id === 'coverage' ? completedPrograms(nation, 'liaison') * 4
    + (activeFocus(nation, 'coverage') ? 8 : 0) : 0;
  return Math.min(95, mission.chance + intelligenceLevel(nation) * 2 + (hasIntelAdvisor(nation) ? 10 : 0) + coverageBonus);
}

export function intelMissionDays(nation, mission) {
  if (mission.id !== 'coverage') return mission.days;
  const reduction = completedPrograms(nation, 'liaison') * .15 + (activeFocus(nation, 'coverage') ? .5 : 0);
  return Math.max(1, Math.round((mission.days - reduction) * 100) / 100);
}

export function intelEstimateMargin(nation, coverage = 0) {
  const analysis = activeFocus(nation, 'analysis');
  return Math.max(analysis ? .04 : .07, .48 - intelligenceLevel(nation) * .035 - coverage * .035
    - (hasIntelAdvisor(nation) ? .06 : 0) - completedPrograms(nation, 'training') * .02 - (analysis ? .05 : 0));
}

export function previewIntelProgram(nation, mission) {
  const program = INTEL_PROGRAMS[mission.id];
  if (!program) return null;
  const level = intelligenceLevel(nation);
  const nextLevel = Math.min(10, level + mission.gain);
  const gain = nextLevel - level;
  const completions = completedPrograms(nation, mission.id);
  const nextCompletions = gain ? Math.min(program.maxCompletions, completions + 1) : completions;
  return { level, nextLevel, rate: spyRate(nation), nextRate: spyRate({ ...nation, intelligenceLevel: nextLevel }),
    gain, completions, nextCompletions, perkApplied: nextCompletions > completions,
    reachesLiveIntel: level < LIVE_INTEL_LEVEL && nextLevel >= LIVE_INTEL_LEVEL, capped: gain < mission.gain, chance: intelChance(nation, mission) };
}

export function setIntelAgencyFocus(nation, focus, now) {
  if (intelligenceLevel(nation) < 10) throw new Error('Reach Intelligence Level 10 to select an agency focus.');
  if (typeof focus !== 'string' || !Object.hasOwn(INTEL_AGENCY_FOCUSES, focus)) throw new Error('Choose an agency focus.');
  if (nation.intelAgencyFocus === focus) return;
  if ((nation.intelAgencyFocusReadyAt ?? 0) > now) throw new Error('Your agency focus is still on cooldown.');
  nation.intelAgencyFocus = focus;
  nation.intelAgencyFocusReadyAt = now + INTEL_FOCUS_COOLDOWN_DAYS * INTEL_DAY;
}

export function opposingCountries(war, id) {
  return war.attackers.includes(id) ? war.defenders : war.defenders.includes(id) ? war.attackers : [];
}

export function startIntelMission(nation, world, action, now) {
  const mission = INTEL_MISSIONS.find(item => item.id === action.mission);
  if (!mission) throw new Error('Choose an intelligence mission.');
  if (nation.intelMission) throw new Error('An intelligence mission is already underway.');
  if (mission.gain && intelligenceLevel(nation) >= 10) throw new Error('Intelligence is already at level 10.');
  if (mission.id === 'recon') {
    const war = world.wars.find(entry => entry.id === action.warId && entry.status !== 'ended');
    if (!war || !opposingCountries(war, nation.id).includes(action.target)) throw new Error('Choose an enemy in your current war.');
  }
  if (mission.id === 'coverage') {
    if (!Object.hasOwn(world.nations, action.target) || action.target === nation.id ||
        !Object.hasOwn(INTEL_CATEGORIES, action.category)) throw new Error('Choose a rival and a coverage category.');
    if (intelCoverage(nation, action.target, action.category) >= COVERAGE_MAX) throw new Error('That file already has mature coverage.');
  }
  if (spyPoints(nation) < mission.cost) throw new Error(`You need ${mission.cost} spy points.`);
  nation.spyPoints = spyPoints(nation) - mission.cost;
  const assignment = mission.id === 'coverage' ? INTEL_SPY_ASSIGNMENTS[action.category]
    : mission.id === 'recon' ? INTEL_SPY_ASSIGNMENTS.recon : null;
  nation.intelMission = { id: mission.id, name: assignment ? `Operation ${assignment.operation}` : mission.name,
    endsAt: now + INTEL_DAY * intelMissionDays(nation, mission),
    chance: intelChance(nation, mission), warId: mission.id === 'recon' ? action.warId : null,
    target: ['recon', 'coverage'].includes(mission.id) ? action.target : null,
    ...(mission.id === 'coverage' ? { category: action.category } : {}) };
}

export function finishIntelMission(nation, world, now) {
  const job = nation.intelMission;
  if (!job || now < job.endsAt) return;
  nation.intelMission = null;
  const mission = INTEL_MISSIONS.find(item => item.id === job.id);
  if (!mission) return;
  const success = Math.random() * 100 < job.chance;
  const assignment = mission.id === 'coverage' ? INTEL_SPY_ASSIGNMENTS[job.category]
    : mission.id === 'recon' ? INTEL_SPY_ASSIGNMENTS.recon : null;
  const target = world.nations[job.target]?.name;
  const debrief = assignment && target ? `Operation ${assignment.operation} · ${target}` : '';
  let message = debrief ? `${debrief}. Your team returned without a reliable report. The spent spy points are gone.`
    : `${mission.name} failed. The spent spy points are gone.`;
  if (mission.gain) {
    const plan = previewIntelProgram(nation, mission);
    if (success) {
      nation.intelligenceLevel = plan.nextLevel;
      if (plan.perkApplied) (nation.intelPrograms ??= {})[mission.id] = plan.nextCompletions;
      const unlocked = plan.reachesLiveIntel ? liveIntelMilestone(nation, world) : '';
      const focus = plan.level < 10 && plan.nextLevel === 10 ? ' An agency focus is now available.' : '';
      const perk = plan.perkApplied ? ` Program bonus earned. ${INTEL_PROGRAMS[mission.id].perk}` : '';
      message = `${mission.name} succeeded. Gained ${plan.gain} intelligence ${plan.gain === 1 ? 'level' : 'levels'}. Level ${plan.nextLevel}/10. Spy income is ${plan.nextRate} per active game day.${perk}${unlocked}${focus}`;
    } else {
      message = `${mission.name} fell short. No levels or program bonus earned. Level ${plan.level}/10. Spy income is ${plan.rate} per active game day. The spent spy points are gone.`;
    }
  } else if (success && mission.id === 'coverage') {
    const files = nation.intelFiles ??= {};
    const file = files[job.target] ??= { coverage: {} };
    const level = Math.min(COVERAGE_MAX, intelCoverage(nation, job.target, job.category) + 1);
    file.coverage[job.category] = level;
    message = `${debrief}. Your spies returned with a report. ${INTEL_CATEGORIES[job.category]} coverage reached ${level}/${COVERAGE_MAX}.`;
  } else if (success && mission.id === 'recon') {
    const war = world.wars.find(entry => entry.id === job.warId && entry.status !== 'ended');
    if (war && opposingCountries(war, nation.id).includes(job.target)) {
      war.recon ??= {};
      war.recon[nation.id] ??= {};
      war.recon[nation.id][job.target] = job.endsAt + INTEL_DAY * 7;
      message = `${debrief}. Your team filed a reconnaissance report. Exact figures are available for seven game days.`;
    } else message = `${debrief || 'Reconnaissance'}. Your team returned after the target left the war.`;
  }
  nation.lastIntelResult = message;
}

function liveIntelMilestone(nation, world) {
  const names = Object.entries(nation.intelFiles ?? {}).flatMap(([id, file]) => {
    const categories = Object.entries(INTEL_CATEGORIES).filter(([category]) => file.coverage?.[category] >= COVERAGE_MAX)
      .map(([, name]) => name.toLowerCase());
    return categories.length && world.nations[id] ? [`${world.nations[id].name} (${categories.join(', ')})`] : [];
  });
  if (!names.length) return ' Level 7 unlocks live wartime figures for files with mature coverage.';
  const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return ` Mature files now qualify for live wartime figures: ${names.slice(0, 3).join(', ')}${more}.`;
}

export function intelDisruption(war, nation, target, now) {
  const event = war.intelDisruptions?.[nation.id]?.[target];
  return event?.until > now ? event : null;
}

export function hasWarRecon(war, nation, target, now) {
  return Boolean(nation && opposingCountries(war, nation.id).includes(target) &&
    !intelDisruption(war, nation, target, now) && (war.recon?.[nation.id]?.[target] ?? 0) > now);
}

export function canReadWarIntel(war, nation, target, category, now) {
  return Boolean(nation && (nation.id === target || hasWarRecon(war, nation, target, now) ||
    (war.status !== 'ended' && opposingCountries(war, nation.id).includes(target) &&
      !intelDisruption(war, nation, target, now) && intelligenceLevel(nation) >= LIVE_INTEL_LEVEL &&
      intelCoverage(nation, target, category) >= COVERAGE_MAX)));
}

export function counterIntelligence(nation, world, action, now) {
  const war = world.wars.find(entry => entry.id === action.warId && entry.status !== 'ended' && entry.fightingSince);
  if (!war || !opposingCountries(war, nation.id).includes(action.target) || !Object.hasOwn(world.nations, action.target)) {
    throw new Error('Choose an opponent in active combat.');
  }
  const previous = war.intelDisruptions?.[action.target]?.[nation.id];
  if (previous?.readyAt > now) throw new Error('Counterintelligence is still on cooldown against this opponent.');
  if (spyPoints(nation) < COUNTERINTEL.cost) throw new Error(`You need ${COUNTERINTEL.cost} spy points.`);
  nation.spyPoints = spyPoints(nation) - COUNTERINTEL.cost;
  const observer = (war.intelDisruptions ??= {})[action.target] ??= {};
  const target = world.nations[action.target];
  const reduction = completedPrograms(target, 'network') * .25 + (activeFocus(target, 'counterintelligence') ? .75 : 0);
  const days = Math.max(1.5, COUNTERINTEL.days - reduction);
  observer[nation.id] = { until: now + days * INTEL_DAY, readyAt: now + COUNTERINTEL.cooldown * INTEL_DAY };
}

function estimate(actual, error) {
  const swing = (Math.random() * 2 - 1) * error;
  return Math.max(0, Math.round(actual + swing * Math.max(1, actual)));
}

export function publishWeeklyIntelligence(world, virtualNow, realNow) {
  for (const war of world.wars) {
    if (war.status === 'ended') continue;
    war.weekly ??= {};
    for (const id of [...war.attackers, ...war.defenders]) {
      const nation = world.nations[id];
      if (!nation?.owner) continue;
      const record = war.weekly[id];
      if (!record) {
        war.weekly[id] = { nextAt: virtualNow + 7 * INTEL_DAY };
        continue;
      }
      if (virtualNow < record.nextAt) continue;
      const margin = intelEstimateMargin(nation);
      const estimates = {};
      for (const enemy of opposingCountries(war, id)) {
        estimates[enemy] = { estimatedPower: war.ratings?.[enemy] ? estimate(war.ratings[enemy].power, margin) : null,
          estimatedCasualties: estimate(war.casualties?.[enemy] ?? 0, margin) };
      }
      war.weekly[id] = { at: realNow, nextAt: virtualNow + 7 * INTEL_DAY, estimates, margin };
    }
  }
}
