// Research depth: three branches, repeatable national programs and one national doctrine per country.
// Program levels and the doctrine belong to the country, so they stay with it when leaders change.
//
// nation.programs = { economy, military, society } (completed levels), nation.doctrine = id.

export const BRANCHES = Object.freeze([
  { id: 'economy', name: 'Economy', kinds: ['economy'] },
  { id: 'military', name: 'Military', kinds: ['military'] },
  { id: 'society', name: 'Society', kinds: ['health', 'government'] },
]);

// Names follow the era. Each entry is [first year it is used, name].
export const PROGRAMS = Object.freeze([
  { id: 'program-economy', branch: 'economy', incomeDays: 5, maxLevel: 20, effect: '+3% base daily income',
    eras: [[0, 'Workshop and canal program'], [1870, 'Industrial expansion program'], [1945, 'Postwar growth program'], [1991, 'Digital economy program']] },
  { id: 'program-military', branch: 'military', incomeDays: 5, maxLevel: 10, effect: '+2% combat power',
    eras: [[0, 'Drill and arsenal reform'], [1870, 'Mass mobilisation reform'], [1945, 'Cold War modernisation'], [1991, 'Precision forces program']] },
  { id: 'program-society', branch: 'society', incomeDays: 4, maxLevel: 10, effect: '+0.08 daily influence and 3% slower unrest',
    eras: [[0, 'Charity and schooling reform'], [1870, 'Public welfare program'], [1945, 'Welfare state expansion'], [1991, 'Digital public services']] },
]);

// 4 to 12 game days, which is 8 to 24 real hours on the default clock.
export const PROGRAM_RULES = Object.freeze({ costGrowth: 1.15, baseDays: 4, daysPerLevel: 0.5, maxDays: 12, techGain: 1 });

export const DOCTRINE_RULES = Object.freeze({ programLevels: 3, cost: 40 });

export const NATIONAL_DOCTRINES = Object.freeze([
  { id: 'trade', branch: 'economy', name: 'Open trading nation', effect: '+8% daily income, −5% combat power',
    boost: { income: 0.08, combat: -0.05 } },
  { id: 'fortress', branch: 'military', name: 'Fortress state', effect: '+10% combat power, −4% daily income',
    boost: { combat: 0.1, income: -0.04 } },
  { id: 'compact', branch: 'society', name: 'Social compact', effect: '+5 happiness and approval baselines, 8% slower construction',
    boost: { happiness: 5, approval: 5, build: -0.08 } },
]);

export const programFor = id => PROGRAMS.find(entry => entry.id === id) ?? null;
export const doctrineFor = id => NATIONAL_DOCTRINES.find(entry => entry.id === id) ?? null;
export const programLevel = (nation, branch) => nation?.programs?.[branch] ?? 0;
export const programName = (program, year) => program.eras.findLast(([from]) => !(year < from))[1];
export const programDays = level => Math.min(PROGRAM_RULES.maxDays, PROGRAM_RULES.baseDays + level * PROGRAM_RULES.daysPerLevel);

// Completed levels plus the one the research team is working on.
export function programCommitted(nation, program) {
  return programLevel(nation, program.branch) + (nation?.research?.id === program.id ? 1 : 0);
}
