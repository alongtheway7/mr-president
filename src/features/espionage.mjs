// Cold-war operations against player governments that are not at war with you, and the defense against them.
// A sponsor's operation, cooldowns and debriefs live on world.players[sponsor]; the shared limits on a target live on
// world.players[target]. Neither is ever sent to anyone else, so only a caught operation names its sponsor.
import { boost, clearBoost, setBoost } from '../boosts.mjs';
import { hasIntelAdvisor, INTEL_DAY, INTELLIGENCE, intelligenceLevel, spyPoints } from '../intelligence.mjs';
import { endShield, isShielded } from './protection.mjs';

const HOUR = 3_600_000;
export const ESPIONAGE = {
  missionDays: 1, // game days in the field
  pairHours: 48, // before one player may target the same leader again
  windowHours: 24, perWindow: 2, // operations against one leader, shared by all sponsors
  repeatHours: 48, // before the same kind of operation may target a leader again, whoever runs it
  absentHours: 48, // leaders away this long cannot be targeted
  approvalFloor: 35,
  delayDays: 1.5,
  moodDays: 12,
  campaignDays: 30, // election interference opens this many game days before polling day
  caughtInfluence: 15, caughtApproval: 4,
  alertDays: 12,
};
export const OPERATIONS = {
  sabotage: { name: 'Sabotage', cost: 18, chance: 60,
    description: `Delays one construction project by ${ESPIONAGE.delayDays} game days. A project can only be delayed once.` },
  propaganda: { name: 'Propaganda', cost: 16, chance: 65,
    description: `Cuts approval by up to 6 and holds its baseline 4 lower for ${ESPIONAGE.moodDays} game days.` },
  election: { name: 'Election interference', cost: 24, chance: 50,
    description: `In the last ${ESPIONAGE.campaignDays} game days of a campaign, cuts approval by up to 8 and holds its baseline 6 lower until the vote. Once per election.` },
};
export const ALERTS = {
  guarded: { name: 'Guarded', cost: 8, defense: 12, detection: 20 },
  maximum: { name: 'Maximum alert', cost: 18, defense: 25, detection: 35 },
};
const MOOD = {
  propaganda: { source: 'espionagePropaganda', label: 'Hostile propaganda', drop: 6, baseline: 4 },
  election: { source: 'espionageElection', label: 'Election interference', drop: 8, baseline: 6 },
};
// One message for every limit that would otherwise reveal what others have been doing, or when a leader was last seen.
const UNAVAILABLE = 'That government cannot be targeted right now.';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const own = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);
const alertOf = (nation, virtualNow) => nation.counterAlert?.until > virtualNow ? ALERTS[nation.counterAlert.level] : null;
const desk = (world, userId) => (world.players[userId] ??= {}).espionage ??= {};

export function successChance(sponsor, target, plan, virtualNow) {
  return clamp(Math.round(OPERATIONS[plan].chance + 5 * (intelligenceLevel(sponsor) - intelligenceLevel(target)) +
    (hasIntelAdvisor(sponsor) ? 8 : 0) - (hasIntelAdvisor(target) ? 8 : 0) - boost(target, 'counterIntel') -
    (alertOf(target, virtualNow)?.defense ?? 0)), 5, 85);
}

export function detectionChance(sponsor, target, success, virtualNow) {
  const focus = intelligenceLevel(target) >= 10 && target.intelAgencyFocus === 'counterintelligence';
  return clamp(Math.round(25 + 4 * (intelligenceLevel(target) - intelligenceLevel(sponsor)) + boost(target, 'counterIntel') / 2 +
    (alertOf(target, virtualNow)?.detection ?? 0) + (focus ? 10 : 0) + (success ? 0 : 20)), 5, 90);
}

const campaigning = (nation, virtualNow) => Boolean(nation.democratic && nation.nextElectionAt > virtualNow + ESPIONAGE.missionDays * INTEL_DAY &&
  nation.nextElectionAt - virtualNow <= ESPIONAGE.campaignDays * INTEL_DAY);
const atWar = (world, left, right) => world.wars.some(war => war.status !== 'ended' &&
  ((war.attackers.includes(left) && war.defenders.includes(right)) || (war.defenders.includes(left) && war.attackers.includes(right))));
const absent = (nation, now) => now - nation.lastSeen > ESPIONAGE.absentHours * HOUR;

// Rules that must hold both when an operation is ordered and when it is carried out.
function standingBlocker(world, nation, other, now) {
  if (!other.owner || other.owner === nation.owner) return 'Choose a country led by another player.';
  if (atWar(world, nation.id, other.id)) return 'You are at war with this country. Use wartime intelligence instead.';
  if (world.relations[[nation.id, other.id].sort().join('|')]?.status === 'allied') return 'End the alliance before running operations against this country.';
  if (isShielded(world, other, now)) return 'This leader is under new-leader protection.';
  return null;
}

