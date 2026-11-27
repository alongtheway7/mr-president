// Per-tab advisors for the player's desk (Office, Cabinet & Institutions, Development, Diplomacy, World Council,
// Intelligence Center). Mirrors src/features/war-advisor.mjs: each tab queues up to three next steps, lets the
// player accept or deny them, keeps a timestamped advisor log, and can optionally act after 30 real minutes unanswered.
import {
  constitutionOf, developmentLevel, domesticAction, economyBasis, ECONOMY_RULES, formatDollars,
  projectCost, projectMaxed, researchCost, researchDuration, RULES, techCost,
} from '../domestic.mjs';
import {
  ALLIANCE_OUTREACH_COST, allianceCloseness, canProposeAiTrade, DIPLOMACY_ACTIONS, diplomacyAction, STATECRAFT,
} from '../diplomacy.mjs';
import { DOCTRINE_RULES, NATIONAL_DOCTRINES, programLevel, programName, PROGRAMS } from '../programs.mjs';
import {
  COUNTERINTEL, COVERAGE_MAX, INTEL_AGENCY_FOCUSES, INTEL_CATEGORIES, INTEL_MISSIONS,
  counterIntelligence, hasWarRecon, intelChance, intelCoverage, intelligenceLevel,
  opposingCountries, previewIntelProgram, setIntelAgencyFocus, spyPoints, startIntelMission,
} from '../intelligence.mjs';
import { gameTimeAt } from '../clock.mjs';
import dilemmas, { DILEMMAS } from './dilemmas.mjs';
import council, { COUNCIL, MOTIONS, motionTitle } from './council.mjs';
import crises, { contributionTreasuryCost, CRISES, CRISIS_TYPES } from './crises.mjs';
import treaties, { TREATY_TYPES } from './treaties.mjs';

const HOUR = 3_600_000;

export const DESK_ADVISOR = {
  queue: 3,
  log: 8,
  cooldown: 6 * HOUR,
  autoAfter: HOUR / 2,
};

export const DESK_ADVISOR_TABS = {
  office: {
    id: 'office',
    role: 'Chief of Staff',
    eyebrow: 'YOUR CHIEF OF STAFF',
    idleNote: 'A recommendation left unanswered for 30 real minutes is accepted automatically.',
  },
  council: {
    id: 'council',
    role: 'Cabinet Advisor',
    eyebrow: 'YOUR CABINET ADVISOR',
    idleNote: 'A recommendation left unanswered for 30 real minutes is accepted. Constitutional reforms always wait for you.',
  },
  economy: {
    id: 'economy',
    role: 'Economic Advisor',
    eyebrow: 'YOUR DEVELOPMENT ADVISOR',
    idleNote: 'A recommendation left unanswered for 30 real minutes is accepted automatically.',
  },
  foreign: {
    id: 'foreign',
    role: 'Foreign Minister',
    eyebrow: 'YOUR FOREIGN MINISTER',
    idleNote: 'A recommendation left unanswered for 30 real minutes is accepted. Alliances and war always wait for you.',
  },
  'world-council': {
    id: 'world-council',
    role: 'Council Envoy',
    eyebrow: 'YOUR COUNCIL ENVOY',
    idleNote: 'A recommendation left unanswered for 30 real minutes is accepted automatically.',
  },
  intel: {
    id: 'intel',
    role: 'Intelligence Director',
    eyebrow: 'YOUR INTELLIGENCE DIRECTOR',
    idleNote: 'A recommendation left unanswered for 30 real minutes is accepted automatically.',
  },
};

export const TAB_IDS = Object.keys(DESK_ADVISOR_TABS);

// Decisions with major strategic/diplomatic commitments always wait for the player.
const PLAYER_ONLY = new Set(['accept-alliance']);
// Repeatable actions whose triggering condition can still hold right after accepting cool down instead of re-queuing immediately.
const REPEATABLE_COOLDOWN = new Set(['sway', 'strengthen-ally', 'crisis']);

const suggestion = (kind, key, title, reason, cost, action) => ({ id: `${kind}:${key}`, kind, title, reason, cost, action });
const nameOf = (world, id) => world.nations?.[id]?.name ?? id;
const pairKey = (a, b) => [a, b].sort().join('|');
const activeWarsOf = (world, id) => (world.wars ?? []).filter(w => w.status !== 'ended' && (w.attackers.includes(id) || w.defenders.includes(id)));

