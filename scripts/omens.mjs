// Checks that omens are honest and that ages get their names from what is unusual.
//   node scripts/omens.mjs [worlds=6] [seconds each=45]
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [count = '6', seconds = '45', index] = process.argv.slice(2);
if (index === undefined) {
  const rows = [];
  const worlds = [];
  await Promise.all(Array.from({ length: Number(count) }, (_, seed) => new Promise(resolve => {
    const child = fork(fileURLToPath(import.meta.url), [count, seconds, String(seed)]);
    child.on('message', part => { rows.push(...part.rows); worlds.push(part.world); });
    child.on('exit', resolve);
  })));
  for (const kind of [...new Set(rows.map(row => row.kind))]) {
    const all = rows.filter(row => row.kind === kind);
    const judged = all.filter(row => row.result !== 'void');
    const share = (list, value) => list.length ? `${Math.round(list.reduce((sum, row) => sum + value(row), 0) / list.length * 100)}%` : '-';
    const bands = [[0, .25], [.25, .4], [.4, .55], [.55, .7], [.7, 1]].map(([low, high]) => judged.filter(row => row.chance >= low && row.chance < high)).filter(list => list.length)
      .map(list => `${share(list, row => row.chance)}→${share(list, row => row.result ? 1 : 0)} (${list.length})`).join('  ');
    console.log(`${kind}: ${judged.length} judged, ${all.length - judged.length} void. told ${share(judged, row => row.chance)}, happened ${share(judged, row => row.result ? 1 : 0)}.  ${bands}`);
  }
  for (const world of worlds.sort((a, b) => a.year - b.year)) console.log(JSON.stringify(world));
} else {
  const { makeWorld, advanceWorld } = await import('../src/world.mjs');
  const { enableLivingWorld } = await import('../src/features/living.mjs');
  const { enterWorld } = await import('../src/features/watcher.mjs');
  const { beginOmen, makeSign, OMEN_KINDS, resultOf } = await import('../src/watcher/omens.mjs');
  const { domesticTime } = await import('../src/clock.mjs');
  const { stream } = await import('../src/seeded.mjs');
  const start = Date.UTC(2026, 11, 22);
  const HOUR = 3_600_000;
  const year = [2026, 1962, 1914][index % 3];
  const world = makeWorld(year, start);
  Object.assign(world, { id: `omens-${index}`, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  enterWorld(world, {}, { temper: index % 2 ? 'fierce' : 'gentle' });
  const rows = [];
  let open = [];
  let turn = 0;
  const tally = {};
  let since = null;
  const until = Date.now() + Number(seconds) * 1000;
  while (Date.now() < until) {
    advanceWorld(world, world.lastTick + HOUR / 4);
    const now = domesticTime(world, world.lastTick);
    // Every age's tally is added up to see what an ordinary year holds.
    if (since !== world.era.number) since = world.era.number;
    tally[world.era.number] = { ...world.era.tally };
    open = open.filter(omen => { const result = resultOf(world, omen, now); if (result === undefined) return true; rows.push({ kind: omen.kind, chance: omen.chance, result }); return false; });
    const next = stream(`${index}:${turn += 1}`);
    if (world.lastTick > start + 20 * HOUR) for (const kind of OMEN_KINDS) if (next() < .3) { const sign = makeSign(world, kind, next, now); if (sign) open.push(beginOmen(world, sign, world.lastTick, now)); }
  }
  const years = (world.lastTick - start) * 192 / 31_556_952_000;
  const sums = {};
  for (const part of Object.values(tally)) for (const [theme, value] of Object.entries(part)) sums[theme] = (sums[theme] ?? 0) + value;
  process.send({ rows, world: { year, years: Math.round(years * 10) / 10, warsPerDay: Math.round(world.watcher.warsBegun / years / 365 * 1000) / 1000, perYear: Object.fromEntries(Object.entries(sums).map(([theme, value]) => [theme, Math.round(value / years * 10) / 10])),
    ages: [...(world.ages ?? [])].reverse().map(age => `${age.name} (${age.theme}, won by ${age.winner})`).concat(world.era.name ?? '…'), lands: Object.keys(world.lands ?? {}).length, born: world.born ?? 0, joined: Object.values(world.nations).filter(n => n.gone).length } }, () => process.exit());
}
