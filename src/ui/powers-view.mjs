// The Powers screen: who you are, what you can do, and what has come of it. And the sheet where a power is cast.
import { DOCTRINES, DOMAIN_MOST, DOMAINS, MASTERY, PACES, RANKS } from '../watcher/levels.mjs';
import { BOOSTS, POWERS } from '../watcher/powers.mjs';
import { dayOf, nationChip } from './world-view.mjs';
import { icon } from './icons.mjs';
import { renderVow } from './fate-view.mjs';
import { pressureOf, worldList } from './timeline-view.mjs';
import { sigil } from './sigils.mjs';
import { app, button, coalitionName, html, request } from './store.mjs';

export const watcher = () => app.state.world?.watcher ?? null;
const nameOf = id => app.nations.get(id)?.name ?? id;
const rankName = id => RANKS.find(rank => rank.id === id)?.name ?? '';
const percent = value => `${Math.round(value * 100)}%`;

const STATUS = { waiting: 'The world has not answered yet', working: 'At work', worked: 'It worked', failed: 'Nothing came of it', backfired: 'It backfired', faded: 'It came to nothing', missed: 'Too late' };

function actRow(act) {
  const tone = { worked: 'good', backfired: 'bad', failed: 'dull', faded: 'dull', missed: 'dull' }[act.status] ?? 'live';
  const more = act.count > act.echoes.length ? `<li class="quiet-text">and ${act.count - act.echoes.length} smaller things</li>` : '';
  return `<li class="act ${tone}">${icon(POWERS[act.power].icon)}<div><p><strong>${html(act.title)}</strong></p>
    <p class="why">${html(act.status === 'waiting' ? `${STATUS.waiting}. ${act.odds}% chance.` : act.note ?? STATUS[act.status])}</p>
    ${act.echoes.length ? `<ol class="chain">${act.echoes.map(echo => `<li><span>${html(dayOf(echo.at))}</span>${html(echo.message)}</li>`).join('')}${more}</ol>` : ''}</div></li>`;
}

export function renderHand(limit = 3) {
  const own = watcher();
  if (!own?.acts.length) return '';
  // The acts with the longest reach are the ones worth telling.
  const acts = [...own.acts].sort((a, b) => (['waiting', 'working'].includes(b.status) - ['waiting', 'working'].includes(a.status)) || b.count - a.count || b.at - a.at).slice(0, limit);
  return `<section><header><h2>Your hand at work</h2><button type="button" class="text-button" data-cmd="tab" data-id="powers">All of it</button></header><ol class="acts">${acts.map(actRow).join('')}</ol></section>`;
}

export function renderInfluence() {
  const own = watcher();
  if (!own) return '';
  const full = Math.min(1, own.influence / own.cap);
  return `<button type="button" class="influence" data-cmd="tab" data-id="powers" title="${own.perDay} each day">
    <span class="moon" style="--full:${(full * 100).toFixed(1)}%" aria-hidden="true"></span><span><strong>${own.influence}</strong><span class="of"> of ${own.cap} Influence</span></span></button>`;
}

function character(own) {
  const share = own.needed ? own.into / own.needed * 100 : 100;
  return `<section class="god-head">${sigil(own.sigil, { rank: own.rank, size: 72 })}<div><h2 class="country-title">${html(own.name)}</h2>
      <p>${rankName(own.rank)}, level ${own.level}</p>
      <span class="bar" role="img" aria-label="${Math.round(share)}% of the way to the next level"><i style="width:${share.toFixed(1)}%"></i></span>
      <p class="quiet-text">${own.needed ? `${own.needed - own.into} more to level ${own.level + 1}` : 'There is nothing above you.'}</p></div></section>
    ${own.unspent || Object.keys(own.domains).length ? `<section><header><h3>${own.unspent ? `${own.unspent} ${own.unspent === 1 ? 'point' : 'points'} to spend` : 'Your domains'}</h3>
      ${Object.keys(own.domains).length && own.respec ? '<button type="button" class="text-button" data-cmd="respec">Start over</button>' : ''}</header>
      <ul class="domains">${Object.entries(DOMAINS).map(([id, domain]) => {
        const held = own.domains[id] ?? 0;
        return `<li><div><strong>${domain.name}</strong><span>${domain.about}</span></div><b title="${held >= MASTERY ? 'Mastered: backfires are half as likely' : `Mastery at ${MASTERY}`}">${held}${held >= MASTERY ? '★' : ''}</b>
          ${own.unspent && held < DOMAIN_MOST ? `<button type="button" class="icon-button" data-cmd="domain" data-id="${id}" aria-label="Put a point into ${domain.name}">${icon('plus')}</button>` : ''}</li>`;
      }).join('')}</ul><p class="quiet-text">Each point makes that domain’s powers 3% cheaper and 2% surer.</p></section>` : ''}`;
}

