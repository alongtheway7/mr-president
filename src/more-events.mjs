// More of what can happen in the living world: borders that move, the deeds and follies of rulers, faith, weather, invention,
// and what follows from each. Entries have the same shape as those in ./living-events.mjs, which includes them.
import { setBoost } from './boosts.mjs';
import { GAME_DAY } from './events.mjs';
import { pick } from './seeded.mjs';

const low = (value, line) => Math.max(0, line - value) / 10;
const high = (value, line) => Math.max(0, value - line) / 10;
const free = c => !c.n.occupiedBy;
const people = c => (c.n.population ?? 0) / 1e6;
const north = c => Math.abs(c.n.centroid?.[1] ?? 0) > 42;
const timed = (c, id, label, values, days, nation = c.n) => setBoost(nation, `event:${id}`, values, { until: c.t + days * GAME_DAY, label });
const belief = (c, key, amount, nation = c.n) => { if (nation.beliefs && Number.isFinite(nation.beliefs[key])) nation.beliefs[key] = Math.max(0, Math.min(100, nation.beliefs[key] + amount)); };
const story = (id, kind, weight, run, extra = {}) => ({ id, kind, level: 'story', weight, run, ...extra });
const headline = (id, kind, weight, run, extra = {}) => ({ id, kind, level: 'headline', weight, run, ...extra });
const oneOf = (c, ...options) => pick(options, c.next());
const rival = c => c.neighbour(n => !n.owner && c.relation(n)?.status === 'rival');
const friend = c => c.neighbour(n => !n.owner && !n.occupiedBy && c.relation(n)?.status === 'allied');
const stranger = c => c.neighbour(n => !n.owner && !n.occupiedBy && !c.atWar(n) && !c.relation(n));

