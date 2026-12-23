// What an administrator can do to the visitors' world.
import { GAME_SPEEDS } from '../clock.mjs';
import { app } from './store.mjs';

export function renderAdmin() {
  if (!app.state.user?.admin) return '';
  const latest = app.state.maxStartYear || new Date().getUTCFullYear();
  return `<div class="nation-head"><h2>The visitors’ world</h2><p class="subtle">What people watch before they sign in.</p></div>
    <section class="card"><h3>Announcement</h3>
      <form class="form" data-action="announce"><label>Message<textarea name="message" maxlength="700" required></textarea></label>
        <div class="actions"><button class="button" type="submit">Publish</button></div></form></section>
    <section class="card"><h3>Speed</h3>
      <form class="form" data-action="setSpeed"><label>World clock<select name="speed">${GAME_SPEEDS.map(speed => `<option value="${speed}"${speed === 192 ? ' selected' : ''}>${speed}×</option>`).join('')}</select></label>
        <div class="actions"><button class="button" type="submit">Set speed</button></div></form></section>
    <section class="card"><h3>Replace it</h3><p class="subtle">Ends the visitors’ world and its history for good.</p>
      <form class="form" data-action="reset"><label>Starting year<input type="number" name="year" min="1800" max="${latest}" value="${latest}" required></label>
        <label>Type RESET to confirm<input name="confirm" required pattern="RESET" autocomplete="off"></label>
        <div class="actions"><button class="button danger" type="submit">Replace it</button></div></form></section>`;
}
