// The War Room's advice card and advisor log. The suggestions come from src/features/war-advisor.mjs.
import { app, button, html } from '../store.mjs';

const RESULTS = { accepted: ['✓', 'accepted'], denied: ['✗', 'denied'], failed: ['!', 'failed'] };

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
      <div class="actions">${button('Accept advice', 'accept-advice', fields, 'primary')}${button('Deny', 'deny-advice', fields)}</div>
      ${items.length > 1 ? `<button type="button" class="advice-next" data-cmd="advice-next" data-war-id="${html(war.id)}" data-id="${html(items[(index + 1) % items.length].id)}" aria-label="Recommendation ${index + 1} of ${items.length}. Show the next one">${index + 1} of ${items.length} ›</button>` : ''}`
      : '<p class="subtle">No recommendation right now. The campaign continues under your current orders.</p>'}
  </section>`;
}

export function renderAdviceLog(war) {
  const log = war.advice?.log ?? [];
  if (!log.length) return '';
  return `<section class="card"><h3>Advisor log</h3><ul class="advisor-log">${log.map(entry => {
    const [mark, result] = RESULTS[entry.result] ?? ['·', entry.result];
    return `<li data-result="${html(entry.result)}"><span class="advisor-mark" aria-hidden="true">${mark}</span>
      <span>${html(entry.title)} <span class="subtle">(${html(result)})</span>${entry.message ? `<br><span class="subtle">${html(entry.message)}</span>` : ''}</span></li>`;
  }).join('')}</ul></section>`;
}