export const MORE_EVENTS = [
  // Borders
  { id: 'secession', kind: 'borders', level: 'epoch', from: 'breakaway', weight: c => c.canDivide() ? 4 + low(c.s, 42) * 3 : 0,
    run(c) {
      const born = c.divide();
      c.shift({ stability: 6, happiness: -8, approval: -10 });
      c.other = born;
      const hostile = c.next() < .6;
      if (hostile) { c.relate('rival'); c.tag('clash', 160); }
      c.tag('newborn', 260, born);
      c.why ??= `${c.n.name} could not hold itself together.`;
      return `${born.name} declares independence from ${c.n.name}. ${born.leader} raises a new flag${hostile ? ', and two armies dig in along the new border' : ' to church bells and car horns'}.`;
    } },
  story('autonomy', 'reform', c => .1 + (c.trait('reformer') ? .2 : 0), c => { c.shift({ stability: 11, happiness: 4, approval: 4 }); return `${c.n.leader} grants the restless provinces of ${c.n.name} a parliament of their own. The separatists fold up their flag.`; }, { from: 'breakaway' }),
  story('separatists-crushed', 'politics', c => .06 + (c.n.democratic ? 0 : .1) + (c.trait('warlike') ? .12 : 0), c => { c.shift({ stability: 5, happiness: -8 }); return `The army of ${c.n.name} retakes the separatist strongholds near ${c.city}.`; }, { from: 'breakaway', marks: [['ousted', 160]] }),
  story('union-talks', 'diplomacy', c => free(c) && c.canUnite() && c.s > 45 && !c.trait('warlike') && !c.mark('closer') ? .7 : 0,
    c => { c.n.life.suitor = c.other.id; return `${c.n.name} and ${c.other.name} open talks about becoming one country.`; }, { marks: [['closer', 150]], other: friend }),
  { id: 'union', kind: 'borders', level: 'epoch', from: 'closer', weight: c => c.canUnite(c.world.nations[c.n.life.suitor]) ? 3 + high(c.h, 50) : 0, other: c => c.world.nations[c.n.life.suitor] ?? null,
    run(c) {
      const [one, two] = [c.n.name, c.other.name];
      const name = c.unite(c.other);
      delete c.n.life.suitor;
      c.shift({ stability: 8, happiness: 9, approval: 8 });
      return `${one} and ${two} become one country. The new passports say ${name}.`;
    } },
  story('union-fails', 'diplomacy', () => .14, c => { delete c.n.life.suitor; c.shift({ approval: -4 }); return `The talks on a union collapse in ${c.city} over whose anthem to sing.`; }, { from: 'closer' }),
  story('recognised', 'diplomacy', () => 1.2, c => { c.shift({ stability: 9, prosperity: 5, happiness: 5 }); return `One capital after another recognises ${c.n.name}. Stamps are printed in a hurry.`; }, { from: 'newborn' }),
  story('founding-quarrel', 'politics', c => .5 + low(c.s, 55), c => { c.shift({ stability: -8, approval: -6 }); return `The founders of ${c.n.name} fall out over the constitution, the capital and the colour of the flag.`; }, { from: 'newborn', marks: [['unrest', 70]] }),

  // Rule
  story('gaffe', 'politics', c => free(c) ? .5 + (c.trait('reckless') ? 1 : 0) : 0, c => { c.shift({ approval: -5 }); return oneOf(c, `${c.spared ? 'A minister' : c.n.leader} of ${c.n.name} insults a visiting ambassador within earshot of the press.`, `${c.spared ? 'A minister' : c.n.leader} calls the farmers of ${c.n.name} lazy, in a speech to farmers.`); }),
  story('palace-extravagance', 'politics', c => free(c) ? (c.trait('corrupt') ? 1.4 : .1) : 0, c => { c.shift({ approval: -8, prosperity: -2 }); return `${c.spared ? 'The government' : c.n.leader} of ${c.n.name} orders a second palace, with a lake.`; }, { marks: [['scandal', 60]] }),
  story('great-speech', 'politics', c => free(c) ? .25 + (c.trait('beloved') ? 1.2 : 0) : 0, c => { c.shift({ approval: 9, happiness: 4 }); return `A speech by ${c.n.leader} stops the traffic in ${c.city}. People repeat it to each other for weeks.`; }),
  story('decree', 'politics', c => free(c) && !c.n.democratic ? .7 + (c.trait('paranoid') ? .8 : 0) : 0, c => { c.shift({ stability: 5, happiness: -5 }); belief(c, 'liberty', -4); return oneOf(c, `A curfew falls over ${c.n.name}. ${c.who} says it is for the birds.`, `Newspapers in ${c.n.name} must now be approved ${c.spared ? 'by a committee nobody has met' : `by ${c.n.leader} in person`}.`); }),
  story('defection', 'politics', c => c.n.democratic ? 0 : .2 + low(c.s, 45) * .6, c => { c.shift({ approval: -6, stability: -4 }); c.shift({ approval: 2 }, c.other); return `A minister of ${c.n.name} crosses into ${c.other.name} with a suitcase full of papers.`; }, { other: rival, marks: [['scandal', 70]] }),
  story('hunger-strike', 'politics', c => c.mark('ousted') ? .8 : 0, c => { c.because('ousted'); c.shift({ approval: -6, happiness: -2 }); return `A prisoner in ${c.city} refuses food, and the whole of ${c.n.name} counts the days.`; }, { marks: [['unrest', 60]] }),
  story('amnesty', 'reform', c => c.mark('ousted') && (c.trait('reformer') || c.trait('pious')) ? 1.4 : 0, c => { c.because('ousted'); c.shift({ stability: 7, happiness: 5 }); return `${c.n.leader} opens the prisons of ${c.n.name}. Old enemies walk home together.`; }),
  story('census', 'government', c => free(c) && c.p > 40 ? .3 : 0, c => { c.shift({ stability: 3 }); return `${c.n.name} counts its people and finds ${Math.max(1, Math.round(people(c) * 10) / 10)} million, one of whom claims to be two hundred years old.`; }),
  story('new-capital', 'government', c => free(c) && people(c) > 12 && c.p > 45 ? .16 : 0, c => { c.shift({ prosperity: 4, approval: -4 }); return `${c.n.leader} announces a new capital for ${c.n.name}, in a place nobody can find.`; }),
  story('dynasty-wedding', 'government', c => /monarch|sultan|empire|emirate|kingdom/i.test(c.n.government) && free(c) ? .9 : 0, c => { c.relate('allied'); c.shift({ happiness: 7, approval: 6 }); c.shift({ happiness: 4 }, c.other); return `A royal wedding joins ${c.n.name} and ${c.other.name}. Nobody mentions the last war.`; }, { other: stranger }),
  story('double', 'strange', c => free(c) && c.trait('paranoid') ? .5 : 0, c => { c.shift({ approval: -4 }); return `Two people in ${c.city} both insist that they are ${c.n.leader}. The guards salute both, to be safe.`; }),
  story('youngest', 'government', c => free(c) && c.n.democratic ? .15 : 0, c => { c.shift({ approval: 6 }); belief(c, 'equality', 2); return `${c.n.name} seats the youngest minister in its history. They bring their own chair.`; }),
  headline('general-strike', 'economy', c => free(c) ? low(c.h, 42) * .8 : 0, c => { c.shift({ prosperity: -9, stability: -8, approval: -8 }); return `A general strike stops ${c.n.name}. In ${c.city} you can hear the clocks.`; }, { marks: [['unrest', 90], ['slump', 60]] }),
  story('police-strike', 'politics', c => free(c) && c.p < 50 ? .3 + low(c.s, 45) * .4 : 0, c => { c.shift({ stability: -6 }); return `The police of ${c.city} go home over unpaid wages. Crime falls, briefly.`; }),

  // Between countries
  story('summit', 'diplomacy', c => free(c) && !c.atWar() ? .3 + (c.trait('reformer') ? .5 : 0) : 0, c => { c.relate('allied'); c.shift({ approval: 4 }); return `${c.n.leader} and ${c.other.leader} walk alone by the river in ${c.city}, and return as allies.`; }, { other: stranger }),
  story('spy-ring', 'diplomacy', c => free(c) ? .5 + (c.trait('paranoid') ? .6 : 0) : 0, c => { c.shift({ stability: -2 }); return oneOf(c, `A ring of spies from ${c.other.name} is broken in ${c.city}. The piano teacher was their chief.`, `${c.n.name} trades a captured spy to ${c.other.name} on a bridge at dawn.`); }, { other: rival, marks: [['clash', 60]] }),
  story('assassins-traced', 'diplomacy', c => .9, c => { c.because('vacant'); c.relate('rival'); return `Investigators in ${c.n.name} trace the plot to ${c.other.name}, which denies everything twice.`; }, { from: 'vacant', keep: true, marks: [['clash', 140]], other: c => c.neighbour(n => !n.owner && !n.occupiedBy && c.relation(n)?.status !== 'allied') }),
  story('alliance-frays', 'diplomacy', c => free(c) ? .35 + (c.trait('reckless') ? .5 : 0) : 0, c => { c.relate(null); return `${c.n.name} walks out of its alliance with ${c.other.name} over an unpaid bill.`; }, { other: c => { const other = friend(c); return other && !c.relation(other).historical ? other : null; } }),
  story('river-dispute', 'diplomacy', c => free(c) && (c.mark('drought') || c.next() < .2) ? .6 : 0, c => { if (c.mark('drought')) c.because('drought'); c.relate('rival'); c.shift({ prosperity: -3 }, c.other); return `${c.n.name} dams a river that ${c.other.name} drinks from.`; }, { other: stranger, marks: [['clash', 100]] }),
  story('football-war', 'strange', c => c.year > 1900 && free(c) ? .14 : 0, c => { c.relate('rival'); return `A disputed goal between ${c.n.name} and ${c.other.name} brings both ambassadors home.`; }, { years: [1900, 2200], other: stranger, marks: [['clash', 50]] }),
  story('canal', 'construction', c => free(c) && c.p > 55 ? .35 : 0, c => { c.shift({ prosperity: 6 }); c.shift({ prosperity: 5 }, c.other); return `${c.n.name} and ${c.other.name} finish the canal their grandparents started.`; }, { other: friend }),
  story('trade-pact', 'diplomacy', c => free(c) && c.p > 45 ? .4 : 0, c => { c.shift({ prosperity: 5 }); c.shift({ prosperity: 5 }, c.other); return `${c.n.name} and ${c.other.name} drop their tolls. By evening the border smells of each other’s bread.`; }, { other: friend }),
  story('truce-of-songs', 'war', c => c.atWar() ? .25 : 0, c => { c.shift({ happiness: 3 }); return `For one night the guns stop, and soldiers of ${c.n.name} sing across the wire.`; }),
  story('siege-hunger', 'war', c => c.atWar() ? .5 + low(c.p, 45) : 0, c => { c.shift({ happiness: -7, prosperity: -5 }); return `Bread is rationed by the slice in ${c.city} as the war goes on.`; }, { marks: [['hunger', 50]] }),
  story('deserters', 'war', c => c.atWar() ? low(c.h, 45) : 0, c => { timed(c, 'deserters', 'Deserters', { combat: -.08 }, 20); return `Whole companies from ${c.n.name} walk home for the harvest.`; }),
  story('veterans', 'politics', c => !c.atWar() && c.mark('refugees') ? .3 : low(c.p, 38) * .4, c => { c.shift({ stability: -5 }); return `Old soldiers camp outside the ministry in ${c.city} and ask for their pensions.`; }, { marks: [['unrest', 50]] }),

  // Land, sea and sky
  headline('tsunami', 'disaster', c => c.quakes() && people(c) > 1 ? .16 : 0, c => { c.shift({ prosperity: -14, happiness: -11, stability: -6, population: -.002 }); return `The sea draws back from ${c.city}, and returns as a wall.`; }, { marks: [['disaster', 100], ['sickness', 40]] }),
  story('landslide', 'disaster', c => c.quakes() ? .35 : .08, c => { c.shift({ prosperity: -4, happiness: -3, population: -.0002 }); return `A hillside gives way above ${c.city} after a week of rain.`; }, { marks: [['disaster', 40]] }),
  story('great-frost', 'disaster', c => north(c) ? .4 : 0, c => { c.shift({ prosperity: -5, happiness: -4 }); return `The rivers of ${c.n.name} freeze solid. Birds fall from the air over ${c.city}.`; }, { marks: [['hunger', 45]] }),
  story('heatwave', 'disaster', c => north(c) ? .15 : .4, c => { c.shift({ prosperity: -3, happiness: -4 }); return `Tar runs in the streets of ${c.city}, and everyone sleeps on the roofs.`; }, { marks: [['drought', 60]] }),
  story('locusts', 'disaster', c => c.dry() ? .4 : 0, c => { c.shift({ prosperity: -7, happiness: -4 }); return `Locusts darken the sky over ${c.n.name} for three days.`; }, { marks: [['hunger', 80]] }),
  headline('great-fire', 'disaster', c => people(c) > 2 ? .14 : 0, c => { c.shift({ prosperity: -12, happiness: -9, stability: -5 }); return `A bakery fire takes half of ${c.city} with it.`; }, { marks: [['disaster', 90]] }),
  story('silent-spring', 'disaster', c => c.p > 60 ? .2 : 0, c => { c.shift({ happiness: -3, prosperity: -2 }); return `Fish float belly up past ${c.city}. The mill upstream has no comment.`; }, { marks: [['sickness', 40]], years: [1850, 2200] }),
  story('bumper-crop', 'economy', c => c.mark('drought') || c.mark('hunger') ? 0 : .35, c => { c.shift({ prosperity: 6, happiness: 5 }); return `Barns in ${c.n.name} are full to the rafters, and pumpkins are given away in ${c.city}.`; }),
  story('rescue', 'culture', c => .5, c => { c.because('disaster'); c.shift({ happiness: 7, stability: 3 }); return `After nine days a child is pulled alive from the ruins of ${c.city}. All of ${c.n.name} weeps.`; }, { from: 'disaster', keep: true }),
  story('looters', 'politics', c => low(c.s, 50) * 1.2, c => { c.shift({ stability: -6, approval: -4 }); return `Looters reach the ruins of ${c.city} before the ambulances do.`; }, { from: 'disaster', marks: [['unrest', 60]] }),
  story('new-island', 'strange', c => c.quakes() ? .05 : 0, c => { c.shift({ happiness: 2 }); return `A new island rises off ${c.n.name}, steaming. Three countries and one hermit claim it.`; }),

  // Health
  story('miracle-drug', 'health', c => (c.n.techLevel ?? 0) > 40 ? .3 : 0, c => { c.shift({ happiness: 5, prosperity: 3 }); c.n.techLevel = Math.min(100, c.n.techLevel + 1); return `A mould on a forgotten sandwich in ${c.city} turns out to cure almost everything.`; }, { years: [1900, 2200] }),
  story('bad-well', 'health', c => .15 + low(c.p, 42) * .4, c => { c.shift({ happiness: -4 }); return `One bad well makes half of ${c.city} ill.`; }, { marks: [['sickness', 40]] }),
  story('quacks', 'health', c => c.mark('sickness') ? .9 : 0, c => { c.because('sickness'); c.shift({ happiness: -2, prosperity: -1 }); return `Bottled moonlight is selling out in ${c.city}. The doctors of ${c.n.name} are furious.`; }),
  story('baby-boom', 'culture', c => high(c.h, 58) * .6, c => { c.shift({ happiness: 3, population: .002 }); return `Every maternity ward in ${c.n.name} is full. Nine months ago there was a power cut.`; }),

  // Faith and thought
  story('relic', 'faith', c => (c.n.beliefs?.tradition ?? 50) > 45 ? .35 : .1, c => { c.shift({ happiness: 4 }); belief(c, 'tradition', 3); return `A relic is found under a car park in ${c.city}, and the queue to see it circles the town.`; }, { marks: [['faith', 90]] }),
  story('weeping-statue', 'faith', c => c.trait('pious') || c.h < 40 ? .5 : .1, c => { c.shift({ happiness: 3 }); return `A statue weeps in ${c.city}. The plumber is not believed.`; }, { marks: [['faith', 100]] }),
  story('schism', 'faith', c => .55, c => { c.shift({ stability: -6 }); return `The faithful of ${c.n.name} split over a single comma.`; }, { from: 'faith', marks: [['unrest', 40]] }),
  story('pilgrimage', 'faith', c => .7, c => { c.shift({ prosperity: 4, happiness: 3 }); return `Pilgrims fill every bed in ${c.city}, and sleep in the bakeries too.`; }, { from: 'faith' }),
  story('banned-book', 'culture', c => !c.n.democratic || c.trait('paranoid') ? .6 : .05, c => { c.shift({ approval: -3 }); belief(c, 'liberty', 3); return `${c.n.name} bans a book, and by Friday everyone has read it.`; }, { marks: [['unrest', 30]] }),
  story('philosopher', 'culture', c => c.p > 45 ? .3 : .05, c => { belief(c, 'liberty', 4); return `A philosopher in ${c.city} argues that nobody should be in charge. The lectures are full.`; }),
  story('moral-crusade', 'culture', c => (c.n.beliefs?.tradition ?? 50) > 58 ? .5 : 0, c => { c.shift({ happiness: -4, stability: 2 }); belief(c, 'tradition', 5); return `The dance halls of ${c.city} are boarded up in the name of decency. The cellars fill instead.`; }),

  // Invention, money and art
  story('great-work', 'construction', c => free(c) && c.p > 58 ? .5 : 0, c => { c.shift({ prosperity: 3, happiness: 5, approval: 4 }); return oneOf(c, `The longest bridge in the world opens in ${c.city}. A dog crosses first.`, `A tower rises over ${c.city} until the clouds have to go round.`); }),
  story('expedition', 'research', c => (c.n.techLevel ?? 0) > 30 && c.p > 45 ? .3 : 0, c => { c.shift({ happiness: 5, approval: 4 }); return c.year >= 1961 && (c.n.techLevel ?? 0) > 60 ? `${c.n.name} sends a crew into orbit. They report that borders cannot be seen from there.` : `An expedition from ${c.n.name} returns from the ice with frostbite and a map.`; }),
  story('science-prize', 'research', c => (c.n.techLevel ?? 0) > 45 ? .4 : .03, c => { c.shift({ happiness: 3, approval: 2 }); c.n.techLevel = Math.min(100, (c.n.techLevel ?? 0) + 1); return `A shy professor from ${c.city} explains why time runs forward. ${c.n.name} declares a holiday.`; }),
  story('laboratory-fire', 'research', c => (c.n.techLevel ?? 0) > 40 ? .2 : 0, c => { c.shift({ prosperity: -4, stability: -2 }); return `Something in a laboratory in ${c.city} glows, hums, and takes the roof off.`; }, { marks: [['disaster', 30]], years: [1890, 2200] }),
  story('bubble', 'economy', c => high(c.p, 58) * .4, c => { c.shift({ prosperity: 6 }); return `Everyone in ${c.city} is buying ${oneOf(c, 'tulips', 'railway shares', 'swampland', 'racing pigeons')}. Prices double weekly.`; }, { marks: [['boom', 100]] }),
  story('counterfeit', 'economy', c => .15 + low(c.p, 45) * .3, c => { c.shift({ prosperity: -5, stability: -2 }); return `One banknote in ten in ${c.n.name} is false. The false ones are better printed.`; }, { marks: [['slump', 60]] }),
  headline('default', 'economy', c => free(c) ? low(c.p, 28) * .7 : 0, c => { c.shift({ prosperity: -8, stability: -8, approval: -9 }); return `${c.n.name} cannot pay its debts, and sends its creditors a polite letter.`; }, { marks: [['slump', 150], ['unrest', 60]] }),
  story('heist', 'economy', () => .1, c => { c.shift({ prosperity: -1, happiness: 2 }); return `The vault of the national bank in ${c.city} is found empty except for a thank-you note.`; }),
  story('fashion', 'culture', c => high(c.p, 50) * .4, c => { c.shift({ happiness: 3, prosperity: 2 }); return `The enormous hats of ${c.city} are copied from one ocean to the other.`; }),
  story('jealous', 'diplomacy', c => 1.1, c => { c.relate('rival'); return `${c.n.name} is tired of hearing how wonderful ${c.other.name} is.`; }, { from: 'jealous', marks: [['clash', 60]], other: c => c.neighbour(n => !n.owner && c.relation(n)?.status !== 'allied' && n.life?.prosperity > c.p) }),
  story('masterpiece', 'culture', c => c.mark('unrest') || c.atWar() ? .5 : .15, c => { c.shift({ happiness: 5 }); return `A painting of the troubles in ${c.n.name} makes hardened generals cry.`; }),
  story('duel', 'strange', c => c.year < 1920 && free(c) ? .3 : 0, c => { c.shift({ approval: 3 }); return `Two ministers of ${c.n.name} duel at dawn in ${c.city}. Both miss, and go to breakfast.`; }, { years: [1000, 1920] }),
  story('double-moon', 'strange', () => .012, c => `Two moons are seen over ${c.city}. The second one is gone by morning.`, { marks: [['faith', 60]] }),
  story('town-swap', 'strange', () => .012, c => `Everyone in a village near ${c.city} wakes up in the wrong house. They decide to leave it at that.`),
  story('cat-minister', 'strange', c => free(c) ? .012 : 0, c => `A cat has been signing decrees in ${c.n.name} for a month. Approval is up.`),
];
