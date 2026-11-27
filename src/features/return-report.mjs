// "While you were away": a ledger of what happens to a player's country between visits, turned into a report
// after a real absence and kept until the player dismisses it. War losses stay in the war briefings.
import { constitutionOf, economyBasis, incomeBreakdown, projectCost, projectMaxed, researchCost, RULES } from '../domestic.mjs';
import { gameTimeAt } from '../clock.mjs';
import { programLevel, PROGRAMS } from '../programs.mjs';
import { dilemmaTitle } from './dilemmas.mjs';

export const RETURN_ABSENCE = 30 * 60_000;
export const REPORT_LIMITS = { done: 12, events: 8, threats: 8 };

const round = value => Math.round((Number(value) || 0) * 100) / 100;
const escapePattern = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Everything the ledger needs to compare a later visit with this one.
function startWatch(world, nation, from) {
  return {
    nationId: nation.id, from, newsId: world.sequence, earned: 0,
    treasury: round(nation.treasury), happiness: round(nation.happiness), approval: round(nation.approval),
    influence: round(nation.influence), done: [], events: [], threats: [], omitted: 0,
  };
}

function categoryOf({ kind, message }, name) {
  // Battles and war outcomes belong to the war briefing.
  if (['battle', 'victory', 'world', 'announcement'].includes(kind)) return null;
  if (['construction', 'research', 'reform'].includes(kind) || (kind === 'law' && message.includes(' enacted the '))) return 'done';
  if (['war', 'impeachment', 'revolution'].includes(kind) || message.includes('vote of no confidence against') ||
    [`sanctions on ${name}`, `named ${name} a rival`, `ended its alliance with ${name}`].some(text => message.includes(text))) return 'threats';
  return 'events';
}

function trim(report) {
  for (const [key, limit] of Object.entries(REPORT_LIMITS)) {
    const extra = report[key].length - limit;
    if (extra > 0) {
      report[key] = report[key].slice(extra);
      report.omitted += extra;
    }
  }
  return report;
}

// The shared wire only keeps recent dispatches, so a country's own are copied while its leader is away.
function collect(world, nation, watch) {
  const entries = world.news.filter(entry => entry.id > watch.newsId);
  watch.newsId = world.sequence;
  if (!entries.length) return;
  // "Sudan" must not match news about "South Sudan".
  const longer = Object.values(world.nations).map(other => other.name)
    .filter(name => name !== nation.name && name.includes(nation.name));
  const own = new RegExp(`(?<!\\p{L})${escapePattern(nation.name)}(?!\\p{L})`, 'u');
  for (const entry of entries.reverse()) {
    if (!own.test(longer.reduce((text, name) => text.replaceAll(name, ' '), entry.message))) continue;
    const category = categoryOf(entry, nation.name);
    if (category) watch[category].push({ message: entry.message, at: entry.at });
  }
  trim(watch);
}

function buildReport(nation, watch, now) {
  const change = key => [watch[key], round(nation[key])];
  return {
    id: `${nation.id}:${now}`, nationId: nation.id, from: watch.from, to: now, away: now - watch.from,
    earned: round(watch.earned), treasury: change('treasury'), happiness: change('happiness'),
    approval: change('approval'), influence: change('influence'),
    done: watch.done, events: watch.events, threats: watch.threats, omitted: watch.omitted,
  };
}

// A report that was never dismissed absorbs the next one.
function merge(earlier, later) {
  if (earlier?.nationId !== later.nationId) return later;
  const joined = Object.fromEntries(Object.keys(REPORT_LIMITS).map(key => [key, [...earlier[key], ...later[key]]]));
  const span = key => [earlier[key][0], later[key][1]];
  return trim({
    ...later, ...joined, from: earlier.from, away: earlier.away + later.away,
    earned: round(earlier.earned + later.earned), omitted: earlier.omitted + later.omitted,
    treasury: span('treasury'), happiness: span('happiness'), approval: span('approval'), influence: span('influence'),
  });
}

const activeWars = (world, nation) => world.wars.filter(war => war.status !== 'ended' &&
  (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)));

// Standing dangers, read at view time so that they disappear once dealt with.
function currentThreats(world, nation) {
  const threats = [];
  const name = id => world.nations[id]?.name ?? id;
  for (const war of activeWars(world, nation)) {
    const foes = (war.attackers.includes(nation.id) ? war.defenders : war.attackers).map(name).join(', ');
    threats.push(war.status === 'warning' ? `War with ${foes} has been declared and combat has not yet begun.` : `Your country is at war with ${foes}.`);
  }
  if (nation.occupiedBy) threats.push(`${name(nation.occupiedBy)} occupies your country.`);
  const coalition = world.coalitions?.[nation.id];
  if (coalition) threats.push(`A coalition stands against you: ${coalition.members.map(name).join(', ')}.`);
  const sanctions = Object.values(world.sanctions ?? {}).filter(entry => entry.to === nation.id);
  if (sanctions.length) threats.push(`Sanctions in force from ${sanctions.map(entry => name(entry.from)).join(', ')}.`);
  if (nation.impeachment) threats.push('Impeachment proceedings are under way.');
  if (nation.confidenceMotion) threats.push('A vote of no confidence is pending.');
  if ((nation.coupDays ?? 0) >= 2) threats.push('Elite factions are close to moving against you.');
  if (nation.unrestDays >= 6) threats.push('Public unrest is building.');
  if (incomeBreakdown(nation, world).net < 0) threats.push('The treasury is losing money every game day.');
  else if (nation.treasury < economyBasis(nation) * .5) threats.push('The treasury is nearly empty.');
  return threats;
}