function dilemmaCost(nation, days) {
  return Math.round(economyBasis(nation) * (days ?? 0));
}

function scoreDilemmaOption(nation, option) {
  let score = 0;
  if (option.fallback) score -= 5;
  score += (option.happiness ?? 0) * 2 + (option.approval ?? 0) * 2 + (option.legislature ?? 0);
  if (option.boost) {
    const days = option.boost.days ?? 1;
    score += ((option.boost.happiness ?? 0) + (option.boost.approval ?? 0)) * days * 0.4;
    score += ((option.boost.income ?? 0) + (option.boost.research ?? 0)) * 100 * days * 0.3;
  }
  score -= (option.cost ?? 0) * 1.5 + (option.influence ?? 0) * 0.2;
  if (option.treasury) score += option.treasury * 1.2;
  return score;
}

// --- Office (Chief of Staff) ---
function officeRules({ world, nation, now, virtualNow }) {
  const list = [];
  const constitution = nation.constitution ?? constitutionOf(nation);
  if (nation.bill?.stage === 'review' && constitution.executiveReview) {
    list.push(suggestion(
      'sign-bill', nation.bill.id ?? nation.bill.name,
      `Sign ${nation.bill.name} into law`,
      'This bill passed the legislature and is waiting on your desk for signature.',
      'No cost · enacts the law immediately',
      { type: 'sign' },
    ));
  }
  const pending = nation.dilemma;
  if (pending && pending.expiresAt > virtualNow) {
    const def = DILEMMAS.find(entry => entry.id === pending.key);
    if (def) {
      const affordable = def.options.filter(opt =>
        dilemmaCost(nation, opt.cost) <= (nation.treasury ?? 0) && (opt.influence ?? 0) <= (nation.influence ?? 0));
      const pick = affordable.sort((a, b) => scoreDilemmaOption(nation, b) - scoreDilemmaOption(nation, a))[0];
      if (pick) {
        const parts = [];
        const money = dilemmaCost(nation, pick.cost);
        if (money > 0) parts.push(formatDollars(money));
        if (pick.influence) parts.push(`${pick.influence} influence`);
        list.push(suggestion(
          'dilemma', `${pending.id}:${pick.id}`,
          `${def.title}: ${pick.label}`,
          def.body,
          parts.length ? parts.join(' · ') : 'No direct cost',
          { type: 'decideDilemma', dilemma: pending.id, option: pick.id },
        ));
      }
    }
  }
  const termLimited = constitution.us && new Date(gameTimeAt(world, now)).getUTCFullYear() >= 1951 && (nation.terms ?? 0) >= 1;
  if (nation.democratic && nation.nextElectionAt && !nation.candidate && !termLimited && (nation.influence ?? 0) >= RULES.campaignCost) {
    list.push(suggestion(
      'campaign', String(nation.nextElectionAt),
      'Declare candidacy for the next election',
      'Entering the race keeps your government on the ballot when the term ends.',
      `${RULES.campaignCost} influence`,
      { type: 'campaign' },
    ));
  }
  return list;
}

