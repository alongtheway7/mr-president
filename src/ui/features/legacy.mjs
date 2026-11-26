import { doctrineCost, DOCTRINES, LEGACY_RULES } from '../../features/legacy.mjs';
import { amount, briefingRows, due, featureState, html, metric, sendButton, shortDate, gameDate } from '../store.mjs';

const PARTS = { growth: 'Income growth', approval: 'Public approval', treaties: 'Treaties kept', peace: 'Years at peace', wars: 'Wars won or held' };
const OUTCOMES = { reelected: 'Re-elected', defeated: 'Term ended at the polls', removed: 'Removed from office', review: 'Yearly review' };

const partRows = parts => Object.entries(PARTS).map(([key, name]) => [name, parts?.[key] === undefined ? null : `+${amount(parts[key])}`]);

function renderTerm(state) {
  const next = state.electionFirst ? 'Next election' : 'Next legacy review';
  return `<section class="card"><h3>This chapter</h3>
    <p>${next} in <strong>${due(state.nextAt)}</strong>. If it closed now it would add about <strong data-live-metric="legacy-pending">${amount(state.pending.total)}</strong> legacy points.</p>
    ${briefingRows(partRows(state.pending.parts))}
    <p class="small subtle">A chapter closes every ${LEGACY_RULES.periodYears === 1 ? 'game year' : `${LEGACY_RULES.periodYears} game years`}, and sooner after a victory, defeat, term limit or removal: its legacy is yours to keep, your doctrines stay, and a new chapter begins. Leaving a country gives up the unfinished chapter.</p>
  </section>`;
}

function renderDoctrine(doctrine, state) {
  const level = state.doctrines[doctrine.id] ?? 0;
  const full = level >= doctrine.levels;
  const cost = doctrineCost(level);
  return `<article class="card"><div class="card-title"><h3>${html(doctrine.name)}</h3><span class="small subtle">Level ${level} / ${doctrine.levels}</span></div>
    <p>${html(doctrine.effect)} per level.</p>
    <div class="actions">${full ? '<span class="small positive">Complete</span>'
      : sendButton(`Adopt · ${cost} points`, 'adoptDoctrine', { doctrine: doctrine.id }, 'primary', state.points < cost)}</div></article>`;
}

function renderHistory(history) {
  if (!history.length) return '';
  return `<details class="card" data-panel-key="legacy-history"><summary>Finished chapters</summary>${history.map(entry => {
    const date = gameDate(entry.at);
    return `<h3>${html(entry.leader)} · ${html(entry.country)} · +${amount(entry.points)}</h3>
      <p class="small subtle">${html(OUTCOMES[entry.outcome] ?? entry.outcome)}${date && Number.isFinite(+date) ? ` · ${html(shortDate.format(date))}` : ''}</p>
      ${briefingRows(partRows(entry.parts))}`;
  }).join('')}</details>`;
}

const affordable = state => DOCTRINES.some(doctrine => {
  const level = state.doctrines[doctrine.id] ?? 0;
  return level < doctrine.levels && state.points >= doctrineCost(level);
});

export default {
  id: 'legacy',
  tab: ['legacy', 'Legacy'],
  render() {
    const state = featureState('legacy');
    if (!state) return '<p class="empty">Your legacy record opens once you hold a country.</p>';
    return `<div class="nation-head"><p class="eyebrow">YOUR LEGACY</p><h2>What outlasts the term</h2></div>
      <div class="metric-grid">${metric('Points to spend', amount(state.points), 'legacy-points')}${metric('Earned all time', amount(state.earned), 'legacy-earned')}</div>
      ${renderTerm(state)}
      <h3>Doctrines</h3>
      <p class="small subtle">Permanent, and they follow you to any country you lead.</p>
      ${DOCTRINES.map(doctrine => renderDoctrine(doctrine, state)).join('')}
      ${renderHistory(state.history)}`;
  },
  badge: {
    legacy: () => {
      const state = featureState('legacy');
      return state && affordable(state) ? 1 : 0;
    },
  },
  messages: { adoptDoctrine: 'Doctrine adopted.' },
};
