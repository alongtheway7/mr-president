// The War Room's advice card and advisor log. The suggestions come from src/features/war-advisor.mjs.
import { app, button, due, featureState, formatAdvisorTime, html } from '../store.mjs';

const RESULTS = { accepted: ['✓', 'accepted'], denied: ['✗', 'denied'], failed: ['!', 'failed'] };

function renderAutoSwitch() {
  const on = Boolean(featureState('warAdvisor')?.auto);
  return `<div class="advisor-auto">
    <div><strong id="advisor-auto-label">Let my advisor act while I’m away</strong>
      <p class="small subtle">A recommendation left unanswered for 30 real minutes is accepted. Peace and joining a war always wait for you.</p></div>
    <button type="button" class="button${on ? ' primary' : ''}" role="switch" aria-checked="${on}" aria-labelledby="advisor-auto-label" data-cmd="act" data-action="advisorAuto" data-enabled="${!on}">${on ? 'On' : 'Off'}</button>
  </div>`;
}

// One recommendation at a time, most urgent first. The counter looks ahead without deciding anything.
export function renderAdvice(war) {
  const items = war.advice?.items ?? [];
  const index = Math.max(0, items.findIndex(item => item.id === app.adviceShown[war.id]));
  const item = items[index];
  const fields = item && { 'war-id': war.id, id: item.id };
  return `<section class="card advice-card" aria-labelledby="advice-heading">
    <p class="eyebrow" id="advice-heading" tabindex="-1">YOUR WAR ADVISOR${item ? ' RECOMMENDS' : ''}</p>
    ${item ? `<h3>${html(item.title)}</h3><p>${html(item.reason)}</p>
      <p class="small subtle"><strong>${item.kind.endsWith('peace') ? 'Terms' : 'Costs'}</strong> · ${html(item.cost)}</p>
      ${item.autoAt ? `<p class="small">Accepted automatically in ${due(item.autoAt)} if unanswered.</p>` : ''}
      <div class="actions">${button('Accept advice', 'accept-advice', fields, 'primary')}${button('Deny', 'deny-advice', fields)}</div>
      ${items.length > 1 ? `<button type="button" class="advice-next" data-cmd="advice-next" data-war-id="${html(war.id)}" data-id="${html(items[(index + 1) % items.length].id)}" aria-label="Recommendation ${index + 1} of ${items.length}. Show the next one">${index + 1} of ${items.length} ›</button>` : ''}`
      : '<p class="subtle">No recommendation right now. The campaign continues under your current orders.</p>'}
    ${renderAutoSwitch()}
  </section>`;
}

export function renderAdviceLog(war) {
  const log = war.advice?.log ?? [];
  if (!log.length) return '';
  return `<section class="card"><h3>Advisor log</h3><ul class="advisor-log">${log.map(entry => {
    const [mark, result] = RESULTS[entry.result] ?? ['·', entry.result];
    const stamp = formatAdvisorTime(entry.at);
    return `<li data-result="${html(entry.result)}"><span class="advisor-mark" aria-hidden="true">${mark}</span>
      <span>${html(entry.title)} <span class="subtle">(${html(result)}${entry.auto ? ' automatically' : ''})</span>${stamp ? `<br><time class="advisor-time small subtle" datetime="${html(new Date(entry.at).toISOString())}">${html(stamp)}</time>` : ''}${entry.message ? `<br><span class="subtle">${html(entry.message)}</span>` : ''}</span></li>`;
  }).join('')}</ul></section>`;
}

export default {
  id: 'warAdvisor',
  messages: { advisorAuto: 'Advisor setting saved.' },
};
