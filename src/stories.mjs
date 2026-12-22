// Running stories: events that follow from one another, wars and world crises, each with what may come next.
//
// world.stories = [{ id, kind, type, level, title, why, nations, events, count, startedAt, at, tag, tagFrom, tagUntil, place }]
import { domesticTime, realDomesticDeadline } from './clock.mjs';
import { capital, countOf, plaguesNow } from './currents/health.mjs';
import { GAME_DAY, levelRank } from './events.mjs';
import { contested } from './watcher/pushes.mjs';

const KEPT = 60;
const SHOWN = 14;
const EVENTS_KEPT = 12;
// Wars and crises are told from their own state rather than from their dispatches.
const TOLD_ELSEWHERE = new Set(['war', 'battle', 'epoch']);
const PLAGUE_TYPES = new Set(['plague-spreads', 'plague-begins', 'quarantine', 'treatment']);

// What usually follows each kind of trouble or luck.
const NEXT = {
  drought: 'Famine, unless the rains return', hunger: 'Bread riots in the cities', unrest: 'Reform, a crackdown or an uprising',
  clash: 'Talks, or a war', scandal: 'A resignation or an inquiry', ill: 'A recovery or a funeral', sickness: 'A cure, or it spreads',
  disaster: 'Rebuilding, or anger at the relief effort', boom: 'More growth, or a crash', slump: 'Layoffs before any recovery',
  faith: 'A revival or a clash of faiths', resource: 'New money and new scandals', ousted: 'The exiles may return', refugees: 'A welcome or a backlash', vacant: 'A smooth handover, or a fight for the chair',
  breakaway: 'Independence, autonomy or the army', closer: 'A union, if the talks survive', newborn: 'Recognition, or a quarrel among the founders', jealous: 'Envy, or imitation',
  martyr: 'A cause that outlives its leader', newfaith: 'The government must embrace it or fight it', reaction: 'The old guard may strike back',
};
const URGENT = ['breakaway', 'closer', 'newborn', 'vacant', 'reaction', 'newfaith', 'martyr', 'hunger', 'sickness', 'unrest', 'clash', 'scandal', 'ill', 'slump', 'disaster', 'drought', 'refugees', 'ousted', 'faith', 'boom', 'resource'];

export function trackStory(world, event) {
  if (PLAGUE_TYPES.has(event.type)) return;
  const rank = levelRank(event.level);
  const stories = world.stories ??= [];
  let story = event.causes?.length ? stories.find(entry => entry.events.some(id => event.causes.includes(id))) : null;
  if (!story && (rank < 1 || TOLD_ELSEWHERE.has(event.kind) || event.level === 'epoch' || (!event.tags?.length && rank < 2))) return;
  if (!story) {
    story = { id: `s${event.id}`, startedAt: event.at, count: 0, events: [], nations: [], level: event.level };
    stories.unshift(story);
  } else if (rank < 1) return;
  // The latest turn is the headline, and what led to it is the reason.
  Object.assign(story, { kind: event.kind, type: event.type, title: event.message, why: event.why ?? null, at: event.at, count: story.count + 1,
    ...(event.place ? { place: event.place } : {}) });
  if (rank > levelRank(story.level)) story.level = event.level;
  story.events = [event.id, ...story.events].slice(0, EVENTS_KEPT);
  story.nations = [...new Set([...event.nations, ...story.nations])].slice(0, 8);
  const now = domesticTime(world, event.at);
  const tag = URGENT.find(name => event.tags?.includes(name));
  Object.assign(story, { tag: tag ?? null, tagFrom: now, tagUntil: tag ? now + 90 * GAME_DAY : now + 20 * GAME_DAY });
  event.storyId = story.id;
  if (event.hand) story.hand = true;
}

export function closeStories(world, domesticNow) {
  if (!world.stories?.length) return;
  world.stories = world.stories.filter(story => story.tagUntil > domesticNow).slice(0, KEPT);
}

const weightOf = (world, ids) => Math.max(0, ...ids.map(id => Math.log10(Math.max(1, (world.nations[id]?.population ?? 0) / 1e6)))) * 9;

