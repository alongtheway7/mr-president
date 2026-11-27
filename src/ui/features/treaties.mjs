// Bilateral treaties panel on the Diplomacy tab: non-aggression pacts, research sharing, and military access.
import { TREATY_RULES, TREATY_TYPES } from '../../features/treaties.mjs';
import { app, due, featureState, html, sendButton } from '../store.mjs';

const countryName = id => app.nations.get(id)?.name ?? id;
const option = (value, text, selected = false) =>
  `<option value="${html(value)}"${selected ? ' selected' : ''}>${html(text)}</option>`;

function renderTreatiesPanel(nation) {
  const data = featureState('treaties');
  if (!data) return '';
  const items = data.items ?? [];
  const incoming = items.filter(t => t.status === 'proposed' && t.proposedBy !== nation.id);
  const outgoing = items.filter(t => t.status === 'proposed' && t.proposedBy === nation.id);
  const active = items.filter(t => t.status === 'active');

  const selected = app.selected && app.selected !== nation.id ? app.selected : '';
  const targets = [...app.nations.values()]
    .filter(other => other.id !== nation.id)
    .sort((a, b) => a.name.localeCompare(b.name));

  return `<section class="card"><h3>Bilateral treaties</h3>
    <p class="small subtle">Sign non-aggression pacts, research sharing (+6% speed per partner, up to 3), or military access (+6% combat staging at war). Proposing costs ${TREATY_RULES.proposeCost} influence.</p>
    ${incoming.length ? `<h4>Incoming proposals</h4>${incoming.map(t => `<div class="war-participant">
      <strong>${html(TREATY_TYPES[t.type]?.name ?? t.type)} · ${html(countryName(t.partner))}</strong>
      ${t.note ? `<span class="small subtle">“${html(t.note)}”</span>` : ''}
      <div class="actions">
        ${sendButton('Accept', 'acceptTreaty', { target: t.partner, 'treaty-type': t.type }, 'primary')}
        ${sendButton('Decline', 'endTreaty', { target: t.partner, 'treaty-type': t.type })}
      </div>
    </div>`).join('')}` : ''}
    ${active.length ? `<h4>Active treaties</h4>${active.map(t => `<div class="war-participant">
      <strong>${html(TREATY_TYPES[t.type]?.name ?? t.type)} · ${html(countryName(t.partner))}</strong>
      <span>Expires in ${due(t.expiresAt)} real time</span>
      ${sendButton(t.type === 'non_aggression' ? `Renounce (${TREATY_RULES.renounceNapCost} inf)` : 'End', 'endTreaty', { target: t.partner, 'treaty-type': t.type })}
    </div>`).join('')}` : '<p class="small subtle">No active bilateral treaties.</p>'}
    ${outgoing.length ? `<h4>Pending outgoing offers</h4>${outgoing.map(t => `<div class="war-participant">
      <strong>${html(TREATY_TYPES[t.type]?.name ?? t.type)} · ${html(countryName(t.partner))}</strong>
      <span>Awaiting response</span>
      ${sendButton('Withdraw', 'endTreaty', { target: t.partner, 'treaty-type': t.type })}
    </div>`).join('')}` : ''}
    <form class="form" data-action="proposeTreaty">
      <label>Country<select name="target" required>${targets.map(other => option(other.id, other.name, other.id === selected)).join('')}</select></label>
      <label>Treaty type<select name="treatyType" required>${Object.values(TREATY_TYPES).map(t => option(t.id, t.name)).join('')}</select></label>
      <div class="actions"><button type="submit" class="button"${nation.influence < TREATY_RULES.proposeCost ? ' disabled' : ''}>Propose treaty · ${TREATY_RULES.proposeCost} influence</button></div>
    </form>
  </section>`;
}

export default {
  id: 'treaties',
  after: {
    foreign: renderTreatiesPanel,
  },
  badge: {
    foreign: () => featureState('treaties')?.incoming?.length ?? 0,
  },
  messages: {
    proposeTreaty: 'Treaty proposal sent.',
    acceptTreaty: 'Treaty signed.',
    endTreaty: 'Treaty updated.',
  },
};
