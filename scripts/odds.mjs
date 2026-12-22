// Checks that the chances shown to a player are honest: replays wars and elections with and without a push.
//   node scripts/odds.mjs [worlds=6] [years=1960,2026]
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [count = '6', years = '1960,2026', seed] = process.argv.slice(2);
const HOUR = 3_600_000;
if (seed === undefined) {
  const rows = [];
  await Promise.all(Array.from({ length: Number(count) }, (_, index) => new Promise(resolve => {
    const child = fork(fileURLToPath(import.meta.url), [count, years, String(index)]);
    child.on('message', part => rows.push(...part));
    child.on('exit', resolve);
  })));
  for (const kind of ['war', 'election']) {
    const all = rows.filter(row => row.kind === kind);
    const share = (list, key) => list.length ? `${Math.round(list.reduce((sum, row) => sum + row[key], 0) / list.length * 100)}%` : '-';
    console.log(`${kind}: ${all.length} cases. Untouched: told ${share(all, 'before')}, happened ${share(all, 'plain')}. Pushed: told ${share(all, 'after')}, happened ${share(all, 'pushed')}.`);
    for (const [low, high] of [[0, .2], [.2, .4], [.4, .6], [.6, .8], [.8, 1.01]]) {
      const band = all.filter(row => row.before >= low && row.before < high);
      if (band.length) console.log(`  told ${Math.round(low * 100)}-${Math.min(100, Math.round(high * 100))}% (${band.length}): untouched ${share(band, 'plain')}; pushed told ${share(band, 'after')}, happened ${share(band, 'pushed')}`);
    }
  }
} else {
  const { makeWorld, advanceWorld, emit } = await import('../src/world.mjs');
  const { enableLivingWorld } = await import('../src/features/living.mjs');
  const { enterWorld } = await import('../src/features/watcher.mjs');
  const { cast } = await import('../src/watcher/acts.mjs');
  const { quote } = await import('../src/watcher/powers.mjs');
  const start = Date.UTC(2026, 11, 22);
  const world = makeWorld(Number(years.split(',')[seed % years.split(',').length]), start);
  Object.assign(world, { id: `odds-${seed}`, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  enterWorld(world, {}, { temper: 'off' });
  const rows = [];
  const tried = new Set();
  const until = Date.now() + 40_000;
  const strong = god => Object.assign(god, { points: 99_999, influence: 9999, domains: {}, recent: [], favourites: [] });
  const outcome = (copy, request, days) => {
    const gone = copy.lastTick;
    while (copy.lastTick < gone + days * HOUR / 8) {
      advanceWorld(copy, copy.lastTick + HOUR / 2);
      if (request.war) {
        const war = copy.wars.find(item => item.id === request.war);
        if (!war || war.status === 'ended') {
          const side = war?.settlement?.count ? war.settlement.side : war?.result;
          return side === request.option ? 1 : ['attackers', 'defenders'].includes(side) ? 0 : (war?.progress - war?.defenseProgress > 0) === (request.option === 'attackers') ? 1 : 0;
        }
      } else if (copy.nations[request.target].nextElectionAt !== request.polls) return (copy.nations[request.target].leader === request.leader) === (request.option === 'incumbent') ? 1 : 0;
    }
    return null;
  };
  while (Date.now() < until) {
    advanceWorld(world, world.lastTick + HOUR / 2);
    const cases = [];
    for (const war of world.wars) if (war.status !== 'ended' && war.battleDays > 2 && war.battleDays < 30 && !tried.has(war.id)) cases.push([war.id, 'war', { power: 'tide', war: war.id, option: war.battleDays % 1 < .5 ? 'attackers' : 'defenders' }, 90]);
    const soon = Object.values(world.nations).find(nation => nation.democratic && nation.life && !nation.occupiedBy && nation.nextElectionAt && !tried.has(`${nation.id}${nation.nextElectionAt}`) &&
      (nation.nextElectionAt - (start + (world.lastTick - start) * 16)) / 7_200_000 < 25);
    if (soon && rows.filter(row => row.kind === 'election').length < 45) cases.push([`${soon.id}${soon.nextElectionAt}`, 'election', { power: 'sway', target: soon.id, option: tried.size % 2 ? 'incumbent' : 'challenger', polls: soon.nextElectionAt, leader: soon.leader }, 40]);
    for (const [key, kind, request, days] of cases) {
      tried.add(key);
      const terms = quote(world, strong(world.watcher.god), request);
      if (!terms.shift) continue;
      const plain = outcome(structuredClone(world), request, days);
      const copy = structuredClone(world);
      cast(copy, strong(copy.watcher.god), request, copy.lastTick, (type, message, details) => emit(copy, type, message, copy.lastTick, details));
      const pushed = outcome(copy, request, days);
      if (plain !== null && pushed !== null) rows.push({ kind, before: terms.shift.before, after: terms.shift.after, plain, pushed });
    }
  }
  process.send(rows, () => process.exit());
}
