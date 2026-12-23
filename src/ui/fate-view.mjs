// Omens, vows and ages: what the player foretells, what they promise, and what history made of it.
import { THEMES } from '../currents/eras.mjs';
import { natureOf } from '../watcher/gods.mjs';
import { icon } from './icons.mjs';
import { app, button, html, toast } from './store.mjs';
import { dayOf } from './world-view.mjs';

const SIGN_ICONS = { war: 'war', vote: 'vote', fall: 'crown', richer: 'market', storm: 'clash', plague: 'plague' };
const own = () => app.state.world?.watcher;
const capital = text => text.replace(/^./, letter => letter.toUpperCase());

const amounts = stakes => [...new Set([stakes.least, Math.round((stakes.least + stakes.most) / 2), stakes.most])];
export function stakeNow() {
  const list = amounts(own().stakes);
  return list.includes(app.stake) ? app.stake : list[0];
}

export function renderOmens() {
  const god = own();
  if (!god?.stakes) return '';
  const open = god.omens.filter(omen => omen.status === 'open');
  const past = god.omens.filter(omen => omen.status !== 'open').slice(0, 3);
  if (!god.signs.length && !god.omens.length) return '';
  const stake = stakeNow();
  const full = open.length >= god.stakes.open;
  return `<section class="omens"><header><h2>Omens</h2>${god.right ? `<span class="quiet-text">${god.right} came true</span>` : ''}</header>
    ${open.length ? `<ul class="omen-list">${open.map(omen => `<li class="open">${icon(SIGN_ICONS[omen.kind])}<div><p><strong>${html(omen.text)}</strong></p><p class="quiet-text">You staked ${omen.stake}. It pays ${Math.round(omen.stake * omen.pays)} if it comes true.</p></div></li>`).join('')}</ul>` : ''}
    ${full ? `<p class="quiet-text">You hold ${open.length} omens. Wait for one to come true, or not.</p>` : god.signs.length ? `<p class="quiet-text">Say what will happen, and stake Influence on it. You win nothing if you have a hand in it.</p>
      <div class="choice" role="radiogroup" aria-label="How much to stake">${amounts(god.stakes).map(amount => `<button type="button" role="radio" aria-checked="${amount === stake}" data-cmd="stake" data-id="${amount}">${amount}</button>`).join('')}</div>
      <ul class="omen-list">${god.signs.map(sign => `<li>${icon(SIGN_ICONS[sign.kind])}<div><p>${html(sign.text)}</p><p class="quiet-text">About ${sign.chance}% likely. Pays ${sign.pays} times your stake.</p></div>
        <button type="button" class="button" data-cmd="omen" data-id="${html(sign.id)}"${god.influence < stake ? ' disabled' : ''}>Stake ${stake}</button></li>`).join('')}</ul>` : '<p class="quiet-text">No new signs tonight.</p>'}
    ${past.length ? `<ul class="omen-list past">${past.map(omen => `<li class="${omen.status}">${icon(omen.status === 'true' ? 'star' : SIGN_ICONS[omen.kind])}<div><p>${html(omen.text)}</p><p class="quiet-text">${html(omen.note)}</p></div></li>`).join('')}</ul>` : ''}</section>`;
}

export function renderVow() {
  const god = own();
  if (!god) return '';
  if (god.vow) {
    const share = Math.round(god.vow.share * 100);
    return `<section class="vow"><h3>Your vow</h3><p><strong>${html(god.vow.text)}</strong></p>
      <span class="bar" role="img" aria-label="${share}% of the way"><i style="width:${share}%"></i></span>
      <p class="quiet-text">By ${html(dayOf(god.vow.until))}. Keep it for ${god.vow.pays} Influence.</p>
      <button type="button" class="text-button" data-cmd="vow-break">Break it</button></section>`;
  }
  if (!god.vows?.length) return god.lastVow ? `<section class="vow"><h3>Vows</h3><p class="quiet-text">${god.lastVow.kept ? 'Kept' : 'Not kept'}: ${html(god.lastVow.text)}. Another will come to mind.</p></section>` : '';
  return `<section class="vow"><h3>Make a vow</h3><p class="quiet-text">One long aim at a time. Keep it, and it pays well.</p><ul class="omen-list">${god.vows.map(vow => `<li>${icon('star')}<div><p>${html(vow.text)}</p><p class="quiet-text">${vow.pays} Influence, within ${vow.years} ${vow.years === 1 ? 'year' : 'years'}.</p></div>${button('Vow', 'vow', { id: vow.id })}</li>`).join('')}</ul></section>`;
}

