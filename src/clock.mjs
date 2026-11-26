export const DEFAULT_SPEED = 12;
export const GAME_SPEEDS = [12, 24, 48, 96, 192];

function origin(world) {
  return { at: world.startedAt, elapsed: 0, speed: DEFAULT_SPEED };
}

export function gameElapsed(world, realTime) {
  const change = world.clockChanges?.findLast(entry => entry.at <= realTime) ?? origin(world);
  return change.elapsed + (realTime - change.at) * change.speed;
}

export function gameTimeAt(world, realTime) {
  return Date.UTC(world.startYear, 0, 1) + gameElapsed(world, realTime);
}

// The domestic simulation's existing timestamps run on an uninterrupted 12× reference clock.
export function domesticTime(world, realTime) {
  return world.startedAt + gameElapsed(world, realTime) / DEFAULT_SPEED;
}

export function realDomesticDeadline(world, virtualTime) {
  if (!Number.isFinite(virtualTime)) return virtualTime;
  const elapsed = (virtualTime - world.startedAt) * DEFAULT_SPEED;
  const change = world.clockChanges?.findLast(entry => entry.elapsed <= elapsed) ?? origin(world);
  return change.at + (elapsed - change.elapsed) / change.speed;
}