// --- Council (Cabinet & Institutions) ---
function councilRules({ world, nation }) {
  const list = [];
  const atWar = activeWarsOf(world, nation.id).length > 0;
  const roleOrder = atWar
    ? ['defense', 'intelligence', 'finance', 'science', 'diplomacy']
    : ['finance', 'science', 'diplomacy', 'intelligence', 'defense'];
  const hired = new Set((nation.cabinet ?? []).map(entry => entry.role));
  const nextRole = roleOrder
    .map(id => RULES.roles.find(r => r.id === id))
    .find(role => role && !hired.has(role.id) && (nation.influence ?? 0) >= role.cost);
  if (nextRole) {
    list.push(suggestion(
      'hire', nextRole.id,
      `Appoint ${nextRole.name}`,
      `${nextRole.person} — ${nextRole.description}`,
      `${nextRole.cost} influence · small daily cabinet upkeep`,
      { type: 'hire', role: nextRole.id },
    ));
  }
  const decreeCost = !nation.democratic && (nation.legislatureSupport ?? 50) < 40 ? RULES.lowBackingDecreeCost : RULES.proposalCost;
  const policyCost = nation.democratic ? RULES.proposalCost : decreeCost;
  if (!nation.bill && (nation.influence ?? 0) >= policyCost) {
    const statutes = nation.statutes ?? {};
    let pickId = null;
    if (((nation.happiness ?? 55) < 55 || (nation.approval ?? 55) < 55) && !Object.hasOwn(statutes, 'relief')) pickId = 'relief';
    else if (!Object.hasOwn(statutes, 'commerce')) pickId = 'commerce';
    else if ((nation.approval ?? 55) < 68 && !Object.hasOwn(statutes, 'oversight')) pickId = 'oversight';
    const policy = pickId && RULES.policies.find(p => p.id === pickId);
    if (policy) {
      list.push(suggestion(
        'propose', policy.id,
        `${nation.democratic ? 'Propose' : 'Issue decree'}: ${policy.name}`,
        policy.description,
        `${policyCost} influence`,
        { type: 'propose', policy: policy.id },
      ));
    }
  }
  if ((nation.influence ?? 0) >= RULES.swayMin) {
    const needLeg = nation.legislature && (nation.legislatureSupport ?? 100) < 55;
    const needCourt = nation.court && (nation.courtSupport ?? 100) < 50;
    const kind = needLeg ? 'legislature' : needCourt ? 'court' : null;
    if (kind) {
      const spend = Math.max(RULES.swayMin, Math.min(20, RULES.swayMax, Math.floor(nation.influence)));
      const institution = kind === 'legislature' ? nation.legislature : nation.court;
      const backing = Math.round(kind === 'legislature' ? nation.legislatureSupport : nation.courtSupport);
      list.push(suggestion(
        'sway', kind,
        `Build backing in ${institution}`,
        `Backing is at ${backing}%. Stronger institutional support helps pass bills and keeps the government stable.`,
        `${spend} influence`,
        { type: 'sway', kind, spend },
      ));
    }
  }
  return list;
}

// --- Economy (Development) ---
function economyRules({ world, nation, now }) {
  const list = [];
  const atWar = activeWarsOf(world, nation.id).length > 0;
  const reserve = atWar ? economyBasis(nation) * 2 : 0;
  const availableTreasury = Math.max(0, (nation.treasury ?? 0) - reserve);

  if (!(nation.projects ?? []).length) {
    const candidates = RULES.projects.filter(p => !projectMaxed(nation, p) && projectCost(nation, p) <= availableTreasury);
    let pick = null;
    if (atWar) {
      pick = candidates.find(p => p.id === 'factory') ?? candidates.find(p => p.id === 'fortifications');
    }
    if (!pick && (nation.happiness ?? 55) < 55) {
      pick = candidates.find(p => p.id === 'institutions');
    }
    if (!pick) {
      const coreIds = ['infrastructure', 'schools', 'factory', 'institutions'];
      const core = candidates.filter(p => coreIds.includes(p.id))
        .sort((a, b) => developmentLevel(nation, a.id) - developmentLevel(nation, b.id) || projectCost(nation, a) - projectCost(nation, b));
      pick = core[0] ?? candidates[0];
    }
    if (pick) {
      const cost = projectCost(nation, pick);
      list.push(suggestion(
        'invest', pick.id,
        `Build ${pick.name}`,
        pick.description,
        `${formatDollars(cost)} · ${pick.days} game days`,
        { type: 'invest', project: pick.id },
      ));
    }
  }

  if (!nation.research) {
    const year = new Date(gameTimeAt(world, now)).getUTCFullYear();
    const known = new Set(nation.knownTech ?? []);
    const techs = RULES.technologies
      .filter(tech => tech.year <= year && !known.has(tech.id) && techCost(nation, tech) <= availableTreasury)
      .sort((a, b) => techCost(nation, a) - techCost(nation, b));
    const entry = techs[0] ?? PROGRAMS
      .filter(p => programLevel(nation, p.branch) < p.maxLevel && researchCost(nation, p) <= availableTreasury)
      .sort((a, b) => programLevel(nation, a.branch) - programLevel(nation, b.branch) || researchCost(nation, a) - researchCost(nation, b))[0];
    if (entry) {
      const cost = researchCost(nation, entry);
      const title = entry.branch ? `Research ${programName(entry, year)}` : `Research ${entry.name}`;
      const reason = entry.branch ? `Repeatable national program: ${entry.effect}.` : entry.description;
      const days = Math.round(researchDuration(nation, entry) * 10) / 10;
      list.push(suggestion(
        'research', entry.id,
        title,
        reason,
        `${formatDollars(cost)} · ${days} game days`,
        { type: 'research', tech: entry.id },
      ));
    }
  }

  if (!nation.doctrine && (nation.influence ?? 0) >= DOCTRINE_RULES.cost) {
    const eligible = NATIONAL_DOCTRINES.find(d => programLevel(nation, d.branch) >= DOCTRINE_RULES.programLevels);
    if (eligible) {
      list.push(suggestion(
        'doctrine', eligible.id,
        `Adopt ${eligible.name} doctrine`,
        `${eligible.effect}.`,
        `${DOCTRINE_RULES.cost} influence`,
        { type: 'setNationalDoctrine', doctrine: eligible.id },
      ));
    }
  }
  return list;
}

