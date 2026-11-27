// Per-tab advisor cards, away-mode toggle, and timestamped advisor logs.
// Mirrors src/ui/features/war-advisor.mjs for Office, Cabinet & Institutions, Development, Diplomacy,
// World Council, and Intelligence Center.
import { DESK_ADVISOR_TABS, TAB_IDS } from '../../features/desk-advisors.mjs';
import { app, button, due, featureState, formatAdvisorTime, html } from '../store.mjs';

const RESULTS = { accepted: ['✓', 'accepted'], denied: ['✗', 'denied'], failed: ['!', 'failed'] };

function renderAutoSwitch(tabId, meta, on) {
  const labelId = `desk-advisor-auto-${tabId}`;
  return `<div class="advisor-auto">
    <div><strong id="${html(labelId)}">Let my advisor act while I’m away</strong>
      <p class="small subtle">${html(meta.idleNote)}</p></div>
    <button type="button" class="button${on ? ' primary' : ''}" role="switch" aria-checked="${on}" aria-labelledby="${html(labelId)}" data-cmd="act" data-action="deskAdvisorAuto" data-tab="${html(tabId)}" data-enabled="${!on}">${on ? 'On' : 'Off'}</button>
  </div>`;
}

function renderAdvisorCard(tabId, data) {
  const meta = DESK_ADVISOR_TABS[tabId];
  const items = data?.items ?? [];
  const index = Math.max(0, items.findIndex(item => item.id === app.deskAdviceShown[tabId]));
  const item = items[index];
  const fields = item && { tab: tabId, id: item.id };
  const headingId = `desk-advice-heading-${tabId}`;
  return `<section class="card advice-card" aria-labelledby="${html(headingId)}">
    <p class="eyebrow" id="${html(headingId)}" tabindex="-1">${html(meta.eyebrow)}${item ? ' RECOMMENDS' : ''}</p>
    ${item ? `<h3>${html(item.title)}</h3><p>${html(item.reason)}</p>
      <p class="small subtle"><strong>Details</strong> · ${html(item.cost)}</p>
      ${item.autoAt ? `<p class="small">Accepted automatically in ${due(item.autoAt)} if unanswered.</p>` : ''}
      <div class="actions">${button('Accept advice', 'accept-desk-advice', fields, 'primary')}${button('Deny', 'deny-desk-advice', fields)}</div>
      ${items.length > 1 ? `<button type="button" class="advice-next" data-cmd="desk-advice-next" data-tab="${html(tabId)}" data-id="${html(items[(index + 1) % items.length].id)}" aria-label="Recommendation ${index + 1} of ${items.length}. Show the next one">${index + 1} of ${items.length} ›</button>` : ''}`
      : `<p class="subtle">No recommendation right now. Your ${html(meta.role.toLowerCase())} is watching for opportunities.</p>`}
    ${renderAutoSwitch(tabId, meta, Boolean(data?.auto))}
  </section>`;
}

function renderAdvisorLog(tabId, data) {
  const log = data?.log ?? [];
  if (!log.length) return '';
  return `<section class="card advisor-log-card"><h3>Advisor log</h3><ul class="advisor-log">${log.map(entry => {
    const [mark, result] = RESULTS[entry.result] ?? ['·', entry.result];
    const stamp = formatAdvisorTime(entry.at);
    return `<li data-result="${html(entry.result)}"><span class="advisor-mark" aria-hidden="true">${mark}</span>
      <span>${html(entry.title)} <span class="subtle">(${html(result)}${entry.auto ? ' automatically' : ''})</span>${stamp ? `<br><time class="advisor-time small subtle" datetime="${html(new Date(entry.at).toISOString())}">${html(stamp)}</time>` : ''}${entry.message ? `<br><span class="subtle">${html(entry.message)}</span>` : ''}</span></li>`;
  }).join('')}</ul></section>`;
}

function renderTabAdvisor(tabId) {
  const data = featureState('deskAdvisors')?.tabs?.[tabId];
  if (!data) return '';
  return renderAdvisorCard(tabId, data) + renderAdvisorLog(tabId, data);
}

const before = Object.fromEntries(TAB_IDS.map(tabId => [tabId, () => renderTabAdvisor(tabId)]));

export default {
  id: 'deskAdvisors',
  before,
  messages: { deskAdvisorAuto: 'Advisor setting saved.' },
};