// Where Influence comes from, and what would bring more of it.
const SOURCES = { level: ['Your level', 'Every level brings more.'], favourites: ['Favourites', 'They pay for how far they have risen since you chose them.'], believers: ['Believers', 'Help countries, and their devotion pays.'], temples: ['Temples', 'Influence spent once that pays for good.'] };
function incomeCard(own) {
  const { speed = 192 } = app.state.world;
  const { held, most, cost, needs } = own.temples;
  const ready = Object.entries(own.devotion).filter(([id, devotion]) => devotion >= needs && !held.some(temple => temple.nation === id) && app.nations.get(id)?.life).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return `<section class="income"><header><h3>Your Influence grows by</h3><strong>${own.perDay} a day</strong></header>
    <p class="quiet-text">That is about ${(own.perDay * speed / 24).toFixed(1)} an hour of your time${speed < 192 ? `. On Fast it would be ${(own.perDay * 8).toFixed(1)}` : ''}.</p>
    <dl>${Object.entries(SOURCES).map(([key, [name, about]]) => `<div><dt><strong>${name}</strong><span>${about}</span></dt><dd>${own.sources[key] ? `+${own.sources[key]}` : '0'}</dd></div>`).join('')}</dl>
    ${held.length ? `<ul class="rows">${held.map(temple => `<li><button type="button" class="row" data-cmd="map-select" data-id="${html(temple.nation)}">${icon('temple')}<strong>${html(nameOf(temple.nation))}</strong><span>+${temple.pays} a day</span></button></li>`).join('')}</ul>` : ''}
    ${held.length < most ? ready.length ? ready.map(([id]) => `<button type="button" class="button" data-cmd="temple" data-id="${html(id)}"${own.influence < cost ? ' disabled' : ''}>${icon('temple')}Raise a temple in ${html(nameOf(id))} for ${cost}</button>`).join('') : `<p class="quiet-text">You may raise ${held.length ? 'another temple' : 'a temple'} for ${cost} Influence, in any country at least ${needs}% devoted to you. Blessings, healing and calm win devotion.</p>` : `<p class="quiet-text">A higher level allows more temples.</p>`}</section>`;
}

const KINDS = [['help', 'To help'], ['harm', 'To harm'], ['either', 'To steer']];
export function powerList(own, fields = {}, only = () => true) {
  // What lies far ahead is kept out of the way.
  const ahead = [...new Set(Object.values(POWERS).map(power => power.level).filter(level => level > own.level))].sort((a, b) => a - b)[1] ?? 99;
  // History is bent from the list of what it holds.
  const list = keep => powersOf(own, fields, (id, power) => power.target !== 'fate' && only(id, power) && keep(power));
  const later = list(power => power.level > ahead);
  return `${list(power => power.level <= ahead)}${later ? `<details data-panel-key="powers:later"><summary>What you will be able to do</summary>${later}</details>` : ''}`;
}
function powersOf(own, fields, only) {
  return KINDS.map(([kind, title]) => {
    const items = Object.entries(POWERS).filter(([id, power]) => power.kind === kind && only(id, power)).sort((a, b) => a[1].level - b[1].level);
    if (!items.length) return '';
    return `<h3>${title}</h3><ul class="powers">${items.map(([id, power]) => {
      const locked = own.level < power.level;
      const data = Object.entries({ id, ...fields }).map(([key, value]) => ` data-${key}="${html(value)}"`).join('');
      return `<li><button type="button" class="power" data-cmd="power"${data}${locked ? ' disabled' : ''}>${icon(power.icon)}<span><strong>${power.name}</strong><span>${locked ? `Opens at level ${power.level}` : `${html(power.about.split('. ')[0].replace(/\.$/, ''))}.`}</span></span></button></li>`;
    }).join('')}</ul>`;
  }).join('');
}

function ritualCard(own) {
  const { ritual } = own;
  if (!ritual) return '';
  const share = Math.round(ritual.paid / ritual.cost * 100);
  return `<section class="ritual"><h3>A ritual</h3><p><strong>${html(ritual.title)}</strong></p>
    <span class="bar" role="img" aria-label="${share}% complete"><i style="width:${share}%"></i></span>
    <p class="quiet-text">${ritual.paid} of ${ritual.cost} given.${ritual.torn ? ' Someone has torn at it.' : ''}</p>
    <div class="actions">${button(`Give ${Math.min(own.influence, Math.ceil(ritual.cost - ritual.paid))}`, 'ritual-give', {}, '', own.influence < 1)}<button type="button" class="text-button" data-cmd="ritual-abandon">Let it go</button></div></section>`;
}

