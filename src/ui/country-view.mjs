// One country on one screen: its condition, its leader, how it is moving, who it loves and hates, and what may come next.
import { UNIT_NAMES } from '../battle-units.mjs';
import { CONDITIONS } from '../pulse.mjs';
import { TRAITS } from '../leaders.mjs';
import { DOCTRINES } from '../watcher/levels.mjs';
import { follows } from './follow.mjs';
import { conditionTint, icon, tintFor } from './icons.mjs';
import { app, colors, html, request, shortDate, gameDate, units, warsFor, coalitionName } from './store.mjs';
import { eventRow, nationChip } from './world-view.mjs';
import { countryRecords } from './records.mjs';
import { favouriteRow, powerList, watcher } from './powers-view.mjs';

const FRESH = 45_000;

// Fetched when a country is opened, and again now and then while it stays open.
export async function loadCountry(id, onReady) {
  if (!id || !app.state.world?.vitals) return;
  const held = app.country;
  if (held?.id === id && (held.loading || Date.now() - held.at < FRESH)) return;
  app.country = { ...(held?.id === id ? held : {}), id, loading: true, at: Date.now() };
  try {
    const query = encodeURIComponent(id);
    const [details, history] = await Promise.all([request(`/api/country?id=${query}`), request(`/api/chronicle?nation=${query}&limit=5`)]);
    if (app.country.id !== id) return;
    app.country = { id, details, events: history.events, at: Date.now() };
  } catch {
    if (app.country.id === id) app.country = { ...app.country, loading: false, failed: true };
  }
  onReady();
}

const word = (value, steps) => steps.find(([line]) => value >= line)[1];
const TRENDS = [
  { key: 'happiness', name: 'Happiness', show: value => `${value}%`, of: 100 },
  { key: 'approval', name: 'Approval', show: value => `${value}%`, of: 100 },
  { key: 'prosperity', name: 'Prosperity', show: value => word(value, [[70, 'Rich'], [45, 'Steady'], [25, 'Poor'], [0, 'Destitute']]), of: 100 },
  { key: 'stability', name: 'Order', show: value => word(value, [[65, 'Firm'], [40, 'Holding'], [25, 'Shaky'], [0, 'Failing']]), of: 100 },
  { key: 'population', name: 'People', show: value => units(value * 1000) },
  { key: 'strength', name: 'Strength', show: value => String(value) },
];

