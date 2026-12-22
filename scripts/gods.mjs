// Plays simulated gods for a week each, to see how fast they rise and whether raising the weak pays as well as backing the strong.
//   node scripts/gods.mjs [runs=5] [real days=7]
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [runs = '5', days = '7', index, kind] = process.argv.slice(2);
if (index === undefined) {
  const rows = [];
  await Promise.all(['weak', 'strong', 'idle'].flatMap(style => Array.from({ length: Number(runs) }, (_, seed) => new Promise(resolve => {
    const child = fork(fileURLToPath(import.meta.url), [runs, days, String(seed), style]);
    child.on('message', row => rows.push(row));
    child.on('exit', resolve);
  }))));
  const mean = (list, key) => (list.reduce((sum, row) => sum + row[key], 0) / Math.max(1, list.length)).toFixed(1);
  for (const style of ['weak', 'strong', 'idle']) {
    const list = rows.filter(row => row.style === style);
    console.log(`${style.padEnd(6)} level ${mean(list, 'level')}, points ${mean(list, 'points')}, favourite rose ${mean(list, 'rise')}, acts ${mean(list, 'acts')}, worked ${mean(list, 'worked')}%, with echoes ${mean(list, 'echoed')}%, rivals' level ${mean(list, 'rivals')}, stories/day ${mean(list, 'stories')}, saved ${mean(list, 'kb')} KB, tick ${mean(list, 'ms')} ms`);
  }
} else {
  const { makeWorld, advanceWorld, emit } = await import('../src/world.mjs');
  const { enableLivingWorld } = await import('../src/features/living.mjs');
  const { enterWorld, riseOf, WATCHER_ACTIONS, witness, standingOf } = await import('../src/features/watcher.mjs');
  const { quote } = await import('../src/watcher/powers.mjs');
  const { levelAt, unspentPoints } = await import('../src/watcher/levels.mjs');
  const start = Date.UTC(2026, 11, 22);
  const world = makeWorld([2026, 1960][index % 2], start);
  Object.assign(world, { id: `gods-${index}`, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  enterWorld(world, {}, { temper: 'fierce' });
  const { god } = world.watcher;
  const ranked = Object.values(world.nations).filter(nation => nation.life && (nation.population ?? 0) > 2e6).sort((a, b) => standingOf(a) - standingOf(b));
  const chosen = kind === 'strong' ? ranked.at(-6 - index) : ranked[5 + Number(index)];
  let now = start;
  const say = (type, message, details) => emit(world, type, message, now, details);
  if (kind !== 'idle') WATCHER_ACTIONS.favour(world, { nation: chosen.id }, now);
  const seen = new Set();
  const tally = { acts: 0, worked: 0, echoed: 0, stories: 0 };
  const done = new Map();
  let spent = 0;
  let ticks = 0;
  while (now < start + Number(days) * 86_400_000) {
    now += 20 * 60_000;
    const began = performance.now();
    advanceWorld(world, now);
    spent += performance.now() - began;
    ticks += 1;
    for (const event of world.events) if (!seen.has(event.id)) { seen.add(event.id); if (event.level !== 'murmur') tally.stories += 1; }
    for (const act of world.watcher.acts) done.set(act.id, act);
    // Three visits a day, spending most of what there is.
    const hour = (now - start) / 3_600_000 % 24;
    if (kind === 'idle' || ![8, 14, 21].some(visit => hour >= visit && hour < visit + 1 / 3)) continue;
    witness(world);
    while (unspentPoints(god)) WATCHER_ACTIONS.domain(world, { domain: ['earth', 'crowns'].find(id => (god.domains[id] ?? 0) < 10) });
    const { stability, prosperity } = chosen.life;
    const other = ranked[(ticks * 7) % ranked.length];
    const wants = [prosperity < 80 && ['bless', { target: chosen.id }], stability < 80 && ['soothe', { target: chosen.id }], ['stir', { target: other.id }], ['whisper', { target: other.id, option: 'war' }], ['blight', { target: other.id }], ['bless', { target: other.id }], ['sicken', { target: other.id }]].filter(Boolean);
    for (const [power, fields] of wants) {
      const terms = quote(world, god, { power, ...fields });
      if (!terms.blocked && terms.tired < 2) WATCHER_ACTIONS.cast(world, { power, ...fields }, now, say);
    }
  }
  const acts = [...done.values()].filter(act => !['waiting', 'working'].includes(act.status));
  process.send({ style: kind, level: levelAt(god.points).level, points: god.points, rise: god.favourites[0] ? riseOf(world, god.favourites[0]) : 0, acts: acts.length,
    worked: acts.filter(act => act.status === 'worked').length / Math.max(1, acts.length) * 100, echoed: acts.filter(act => act.count).length / Math.max(1, acts.length) * 100,
    rivals: world.watcher.rivals.reduce((sum, rival) => sum + levelAt(rival.points).level, 0) / world.watcher.rivals.length, stories: tally.stories / Number(days), kb: JSON.stringify(world).length / 1024, ms: spent / ticks }, () => process.exit());
}