// --- Foreign (Diplomacy) ---
function foreignRules({ world, nation, now }) {
  const list = [];

  // 1. Incoming trade proposals
  const activeTrades = Object.values(world.economicPacts ?? {})
    .filter(t => t.status === 'active' && t.countries?.includes(nation.id)).length;
  if (activeTrades < STATECRAFT.tradeMaxPartners) {
    for (const trade of Object.values(world.economicPacts ?? {})) {
      if (trade.status !== 'proposed' || trade.proposedBy === nation.id || !trade.countries?.includes(nation.id)) continue;
      const otherId = trade.countries.find(id => id !== nation.id);
      if (!otherId || !world.nations[otherId]) continue;
      list.push(suggestion(
        'accept-trade', otherId,
        `Accept trade agreement with ${nameOf(world, otherId)}`,
        `${nameOf(world, otherId)} proposed a bilateral trade pact (+${STATECRAFT.tradeBonusPct}% daily income).`,
        'No cost · boosts daily income',
        { type: 'acceptTrade', target: otherId },
      ));
      break;
    }
  }

  // 2. Incoming treaty proposals
  for (const entry of Object.values(world.treaties ?? {})) {
    if (entry.status !== 'proposed' || entry.proposedBy === nation.id || !entry.countries?.includes(nation.id)) continue;
    if (entry.expiresAt && entry.expiresAt <= now) continue;
    const otherId = entry.countries.find(id => id !== nation.id);
    const def = TREATY_TYPES[entry.type];
    if (!otherId || !def) continue;
    list.push(suggestion(
      'accept-treaty', `${entry.type}:${otherId}`,
      `Accept ${def.name.toLowerCase()} with ${nameOf(world, otherId)}`,
      def.summary,
      'No cost',
      { type: 'acceptTreaty', treatyType: entry.type, target: otherId },
    ));
    break;
  }

  // 3. Incoming alliance proposals (player-only!)
  for (const rel of Object.values(world.relations ?? {})) {
    if (rel.status !== 'proposed' || rel.proposedBy === nation.id || !rel.countries?.includes(nation.id)) continue;
    const otherId = rel.countries.find(id => id !== nation.id);
    if (!otherId || !world.nations[otherId]) continue;
    list.push(suggestion(
      'accept-alliance', otherId,
      `Accept alliance with ${nameOf(world, otherId)}`,
      `${nameOf(world, otherId)} invited you into a mutual alliance. Alliances carry war obligations, so this always waits for you.`,
      'No influence · mutual defense commitment',
      { type: 'acceptAlliance', target: otherId },
    ));
    break;
  }

  // 4. Contribute to an active global crisis
  const crisis = world.crises?.active;
  if (crisis) {
    const def = CRISIS_TYPES[crisis.type];
    const count = crisis.contributions?.[nation.id]?.count ?? 0;
    if (def && count < CRISES.maxContributions) {
      const treasuryCost = contributionTreasuryCost(nation);
      if ((nation.treasury ?? 0) >= treasuryCost * 1.5 && treasuryCost > 0) {
        list.push(suggestion(
          'crisis', `${crisis.id}:treasury`,
          `Fund ${def.title} response`,
          `Emergency funds add +${CRISES.treasuryPoints} points toward containing the crisis and earning shared recovery rewards.`,
          formatDollars(treasuryCost),
          { type: 'crisisContribute', method: 'treasury' },
        ));
      } else if ((nation.influence ?? 0) >= CRISES.influenceCost + 10) {
        list.push(suggestion(
          'crisis', `${crisis.id}:influence`,
          `Coordinate ${def.title} response`,
          `Diplomatic coordination adds +${CRISES.influencePoints} points toward containing the crisis.`,
          `${CRISES.influenceCost} influence`,
          { type: 'crisisContribute', method: 'influence' },
        ));
      }
    }
  }

  // 5. Propose trade agreement with a friendly/neutral AI nation if below 3 active/proposed trade pacts
  const ownTrades = Object.values(world.economicPacts ?? {}).filter(t => t.countries?.includes(nation.id));
  if (ownTrades.length < Math.min(3, STATECRAFT.tradeMaxPartners)) {
    const partner = Object.values(world.nations ?? {})
      .filter(other => canProposeAiTrade(world, nation, other, now))
      .sort((a, b) => {
        const aAlly = world.relations?.[pairKey(nation.id, a.id)]?.status === 'allied' ? 1 : 0;
        const bAlly = world.relations?.[pairKey(nation.id, b.id)]?.status === 'allied' ? 1 : 0;
        return bAlly - aAlly || (b.income ?? 0) - (a.income ?? 0) || a.id.localeCompare(b.id);
      })[0];
    if (partner) {
      list.push(suggestion(
        'propose-trade', partner.id,
        `Propose trade agreement with ${partner.name}`,
        `Opening trade with ${partner.name} adds +${STATECRAFT.tradeBonusPct}% daily income.`,
        'No cost',
        { type: 'proposeTrade', target: partner.id },
      ));
    }
  }

  // 6. Strengthen closest alliance below 85 closeness
  if ((nation.influence ?? 0) >= ALLIANCE_OUTREACH_COST + 10) {
    const allyEntry = Object.values(world.relations ?? {})
      .filter(rel => rel.status === 'allied' && rel.countries?.includes(nation.id))
      .map(rel => ({ rel, closeness: allianceCloseness(world, rel, now) }))
      .filter(entry => entry.closeness < 85)
      .sort((a, b) => a.closeness - b.closeness)[0];
    if (allyEntry) {
      const target = allyEntry.rel.countries.find(id => id !== nation.id);
      if (target && world.nations[target]) {
        list.push(suggestion(
          'strengthen-ally', target,
          `Strengthen alliance with ${nameOf(world, target)}`,
          `Alliance closeness is ${Math.round(allyEntry.closeness)} / 100. Stronger ties improve wartime aid odds.`,
          `${ALLIANCE_OUTREACH_COST} influence`,
          { type: 'strengthenAlliance', target },
        ));
      }
    }
  }

  return list;
}