function warStory(world, war) {
  const [attacker, defender] = [war.attacker, war.defender].map(id => world.nations[id]);
  const front = (war.progress ?? 0) - (war.defenseProgress ?? 0);
  const speed = war.theater?.speed ?? 0;
  const days = Math.max(1, Math.round(war.battleDays ?? 0));
  const title = !war.fightingSince ? `${attacker.name} prepares to attack ${defender.name}.`
    : Math.abs(front) < .1 ? `${attacker.name} and ${defender.name} are locked in battle.`
      : front > 0 ? `${defender.name} is losing the war with ${attacker.name}.` : `${attacker.name}'s attack on ${defender.name} is collapsing.`;
  const closing = speed && Math.sign(speed) === Math.sign(front || speed) ? (1 - Math.abs(front)) / Math.abs(speed) : null;
  const left = closing === null ? null : Math.max(1, Math.round(Math.min(closing, 80 - days)));
  return {
    id: `war:${war.id}`, warId: war.id, ...(world.watcher && contested(war.fates) ? { contested: true } : {}), kind: 'war', type: 'war', level: 'headline', title, why: war.why ?? `Day ${days} of the fighting.`,
    next: left === null ? 'The tide may turn' : `${front >= 0 ? defender.name : attacker.name} ${left > 60 ? 'can hold for months' : `could fall within ${left} ${left === 1 ? 'day' : 'days'}`}`,
    progress: Math.round(Math.abs(front) * 100), measure: 'How far the front has moved', nations: [...war.attackers, ...war.defenders],
    at: war.engagement?.startedAt ?? war.startsAt, startedAt: war.startsAt, count: war.engagement?.number ?? 1,
    score: 62 + Math.abs(front) * 22 + weightOf(world, [war.attacker, war.defender]) + (war.attackers.length + war.defenders.length) * 2,
  };
}

function crisisStory(world, view) {
  const active = world.crises?.active;
  if (!active) return [];
  const progress = Math.min(100, Math.round(active.progress / active.target * 100));
  return [{
    id: active.id, kind: 'world', type: active.type, level: 'epoch', title: `${view.title}.`, why: view.summary,
    next: progress >= 70 ? 'The world may yet contain it' : 'It could leave lasting damage', progress, measure: 'How far the world has contained it',
    nations: [], at: active.startedAt, startedAt: active.startedAt, count: 1, score: 58,
  }];
}

function plagueStory(world, plague) {
  const ill = Object.values(world.nations).filter(nation => nation.life?.sick?.[plague.id]?.now > .002).sort((a, b) => (b.population ?? 0) * b.life.sick[plague.id].now - (a.population ?? 0) * a.life.sick[plague.id].now);
  if (!ill.length) return [];
  const worst = ill[0];
  return [{
    id: `plague:${plague.id}`, kind: 'health', type: 'plague', level: 'headline', title: plague.reached > 1 ? `${capital(plague.name)} has reached ${plague.reached} countries.` : `${capital(plague.name)} takes hold in ${worst.name}.`,
    why: `${worst.name} has it worst: ${Math.max(1, Math.round(worst.life.sick[plague.id].now * 100))} in every hundred are ill. ${plague.dead ? `${countOf(plague.dead)} have died.` : ''}`.trim(),
    next: plague.cure > .5 ? 'A cure is close' : plague.reached > 12 ? 'It could reach half the world' : 'It spreads, or it burns out', progress: Math.round(plague.cure * 100), measure: 'How near a cure is',
    nations: ill.slice(0, 8).map(nation => nation.id), at: realDomesticDeadline(world, plague.began), startedAt: realDomesticDeadline(world, plague.began), count: plague.reached, ...(plague.god === 'you' ? { hand: true } : {}),
    score: 40 + Math.min(45, plague.reached * 3) + weightOf(world, [worst.id]),
  }];
}

// The stories worth showing first. The browser moves followed ones up.
export function viewStories(world, crisisView) {
  if (!world.living) return [];
  const now = domesticTime(world, world.lastTick);
  const chains = (world.stories ?? []).map(story => {
    const age = (now - story.tagFrom) / GAME_DAY;
    return {
      id: story.id, ...(story.hand ? { hand: true } : {}), kind: story.kind, type: story.type, level: story.level, title: story.title, why: story.why, nations: story.nations, place: story.place ?? null,
      next: story.tag ? NEXT[story.tag] : null, at: story.at, startedAt: story.startedAt, count: story.count, tag: story.tag,
      progress: story.tag ? Math.min(100, Math.round(age / ((story.tagUntil - story.tagFrom) / GAME_DAY) * 100)) : null, measure: 'How long this has been building',
      score: levelRank(story.level) * 24 + Math.min(story.count, 6) * 9 + 26 * Math.exp(-age / 14) + weightOf(world, story.nations.slice(0, 2)) -
        // News that leads nowhere makes way for stories that do.
        (story.tag || story.count > 1 ? 0 : 22),
    };
  });
  const wars = world.wars.filter(war => war.status !== 'ended').map(war => warStory(world, war));
  return [...wars, ...plaguesNow(world).flatMap(plague => plagueStory(world, plague)), ...crisisStory(world, crisisView ?? {}), ...chains].sort((a, b) => b.score - a.score).slice(0, SHOWN)
    .map(({ score, ...story }) => ({ ...story, score: Math.round(score / 5) * 5 }));
}