function suggestions(world, nation, ctx) {
  const list = [];
  const add = (tab, text) => list.push({ tab, text });
  const wars = activeWars(world, nation);
  const constitution = constitutionOf(nation);
  const year = new Date(gameTimeAt(world, ctx.now)).getUTCFullYear();
  if (nation.dilemma?.expiresAt > ctx.virtualNow) add('office', `Answer “${dilemmaTitle(nation.dilemma.key)}” before the window closes.`);
  if (nation.bill?.stage === 'review' && constitution.executiveReview) add('office', `Sign or veto the ${nation.bill.name}.`);
  if (nation.impeachment || nation.confidenceMotion) add('council', 'Rally institutional backing before the vote.');
  if (wars.length) add('war-room', 'Review your fronts, tactical orders and public support.');
  if (nation.democratic && nation.nextElectionAt && !nation.candidate && nation.influence >= RULES.campaignCost &&
    nation.nextElectionAt - ctx.virtualNow < 24 * 7_200_000) add('office', 'Declare your candidacy for the coming election.');
  const free = RULES.projects.filter(project => !nation.projects.some(item => item.id === project.id) &&
    nation.treasury >= projectCost(nation, project) &&
    !projectMaxed(nation, project));
  if (nation.happiness < 45 && nation.projects.length < 2 && free.some(project => project.id === 'services')) {
    add('economy', 'Fund public services to lift a discontented public.');
  } else if (nation.projects.length < 2 && free.length) add('economy', 'Start a construction project in your free slot.');
  const researchable = [...RULES.technologies.filter(tech => tech.year <= year && !nation.knownTech.includes(tech.id)),
    ...PROGRAMS.filter(program => programLevel(nation, program.branch) < program.maxLevel)];
  if (!nation.research && researchable.some(entry => nation.treasury >= researchCost(nation, entry))) {
    add('economy', 'Give your research team a new project.');
  }
  const role = RULES.roles.find(item => !nation.cabinet.some(member => member.role === item.id));
  if (role && nation.influence >= role.cost + 20) add('council', `Appoint a ${role.name} to your cabinet.`);
  if (!Object.values(world.relations).some(pact => pact.status === 'allied' && pact.countries.includes(nation.id))) {
    add('foreign', 'Look for an ally.');
  }
  add('intel', 'Check what your intelligence service knows about your neighbors.');
  add('foreign', 'Read your cables and review relations.');
  add('economy', 'Plan your next investments.');
  return list.slice(0, 3);
}

export default {
  id: 'returnReport',

  actions: {
    dismissReturnReport(world, nation, action) {
      const player = world.players[nation.owner];
      if (player?.returnReport?.nationId !== nation.id) throw new Error('There is no return report to dismiss.');
      if (action.report !== player.returnReport.id) throw new Error('A newer return report has arrived. Refresh your office.');
      delete player.returnReport;
    },
  },

  advance(world, ctx) {
    for (const nation of Object.values(world.nations)) {
      if (!nation.owner) continue;
      const player = world.players[nation.owner] ??= {};
      if (player.returnWatch?.nationId !== nation.id) {
        player.returnWatch = startWatch(world, nation, ctx.to);
        continue;
      }
      collect(world, nation, player.returnWatch);
      player.returnWatch.earned += incomeBreakdown(nation, world).net * ctx.days;
    }
  },

  presence(world, user, nation, ctx) {
    if (!nation || nation.owner !== user.id) return;
    const player = world.players[user.id] ??= {};
    const watch = player.returnWatch?.nationId === nation.id ? player.returnWatch : null;
    if (watch && ctx.now < watch.from) return;
    // The watch starts later than the last visit only for countries that were already away when it was introduced.
    if (watch && nation.lastSeen > 0 && ctx.now - Math.max(nation.lastSeen, watch.from) >= RETURN_ABSENCE) {
      collect(world, nation, watch);
      player.returnReport = merge(player.returnReport, buildReport(nation, watch, ctx.now));
    }
    player.returnWatch = startWatch(world, nation, ctx.now);
  },

  view(world, nation, ctx) {
    const report = nation?.owner && world.players[nation.owner]?.returnReport;
    if (!report || report.nationId !== nation.id) return null;
    const { nationId: _nationId, ...visible } = report;
    return { ...visible, standing: currentThreats(world, nation), next: suggestions(world, nation, ctx) };
  },

  claim(world, nation, ctx) {
    const player = world.players[nation.owner] ??= {};
    delete player.returnReport;
    player.returnWatch = startWatch(world, nation, ctx.now);
  },

  release(world, nation) {
    const player = world.players[nation.owner];
    if (!player) return;
    delete player.returnReport;
    delete player.returnWatch;
  },
};
