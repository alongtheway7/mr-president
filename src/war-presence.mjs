// One small record per government of how its wars stood at the last visit, so the War Room can say what changed.
import { frontControl } from './diplomacy.mjs';

// Reads closer together than this belong to the same visit, so a glance at another tab keeps the summary.
export const WAR_VISIT_GAP = 5 * 60_000;

const involves = (war, id) => war.attackers.includes(id) || war.defenders.includes(id);

// Sectors are counted from this country's side: positive for ground held, negative for ground lost.
function standing(war, id) {
  const control = frontControl(war);
  const side = war.attackers.includes(id) ? 'attackers' : 'defenders';
  return {
    sectors: control.side ? (control.side === side ? control.count : -control.count) : 0,
    support: war.supportPrecise?.[id] ?? war.support?.[id] ?? null,
    troops: war.unitLosses?.[id]?.troops ?? war.casualties?.[id] ?? 0,
  };
}

function difference(war, id, before) {
  const now = standing(war, id);
  const support = before ? before.support : war.supportAtEntry?.[id];
  return {
    // A finished war's ground is settled by its outcome, which is shown separately.
    ...(war.status === 'ended' ? {} : { sectors: now.sectors - (before?.sectors ?? 0) }),
    ...(Number.isFinite(support) && Number.isFinite(now.support) ? { support: Math.round((now.support - support) * 10) / 10 } : {}),
    troops: Math.round(Math.max(0, now.troops - (before?.troops ?? 0))),
  };
}

export function recordWarPresence(world, user, nation, now) {
  if (!user?.id) return false;
  if (!nation || nation.owner !== user.id) {
    delete world.players[user.id]?.warVisit;
    return false;
  }
  const player = world.players[user.id] ??= {};
  const last = player.warVisit?.nationId === nation.id ? player.warVisit : null;
  if (last && now < last.at) return false;
  const wars = world.wars.filter(war => involves(war, nation.id));
  const returning = Boolean(last) && now - last.at > WAR_VISIT_GAP;
  // Wars that finished while the player was away are summed up once; older ones are left alone.
  const since = returning ? Object.fromEntries(wars
    .filter(war => war.status !== 'ended' || war.endedAt > last.at)
    .map(war => [war.id, difference(war, nation.id, last.wars[war.id])])) : last?.since ?? {};
  const kept = new Set(wars.map(war => war.id));
  player.warVisit = {
    nationId: nation.id, at: now,
    wars: Object.fromEntries(wars.filter(war => war.status !== 'ended').map(war => [war.id, standing(war, nation.id)])),
    since: Object.fromEntries(Object.entries(since).filter(([id]) => kept.has(id))),
  };
  return returning;
}

export function viewWarSince(world, war, nation) {
  const visit = nation?.owner ? world.players[nation.owner]?.warVisit : null;
  return visit?.nationId === nation?.id ? visit?.since[war.id] : undefined;
}

// Removes the saved war briefings of earlier releases.
export function upgradeWarPresence(world) {
  if (!world) return false;
  let changed = 'warBriefingsSeeded' in world;
  delete world.warBriefingsSeeded;
  for (const player of Object.values(world.players ?? {})) {
    for (const key of ['warBriefings', 'warBriefingBaseline']) {
      if (!(key in player)) continue;
      delete player[key];
      changed = true;
    }
  }
  return changed;
}