// Plain words for what the director may choose next in a country.
export const PROSPECTS = {
  scandal: 'A scandal', resignation: 'A resignation', cleared: 'An inquiry that clears the leader', protest: 'Mass protests', crackdown: 'A crackdown',
  concession: 'Concessions to the crowd', uprising: 'A successful uprising', coup: 'A coup', 'plot-foiled': 'A failed plot', purge: 'A purge',
  assassination: 'An assassination', 'leader-ill': 'The leader falls ill', 'leader-dies': 'The leader dies', 'leader-recovers': 'The leader recovers',
  'exile-returns': 'Exiles return', charter: 'A charter of rights', separatists: 'A separatist movement', liberation: 'Liberation', resistance: 'Sabotage by the resistance',
  'border-clash': 'A border clash', ultimatum: 'An ultimatum', 'border-talks': 'Border talks', mutiny: 'A mutiny', 'war-hero': 'A war hero',
  refugees: 'Refugees arrive', aid: 'Aid for a neighbour', quake: 'An earthquake', 'great-quake': 'A great earthquake', eruption: 'An eruption', storm: 'A storm',
  'great-storm': 'A devastating storm', flood: 'Floods', drought: 'A drought', wildfire: 'Wildfires', rebuilt: 'A quick recovery', 'relief-failure': 'A failed relief effort',
  famine: 'Famine', 'poor-harvest': 'A failed harvest', 'rains-return': 'The rains return', 'bread-riot': 'Bread riots', outbreak: 'An outbreak', epidemic: 'An epidemic',
  'sickness-spreads': 'Sickness from next door', cure: 'A cure', prophet: 'A prophet', revival: 'A religious revival', 'faith-clash': 'A clash of faiths',
  secession: 'A declaration of independence', autonomy: 'Self-rule for the provinces', 'separatists-crushed': 'A campaign against the separatists', 'union-talks': 'Talks about a union', union: 'A union of two countries', 'union-fails': 'The end of the union talks',
  recognised: 'Recognition by the world', 'founding-quarrel': 'A quarrel among the founders', 'general-strike': 'A general strike', 'spy-ring': 'A spy scandal', 'assassins-traced': 'An accusation against a neighbour', 'alliance-frays': 'The end of an alliance',
  'river-dispute': 'A quarrel over water', summit: 'A summit', 'trade-pact': 'A trade pact', tsunami: 'A tsunami', 'great-frost': 'A hard frost', heatwave: 'A heatwave', locusts: 'Locusts', 'great-fire': 'A great fire', looters: 'Looting', rescue: 'A rescue',
  amnesty: 'An amnesty', decree: 'A harsh decree', defection: 'A defection', bubble: 'A speculative bubble', default: 'Bankruptcy', schism: 'A schism', pilgrimage: 'A pilgrimage', 'great-work': 'A great monument', 'baby-boom': 'A baby boom',
  boom: 'A boom', crash: 'A crash', 'bank-run': 'A bank run', layoffs: 'Mass layoffs', recovery: 'A recovery', discovery: 'A great discovery',
  'calm-succession': 'A smooth handover', 'snap-election': 'A snap election', 'power-struggle': 'A fight for the chair', heirs: 'A war of heirs', 'martyr-rises': 'A martyr’s cause', 'faith-adopted': 'A new state faith',
  'faith-suppressed': 'A ban on the new faith', 'faith-tolerated': 'Peace between the faiths', 'counter-revolution': 'A counter-revolution', pamphlet: 'A movement for change', 'plague-begins': 'A new plague', 'resource-boom': 'A resource boom', strike: 'A strike', festival: 'A festival', art: 'A golden age', pride: 'A Pride celebration', invention: 'An invention',
};