// Another god is asking for something. Shown first thing, because it does not wait for ever.
export function pleaCard() {
  const own = watcher();
  const from = own?.plea && own.rivals.find(rival => rival.id === own.plea.from);
  if (!from) return '';
  const { power, target, other, war, option, text, pays, until } = own.plea;
  return `<section class="offer plea">${sigil(from.id, { rank: from.rank, size: 44, hue: from.hue })}<div><p><strong>${from.name} ${from.title} asks for your help.</strong></p><p>${html(text)}</p>
    <p class="quiet-text">${pays} Influence in thanks, and a friend. Asked until ${html(dayOf(until))}.</p>
    <div class="actions">${button(POWERS[power].name, 'power', { id: power, ...(target ? { target } : {}), ...(other ? { other } : {}), ...(war ? { war } : {}), ...(option ? { option } : {}) })}<button type="button" class="text-button" data-cmd="plea-refuse">Refuse</button></div></div></section>`;
}

function pantheon(own) {
  if (!own.rivals.length) return '';
  const offer = own.offer && own.rivals.find(rival => rival.id === own.offer.from);
  return `${pleaCard()}<section><h3>Other gods</h3>
    ${offer ? `<div class="offer"><p><strong>${offer.name} offers a truce.</strong> Leave each other’s favourites alone for a year.</p><div class="actions">${button('Accept', 'truce', { accept: 'true' })}<button type="button" class="text-button" data-cmd="truce" data-accept="false">Refuse</button></div></div>` : ''}
    <ul class="gods">${own.rivals.map(rival => `<li>${sigil(rival.id, { rank: rival.rank, size: 44, hue: rival.hue })}<div><p><strong>${rival.name} ${rival.title}</strong>, level ${rival.level}</p>
      <p class="quiet-text">${rival.nature} ${rival.mood === 'at truce' ? 'At truce with you.' : `${rival.mood[0].toUpperCase()}${rival.mood.slice(1)}.`}</p>
      ${rival.favourites.length ? `<div class="chips">${rival.favourites.map(nationChip).join('')}</div>` : ''}</div></li>`).join('')}</ul></section>`;
}

export function favouriteRow(item) {
  const rise = item.rise > 0 ? `Risen ${item.rise}` : item.rise < 0 ? `Fallen ${-item.rise}` : 'As you found it';
  const mandate = item.doctrine && DOCTRINES[item.doctrine] ? ` · ${DOCTRINES[item.doctrine].name}` : '';
  return `<li><button type="button" class="row" data-cmd="map-select" data-id="${html(item.nation)}">${icon('heart')}<strong>${html(nameOf(item.nation))}</strong><span class="${item.rise > 0 ? 'positive' : item.rise < 0 ? 'danger-text' : 'quiet-text'}">${rise}${item.patron === 'you' ? ', yours' : ''}${html(mandate)}</span></button></li>`;
}

export function renderPowers() {
  const own = watcher();
  if (!own) {
    return `<section><h2>Powers</h2><p class="quiet-text">This world belongs to nobody. Sign in and you get one of your own, where you can whisper to leaders, turn wars and tip elections.</p></section>
      <section>${KINDS.map(([kind, title]) => `<h3>${title}</h3><ul class="powers">${Object.values(POWERS).filter(power => power.kind === kind && power.target !== 'fate').map(power => `<li class="power">${icon(power.icon)}<span><strong>${power.name}</strong><span>${power.about}</span></span></li>`).join('')}</ul>`).join('')}</section>`;
  }
  if (app.casting) return renderSheet(own);
  const free = own.slots - own.favourites.length;
  const currentPace = own.pace ?? 'standard';
  return `${character(own)}${incomeCard(own)}${ritualCard(own)}
    <section><h3>Favourites</h3>${own.favourites.length ? `<ul class="rows">${own.favourites.map(favouriteRow).join('')}</ul>` : ''}
      ${free ? `<p class="quiet-text">${own.favourites.length ? `You may choose ${free} more.` : 'Choose a nation to raise.'} Open a country and make it yours. Powers cost less there, you can guide its focus, and its rise feeds you.</p>` : ''}</section>
    ${renderVow()}
    <section class="power-lists">${powerList(own)}</section>
    ${own.acts.length ? `<section><h3>What you have done</h3><ol class="acts">${own.acts.map(actRow).join('')}</ol></section>` : ''}
    ${pantheon(own)}
    <section class="world-controls"><h3>This world</h3>
      <div class="field"><span>Your divine reach</span>${choice('pace', Object.entries(PACES).map(([id, { name }]) => [id, name]), currentPace)}
        <p class="quiet-text">${html(PACES[currentPace]?.about ?? '')}</p></div>
      <div class="actions"><button type="button" class="button" data-cmd="skip-days" data-days="30">${icon('next')}Leap forward 30 days</button></div>
      <label class="switch"><input type="checkbox" data-away${app.state.clock?.whenAway === 'pause' ? ' checked' : ''}><span>Stop time when I leave<small>Otherwise it goes on for three days without you.</small></span></label>
    </section>
    <section><h3>Your worlds</h3>${worldList()}<button type="button" class="button" data-cmd="new-world">Begin another</button></section>`;
}

