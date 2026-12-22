// How far each spreading power really goes: casts it in many worlds and follows it for a game year and a half.
//   node scripts/reach.mjs [worlds=8]
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [count = '8', index] = process.argv.slice(2);
if (index === undefined) {
  const rows = [];
  await Promise.all(Array.from({ length: Number(count) }, (_, seed) => new Promise(resolve => {
    const child = fork(fileURLToPath(import.meta.url), [count, String(seed)]);
    child.on('message', part => rows.push(...part));
    child.on('exit', resolve);
  })));
  for (const power of ['plague', 'prophet', 'rainbow', 'regime', 'death']) {
    const list = rows.filter(row => row.power === power);
    const spread = key => { const sorted = list.map(row => row[key]).sort((a, b) => a - b); return `${sorted[0]} / ${sorted[Math.floor(sorted.length / 2)]} / ${sorted.at(-1)}`; };
    const share = key => `${Math.round(list.filter(row => row[key]).length / list.length * 100)}%`;
    if (power === 'plague') console.log(`plague: countries ${spread('reached')}, dead per million ${spread('dead')}, days ${spread('days')}, over ${share('over')}`);
    if (power === 'prophet') console.log(`prophet: share before→after median ${spread('before')} → ${spread('after')}, converted the country ${share('flipped')}, other countries touched ${spread('others')}, converted elsewhere ${spread('elsewhere')}`);
    if (power === 'rainbow') console.log(`rainbow: pride ${spread('before')} → ${spread('after')}, crowned ${share('crowned')}, neighbours who joined ${spread('others')}, happiness ${spread('mood')}`);
    if (power === 'regime') console.log(`regime: succeeded ${share('changed')}, peacefully ${share('peaceful')}, still standing after ${share('lasted')}`);
    if (power === 'death') console.log(`death: new leader ${share('changed')}, stability ${spread('order')}, follow-up ${share('followed')}`);
  }
} else {
  const { makeWorld, advanceWorld, emit } = await import('../src/world.mjs');
  const { enableLivingWorld } = await import('../src/features/living.mjs');
  const { enterWorld } = await import('../src/features/watcher.mjs');
  const { cast, settle } = await import('../src/watcher/acts.mjs');
  const start = Date.UTC(2026, 11, 22);
  const HOUR = 3_600_000;
  const base = makeWorld([2026, 1962, 1914][index % 3], start);
  Object.assign(base, { id: `reach-${index}`, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(base);
  enterWorld(base, {}, { temper: 'off' });
  advanceWorld(base, start + 6 * HOUR);
  const nations = Object.values(base.nations).filter(nation => nation.life && nation.population > 5e6 && !nation.occupiedBy && !nation.life.sick);
  const rows = [];
  for (const [turn, power] of ['plague', 'prophet', 'rainbow', 'regime', 'death'].entries()) {
    const world = structuredClone(base);
    const target = world.nations[nations[(Number(index) * 7 + turn * 11) % nations.length].id];
    Object.assign(world.watcher.god, { points: 99_999, influence: 9999 });
    const options = { prophet: 'newfaith', regime: target.democratic ? 'Military rule' : 'Parliamentary democracy' };
    const say = (kind, message, details) => emit(world, kind, message, world.lastTick, details);
    const before = { faith: Math.round(target.life.faith.shares.newfaith ?? 0), pride: Math.round(target.life.pride.level), mood: target.happiness, order: target.life.stability, people: Object.values(world.nations).reduce((sum, n) => sum + (n.population || 0), 0), leader: target.leader };
    const act = cast(world, world.watcher.god, { power, target: target.id, option: options[power] }, world.lastTick, say);
    act.odds = 1;
    settle(world, world.watcher.god, act, world.lastTick, say);
    const began = world.lastTick;
    const seen = new Map();
    let days = 0;
    let changedAt = 0;
    let first = null;
    while (world.lastTick < began + 50 * HOUR) {
      advanceWorld(world, world.lastTick + HOUR);
      for (const event of world.events) if (event.hand?.includes(act.id)) seen.set(event.id, event);
      const plague = power === 'plague' && world.plagues.find(item => item.god === 'you');
      if (plague && !plague.over) days = Math.round((world.lastTick - began) / HOUR * 8);
      if (power === 'regime' && !changedAt && target.government === options.regime) { changedAt = world.lastTick; first = [...seen.values()].some(event => /without a shot/.test(event.message)); }
    }
    const others = Object.values(world.nations).filter(nation => nation !== target && nation.life);
    if (power === 'plague') { const plague = world.plagues.find(item => item.god === 'you'); rows.push({ power, reached: plague.reached, dead: Math.round(plague.dead / before.people * 1e6), days, over: plague.over }); }
    if (power === 'prophet') rows.push({ power, before: before.faith, after: Math.round(target.life.faith.shares.newfaith ?? 0), flipped: target.life.faith.top === 'newfaith', others: others.filter(nation => (nation.life.faith.shares.newfaith ?? 0) > 1).length, elsewhere: others.filter(nation => nation.life.faith.top === 'newfaith').length });
    if (power === 'rainbow') rows.push({ power, before: before.pride, after: Math.round(target.life.pride.level), crowned: [...seen.values()].some(event => event.type === 'gayest'), others: [...seen.values()].filter(event => event.type === 'pride-spreads').length, mood: Math.round(target.happiness - before.mood) });
    if (power === 'regime') rows.push({ power, changed: Boolean(changedAt), peaceful: Boolean(first), lasted: target.government === options.regime });
    if (power === 'death') rows.push({ power, changed: target.leader !== before.leader, order: Math.round(target.life.stability - before.order), followed: seen.size > 1 });
  }
  process.send(rows, () => process.exit());
}
