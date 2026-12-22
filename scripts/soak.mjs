// Runs worlds without players and reports how lively and how stable they are.
//   node scripts/soak.mjs [years=1914,1960,2026] [real days=14] [minutes per tick=20] [speed=192]
// Each year runs in its own process, side by side.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [years = '1914,1960,2026', days = '14', minutes = '20', speed = '192'] = process.argv.slice(2);
if (years.includes(',')) {
  for (const year of years.split(',')) fork(fileURLToPath(import.meta.url), [year, days, minutes, speed]);
} else {
  const { makeWorld, advanceWorld, viewWorld } = await import('../src/world.mjs');
  const { enableLivingWorld } = await import('../src/features/living.mjs');
  const start = Date.UTC(2026, 11, 22);
  const world = makeWorld(Number(years), start);
  world.id = `soak-${years}`;
  world.speed = Number(speed);
  world.clockChanges = [{ at: start, elapsed: 0, speed: world.speed }];
  enableLivingWorld(world);
  const nations = Object.values(world.nations);
  const before = new Map(nations.map(n => [n.id, { leader: n.leader, government: n.government, population: n.population }]));
  const seen = new Map();
  let [spent, ticks, slowest, mostWars, mostHeld, silence, last] = [0, 0, 0, 0, 0, 0, start];
  const mood = [100, 0];
  for (let at = start; at < start + Number(days) * 86_400_000;) {
    at += Number(minutes) * 60_000;
    const began = performance.now();
    advanceWorld(world, at);
    const took = performance.now() - began;
    spent += took; ticks += 1; slowest = Math.max(slowest, took);
    for (const event of world.events) if (!seen.has(event.id)) seen.set(event.id, event);
    mostWars = Math.max(mostWars, world.wars.filter(war => war.status !== 'ended').length);
    mostHeld = Math.max(mostHeld, nations.filter(n => n.occupiedBy).length);
    for (const n of nations) { mood[0] = Math.min(mood[0], n.happiness); mood[1] = Math.max(mood[1], n.happiness); }
  }
  const events = [...seen.values()].sort((a, b) => a.at - b.at);
  const levels = {};
  const types = {};
  for (const event of events) {
    levels[event.level] = (levels[event.level] ?? 0) + 1;
    if (event.level === 'murmur') continue;
    types[event.type] = (types[event.type] ?? 0) + 1;
    silence = Math.max(silence, event.at - last);
    last = event.at;
  }
  const people = list => list.reduce((sum, n) => sum + (n.population || 0), 0);
  const currents = () => {
    const alive = nations.filter(n => n.life?.faith);
    const tops = {};
    for (const n of alive) tops[n.life.faith.top] = (tops[n.life.faith.top] ?? 0) + 1;
    const plagues = (world.plagues ?? []);
    const pride = alive.map(n => n.life.pride.level).sort((a, b) => a - b);
    return { faiths: tops, conversions: events.filter(event => event.type === 'conversion').length, plagues: plagues.map(plague => `${plague.name}: ${plague.reached} countries, ${(plague.dead / 1e6).toFixed(1)}M dead, ${plague.over ? 'over' : 'raging'}`),
      pride: [10, 50, 90].map(p => Math.round(pride[Math.floor(pride.length * p / 100)])), movements: events.filter(event => event.type === 'movement').length };
  };
  const per = count => Math.round((count ?? 0) / Number(days) * 10) / 10;
  const notable = events.filter(event => event.level !== 'murmur');
  console.log(JSON.stringify({
    year: Number(years), perDay: { murmur: per(levels.murmur), story: per(levels.story), headline: per(levels.headline), epoch: per(levels.epoch) },
    longestSilenceMinutes: Math.round(silence / 60_000), withCause: `${Math.round(notable.filter(event => event.why).length / notable.length * 100)}%`,
    newLeaders: nations.filter(n => before.get(n.id).leader !== n.leader).length, newGovernments: nations.filter(n => before.get(n.id).government !== n.government).length,
    of: nations.length, mood: mood.map(Math.round), moodNow: [10, 50, 90].map(p => Math.round(nations.map(n => n.happiness).sort((a, b) => a - b)[Math.floor(nations.length * p / 100)])),
    mostWars, mostOccupied: mostHeld, peopleChange: `${((people(nations) / [...before.values()].reduce((s, n) => s + (n.population || 0), 0) - 1) * 100).toFixed(1)}%`,
    ...currents(),
    tickMs: Math.round(spent / ticks), slowestMs: Math.round(slowest), savedKB: Math.round(JSON.stringify(world).length / 1024),
    viewKB: Math.round(JSON.stringify(viewWorld(world, null)).length / 1024), types: Object.fromEntries(Object.entries(types).sort((a, b) => b[1] - a[1])),
  }));
  if (process.env.SHOW) console.log(events.slice(-Number(process.env.SHOW)).map(e => `${new Date(e.gameAt).toISOString().slice(0, 10)} ${e.level.padEnd(8)} ${e.message}${e.why ? `  <- ${e.why}` : ''}`).join('\n'));
}