function sparkline(values, of) {
  if (values.length < 2) return '<svg class="spark" viewBox="0 0 100 28" aria-hidden="true"><path d="M0 14H100"/></svg>';
  const low = of ? Math.max(0, Math.min(...values) - 6) : Math.min(...values);
  const high = of ? Math.min(of, Math.max(...values) + 6) : Math.max(...values);
  const span = high - low || 1;
  const points = values.map((value, index) => [(index / (values.length - 1) * 97).toFixed(1), (high === low ? 14 : 25 - (value - low) / span * 22).toFixed(1)]);
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="M${points.map(point => point.join(' ')).join('L')}"/></svg>`;
}

function trend({ key, name, show, of }, values) {
  const now = values.at(-1);
  if (now === undefined) return '';
  const change = now - values[0];
  const direction = Math.abs(change) < Math.max(1, Math.abs(values[0]) * .015) ? 'steady' : change > 0 ? 'rising' : 'falling';
  return `<div class="trend-cell ${direction}"><dt>${name}</dt><dd><strong>${show(now)}</strong><span class="visually-hidden">, ${direction} over six months</span></dd>${sparkline(values, of)}</div>`;
}

// Faith, Pride, sickness and movements, as they are now.
function currents(facts) {
  if (!facts) return '';
  const { faiths, rising, estimated, pride, awakening, gayest, ill, movement } = facts;
  return `${ill.map(item => `<section class="current" style="--tint:${conditionTint('plague')}"><p>${icon('plague')}<span><strong>${html(item.name.replace(/^./, letter => letter.toUpperCase()))}</strong>: ${item.now} in every hundred are ill.${item.shut ? ' The borders are closed.' : ''}</span></p></section>`).join('')}
    ${movement ? `<section class="current" style="--tint:${conditionTint('revolt')}"><p>${icon('law')}<span>${['An idea is spreading', 'A movement is growing', 'It is coming to a head'][movement.stage - 1]}: <strong>${html(movement.to)}</strong>.</span></p></section>` : ''}
    ${faiths.length ? `<section><h3>What people believe</h3><div class="faith-bar" role="img" aria-label="${faiths.map(item => `${html(item.name)} ${item.share}%`).join(', ')}">${faiths.map(item => `<i style="flex:${Math.max(1, item.share)};background:${colors[item.id]}"></i>`).join('')}</div>
      <ul class="faiths">${faiths.filter(item => item.share >= 1).map(item => `<li><i style="background:${colors[item.id]}"></i>${html(item.name.replace(/^./, letter => letter.toUpperCase()))} <b>${item.share}%</b></li>`).join('')}</ul>
      ${rising ? `<p class="quiet-text">${html(rising.replace(/^./, letter => letter.toUpperCase()))} is spreading here.</p>` : ''}${estimated ? '<p class="quiet-text">The starting shares are an estimate. No record survives for that year.</p>' : ''}</section>` : ''}
    ${pride === null ? '' : `<section class="pride"><header><h3>Pride</h3><strong>${gayest ? 'Gayest Nation on Earth' : pride >= 82 ? 'Spectacular' : pride >= 60 ? 'Proud' : pride >= 38 ? 'Open' : pride >= 18 ? 'Quiet' : 'Hidden'}</strong></header><span class="bar rainbow" role="img" aria-label="${pride} out of 100"><i style="width:${Math.max(3, pride)}%"></i></span>${awakening ? '<p class="quiet-text">Something wonderful is under way.</p>' : ''}</section>`}`;
}

const MARKS = {
  drought: 'Drought', hunger: 'Hunger', unrest: 'Unrest', clash: 'Border trouble', scandal: 'Scandal', ill: 'The leader is ill', sickness: 'Sickness', disaster: 'After the disaster',
  boom: 'Boom years', slump: 'Slump', faith: 'New faith stirring', resource: 'New riches', ousted: 'Exiles plotting', refugees: 'Refugees arriving', vacant: 'A chair to fill', martyr: 'A martyr’s cause', newfaith: 'A new majority', reaction: 'The old guard waits', breakaway: 'Separatists', closer: 'Talks of a union', newborn: 'A new country', jealous: 'Envy',
};
const MARK_TINT = { sickness: 'plague', unrest: 'revolt', clash: 'war', hunger: 'revolt', boom: 'thriving', resource: 'thriving', faith: 'faith' };

// Military formations, technology, readiness and industrial capacity.
function capabilitiesCard(cap) {
  if (!cap) return '';
  const unitRows = cap.units ? Object.entries(UNIT_NAMES)
    .filter(([kind]) => kind === 'troops' || (cap.units[kind] ?? 0) > 0)
    .map(([kind, label]) => `<span class="unit-pill"><b>${label}</b> ${units(cap.units[kind] ?? 0)}</span>`).join('') : '';
  return `<section class="capabilities"><h3>Strength and industry</h3>
    ${unitRows ? `<div class="unit-pills">${unitRows}</div>` : ''}
    <dl class="cap-grid">
      <div><dt>Technology</dt><dd><strong>${cap.tech}</strong><span>/100</span></dd></div>
      <div><dt>Readiness</dt><dd><strong>+${cap.defense * 4}%</strong><span>lvl ${cap.defense}/10</span></dd></div>
      <div><dt>Armouries</dt><dd><strong>${cap.factories}</strong><span>${cap.factories === 1 ? 'factory' : 'factories'}</span></dd></div>
      <div><dt>Battle fronts</dt><dd><strong>${cap.fronts}</strong><span>${cap.economy.replace(' economy', '')}</span></dd></div>
    </dl></section>`;
}

// What this country is to a god, and what a god can do to it.
function divine(nation, facts) {
  const own = watcher();
  if (!own || !nation.life) return '';
  const favourite = own.favourites.find(item => item.nation === nation.id);
  const { election, devotion = 0, doctrine = null, canGuide = false } = facts ?? {};
  const canSteer = canGuide || Boolean(favourite) || own.pace === 'almighty';
  const activeDoctrine = doctrine ?? own.doctrines?.[nation.id] ?? null;
  const war = warsFor(nation.id)[0];
  return `<section class="divine">
    ${favourite ? `<ul class="rows">${favouriteRow(favourite)}</ul>` : `<button type="button" class="button" data-cmd="favour" data-id="${html(nation.id)}">${icon('heart')}Make it your favourite</button>`}
    ${devotion ? `<p class="quiet-text">Devotion to you: ${devotion}%${facts?.patron === 'you' ? '. You are its patron.' : ''}</p>` : ''}
    ${devotion >= own.temples.needs && own.temples.held.length < own.temples.most && !own.temples.held.some(temple => temple.nation === nation.id) ? `<button type="button" class="button" data-cmd="temple" data-id="${html(nation.id)}"${own.influence < own.temples.cost ? ' disabled' : ''}>${icon('temple')}Raise a temple for ${own.temples.cost}</button>` : ''}
    ${facts?.warded ? `<p class="quiet-text">Under your ward.</p>` : ''}${facts?.shielded ? `<p class="quiet-text">You are shielding its leader.</p>` : ''}
    ${!nation.occupiedBy ? `<div class="actions">
      ${!war ? `<button type="button" class="button" data-cmd="power" data-id="incite" data-target="${html(nation.id)}"${own.level < 2 ? ' disabled' : ''}>${icon('war')}${own.level < 2 ? 'Send to war (lvl 2)' : 'Send to war…'}</button>` : ''}
      <button type="button" class="button" data-cmd="power" data-id="arm" data-target="${html(nation.id)}">${icon('build')}Build strength</button>
    </div>` : ''}
    ${canSteer && !nation.occupiedBy ? `<div class="doctrine-box"><h3>Guide this nation</h3>
      <div class="doctrines" role="group" aria-label="National direction">${Object.entries(DOCTRINES).map(([id, item]) => `<button type="button" class="doctrine-btn" data-cmd="doctrine" data-nation="${html(nation.id)}" data-id="${id}" aria-pressed="${activeDoctrine === id}">${icon(item.icon)}<span>${html(item.name)}</span></button>`).join('')}</div>
      <p class="quiet-text">${activeDoctrine && DOCTRINES[activeDoctrine] ? html(DOCTRINES[activeDoctrine].about) : 'Choose how its rulers spend, build and wage war.'}</p></div>`
      : !nation.occupiedBy ? '<p class="quiet-text">Make it your favourite or reach 40% devotion to steer its national direction.</p>' : ''}
    ${election ? `<p>${icon('vote')} <span>Votes in ${election.days} days. ${html(nation.leader)} has a ${election.leader}% chance of staying${election.contested ? ', and more than one god is pushing' : ''}.</span></p>` : ''}
    <details data-panel-key="country:powers"><summary>All divine powers here</summary>${powerList(own, { target: nation.id }, (id, power) => power.target !== 'war' && (power.target !== 'election' || election))}
      ${war ? `<ul class="powers">
        <li><button type="button" class="power" data-cmd="power" data-id="rally" data-war="${html(war.id)}"${own.level < 4 ? ' disabled' : ''}>${icon('clash')}<span><strong>Draw into a war</strong><span>${own.level < 4 ? 'Opens at level 4' : 'Call another country into this fight.'}</span></span></button></li>
        <li><button type="button" class="power" data-cmd="power" data-id="tide" data-war="${html(war.id)}"${own.level < 5 ? ' disabled' : ''}>${icon('war')}<span><strong>Turn the tide of war</strong><span>${own.level < 5 ? 'Opens at level 5' : 'Lean on one side of it.'}</span></span></button></li>
        <li><button type="button" class="power" data-cmd="power" data-id="ceasefire" data-war="${html(war.id)}"${own.level < 6 ? ' disabled' : ''}>${icon('pact')}<span><strong>Demand a ceasefire</strong><span>${own.level < 6 ? 'Opens at level 6' : 'Stop the fighting now.'}</span></span></button></li>
      </ul>` : ''}</details></section>`;
}

export function renderCountry() {
  const nation = app.nations.get(app.selected);
  const feature = app.features.get(app.selected)?.properties;
  if (!nation) {
    return `<section><h2>${feature ? html(feature.historicalName) : 'Choose a country'}</h2>
      <p class="quiet-text">${feature ? 'Nobody governs this land.' : 'Pick one on the map, or search for it by name.'}</p></section>`;
  }
  const held = app.country?.id === nation.id ? app.country : null;
  const details = held?.details;
  const following = follows(nation.id);
  const traits = nation.life?.traits.map(id => TRAITS[id]?.name).filter(Boolean) ?? [];
  const since = details?.since ? gameDate(details.since) : null;
  const wars = warsFor(nation.id);
  const names = ids => ids.map(nationChip).join('');
  const holder = nation.occupiedBy ? app.nations.get(nation.occupiedBy) : null;
  return `<section class="country-head" style="--tint:${conditionTint(nation.condition)}">
      <header><h2 class="country-title">${html(nation.name)}</h2>
        <button type="button" class="icon-button follow" data-cmd="follow" data-id="${html(nation.id)}" aria-pressed="${following}" aria-label="${following ? 'Stop following' : 'Follow'} ${html(nation.name)}">${icon('star')}</button></header>
      ${nation.condition ? `<p class="condition">${icon(nation.condition)}${CONDITIONS[nation.condition]}${holder ? ` by ${html(holder.name)}` : ''}</p>` : '<p class="quiet-text">No permanent residents.</p>'}
    </section>
    ${nation.life ? `<section class="leader"><div>${icon('person')}</div><div><p><strong>${html(nation.leader)}</strong></p>
      <p class="quiet-text">${html([nation.leaderTitle, traits.join(' and ').toLowerCase()].filter(Boolean).join(', '))}${since ? `. In office since ${shortDate.format(since)}` : ''}</p>
      <p class="quiet-text">${html(nation.government)}${nation.party ? `, ${html(nation.party)}` : ''}</p></div></section>` : ''}
    ${wars.map(war => `<section class="at-war"><p>${icon('war')}<span>${html(coalitionName(war, 'attackers'))} against ${html(coalitionName(war, 'defenders'))}</span></p>
      <div class="actions"><button type="button" class="button" data-cmd="watch-battle" data-id="${html(war.id)}">Watch the front</button>
      ${watcher() ? `<button type="button" class="button" data-cmd="power" data-id="tide" data-war="${html(war.id)}"${watcher().level < 5 ? ' disabled' : ''}>Turn the tide</button>
      <button type="button" class="button" data-cmd="power" data-id="rally" data-war="${html(war.id)}"${watcher().level < 4 ? ' disabled' : ''}>Draw ally in</button>` : ''}</div></section>`).join('')}
    ${divine(nation, details?.divine)}
    ${details ? `<section><h3 class="visually-hidden">Over the last six months</h3><dl class="trends">${TRENDS.map(item => trend(item, details.trends[item.key])).join('')}</dl></section>
      ${capabilitiesCard(details.capabilities)}
      ${currents(details.currents)}
      ${details.marks.length ? `<section><h3>Still felt</h3><ul class="marks">${details.marks.map(mark => `<li style="--tint:${conditionTint(MARK_TINT[mark.tag])}"><strong>${MARKS[mark.tag] ?? html(mark.tag)}</strong><span>${html(mark.message)}</span></li>`).join('')}</ul></section>` : ''}
      ${details.prospects.length ? `<section><h3>What may come next</h3><ul class="prospects">${details.prospects.map(item => `<li style="--tint:${tintFor(item.kind, item.id)}"><span>${html(item.label)}</span><i style="width:${Math.max(4, item.share)}%"></i><b>${item.share}%</b></li>`).join('')}</ul></section>` : ''}
      ${details.friends.length || details.foes.length ? `<section class="ties">${details.friends.length ? `<h3>Friends</h3><div class="chips">${names(details.friends)}</div>` : ''}${details.foes.length ? `<h3>Enemies</h3><div class="chips">${names(details.foes)}</div>` : ''}</section>` : ''}
      <section><header><h3>Recently</h3><button type="button" class="text-button" data-cmd="history-of" data-id="${html(nation.id)}">Full history</button></header>
        ${held.events?.length ? `<ol class="events">${held.events.map(eventRow).join('')}</ol>` : '<p class="quiet-text">Nothing worth writing down yet.</p>'}</section>`
    : held?.failed ? `<section><p class="quiet-text">The details could not be loaded. They will be tried again shortly.</p></section>`
      : nation.life ? '<section class="waiting" aria-label="Loading"><i></i><i></i><i></i></section>' : ''}
    <section><details data-panel-key="country:records"><summary>Historical record</summary>${countryRecords(nation)}</details></section>
`;
}