// --- World Council (Council Envoy) ---
function worldCouncilRules({ world, nation, now }) {
  const list = [];
  const data = council.view?.(world, nation, { now });
  const session = data?.session;
  if (!session?.open || !data?.own) return list;

  const title = motionTitle(session.motion, nameOf(world, session.target));
  const wars = {
    attackers: new Set((world.wars ?? []).filter(w => w.status !== 'ended').flatMap(w => w.attackers)),
    defenders: new Set((world.wars ?? []).filter(w => w.status !== 'ended').flatMap(w => w.defenders)),
  };

  let recommendedVote = 'yes';
  if (session.motion === 'sanctions') {
    if (session.target === nation.id) recommendedVote = 'no';
    else {
      const rel = world.relations?.[pairKey(nation.id, session.target)];
      recommendedVote = rel?.status === 'allied' ? 'no' : 'yes';
    }
  } else if (session.motion === 'arms' && wars.attackers.has(nation.id)) {
    recommendedVote = 'no';
  } else {
    const score = MOTIONS[session.motion]?.interest?.(nation, world.council.session, wars) ?? 0;
    recommendedVote = score >= 0 ? 'yes' : 'no';
  }

  if (!data.own.vote) {
    list.push(suggestion(
      'council-vote', `${session.number}:${recommendedVote}`,
      `Vote ${recommendedVote.toUpperCase()} on ${title}`,
      recommendedVote === 'yes'
        ? `This motion aligns with ${nation.name}’s interests (${MOTIONS[session.motion]?.effect ?? ''}).`
        : `This motion would work against ${nation.name}’s interests right now.`,
      `No influence · casts ${data.own.weight} delegation votes`,
      { type: 'councilVote', vote: recommendedVote, spend: 0 },
    ));
  } else if (data.own.lobbiesLeft > 0 && (nation.influence ?? 0) >= COUNCIL.lobbyCost + 15) {
    const ownVote = data.own.vote;
    const warring = new Set(activeWarsOf(world, nation.id).flatMap(w => [...w.attackers, ...w.defenders]));
    const seat = (data.seats ?? [])
      .filter(s => !s.lobbied && s.stance !== ownVote && !warring.has(s.id))
      .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))[0];
    if (seat) {
      list.push(suggestion(
        'council-lobby', `${session.number}:${seat.id}`,
        `Lobby ${nameOf(world, seat.id)} to vote ${ownVote.toUpperCase()}`,
        `${nameOf(world, seat.id)} holds ${seat.weight} votes and is not yet leaning your way on ${title}.`,
        `${COUNCIL.lobbyCost} influence`,
        { type: 'councilLobby', target: seat.id, stance: ownVote },
      ));
    }
  }

  return list;
}