// --- The sheet

const ready = casting => {
  const power = POWERS[casting.power];
  return (power.target === 'fate' ? casting.fate : power.target === 'war' ? casting.war && (!power.ally || casting.target) : casting.target) && (power.target !== 'pair' || casting.other) && (!(power.options || power.people) || casting.option);
};
const quoteKey = casting => new URLSearchParams(Object.entries({ power: casting.power, target: casting.target, other: casting.other, war: casting.war, fate: casting.fate, option: casting.option, boost: casting.boost || '' }).filter(([, value]) => value)).toString();

// Who could be called to power in the chosen country.
async function loadPeople(casting, onReady) {
  const { target } = casting;
  if (!target || casting.peopleOf === target) return;
  Object.assign(casting, { peopleOf: target, people: null, option: null });
  try {
    const { callable } = await request(`/api/country?id=${encodeURIComponent(target)}`);
    if (app.casting !== casting || casting.peopleOf !== target) return;
    casting.people = callable;
  } catch (error) {
    if (app.casting === casting) casting.error = error.message;
  }
  onReady();
}

// Prices move with the world, so they are asked for again now and then.
export async function loadQuote(onReady) {
  const { casting } = app;
  if (casting && POWERS[casting.power].people) await loadPeople(casting, onReady);
  if (!casting || app.casting !== casting || !ready(casting)) return;
  const key = quoteKey(casting);
  if (casting.key === key && (casting.loading || Date.now() - casting.asked < 12_000)) return;
  Object.assign(casting, { key, loading: true, asked: Date.now(), ...(casting.key === key ? {} : { fresh: false }) });
  try {
    const terms = await request(`/api/quote?${key}`);
    if (app.casting !== casting || casting.key !== key) return;
    Object.assign(casting, { terms, loading: false, fresh: true, error: null });
  } catch (error) {
    if (app.casting !== casting || casting.key !== key) return;
    Object.assign(casting, { loading: false, error: error.message });
  }
  onReady();
}

const choice = (cmd, items, chosen) => `<div class="choice" role="radiogroup">${items.map(([id, name]) => `<button type="button" role="radio" aria-checked="${String(id) === String(chosen)}" data-cmd="${cmd}" data-id="${html(id)}">${html(name)}</button>`).join('')}</div>`;

const TITLES = { call: 'Who', prophet: 'Which faith', regime: 'Toward what', cataclysm: 'What kind' };
const longChoice = (casting, options) => `<label class="field"><span>${TITLES[casting.power] ?? 'Which'}</span><select data-cast="option"><option value="">Choose</option>${options.map(([id, name]) => `<option value="${html(id)}"${id === casting.option ? ' selected' : ''}>${html(id === 'newfaith' && app.state.world.newFaith ? app.state.world.newFaith.replace(/^./, letter => letter.toUpperCase()) : name)}</option>`).join('')}</select></label>`;

function targets(casting, power) {
  const slot = (key, title) => {
    const picking = casting.picking === key;
    return `<div class="field"><span>${title}</span><button type="button" class="slot${picking ? ' picking' : ''}" data-cmd="pick" data-id="${key}" aria-pressed="${picking}">${casting[key] ? `<strong>${html(nameOf(casting[key]))}</strong>` : 'Choose on the map'}<span>${picking ? 'Tap a country' : 'Change'}</span></button></div>`;
  };
  if (power.target === 'fate') { const pressure = pressureOf(casting.fate); return pressure ? `<p class="fate-title"><strong>${html(pressure.title)}</strong><span>${html(pressure.on)}</span></p>` : '<p class="quiet-text">That is already history.</p>'; }
  if (power.target === 'war') {
    const wars = (app.state.world.wars ?? []).filter(war => war.status !== 'ended');
    if (!wars.length) return '<p class="quiet-text">No war is being fought. Beat the drums of war first, or give it time.</p>';
    const select = `<label class="field"><span>Which war</span><select data-cast="war"><option value="">Choose a war</option>${wars.map(war => `<option value="${html(war.id)}"${war.id === casting.war ? ' selected' : ''}>${html(nameOf(war.attacker))} against ${html(nameOf(war.defender))}</option>`).join('')}</select></label>`;
    return power.ally ? `${select}${slot('target', 'Who joins')}` : select;
  }
  const firstLabel = casting.power === 'incite' ? 'Send' : power.target === 'pair' ? 'Between' : 'Where';
  const secondLabel = casting.power === 'incite' ? 'Against' : 'And';
  return `${slot('target', firstLabel)}${power.target === 'pair' ? slot('other', secondLabel) : ''}`;
}

