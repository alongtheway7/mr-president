// Runs what spreads through the living world: faiths, plagues, Pride and movements to change governments.
//
// world.currents = { version, day }
import { clearBoost, setBoost } from '../boosts.mjs';
import { adoptGovernment, isRunnable, replaceLeader } from '../domestic.mjs';
import { GAME_DAY } from '../events.mjs';
import { seedOf } from '../seeded.mjs';
import { countFaiths, reviewFaith, seedFaith } from '../currents/faith.mjs';
import { advancePlagues, illIn } from '../currents/health.mjs';
import { reviewPride, seedPride } from '../currents/pride.mjs';
import { advanceMovement } from '../currents/systems.mjs';
import { realDomesticDeadline } from '../clock.mjs';

const REVIEW_DAYS = 10;
const lives = nation => nation.life && isRunnable(nation);

export function beginCurrents(world, today) {
  if (!world.living || world.currents) return false;
  world.currents = { version: 1, day: today };
  for (const nation of Object.values(world.nations)) {
    if (!lives(nation)) continue;
    if (!nation.life.faith) seedFaith(world, nation);
    if (!nation.life.pride) seedPride(world, nation);
  }
  return true;
}

export default {
  id: 'currents',
  advance(world, ctx) {
    if (!world.living) return;
    const today = Math.floor(ctx.domesticTo / GAME_DAY);
    beginCurrents(world, today);
    const nations = Object.values(world.nations).filter(lives);
    const system = { replace: nation => replaceLeader(nation, world, ctx.domesticTo, { revolution: true }), adopt: (nation, value) => adoptGovernment(nation, value, world, ctx.domesticTo) };
    for (let day = Math.max(world.currents.day + 1, today - 400); day <= today; day += 1) {
      const now = day * GAME_DAY;
      const real = Math.min(ctx.to, Math.max(ctx.from, Math.round(realDomesticDeadline(world, now))));
      const welcome = countFaiths(world);
      advancePlagues(world, day, now, real, ctx.emit);
      for (const nation of nations) {
        if (nation.life.movement) advanceMovement(world, nation, day, now, real, ctx.emit, system);
        if ((day + seedOf(`${nation.id}:currents`)) % REVIEW_DAYS) continue;
        reviewFaith(world, nation, day, now, real, ctx.emit, welcome);
        reviewPride(world, nation, day, now, real, ctx.emit);
      }
    }
    if (today > world.currents.day) {
      for (const nation of nations) {
        const ill = illIn(nation);
        // An army that is ill does not fight well.
        if (ill > .01) setBoost(nation, 'plague', { combat: -Math.round(Math.min(.15, ill) * 100) / 100, happiness: -Math.round(Math.min(18, ill * 60)) }, { until: null, label: 'Plague' });
        else if (nation.boosts?.plague) clearBoost(nation, 'plague');
      }
    }
    world.currents.day = today;
  },
};
