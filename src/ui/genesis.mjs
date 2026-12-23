// The first screen of a new god: a name, a sign, a moment in history, and how much company to expect.
import { TEMPERS } from '../watcher/gods.mjs';
import { POWERS } from '../watcher/powers.mjs';
import { PACES, RANKS } from '../watcher/levels.mjs';
import { TIMELINES } from '../timelines/index.mjs';
import { mark } from './icons.mjs';
import { sigil, SIGIL_NAMES } from './sigils.mjs';
import { app, byId, html } from './store.mjs';

const ERAS = [[2026, 'Today'], [1991, '1991'], [1962, '1962'], [1938, '1938'], [1914, '1914'], [1880, '1880']];
const COMPANY = { off: 'You are alone with the world.', gentle: 'Two others, who leave your favourites be.', fierce: 'Four others, who hold grudges.' };

// The goals of a timeline, as a list to choose from.
export function goalChoice(id) {
  const line = TIMELINES[id];
  if (!line) return `<label class="field"><span>When does it begin?</span><select name="year">${ERAS.map(([year, name]) => `<option value="${year}">${name}</option>`).join('')}</select></label>`;
  return `<fieldset class="field"><legend>What do you want from it?</legend><div class="goals">${Object.entries(line.goals).map(([key, goal], index) => `<label><input type="radio" name="goal" value="${key}"${index ? '' : ' checked'}><span><strong>${goal.name}</strong>${goal.about}</span></label>`).join('')}</div></fieldset>`;
}

function genesisForm(again = false) {
  const god = app.state.god ?? {};
  const room = (app.state.worlds?.length ?? 0) < (app.state.worldsMost ?? 3);
  return `<form id="genesis" class="genesis-form" data-again="${again}">
    <label class="field"><span>What should they call you?</span><input name="name" maxlength="24" required autocomplete="off" value="${html(god.name ?? 'The Watcher')}"></label>
    <fieldset class="field"><legend>Your sign</legend><div class="sigils">${Object.entries(SIGIL_NAMES).map(([id, name], index) => `<label title="${name}"><input type="radio" name="sigil" value="${id}"${(god.sigil ?? 'eclipse') === id || (!SIGIL_NAMES[god.sigil ?? 'eclipse'] && !index) ? ' checked' : ''}><span class="visually-hidden">${name}</span>${sigil(id, { size: 44 })}</label>`).join('')}</div></fieldset>
    <fieldset class="field"><legend>Where do you go?</legend><div class="moments"><label><input type="radio" name="timeline" value="" checked><span><strong>An open world</strong>No script and no ending. Anything can happen.</span></label>
      ${Object.entries(TIMELINES).map(([id, line]) => `<label><input type="radio" name="timeline" value="${id}"><span><b>${line.year}</b><strong>${line.name}</strong>${line.about}<em>${line.length}${god.finished?.includes(id) ? '. You have seen this one through' : ''}</em></span></label>`).join('')}</div></fieldset>
    <div id="moment-choice">${goalChoice('')}</div>
    <fieldset class="field"><legend>Your divine reach</legend><div class="choice">${Object.entries(PACES).map(([id, { name }]) => `<label><input type="radio" name="pace" value="${id}"${id === 'standard' ? ' checked' : ''}><span>${name}</span></label>`).join('')}</div><p class="quiet-text" id="pace-about">${PACES.standard.about}</p></fieldset>
    <fieldset class="field"><legend>Other gods</legend><div class="choice">${Object.entries(TEMPERS).map(([id, { name }]) => `<label><input type="radio" name="rivals" value="${id}"${id === 'gentle' ? ' checked' : ''}><span>${name}</span></label>`).join('')}</div><p class="quiet-text" id="company">${COMPANY.gentle}</p></fieldset>
    <button type="submit" class="button primary">Open your eyes</button>
    ${!again ? '' : room ? '<p class="quiet-text">The world you are in will wait for you. Your level, domains and name come with you.</p>' : '<p class="quiet-text">You are keeping as many worlds as you can. This one and its history will end. Your level, domains and name stay with you.</p>'}</form>`;
}
export const companyLine = id => COMPANY[id] ?? '';
export const paceLine = id => PACES[id]?.about ?? '';

// Covers the map until a signed-in player has a world.
export function renderGenesis() {
  const root = byId('genesis-root');
  const again = Boolean(app.beginning && app.state.world);
  const show = again || Boolean(app.state.user && app.state.mode === 'private' && !app.state.world);
  if (root.hidden === !show) return show;
  root.hidden = !show;
  root.innerHTML = !show ? '' : `<div class="genesis">${again ? '<button type="button" class="text-button" data-cmd="stay">Stay here</button>' : mark(56)}<h2>${again ? 'Another world' : 'Before you begin'}</h2><p>A world of your own, already turning. Nobody in it knows you are there.</p>${genesisForm(again)}</div>`;
  root.scrollTop = 0;
  return show;
}

// A short, quiet moment when a level is gained.
export function renderRise(own) {
  const root = byId('rise');
  if (!own?.rose || own.rose.level <= (app.risen ?? 0)) return;
  const before = app.risen;
  app.risen = own.rose.level;
  try { localStorage.setItem('watcher-level', String(app.risen)); } catch { /* Storage can be unavailable. */ }
  const rank = RANKS.find(item => item.from > (before ?? own.rose.level - 1) && item.from <= own.rose.level && item.from > 1);
  const opened = Object.values(POWERS).filter(power => power.level > Math.max(1, before ?? own.rose.level - 1) && power.level <= own.rose.level);
  root.innerHTML = `<div class="rise${rank ? ' rank' : ''}" role="dialog" aria-modal="true" aria-labelledby="rise-title">${sigil(own.sigil, { rank: own.rank, size: rank ? 150 : 104 })}
    <h2 id="rise-title">${rank ? `You are a ${rank.name}` : `Level ${own.rose.level}`}</h2>
    <p>${rank ? rank.line : 'The world leans a little closer.'}</p>
    ${opened.length ? `<p class="opened">Now yours: ${opened.map(power => power.name.toLowerCase()).join(', ')}.</p>` : ''}
    <button type="button" class="button primary" data-cmd="rise-close">Go on</button></div>`;
  root.hidden = false;
  root.querySelector('button').focus({ preventScroll: true });
}
