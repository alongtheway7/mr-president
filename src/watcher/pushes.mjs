// The weight of gods on wars and elections. The core rules read these; nothing here changes the world.
export const FATE_MOST = .3; // the most that all gods together can add to the balance of a war
export const SWAY_MOST = 35; // and the most points they can move an election
export const LONG_PUSH = .045; // how fast a push moves the front of a war of record
export const FATE_FADES = .97; // kept each day of battle

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Positive favours the attackers.
export const fateOf = war => clamp((war.fates ?? []).reduce((sum, fate) => sum + (fate.side === 'attackers' ? 1 : -1) * fate.strength, 0), -FATE_MOST, FATE_MOST);
export function fadeFates(war, days) {
  if (!war.fates?.length) return;
  for (const fate of war.fates) fate.strength *= FATE_FADES ** days;
  war.fates = war.fates.filter(fate => fate.strength > .01);
}

// Positive favours the leader in office.
export const swayOf = nation => clamp((nation.sways ?? []).reduce((sum, sway) => sum + (sway.for === 'incumbent' ? 1 : -1) * sway.points, 0), -SWAY_MOST, SWAY_MOST);
export const pushEvents = list => (list ?? []).map(push => push.event).filter(Boolean);
export const contested = list => new Set((list ?? []).map(push => push.side ?? push.for)).size > 1;

const WAR_LENGTH = 80;
const PER_DAY = .07;
// Roughly how likely the attackers are to come out ahead. `extra` is a further push.
export function attackerOdds(war, strengthRatio = 1, extra = 0) {
  const front = (war.progress ?? 0) - (war.defenseProgress ?? 0);
  const balance = (strengthRatio - 1) / (strengthRatio + 1);
  if (war.history) {
    // A war of record is judged by where its front would stand at the end.
    const { days, side, reach, tilt = 0, from = 0 } = war.history;
    const left = Math.max(0, from + days - (war.battleDays ?? 0));
    const drift = war.theater ? war.theater.speed - fateOf(war) * LONG_PUSH : (side === 'attackers' ? 1 : -1) * (reach - tilt) / days;
    const end = front + drift * left + (fateOf(war) + clamp(fateOf(war) + extra, -FATE_MOST, FATE_MOST) - fateOf(war)) * LONG_PUSH / (1 - FATE_FADES);
    return 1 / (1 + Math.exp(-5 * end));
  }
  const speed = war.theater?.speed ?? (balance * .8 + fateOf(war)) * PER_DAY;
  const room = clamp(fateOf(war) + extra, -FATE_MOST, FATE_MOST) - fateOf(war);
  const days = Math.min(40, Math.max(2, WAR_LENGTH - (war.battleDays ?? 0)));
  return 1 / (1 + Math.exp(-3.2 * (front + (speed + room * PER_DAY) * days)));
}
