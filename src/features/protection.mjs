// New leaders get a few real days before anyone may declare war on them or run covert operations against them.
// The window belongs to the player (world.players[id].shield), so leaving or switching countries never starts a new one.
// declarationBlocker() in ../diplomacy.mjs calls shieldBlocker, and declare() calls endShield after a declaration.
export const SHIELD_DAYS = 6;
const SHIELD_MS = SHIELD_DAYS * 86_400_000;

// A leader who declares or joins a war after taking office, on either side, has given up protection.
function enteredWar(world, nation) {
  return (world.wars ?? []).some(war => (war.attacker === nation.id && war.declaredAt >= nation.shieldSince) ||
    war.joinedAt?.[nation.id] > nation.shieldSince);
}

function clearShield(nation) {
  delete nation.shieldUntil;
  delete nation.shieldSince;
}

// `now` is real time.
export function isShielded(world, nation, now) {
  return Boolean(nation?.owner && nation.shieldUntil > now && !enteredWar(world, nation));
}

export function shieldBlocker(world, _nation, other, now) {
  if (!isShielded(world, other, now)) return null;
  const hours = Math.ceil((other.shieldUntil - now) / 3_600_000);
  return `${other.name} is under new-leader protection for another ${hours} real ${hours === 1 ? 'hour' : 'hours'}.`;
}

export function endShield(world, nation, now) {
  const record = nation.owner && world.players?.[nation.owner]?.shield;
  if (record) record.until = Math.min(record.until, now);
  clearShield(nation);
}

export default {
  id: 'protection',
  // Leaders who were already playing when protection arrived do not receive it.
  upgrade(world) {
    if (!world || world.protectionSeeded) return false;
    world.players ??= {};
    const owners = Object.values(world.nations).map(nation => nation.owner).filter(Boolean);
    for (const id of new Set([...Object.keys(world.players), ...owners])) {
      (world.players[id] ??= {}).shield ??= { until: 0 };
    }
    world.protectionSeeded = true;
    return true;
  },
  claim(world, nation, ctx) {
    const player = world.players[nation.owner] ??= {};
    player.shield ??= { until: ctx.now + SHIELD_MS };
    clearShield(nation);
    if (player.shield.until > ctx.now) Object.assign(nation, { shieldUntil: player.shield.until, shieldSince: ctx.now });
  },
  release(world, nation, ctx) {
    if (nation.shieldUntil && enteredWar(world, nation)) endShield(world, nation, ctx.now);
    clearShield(nation);
  },
  advance(world, ctx) {
    for (const nation of Object.values(world.nations)) {
      if (!nation.shieldUntil) continue;
      if (enteredWar(world, nation)) endShield(world, nation, ctx.to);
      else if (nation.shieldUntil <= ctx.to) clearShield(nation);
    }
  },
  view(world, nation, ctx) {
    const shielded = Object.values(world.nations).filter(other => isShielded(world, other, ctx.now))
      .map(other => ({ id: other.id, until: other.shieldUntil }));
    return { until: shielded.find(entry => entry.id === nation?.id)?.until ?? null, shielded };
  },
};