// The age, beside the date.
export function eraLine() {
  const era = app.state.world?.era;
  if (!era) return '';
  const rename = era.nameable && app.state.world.watcher ? '<button type="button" class="text-button" data-cmd="name-age">Name it</button>' : '';
  return era.name ? `<p class="era"><strong>${html(capital(era.name))}</strong><span>${era.yours ? 'You named it. An' : 'An'} age of ${html(THEMES[era.theme].toLowerCase())}</span>${rename}</p>` : `<p class="era"><strong>A new age</strong><span>It has no name yet</span>${rename}</p>`;
}

const godName = id => id === 'you' ? 'You' : natureOf(id)?.name ?? id;
export function ageSummary(age) {
  const facts = [
    [age.counts.wars, age.counts.wars === 1 ? 'war declared' : 'wars declared'], [age.counts.leaders, age.counts.leaders === 1 ? 'leader fell' : 'leaders fell'],
    [`${age.people >= 0 ? '+' : ''}${age.people}%`, 'people'], ...(age.counts.born ? [[age.counts.born, age.counts.born === 1 ? 'country born' : 'countries born']] : []),
  ];
  const mine = age.gods ? [
    age.rise ? `${age.rise.name} ${age.rise.by > 0 ? `grew richer by ${age.rise.by}` : age.rise.by < 0 ? `grew poorer by ${-age.rise.by}` : 'stayed as it was'} in your care.` : '',
    age.act ? `Your longest reach: ${age.act.title}. ${age.act.count} things followed from it.` : '', age.omen ? `Your best omen won ${age.omen.won}: “${age.omen.text}”` : '',
    age.omens ? `${age.omens} ${age.omens === 1 ? 'omen' : 'omens'} came true.` : '', age.vows ? `You kept ${age.vows} ${age.vows === 1 ? 'vow' : 'vows'}.` : '', age.record ? 'It was your greatest age so far.' : age.before ? `Your greatest age is still ahead by ${age.before - age.points} points.` : '',
  ].filter(Boolean) : [];
  return `<div class="age"><dl>${facts.map(([value, name]) => `<div><dt>${html(name)}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>
    ${age.gods ? `<p><strong>${age.winner === 'you' ? 'This age was yours.' : `This age belonged to ${html(godName(age.winner))}.`}</strong></p>
    <ol class="age-gods">${age.gods.map(god => `<li${god.id === 'you' ? ' class="you"' : ''}><span>${html(godName(god.id))}</span><i style="width:${Math.max(2, Math.round(god.points / Math.max(1, age.gods[0].points) * 100))}%"></i><b>${god.points}</b></li>`).join('')}</ol>` : ''}
    ${mine.length ? `<ul>${mine.map(line => `<li>${html(line)}</li>`).join('')}</ul>` : ''}</div>`;
}

export function renderAges() {
  const ages = app.state.world?.ages ?? [];
  if (!ages.length) return '';
  return `<section class="ages"><h3>Ages past</h3>${ages.map(age => `<details data-panel-key="age:${age.number}"><summary>${html(capital(age.name))}<span class="quiet-text"> ${html(dayOf(age.from))} to ${html(dayOf(age.to))}</span></summary>${ageSummary(age)}</details>`).join('')}</section>`;
}

// Says so when an omen or a vow is decided.
let decided = null;
export function announceFate() {
  const god = own();
  const world = app.state.world?.id;
  if (!god?.omens) return;
  const settled = new Set([...god.omens.filter(omen => omen.status !== 'open').map(omen => omen.id), ...(god.lastVow ? [`vow-${god.lastVow.at}`] : [])]);
  if (decided?.world === world) {
    const omen = god.omens.find(item => settled.has(item.id) && !decided.settled.has(item.id));
    if (omen) toast(`${omen.text} ${omen.note}`);
    else if (god.lastVow && !decided.settled.has(`vow-${god.lastVow.at}`)) toast(god.lastVow.kept ? `You kept your vow, and gained ${god.lastVow.pays} Influence.` : 'Your vow ran out of time.');
  }
  decided = { world, settled };
}
