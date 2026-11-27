// Global Crisis desk panel: shown on the World Council tab and as an alert on the Brief tab.
import { CRISES, CRISIS_TYPES } from '../../features/crises.mjs';
import { formatDollars as treasury } from '../../domestic.mjs';
import { amount, app, due, featureState, html, sendButton } from '../store.mjs';

const countryName = id => app.nations.get(id)?.name ?? id;

function renderBriefAlert(nation) {
  const data = featureState('crises');
  const active = data?.active;
  if (!active || (active.own?.count ?? 0) > 0) return '';
  const pct = Math.min(100, Math.round((active.progress / Math.max(1, active.target)) * 100));
  return `<section class="card"><h3>Global crisis: ${html(active.title)}</h3>
    <p class="small">${html(active.summary)}</p>
    <p class="small subtle">Global containment: ${pct}% (${amount(active.progress)} / ${amount(active.target)}) · Ends in ${due(active.endsAt)} real time. Open World Council to contribute.</p>
  </section>`;
}

function renderCrisisPanel(nation) {
  const data = featureState('crises');
  if (!data) return '';
  const active = data.active;
  const history = data.history ?? [];

  if (!active) {
    return `<section class="card"><h3>Global crisis watch</h3>
      <p class="small subtle">No global crisis is active right now.${data.nextAt ? ` Next world crisis window opens in ${due(data.nextAt)} real time.` : ''}</p>
      ${history.length ? `<details data-panel-key="crisis-history"><summary>Past global crises (${history.length})</summary>
        ${history.map(item => `<div class="war-participant"><strong>${html(CRISIS_TYPES[item.type]?.title ?? item.type)}</strong>
          <span>${item.contained ? 'Contained' : 'Uncontained'}${item.winningBloc ? ` · Led by ${html(item.winningBloc.name)}` : ''}</span></div>`).join('')}
      </details>` : ''}
    </section>`;
  }

  const pct = Math.min(100, Math.round((active.progress / Math.max(1, active.target)) * 100));
  const own = active.own ?? { count: 0, points: 0 };
  const remaining = Math.max(0, active.maxContributions - own.count);
  const canTreasury = remaining > 0 && nation.treasury >= (active.treasuryCost ?? Infinity);
  const canInfluence = remaining > 0 && nation.influence >= (active.influenceCost ?? CRISES.influenceCost);

  const blocs = (active.blocs ?? []).map((bloc, idx) => `<div class="war-participant">
    <strong>#${idx + 1} ${html(bloc.name)}</strong>
    <span>${amount(bloc.points)} pts · ${html(bloc.members.map(countryName).join(', '))}</span>
  </div>`).join('');

  return `<section class="card"><h3>Global crisis #${active.number}: ${html(active.title)}</h3>
    <p>${html(active.summary)}</p>
    <p class="small">Containment progress: <strong>${pct}%</strong> (${amount(active.progress)} / ${amount(active.target)}) · Ends in ${due(active.endsAt)} real time.</p>
    <progress max="100" value="${pct}" aria-label="Global crisis containment"></progress>
    <p class="small subtle">All contributors earn a 5-day recovery boost if contained. The top alliance bloc also wins a shared bloc leadership reward and +${CRISES.blocBonusInfluence} influence.</p>
    <p class="small">Your contributions: ${own.count} / ${active.maxContributions} (${amount(own.points)} pts).</p>
    <div class="actions">
      ${sendButton(`Fund response · ${treasury(active.treasuryCost)} (+${CRISES.treasuryPoints} pts)`, 'crisisContribute', { method: 'treasury' }, 'primary', !canTreasury)}
      ${sendButton(`Coordinate response · ${active.influenceCost} inf (+${CRISES.influencePoints} pts)`, 'crisisContribute', { method: 'influence' }, '', !canInfluence)}
    </div>
    ${blocs ? `<h4>Alliance bloc standings</h4>${blocs}` : '<p class="small subtle">No nations have contributed yet.</p>'}
    ${history.length ? `<details data-panel-key="crisis-history"><summary>Past global crises (${history.length})</summary>
      ${history.map(item => `<div class="war-participant"><strong>${html(CRISIS_TYPES[item.type]?.title ?? item.type)}</strong>
        <span>${item.contained ? 'Contained' : 'Uncontained'}${item.winningBloc ? ` · Led by ${html(item.winningBloc.name)}` : ''}</span></div>`).join('')}
    </details>` : ''}
  </section>`;
}

export default {
  id: 'crises',
  before: {
    'world-council': renderCrisisPanel,
    brief: renderBriefAlert,
  },
  badge: {
    'world-council': () => {
      const active = featureState('crises')?.active;
      return active && (active.own?.count ?? 0) === 0 ? 1 : 0;
    },
  },
  messages: {
    crisisContribute: 'Crisis contribution recorded.',
  },
};
