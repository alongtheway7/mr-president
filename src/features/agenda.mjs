// Agenda card (3 current objectives with small rewards), guided first session,
// and country selection difficulty rating + one-line starting summary.
import { constitutionOf, ECONOMY_RULES, economyBasis, economyTier, formatDollars, RULES } from '../domestic.mjs';
import { gameTimeAt } from '../clock.mjs';
import { programLevel, PROGRAMS } from '../programs.mjs';

const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));

function percentile(values, target) {
  if (!values.length) return 0.5;
  let below = 0;
  for (const value of values) if (value < target) below++;
  return below / values.length;
}

// Pure helper shared by the client briefing, country search, and tests.
export function countryOverview(nation, nationsList = []) {
  if (!nation) return null;
  const list = Array.isArray(nationsList) ? nationsList : Object.values(nationsList ?? {});
  const strengths = list.map(entry => Number(entry.combatStrength ?? entry.military ?? 0)).filter(Number.isFinite);
  const pops = list.map(entry => Number(entry.population ?? 0)).filter(v => v > 0);
  const strength = Number(nation.combatStrength ?? nation.military ?? 0);
  const pop = Number(nation.population ?? 0);
  const sRank = strengths.length >= 5 ? percentile(strengths, strength) : clamp(strength / 140, 0, 1);
  const pRank = pops.length >= 5 && pop > 0 ? percentile(pops, pop) : clamp(Math.log10(Math.max(10_000, pop)) / 9, 0, 1);
  const tier = economyTier(nation.economy);
  const econBonus = tier === 'Market economy' ? 0.08 : tier === 'Mixed economy' ? 0.04 : tier === 'Agrarian economy' ? -0.06 : 0;
  const techBonus = clamp(((nation.techLevel ?? 30) - 40) / 250, -0.08, 0.12);
  let score = sRank * 0.55 + pRank * 0.35 + econBonus + techBonus;
  if (nation.occupiedBy) score -= 0.45;

  let rating;
  let tierTag;
  if (nation.occupiedBy || score < 0.22) {
    rating = 'Hard';
    tierTag = nation.occupiedBy ? 'Occupied nation' : 'Small nation';
  } else if (score < 0.48) {
    rating = 'Challenging';
    tierTag = 'Developing nation';
  } else if (score < 0.8) {
    rating = 'Moderate';
    tierTag = 'Regional power';
  } else {
    rating = 'Easy';
    tierTag = 'Major power';
  }

  const gov = String(nation.government || 'state').toLowerCase();
  const econ = tier.toLowerCase();
  let summary;
  if (nation.occupiedBy) {
    summary = `Occupied ${gov} under foreign control; restoring sovereignty is the first priority.`;
  } else if (rating === 'Easy') {
    summary = `Major ${gov} with a ${econ} and strong forces ready to shape global affairs.`;
  } else if (rating === 'Moderate') {
    summary = `Regional ${gov} with a ${econ}; balance steady growth with smart alliances.`;
  } else if (rating === 'Challenging') {
    summary = `Smaller ${gov} with a ${econ}; lean on diplomacy and steady development.`;
  } else {
    summary = `Small ${gov} with limited forces and a ${econ}; alliances and patience are essential.`;
  }

  return { rating, tierTag, summary };
}

function stateOf(world, nation) {
  const player = world.players[nation.owner] ??= {};
  if (!player.agenda || player.agenda.nationId !== nation.id) {
    player.agenda = {
      nationId: nation.id,
      claimed: [],
      dismissedGuide: false,
      initialTechCount: nation.knownTech?.length ?? 0,
      initialBuilds: Object.values(nation.builds ?? {}).reduce((sum, count) => sum + count, 0),
    };
  }
  return player.agenda;
}

const hasActiveTrade = (world, id) => Object.values(world.trade ?? {}).some(entry => entry.status === 'active' && entry.countries.includes(id));
const tradeCount = (world, id) => Object.values(world.trade ?? {}).filter(entry => entry.status === 'active' && entry.countries.includes(id)).length;
const hasAlliance = (world, id) => Object.values(world.relations ?? {}).some(pact => pact.status === 'allied' && pact.countries.includes(id));
const hasAnyDiplomacy = (world, id) => Object.values(world.relations ?? {}).some(pact => pact.countries.includes(id) && (pact.status === 'allied' || pact.status === 'proposed')) ||
  Object.values(world.trade ?? {}).some(entry => entry.countries.includes(id)) ||
  (world.cables ?? []).some(cable => cable.from === id);