// --- Intelligence Center (Intelligence Director) ---
function intelRules({ world, nation, virtualNow }) {
  const list = [];
  const points = spyPoints(nation);
  const level = intelligenceLevel(nation);

  // 1. Agency focus at level 10
  if (level >= 10 && !nation.intelAgencyFocus && (nation.intelAgencyFocusReadyAt ?? 0) <= virtualNow) {
    const focus = activeWarsOf(world, nation.id).length ? 'coverage' : 'analysis';
    const def = INTEL_AGENCY_FOCUSES[focus];
    list.push(suggestion(
      'intel-focus', focus,
      `Set agency focus to ${def.name}`,
      def.perk,
      'No cost',
      { type: 'setIntelAgencyFocus', focus },
    ));
  }

  // 2. Active wartime intel coverage or recon
  if (!nation.intelMission) {
    const wars = activeWarsOf(world, nation.id);
    const coverageMission = INTEL_MISSIONS.find(m => m.id === 'coverage');
    if (wars.length && coverageMission && points >= coverageMission.cost) {
      const war = wars[0];
      const enemy = opposingCountries(war, nation.id)[0];
      if (enemy && world.nations[enemy]) {
        const categories = ['troops', 'equipment', 'readiness', 'losses', 'reinforcements'];
        const category = categories.find(cat => intelCoverage(nation, enemy, cat) < COVERAGE_MAX);
        if (category) {
          list.push(suggestion(
            'intel-coverage', `${enemy}:${category}`,
            `Develop ${INTEL_CATEGORIES[category].toLowerCase()} coverage on ${nameOf(world, enemy)}`,
            `Raises wartime ${INTEL_CATEGORIES[category].toLowerCase()} coverage toward ${COVERAGE_MAX}/${COVERAGE_MAX} (${intelChance(nation, coverageMission)}% success).`,
            `${coverageMission.cost} spy points`,
            { type: 'intelMission', mission: 'coverage', target: enemy, category },
          ));
        } else if (!hasWarRecon(war, nation, enemy, virtualNow)) {
          const recon = INTEL_MISSIONS.find(m => m.id === 'recon');
          if (recon && points >= recon.cost) {
            list.push(suggestion(
              'intel-recon', `${war.id}:${enemy}`,
              `Run wartime reconnaissance on ${nameOf(world, enemy)}`,
              `Unlocks exact wartime figures for 7 game days (${intelChance(nation, recon)}% success).`,
              `${recon.cost} spy points`,
              { type: 'intelMission', mission: 'recon', target: enemy, warId: war.id },
            ));
          }
        }
      }
    }

    // 3. Build national intelligence capability when below level 10
    if (level < 10) {
      const programs = INTEL_MISSIONS
        .filter(m => m.gain && points >= m.cost)
        .map(m => ({ mission: m, preview: previewIntelProgram(nation, m) }))
        .filter(({ preview }) => preview.gain > 0)
        .sort((a, b) => b.preview.gain - a.preview.gain || a.mission.cost - b.mission.cost);
      const best = programs[0];
      if (best) {
        list.push(suggestion(
          'intel-program', best.mission.id,
          best.mission.name,
          `Raises national intelligence from Level ${best.preview.level} to ${best.preview.nextLevel} (${best.preview.chance}% success).`,
          `${best.mission.cost} spy points`,
          { type: 'intelMission', mission: best.mission.id },
        ));
      }
    }
  }

  // 4. Counterintelligence during active combat if not on cooldown
  if (points >= COUNTERINTEL.cost + 8) {
    const fightingWars = activeWarsOf(world, nation.id).filter(w => w.fightingSince);
    for (const war of fightingWars) {
      const enemy = opposingCountries(war, nation.id)
        .find(id => world.nations[id] && (war.intelDisruptions?.[id]?.[nation.id]?.readyAt ?? 0) <= virtualNow);
      if (enemy) {
        list.push(suggestion(
          'counter-intel', `${war.id}:${enemy}`,
          `Run counterintelligence against ${nameOf(world, enemy)}`,
          'Disrupts hostile wartime reconnaissance and delays enemy field reports.',
          `${COUNTERINTEL.cost} spy points · lasts ${COUNTERINTEL.days} game days`,
          { type: 'counterIntel', warId: war.id, target: enemy },
        ));
        break;
      }
    }
  }

  return list;
}

