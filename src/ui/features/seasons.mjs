import { TRACKS } from '../../features/seasons.mjs';
import { amount, briefingRows, due, featureState, html, metric } from '../store.mjs';

const named = entry => `${entry.leader} · ${entry.country}`;

function renderOwn(state) {
  if (!state.current) return '';
  const better = state.you && state.you.total > state.current.total;
  return `<div class="metric-grid">${TRACKS.map(track => metric(track.name, amount(state.current.scores[track.id]), `season-${track.id}`)).join('')}</div>
    <p>This government has <strong data-live-metric="season-total">${amount(state.current.total)}</strong> points${state.you ? ` · rank ${state.you.rank} of ${state.players}` : ''}.</p>
    ${better ? `<p class="small subtle">Your best this season is still ${html(named(state.you))} with ${amount(state.you.total)} points.</p>` : ''}`;
}

function renderBoard(state) {
  if (!state.board.length) return '<p class="empty">No scores yet this season.</p>';
  const rows = state.you && !state.board.some(entry => entry.you) ? [...state.board, state.you] : state.board;
  return briefingRows(rows.map(entry => [`${entry.rank}. ${named(entry)}${entry.you ? ' (you)' : ''}`, `${amount(entry.total)} points`]));
}

function renderTrackLeaders(leaders) {
  return briefingRows(TRACKS.map(track => {
    const top = leaders?.[track.id];
    return [track.name, top ? `${named(top)} · ${amount(top.score)}` : null];
  }));
}

function renderHall(hall) {
  if (!hall.length) return '';
  return `<details class="card" data-panel-key="season-hall"><summary>Hall of fame</summary>${hall.map(season =>
    `<h3>Season ${season.number} · ${html(named(season.champion))}</h3>
      <p class="small subtle">Champion with ${amount(season.champion.total)} points</p>${renderTrackLeaders(season.tracks)}`).join('')}</details>`;
}

export default {
  id: 'seasons',
  tab: ['legacy', 'Legacy'],
  render() {
    const state = featureState('seasons');
    if (!state) return '';
    return `<section class="card"><div class="card-title"><h3>Season ${state.number}</h3><span class="small subtle">Ends in ${due(state.endsAt)}</span></div>
        ${renderOwn(state)}</section>
      <section class="card"><h3>Leaderboard</h3>${renderBoard(state)}
        ${Object.keys(state.leaders).length ? `<h3>Track leaders</h3>${renderTrackLeaders(state.leaders)}` : ''}</section>
      <details class="card" data-panel-key="season-rules"><summary>How scoring works</summary>
        ${TRACKS.map(track => `<p><strong>${html(track.name)}</strong> · ${html(track.how)}</p>`).join('')}
        <p class="small subtle">Standing builds up day by day. Progress counts in full after 14 real days in office. Your best single government counts, so changing countries starts a new run. A new season clears scores only: your country, the world and your legacy carry on.</p></details>
      ${renderHall(state.hall)}`;
  },
};