function verdict(terms) {
  if (terms.shift) {
    const { before, after, of, contested, days } = terms.shift;
    return `<div class="odds"><span class="visually-hidden">Chance of ${html(of)} goes from</span><s>${percent(before)}</s>${icon('next')}<strong>${percent(after)}</strong></div>
      <p class="quiet-text">${html(of)}${days !== undefined ? `. The vote is in ${days} ${days === 1 ? 'day' : 'days'}` : ''}.${contested ? ' Another god is pulling the other way.' : ''}</p>`;
  }
  return `<div class="odds"><strong>${percent(terms.chance)}</strong></div><p class="quiet-text">chance that it works${terms.days ? `. The world answers in ${terms.days} ${terms.days === 1 ? 'day' : 'days'}` : ''}.</p>`;
}

function renderSheet(own) {
  const { casting } = app;
  const power = POWERS[casting.power];
  const { terms } = casting;
  const complete = ready(casting);
  const shown = complete && terms && casting.fresh;
  const war = casting.war && app.state.world.wars.find(item => item.id === casting.war);
  const sideChoice = power.target === 'war' && war && power.options?.[0]?.[0] === 'attackers';
  const options = power.people ? casting.people?.map(person => [person.name, `${person.name} (${person.known})`]) : power.target === 'fate' && pressureOf(casting.fate)?.grave ? power.options.slice(0, 1) : sideChoice ? [['attackers', `For ${coalitionName(war, 'attackers')}`], ['defenders', `For ${coalitionName(war, 'defenders')}`]] : power.options;
  return `<section class="sheet"><header><h2>${power.name}</h2><button type="button" class="icon-button" data-cmd="cast-close" aria-label="Put it away">${icon('close')}</button></header>
    <p>${html(power.about)}</p>
    ${targets(casting, power)}
    ${power.people && casting.target && options && !options.length ? '<p class="quiet-text">Nobody there is known well enough. Try a bigger country, or a later year.</p>' : options && (power.target !== 'war' || war) ? power.people || options.length > 4 ? longChoice(casting, options) : choice('cast-option', options, casting.option) : ''}
    ${complete ? choice('cast-boost', BOOSTS.map((_, index) => [index, ['A touch', 'A push', 'All you have'][index]]), casting.boost ?? 0) : ''}
    ${shown && terms.cost ? `<div class="verdict">${verdict(terms)}</div>
      <dl class="price">${terms.factors.map(factor => `<div><dt>${html(factor.label)}</dt><dd>×${factor.value}</dd></div>`).join('')}<div class="total"><dt>Price</dt><dd>${terms.cost} Influence</dd></div></dl>
      ${power.risk ? `<p class="quiet-text"><strong>If it goes wrong:</strong> ${html(power.risk)}</p>` : ''}` : ''}
    ${shown && terms.blocked ? `<p class="${terms.short ? 'quiet-text' : 'danger-text'}">${html(terms.short ? `You have ${own.influence}. ${own.ritual ? 'Finish your ritual before you start another.' : 'You can begin a ritual with that, and give the rest over the coming days.'}` : terms.blocked)}</p>` : ''}
    ${casting.error ? `<p class="danger-text">${html(casting.error)}</p>` : ''}
    ${complete && !shown && !casting.error ? '<div class="waiting" aria-label="Weighing it up"><i></i><i></i></div>' : ''}
    ${shown && terms.short && !own.ritual && own.influence >= 1 ? '<button type="button" class="button primary" data-cmd="ritual">Begin a ritual</button>' : ''}
    <button type="button" class="cast" data-cast-button${shown && !terms.blocked && !casting.sending ? '' : ' disabled'}><i></i><span>${shown && terms.cost ? `Hold to spend ${terms.cost}` : 'Hold to cast'}</span></button>
    ${shown && terms.short ? '' : `<p class="quiet-text">You have ${own.influence}.</p>`}</section>`;
}