const GUIDED_OBJECTIVES = [
  {
    id: 'guide-project',
    title: 'Start your first construction project',
    description: 'Open Development and begin building Infrastructure, Factories, or Public services.',
    tab: 'economy',
    reward: { kind: 'influence', amount: 10 },
    check: (world, n, st) => (n.projects?.length ?? 0) > 0 ||
      Object.values(n.builds ?? {}).reduce((sum, count) => sum + count, 0) > st.initialBuilds,
  },
  {
    id: 'guide-research',
    title: 'Launch a research program',
    description: 'Put your research team to work on a technology or national program in Development.',
    tab: 'economy',
    reward: { kind: 'influence', amount: 10 },
    check: (world, n, st) => Boolean(n.research) || (n.knownTech?.length ?? 0) > st.initialTechCount ||
      Object.values(n.programs ?? {}).some(level => level > 0),
  },
  {
    id: 'guide-cabinet',
    title: 'Appoint a cabinet minister',
    description: 'Visit Council and appoint your first minister to gain permanent national bonuses.',
    tab: 'council',
    reward: { kind: 'treasuryDays', amount: 1 },
    check: (world, n) => (n.cabinet?.length ?? 0) > 0,
  },
  {
    id: 'guide-diplomacy',
    title: 'Open diplomatic ties',
    description: 'Select another country on the map and propose trade, an alliance, or send a cable.',
    tab: 'foreign',
    reward: { kind: 'influence', amount: 12 },
    check: (world, n) => hasAnyDiplomacy(world, n.id),
  },
  {
    id: 'guide-intel',
    title: 'Task your intelligence service',
    description: 'Open Intelligence Center and start a capability program or coverage assignment.',
    tab: 'intel',
    reward: { kind: 'influence', amount: 12 },
    check: (world, n) => Boolean(n.intelMission) || (n.intel?.level ?? 1) > 1 || Object.keys(n.intelFiles ?? {}).length > 0,
  },
];

const ONGOING_OBJECTIVES = [
  {
    id: 'agenda-queue',
    title: 'Queue work for while you are away',
    description: 'Add a construction or research job to your queue on the Development desk.',
    tab: 'economy',
    reward: { kind: 'influence', amount: 8 },
    check: (world, n) => (n.queue?.build?.length ?? 0) > 0 || (n.queue?.research?.length ?? 0) > 0,
  },
  {
    id: 'agenda-order',
    title: 'Set a standing order',
    description: 'Enable an automated standing order in Development so your government acts offline.',
    tab: 'economy',
    reward: { kind: 'influence', amount: 10 },
    check: (world, n) => Object.values(n.queue?.orders ?? {}).some(order => order?.on),
  },
  {
    id: 'agenda-law',
    title: 'Pass legislation or issue a decree',
    description: 'Propose a bill or issue a national decree on the Council desk.',
    tab: 'council',
    reward: { kind: 'treasuryDays', amount: 1 },
    check: (world, n) => Boolean(n.bill) || Boolean(n.lastLaw) || Object.keys(n.statutes ?? {}).length > 0,
  },
  {
    id: 'agenda-ally',
    title: 'Form a formal alliance',
    description: 'Secure an alliance with another country to strengthen your diplomatic position.',
    tab: 'foreign',
    reward: { kind: 'influence', amount: 15 },
    check: (world, n) => hasAlliance(world, n.id),
  },
  {
    id: 'agenda-trade',
    title: 'Establish two trade agreements',
    description: 'Active trade partners boost your daily income across the campaign.',
    tab: 'foreign',
    reward: { kind: 'treasuryDays', amount: 1.5 },
    check: (world, n) => tradeCount(world, n.id) >= 2,
  },
  {
    id: 'agenda-happiness',
    title: 'Lift public happiness to 65%',
    description: 'Use public services, popular legislation, or balanced policies to raise morale.',
    tab: 'office',
    reward: { kind: 'influence', amount: 12 },
    check: (world, n) => (n.happiness ?? 0) >= 65,
  },
  {
    id: 'agenda-defense',
    title: 'Raise defense readiness',
    description: 'Complete a Defense project in Development to improve military readiness.',
    tab: 'economy',
    reward: { kind: 'influence', amount: 10 },
    available: (world, n) => (n.defenseLevel ?? 0) < ECONOMY_RULES.maxDefenseLevel,
    check: (world, n) => (n.defenseLevel ?? 0) >= 1,
  },
  {
    id: 'agenda-cabinet-3',
    title: 'Build a three-minister cabinet',
    description: 'Appoint at least three cabinet ministers on the Council desk.',
    tab: 'council',
    reward: { kind: 'treasuryDays', amount: 2 },
    check: (world, n) => (n.cabinet?.length ?? 0) >= 3,
  },
  {
    id: 'agenda-campaign',
    title: 'Register your election candidacy',
    description: 'Declare your candidacy on the Office desk before election day arrives.',
    tab: 'office',
    reward: { kind: 'influence', amount: 10 },
    available: (world, n) => Boolean(n.democratic && n.nextElectionAt),
    check: (world, n) => Boolean(n.candidate),
  },
  {
    id: 'agenda-council-vote',
    title: 'Vote in the World Council',
    description: 'Open the World Council tab and cast your delegation’s vote on the active motion.',
    tab: 'world-council',
    reward: { kind: 'influence', amount: 10 },
    available: world => Boolean(world.council?.active?.status === 'voting'),
    check: (world, n) => Boolean(world.council?.active?.votes?.[n.id]),
  },
  {
    id: 'agenda-trade-first',
    title: 'Sign a trade agreement',
    description: 'Propose a trade agreement in Diplomacy for a lasting +4% income boost.',
    tab: 'foreign',
    reward: { kind: 'influence', amount: 8 },
    available: (world, n) => !hasActiveTrade(world, n.id),
    check: (world, n) => hasActiveTrade(world, n.id),
  },
];