function operationBlocker(world, nation, other, plan, ctx) {
  const standing = standingBlocker(world, nation, other, ctx.now);
  if (standing) return standing;
  if (world.players[nation.owner]?.espionage?.ready?.[other.owner] > ctx.now) return 'Your network there needs time to recover.';
  if (plan === 'election' && !campaigning(other, ctx.virtualNow)) return 'No election campaign is open to interference there.';
  const record = world.players[other.owner]?.espionage;
  const hits = record?.hits ?? [];
  const limited = hits.filter(hit => hit.at > ctx.now - ESPIONAGE.windowHours * HOUR).length >= ESPIONAGE.perWindow ||
    hits.some(hit => hit.plan === plan && hit.at > ctx.now - ESPIONAGE.repeatHours * HOUR) ||
    (plan === 'election' && record?.election === other.nextElectionAt);
  return limited || absent(other, ctx.now) ? UNAVAILABLE : null;
}

function spend(nation, cost) {
  if (spyPoints(nation) < cost) throw new Error(`You need ${cost} spy points.`);
  nation.spyPoints = spyPoints(nation) - cost;
}

function launch(world, nation, action, ctx) {
  if (!own(OPERATIONS, action.plan)) throw new Error('Choose a covert operation.');
  if (!own(world.nations, action.target)) throw new Error('Choose a country led by another player.');
  const plan = action.plan;
  const other = world.nations[action.target];
  const sponsor = desk(world, nation.owner);
  if (sponsor.mission) throw new Error('You already have an operation in the field.');
  const blocked = operationBlocker(world, nation, other, plan, ctx);
  if (blocked) throw new Error(blocked);
  spend(nation, OPERATIONS[plan].cost);
  endShield(world, nation, ctx.now);
  sponsor.mission = {
    plan, nation: nation.id, target: other.id, targetOwner: other.owner, startedAt: ctx.now,
    endsAt: ctx.virtualNow + ESPIONAGE.missionDays * INTEL_DAY,
    ...(plan === 'election' ? { election: other.nextElectionAt } : {}),
  };
  const recent = Object.entries(sponsor.ready ?? {}).filter(([, until]) => until > ctx.now);
  sponsor.ready = { ...Object.fromEntries(recent), [other.owner]: ctx.now + ESPIONAGE.pairHours * HOUR };
  const record = desk(world, other.owner);
  const memory = Math.max(ESPIONAGE.windowHours, ESPIONAGE.repeatHours) * HOUR;
  record.hits = [...(record.hits ?? []).filter(hit => hit.at > ctx.now - memory), { at: ctx.now, plan }];
}

function setAlert(_world, nation, action, ctx) {
  if (!own(ALERTS, action.level)) throw new Error('Choose a counterintelligence alert level.');
  const alert = ALERTS[action.level];
  if (alertOf(nation, ctx.virtualNow)?.defense >= alert.defense) throw new Error('Your services are already at that alert level or higher.');
  spend(nation, alert.cost);
  nation.counterAlert = { level: action.level, until: ctx.virtualNow + ESPIONAGE.alertDays * INTEL_DAY };
}

// Applies a successful operation and describes it, or returns null when there was nothing to damage.
function strike(world, target, mission, virtualNow) {
  if (mission.plan === 'sabotage') {
    const project = target.projects.filter(job => !job.sabotaged).sort((a, b) => b.endsAt - a.endsAt)[0];
    if (!project) return null;
    project.endsAt += ESPIONAGE.delayDays * INTEL_DAY;
    project.sabotaged = true;
    return `${project.name} construction was delayed by ${ESPIONAGE.delayDays} game days.`;
  }
  const mood = MOOD[mission.plan];
  const before = target.approval;
  if (before <= ESPIONAGE.approvalFloor) return null;
  target.approval = Math.max(ESPIONAGE.approvalFloor, before - mood.drop);
  const election = mission.plan === 'election';
  setBoost(target, mood.source, { approval: -mood.baseline },
    { label: mood.label, until: election ? target.nextElectionAt : virtualNow + ESPIONAGE.moodDays * INTEL_DAY });
  if (election) desk(world, target.owner).election = target.nextElectionAt;
  const lost = Math.round((before - target.approval) * 10) / 10;
  return election ? `Interference in the election campaign cost ${lost} approval and weighs on it until the vote.`
    : `A propaganda campaign cost ${lost} approval and weighs on it for ${ESPIONAGE.moodDays} game days.`;
}

