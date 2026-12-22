// Plays the history of the map: how every country was doing, a frame for every ten days.
import { conditionAt } from '../replay.mjs';
import { icon } from './icons.mjs';
import { app, byId, gameDate, html, request, shortDate, toast } from './store.mjs';

let timer = null;
let paint = () => {};
const STEP = 260;

export const replaying = () => Boolean(app.replay);

// How a country is doing on the frame being shown, or now.
export function conditionNow(nation) {
  const { replay } = app;
  if (!replay) return nation?.condition;
  if (!nation) return null;
  let at = replay.places.get(nation.id);
  const { state } = replay.frames[replay.index];
  // Before a country was born, its land belonged to another.
  if (at === undefined || at >= state.length) at = replay.places.get(app.state.world?.lands?.[nation.id]?.[0]?.[0]);
  return conditionAt(state[at]);
}

function show(index) {
  const { replay } = app;
  if (!replay) return;
  replay.index = Math.max(0, Math.min(replay.frames.length - 1, index));
  const frame = replay.frames[replay.index];
  const date = gameDate(frame.at);
  byId('replay-date').textContent = date ? shortDate.format(date) : '';
  byId('replay-wars').textContent = `${frame.wars} ${frame.wars === 1 ? 'war' : 'wars'}`;
  byId('replay-range').value = String(replay.index);
  byId('replay-range').setAttribute('aria-valuetext', byId('replay-date').textContent);
  paint();
}

function play(on) {
  clearInterval(timer);
  const { replay } = app;
  if (!replay) return;
  if (on && replay.index >= replay.frames.length - 1) show(0);
  replay.playing = on;
  const button = byId('replay-play');
  button.innerHTML = icon(on ? 'pause' : 'play');
  button.setAttribute('aria-label', on ? 'Pause' : 'Play');
  if (on) timer = setInterval(() => { if (document.hidden) return; show(replay.index + 1); if (replay.index >= replay.frames.length - 1) play(false); }, STEP);
}

export async function openReplay(repaint) {
  paint = repaint;
  let held;
  try { held = await request('/api/replay'); } catch (error) { toast(error.message, true); return; }
  if (held.worldId !== app.state.world?.id) return;
  if (held.frames.length < 3) { toast('There is not enough history to replay yet. Come back in a few days of world time.'); return; }
  app.replay = { frames: held.frames, places: new Map(held.nations.map((id, index) => [id, index])), index: 0, playing: false };
  const root = byId('replay');
  root.innerHTML = `<button type="button" class="icon-button" id="replay-play" data-cmd="replay-play" aria-label="Play">${icon('play')}</button>
    <div class="replay-line"><p><strong id="replay-date"></strong><span id="replay-wars"></span></p>
    <input type="range" id="replay-range" min="0" max="${held.frames.length - 1}" step="1" value="0" aria-label="A moment in this world’s history"></div>
    <button type="button" class="button" data-cmd="replay-close">${html('Back to now')}</button>`;
  root.hidden = false;
  document.body.classList.add('replaying');
  byId('replay-range').addEventListener('input', event => { play(false); show(Number(event.target.value)); });
  show(0);
  play(true);
  byId('replay-play').focus({ preventScroll: true });
}

export const toggleReplay = () => play(!app.replay?.playing);
export function closeReplay() {
  if (!app.replay) return;
  clearInterval(timer);
  app.replay = null;
  byId('replay').hidden = true;
  byId('replay').replaceChildren();
  document.body.classList.remove('replaying');
  paint();
}
