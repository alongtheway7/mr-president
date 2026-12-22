// How each country, and the world as a whole, is doing at a glance.
import { domesticTime } from './clock.mjs';
import { GAME_DAY, markOf } from './events.mjs';
import { illIn } from './currents/health.mjs';

export const CONDITIONS = Object.freeze({
  war: 'At war', plague: 'Plague', revolt: 'In revolt', collapsed: 'Collapsed', occupied: 'Occupied',
  uneasy: 'Uneasy', proud: 'Rainbow', thriving: 'Thriving', calm: 'Calm',
});
const TROUBLE = ['hunger', 'disaster', 'slump', 'unrest'];
const VITALS_KEPT = 31;

export function fightingNations(world) {
  return new Set((world.wars ?? []).filter(war => war.status !== 'ended').flatMap(war => [...war.attackers, ...war.defenders]));
}

export function conditionOf(nation, fighting, domesticNow) {
  const { life } = nation;
  if (!life) return null;
  if (nation.occupiedBy) return 'occupied';
  if (life.stability < 14 || life.prosperity < 6) return 'collapsed';
  if (fighting.has(nation.id)) return 'war';
  if (markOf(nation, 'sickness', domesticNow) || illIn(nation) > .02) return 'plague';
  if ((markOf(nation, 'unrest', domesticNow) && life.stability < 48) || (nation.unrestDays ?? 0) > 3) return 'revolt';
  if ((life.pride?.level ?? 0) >= 60 && (life.pride.wave || life.pride.level >= 90)) return 'proud';
  if (life.stability < 38 || life.prosperity < 26 || TROUBLE.some(tag => markOf(nation, tag, domesticNow))) return 'uneasy';
  return life.prosperity >= 68 && life.stability >= 55 ? 'thriving' : 'calm';
}

function measure(world, domesticNow) {
  const fighting = fightingNations(world);
  const alive = Object.values(world.nations).filter(nation => nation.life);
  const count = Object.fromEntries(Object.keys(CONDITIONS).map(id => [id, 0]));
  let clashes = 0;
  let prosperity = 0;
  let sick = 0;
  for (const nation of alive) {
    count[conditionOf(nation, fighting, domesticNow)] += 1;
    if (markOf(nation, 'clash', domesticNow)) clashes += 1;
    if (markOf(nation, 'sickness', domesticNow) || illIn(nation) > .02) sick += 1;
    prosperity += nation.life.prosperity;
  }
  const wars = (world.wars ?? []).filter(war => war.status !== 'ended').length;
  const feuds = Object.values(world.relations ?? {}).filter(entry => entry.status === 'rival' && !entry.historical).length;
  const tension = Math.min(100, Math.round(wars * 8 + clashes * 1.2 + feuds * .4 + (world.crises?.active ? 12 : 0)));
  return { wars, plagues: sick, revolts: count.revolt + count.collapsed, tension, economy: Math.round(prosperity / Math.max(1, alive.length)), thriving: count.thriving + count.proud };
}

// One sample each game day, so that the strip can show which way things are going.
export function sampleVitals(world, day, domesticNow) {
  if (world.living.vitals?.[0]?.day === day) return;
  world.living.vitals = [{ day, ...measure(world, domesticNow) }, ...(world.living.vitals ?? [])].slice(0, VITALS_KEPT);
}

export function viewVitals(world) {
  if (!world.living) return null;
  const now = domesticTime(world, world.lastTick);
  const current = measure(world, now);
  const before = world.living.vitals?.at(-1);
  return Object.fromEntries(Object.entries(current).map(([key, value]) => [key, { value, change: before ? value - before[key] : 0 }]));
}

export const TREND_KEYS = ['happiness', 'prosperity', 'stability', 'approval', 'population', 'strength'];
const TREND_KEPT = 18;

export function sampleTrend(world, nation, strength) {
  const { life } = nation;
  const values = [nation.happiness, life.prosperity, life.stability, nation.approval, (nation.population ?? 0) / 1000, strength];
  const trends = world.trends ??= {};
  const held = trends[nation.id] ?? TREND_KEYS.map(() => []);
  trends[nation.id] = held.map((list, index) => [...list, Math.round(values[index] ?? 0)].slice(-TREND_KEPT));
}

export const daysLeft = (until, domesticNow) => Math.max(0, Math.round((until - domesticNow) / GAME_DAY));