const TAB_RULES = {
  office: officeRules,
  council: councilRules,
  economy: economyRules,
  foreign: foreignRules,
  'world-council': worldCouncilRules,
  intel: intelRules,
};

function storeFor(world, nation, create = false) {
  if (!nation?.owner) return null;
  const player = world.players?.[nation.owner];
  let store = player?.deskAdvisors;
  if (store && store.nationId !== nation.id) {
    if (player) delete player.deskAdvisors;
    store = null;
  }
  if (!store && create) {
    const owner = (world.players ??= {})[nation.owner] ??= {};
    store = owner.deskAdvisors = { nationId: nation.id, tabs: {} };
  }
  return store ?? null;
}

function tabStateFor(world, nation, tabId, create = false) {
  const store = storeFor(world, nation, create);
  if (!store) return null;
  if (!store.tabs[tabId] && create) {
    store.tabs[tabId] = { autoSince: null, items: [], denied: {}, log: [] };
  }
  return store.tabs[tabId] ?? null;
}

export function adviseTab(world, nation, tabId, now, virtualNow) {
  const rule = TAB_RULES[tabId];
  if (!rule || !nation?.owner) return [];
  const state = tabStateFor(world, nation, tabId, false);
  const cooldowns = state?.denied ?? {};
  const denied = kind => (cooldowns[kind] ?? 0) > now;
  return rule({ world, nation, now, virtualNow }).filter(item => !denied(item.kind));
}

export function refreshDeskAdvice(world, nation, now, virtualNow) {
  if (!nation?.owner) return;
  for (const tabId of TAB_IDS) {
    const existing = tabStateFor(world, nation, tabId, false);
    const items = adviseTab(world, nation, tabId, now, virtualNow).slice(0, DESK_ADVISOR.queue);
    if (!existing && !items.length) continue;
    const state = existing ?? tabStateFor(world, nation, tabId, true);
    for (const [kind, until] of Object.entries(state.denied)) {
      if (until <= now) delete state.denied[kind];
    }
    state.items = items.map(item => state.items.find(q => q.id === item.id) ?? { ...item, createdAt: now });
  }
}

function autoAt(item, since) {
  return since === null || PLAYER_ONLY.has(item.kind) ? null : Math.max(item.createdAt, since) + DESK_ADVISOR.autoAfter;
}

function record(state, item, result, now, extra = {}) {
  state.log = [{ id: item.id, kind: item.kind, title: item.title, result, at: now, ...extra }, ...state.log].slice(0, DESK_ADVISOR.log);
  state.items = state.items.filter(queued => queued.id !== item.id);
}

const FEATURE_ACTION_HANDLERS = {
  decideDilemma: dilemmas.actions.decideDilemma,
  councilVote: council.actions.councilVote,
  councilLobby: council.actions.councilLobby,
  crisisContribute: crises.actions.crisisContribute,
  acceptTreaty: treaties.actions.acceptTreaty,
};

function runAction(world, nation, action, ctx) {
  if (Object.hasOwn(FEATURE_ACTION_HANDLERS, action.type)) {
    FEATURE_ACTION_HANDLERS[action.type](world, nation, action, ctx);
  } else if (action.type === 'intelMission') {
    startIntelMission(nation, world, action, ctx.virtualNow);
  } else if (action.type === 'setIntelAgencyFocus') {
    setIntelAgencyFocus(nation, action.focus, ctx.virtualNow);
  } else if (action.type === 'counterIntel') {
    counterIntelligence(nation, world, action, ctx.virtualNow);
  } else if (DIPLOMACY_ACTIONS.has(action.type)) {
    diplomacyAction(world, nation, action, ctx.now, ctx.emit, ctx.queueMail);
  } else {
    domesticAction(nation, world, action, ctx.virtualNow, ctx.emit);
  }
}

