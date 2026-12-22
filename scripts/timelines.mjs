// Plays each timeline many times, untouched and with a determined god, to see how closely it follows the record.
//   node scripts/timelines.mjs [runs=3] [years=1914,1938,1962,1991]
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

const [runs = '3', years = '1914,1938,1962,1991', id, style, seed] = process.argv.slice(2);
if (id === undefined) {
  const jobs = years.split(',').flatMap(year => ['alone', 'god'].flatMap(kind => Array.from({ length: Number(runs) }, (_, index) => [year, kind, index])));
  const rows = [];
  const work = async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await new Promise(resolve => { const child = fork(fileURLToPath(import.meta.url), [runs, years, ...job.map(String)]); child.on('message', row => rows.push(row)); child.on('close', code => { if (code) console.error(`${job.join(' ')} stopped with ${code}`); setTimeout(resolve, 50); }); }); };
  await Promise.all(Array.from({ length: Math.max(2, Math.floor(cpus().length * .6)) }, work));
  for (const year of years.split(',')) for (const kind of ['alone', 'god']) {
    const list = rows.filter(row => row.year === year && row.style === kind);
    const mean = key => Math.round(list.reduce((sum, row) => sum + row[key], 0) / list.length);
    console.log(`${year} ${kind.padEnd(5)} drift ${list.map(row => `${row.drift}%`).join(' ')}, goal ${list.map(row => `${row.score}%`).join(' ')}, level ${mean('level')}, people ${mean('people')}%, saved ${mean('kb')} KB, slowest ${mean('slow')} ms. Lost: ${[...new Set(list.flatMap(row => row.lost))].slice(0, 9).join(' ')}`);
  }
} else {
  const { makeWorld, advanceWorld, emit } = await import('../src/world.mjs');
  const { enableLivingWorld } = await import('../src/features/living.mjs');
  const { enterWorld } = await import('../src/features/watcher.mjs');
  const { beginTimeline, scriptOf } = await import('../src/timelines/engine.mjs');
  const { cast } = await import('../src/watcher/acts.mjs');
  const { quote } = await import('../src/watcher/powers.mjs');
  const { levelAt } = await import('../src/watcher/levels.mjs');
  const start = Date.UTC(2026, 11, 22);
  const HOUR = 3_600_000;
  const world = makeWorld(Number(id), start, 2026, { timeline: true });
  Object.assign(world, { id: `line-${id}-${seed}`, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  let now = start;
  const say = (kind, message, details) => emit(world, kind, message, now, details);
  const goals = { 1914: 'peace', 1938: 'peace', 1962: 'brink', 1991: 'gentle' };
  beginTimeline(world, id, style === 'god' ? goals[id] : 'record', start, say);
  enterWorld(world, {}, { temper: 'off' });
  const { god } = world.watcher;
  const script = scriptOf(world);
  let slow = 0;
  while (world.timeline.running) {
    now += HOUR;
    const began = performance.now();
    advanceWorld(world, now);
    slow = Math.max(slow, performance.now() - began);
    // A new god who visits three times a day and stands in the way of the next great calamity.
    if (style !== 'god' || (now - start) / HOUR % 8 !== 1) continue;
    const next = script.pressures.filter(item => !world.timeline.done[item.id] && item.weight >= 4 && (item.war || item.grave || item.level === 'epoch')).slice(0, 2);
    for (const item of next) for (let more = true; more;) {
      const request = { power: 'fate', fate: item.id, option: 'against' };
      const terms = quote(world, god, request);
      more = !terms.blocked && terms.shift.before > .12;
      if (more) cast(world, god, request, now, say);
    }
  }
  const { summary } = world.timeline;
  process.send({ year: id, style, drift: summary.drift, score: summary.score, people: summary.people, lost: script.pressures.filter(item => item.weight >= 3 && !world.timeline.done[item.id].went).map(item => item.id), level: levelAt(god.points).level, kb: Math.round(JSON.stringify(world).length / 1024), slow }, () => process.exit());
}
