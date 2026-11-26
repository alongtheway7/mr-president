import { due, featureState, html, sendButton } from '../store.mjs';

function renderDilemma(nation) {
  const { open, last } = featureState('dilemmas') ?? {};
  if (!open) {
    return last ? `<p class="small subtle">${html(last.title)}: ${html(last.label)}${last.defaulted ? ' (applied by default)' : ''}.</p>` : '';
  }
  const fallback = open.options.find(option => option.fallback);
  return `<section class="card office-decisions" aria-label="Decision awaiting you"><h3>${html(open.title)}</h3>
    <p>${html(open.body)}</p>
    <p class="small">Decide within ${due(open.expiresAt)} real time. If you do not, “${html(fallback?.label)}” applies.</p>
    ${open.options.map(option => {
      const short = option.cost > nation.treasury ? 'The treasury cannot cover this.'
        : option.influence > nation.influence ? 'Not enough influence.' : '';
      return `<article class="office-decision"><h4>${html(option.label)}${option.fallback ? ' <span class="small subtle">(default)</span>' : ''}</h4>
        <p class="small subtle">${html(option.summary)}</p>
        ${short ? `<p class="small danger-text">${short}</p>` : ''}
        <div class="actions">${sendButton('Choose', 'decideDilemma', { dilemma: open.id, option: option.id }, '', Boolean(short))}</div></article>`;
    }).join('')}</section>`;
}

export default {
  id: 'dilemmas',
  before: { office: renderDilemma },
  badge: { office: () => featureState('dilemmas')?.open ? 1 : 0 },
  messages: { decideDilemma: 'Decision made.' },
};