function carryOut(world, nation, tabId, item, ctx, extra = {}) {
  const state = tabStateFor(world, nation, tabId, true);
  let message = null;
  try {
    runAction(world, nation, { ...item.action }, ctx);
  } catch (error) {
    if (error.name !== 'Error') throw error;
    message = error.message;
  }
  if (message) {
    state.denied[item.kind] = ctx.now + DESK_ADVISOR.cooldown;
    record(state, item, 'failed', ctx.now, { ...extra, message });
  } else {
    if (REPEATABLE_COOLDOWN.has(item.kind)) state.denied[item.kind] = ctx.now + DESK_ADVISOR.cooldown;
    record(state, item, 'accepted', ctx.now, extra);
  }
  refreshDeskAdvice(world, nation, ctx.now, ctx.virtualNow);
}

function actAlone(world, nation, tabId, ctx) {
  const state = tabStateFor(world, nation, tabId, false);
  if (!state || state.autoSince === null) return;
  const waiting = state.items.filter(item => {
    const at = autoAt(item, state.autoSince);
    return at !== null && at <= ctx.now;
  });
  for (const { id } of waiting) {
    const item = state.items.find(entry => entry.id === id);
    if (!item) continue;
    // Re-check that the suggestion is still offered before executing automatically.
    const current = adviseTab(world, nation, tabId, ctx.now, ctx.virtualNow);
    if (current.some(entry => entry.id === item.id)) {
      carryOut(world, nation, tabId, item, ctx, { auto: true });
    } else {
      state.items = state.items.filter(entry => entry.id !== item.id);
    }
  }
}

function queued(world, nation, action) {
  const tabId = action.tab;
  if (!Object.hasOwn(DESK_ADVISOR_TABS, tabId)) throw new Error('Unknown advisor desk.');
  const state = tabStateFor(world, nation, tabId, false);
  const item = state?.items.find(entry => entry.id === action.adviceId);
  if (!item) throw new Error('That advice is out of date. Your advisor has moved on.');
  return { tabId, state, item };
}

export default {
  id: 'deskAdvisors',

  actions: {
    acceptDeskAdvice(world, nation, action, ctx) {
      const { tabId, item } = queued(world, nation, action);
      carryOut(world, nation, tabId, item, ctx);
    },

    denyDeskAdvice(world, nation, action, ctx) {
      const { tabId, state, item } = queued(world, nation, action);
      state.denied[item.kind] = ctx.now + DESK_ADVISOR.cooldown;
      record(state, item, 'denied', ctx.now);
      refreshDeskAdvice(world, nation, ctx.now, ctx.virtualNow);
    },

    deskAdvisorAuto(world, nation, action, ctx) {
      const tabId = action.tab;
      if (!Object.hasOwn(DESK_ADVISOR_TABS, tabId)) throw new Error('Unknown advisor desk.');
      const state = tabStateFor(world, nation, tabId, true);
      if (![true, 'true'].includes(action.enabled)) state.autoSince = null;
      else if (state.autoSince === null) state.autoSince = ctx.now;
    },
  },

  advance(world, ctx) {
    for (const nation of Object.values(world.nations ?? {})) {
      if (!nation.owner) continue;
      refreshDeskAdvice(world, nation, ctx.now, ctx.virtualNow);
      for (const tabId of TAB_IDS) actAlone(world, nation, tabId, ctx);
    }
  },

  view(world, nation) {
    if (!nation?.owner) return null;
    const store = storeFor(world, nation, false);
    const tabs = {};
    for (const tabId of TAB_IDS) {
      const state = store?.tabs?.[tabId];
      const since = state?.autoSince ?? null;
      tabs[tabId] = {
        auto: since !== null,
        items: (state?.items ?? []).map(({ action: _action, ...item }) => {
          const at = autoAt(item, since);
          return at === null ? item : { ...item, autoAt: at };
        }),
        log: state?.log ?? [],
      };
    }
    return { tabs };
  },

  release(world, nation) {
    delete world.players?.[nation.owner]?.deskAdvisors;
  },

  presence(world, user, nation, ctx) {
    if (nation && nation.owner === user.id) refreshDeskAdvice(world, nation, ctx.now, ctx.virtualNow);
  },
};
