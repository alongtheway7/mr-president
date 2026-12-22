// The first screen of a new god: a name, a sign, a moment in history, and how much company to expect.
import { TEMPERS } from '../watcher/rivals.mjs';
import { POWERS } from '../watcher/powers.mjs';
import { RANKS } from '../watcher/levels.mjs';
import { mark } from './icons.mjs';
import { sigil, SIGIL_NAMES } from './sigils.mjs';
import { app, byId, html } from './store.mjs';

const ERAS = [[2026, 'Today'], [1991, '1991, as the wall comes down'], [1962, '1962, on the brink'], [1938, '1938, the gathering storm'], [1914, '1914, the last summer']];
const COMPANY = { off: 'You are alone with the world.', gentle: 'Two others, who leave your favourites be.', fierce: 'Four others, who hold grudges.' };

export function genesisForm(again = false) {
  const god = app.state.god ?? {};
  return `<form id="genesis" class="genesis-form" data-again="${again}">
    <label class="field"><span>What should they call you?</span><input name="name" maxlength="24" required autocomplete="off" value="${html(god.name ?? 'The Watcher')}"></label>
    <fieldset class="field"><legend>Your sign</legend><div class="sigils">${Object.entries(SIGIL_NAMES).map(([id, name], index) => `<label title="${name}"><input type="radio" name="sigil" value="${id}"${(god.sigil ?? 'eclipse') === id || (!SIGIL_NAMES[god.sigil ?? 'eclipse'] && !index) ? ' checked' : ''}><span class="visually-hidden">${name}</span>${sigil(id, { size: 44 })}</label>`).join('')}</div></fieldset>
    <label class="field"><span>When does it begin?</span><select name="year">${ERAS.map(([year, name]) => `<option value="${year}">${name}</option>`).join('')}</select></label>
    <fieldset class="field"><legend>Other gods</legend><div class="choice">${Object.entries(TEMPERS).map(([id, { name }]) => `<label><input type="radio" name="rivals" value="${id}"${id === 'gentle' ? ' checked' : ''}><span>${name}</span></label>`).join('')}</div><p class="quiet-text" id="company">${COMPANY.gentle}</p></fieldset>
    <button type="submit" class="button primary">${again ? 'Leave this world for a new one' : 'Open your eyes'}</button>
    ${again ? '<p class="quiet-text">This world and its history end. Your level, domains and name stay with you.</p>' : ''}</form>`;
}
export const companyLine = id => COMPANY[id] ?? '';

// Covers the map until a signed-in player has a world.
export function renderGenesis() {
  const root = byId('genesis-root');
  const show = Boolean(app.state.user && app.state.mode === 'private' && !app.state.world);
  if (root.hidden === !show) return show;
  root.hidden = !show;
  root.innerHTML = show ? `<div class="genesis">${mark(56)}<h2>Before you begin</h2><p>A world of your own, already turning. Nobody in it knows you are there.</p>${genesisForm()}</div>` : '';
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