function resolve(world, userId, sponsor, mission, ctx) {
  const nation = world.nations[mission.nation];
  const target = world.nations[mission.target];
  if (nation?.owner !== userId || !target) return;
  const operation = OPERATIONS[mission.plan];
  const report = fields => {
    sponsor.reports = [{ at: ctx.to, plan: mission.plan, target: target.id, ...fields }, ...(sponsor.reports ?? [])].slice(0, 6);
  };
  if (target.owner !== mission.targetOwner || standingBlocker(world, nation, target, ctx.to) || absent(target, ctx.to) ||
      (mission.election !== undefined && target.nextElectionAt !== mission.election)) {
    nation.spyPoints = Math.min(INTELLIGENCE.cap, spyPoints(nation) + operation.cost);
    delete sponsor.ready?.[mission.targetOwner];
    const record = world.players[mission.targetOwner]?.espionage;
    if (record?.hits) record.hits = record.hits.filter(hit => hit.at !== mission.startedAt || hit.plan !== mission.plan);
    report({ cancelled: true, message: 'The operation was called off because circumstances changed. Your spy points were returned.' });
    return;
  }
  const virtualNow = ctx.domesticTo;
  const rolled = Math.random() * 100 < successChance(nation, target, mission.plan, virtualNow);
  const detection = detectionChance(nation, target, rolled, virtualNow);
  const effect = rolled ? strike(world, target, mission, virtualNow) : null;
  const success = Boolean(effect);
  const caught = Math.random() * 100 < detection;
  if (caught) {
    nation.influence = Math.max(0, nation.influence - ESPIONAGE.caughtInfluence);
    nation.approval = Math.max(0, nation.approval - ESPIONAGE.caughtApproval);
    ctx.emit('diplomacy', `${target.name} exposed a covert ${operation.name.toLowerCase()} operation run by ${nation.name}.`);
  }
  report({ success, caught, message: `${success ? effect : 'The operation achieved nothing.'} ${caught
    ? `Your agents were caught. The scandal cost ${ESPIONAGE.caughtInfluence} influence and ${ESPIONAGE.caughtApproval} approval.`
    : 'Your involvement stayed secret.'}` });
  if (!success && !caught) return;
  const source = caught ? `Counterintelligence traced it to ${nation.name}.` : 'Its source is unknown.';
  target.espionageIncidents = [{
    at: ctx.to, plan: mission.plan, success, ...(caught ? { sponsor: nation.id } : {}),
    message: `${success ? effect : `A ${operation.name.toLowerCase()} attempt was stopped.`} ${source}`,
  }, ...(target.espionageIncidents ?? [])].slice(0, 8);
}

export default {
  id: 'espionage',
  actions: { espionageLaunch: launch, espionageDefense: setAlert },
  advance(world, ctx) {
    for (const [userId, player] of Object.entries(world.players)) {
      const mission = player.espionage?.mission;
      if (!mission || mission.endsAt > ctx.domesticTo) continue;
      delete player.espionage.mission;
      resolve(world, userId, player.espionage, mission, ctx);
    }
    for (const nation of Object.values(world.nations)) {
      if (nation.counterAlert && nation.counterAlert.until <= ctx.domesticTo) delete nation.counterAlert;
      // Interference ends with its election, including one called early.
      const interference = nation.boosts?.[MOOD.election.source];
      if (interference && interference.until !== nation.nextElectionAt) clearBoost(nation, MOOD.election.source);
    }
  },
  release(world, nation) {
    const sponsor = world.players[nation.owner]?.espionage;
    if (sponsor) {
      delete sponsor.mission;
      delete sponsor.reports;
    }
    delete nation.espionageIncidents;
    delete nation.counterAlert;
    for (const mood of Object.values(MOOD)) clearBoost(nation, mood.source);
  },
  view(world, nation, ctx) {
    if (!nation) return null;
    const { mission, reports = [] } = world.players[nation.owner]?.espionage ?? {};
    const targets = Object.values(world.nations).filter(other => other.owner && other.owner !== nation.owner).map(other => ({
      id: other.id,
      blocked: Object.fromEntries(Object.keys(OPERATIONS).flatMap(plan => {
        const reason = operationBlocker(world, nation, other, plan, ctx);
        return reason ? [[plan, reason]] : [];
      })),
    }));
    return {
      mission: mission ? { plan: mission.plan, target: mission.target, endsAt: ctx.toReal(mission.endsAt) } : null,
      reports,
      alert: alertOf(nation, ctx.virtualNow)
        ? { level: nation.counterAlert.level, until: ctx.toReal(nation.counterAlert.until) } : null,
      incidents: nation.espionageIncidents ?? [],
      // Odds against an equally capable service on no alert. The real target's defenses stay secret.
      odds: Object.fromEntries(Object.entries(OPERATIONS).map(([plan, operation]) =>
        [plan, Math.min(85, operation.chance + (hasIntelAdvisor(nation) ? 8 : 0))])),
      targets,
    };
  },
};