function formatReward(nation, reward) {
  if (reward.kind === 'treasuryDays') {
    const dollars = Math.max(100, Math.round(economyBasis(nation) * reward.amount));
    return { kind: 'treasury', amount: dollars, label: `+${formatDollars(dollars)} treasury` };
  }
  return { kind: 'influence', amount: reward.amount, label: `+${reward.amount} influence` };
}

function visibleObjectives(world, nation, ctx) {
  const st = stateOf(world, nation);
  const claimed = new Set(st.claimed);
  const year = new Date(gameTimeAt(world, ctx.now)).getUTCFullYear();
  const hasResearch = RULES.technologies.some(tech => tech.year <= year && !nation.knownTech?.includes(tech.id)) ||
    PROGRAMS.some(program => programLevel(nation, program.branch) < program.maxLevel);
  const pool = [];

  for (const item of GUIDED_OBJECTIVES) {
    if (claimed.has(item.id)) continue;
    if (item.id === 'guide-research' && !hasResearch && !nation.research) continue;
    pool.push({ ...item, guided: true });
  }
  for (const item of ONGOING_OBJECTIVES) {
    if (claimed.has(item.id)) continue;
    if (item.available && !item.available(world, nation, ctx)) continue;
    pool.push({ ...item, guided: false });
  }

  return pool.slice(0, 3).map(item => ({
    id: item.id,
    title: item.title,
    description: item.description,
    tab: item.tab,
    guided: item.guided,
    done: Boolean(item.check(world, nation, st, ctx)),
    reward: formatReward(nation, item.reward),
  }));
}

export default {
  id: 'agenda',

  actions: {
    claimAgenda(world, nation, action, ctx) {
      const id = String(action.objective ?? '');
      const st = stateOf(world, nation);
      if (st.claimed.includes(id)) throw new Error('That objective reward has already been claimed.');
      const current = visibleObjectives(world, nation, ctx).find(item => item.id === id);
      if (!current) throw new Error('That objective is not on your current agenda.');
      if (!current.done) throw new Error('Complete the objective before claiming its reward.');
      if (current.reward.kind === 'treasury') {
        nation.treasury = Math.round((nation.treasury + current.reward.amount) * 100) / 100;
      } else {
        nation.influence = Math.round((nation.influence + current.reward.amount) * 100) / 100;
      }
      st.claimed.push(id);
    },

    dismissOnboarding(world, nation) {
      stateOf(world, nation).dismissedGuide = true;
    },
  },

  view(world, nation, ctx) {
    if (!nation?.owner) return null;
    const st = stateOf(world, nation);
    const claimed = new Set(st.claimed);
    const guideDone = GUIDED_OBJECTIVES.filter(item => claimed.has(item.id)).length;
    const objectives = visibleObjectives(world, nation, ctx);
    const readyCount = objectives.filter(item => item.done).length;
    const billReview = nation.bill?.stage === 'review' && constitutionOf(nation).executiveReview;
    return {
      objectives,
      readyCount,
      guide: {
        active: !st.dismissedGuide && guideDone < GUIDED_OBJECTIVES.length,
        completed: guideDone,
        total: GUIDED_OBJECTIVES.length,
      },
      urgentBill: billReview,
    };
  },

  claim(world, nation) {
    const player = world.players[nation.owner] ??= {};
    player.agenda = {
      nationId: nation.id,
      claimed: [],
      dismissedGuide: false,
      initialTechCount: nation.knownTech?.length ?? 0,
      initialBuilds: Object.values(nation.builds ?? {}).reduce((sum, count) => sum + count, 0),
    };
  },

  release(world, nation) {
    const player = world.players[nation.owner];
    if (player) delete player.agenda;
  },
};
