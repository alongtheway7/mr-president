// Agenda card (3 current objectives + rewards) and guided first session on the Office desk.
import { button, featureState, html, sendButton } from '../store.mjs';

const TAB_LABELS = {
  office: 'Stay in Office',
  council: 'Open Council',
  economy: 'Open Development',
  foreign: 'Open Diplomacy',
  intel: 'Open Intelligence',
  'world-council': 'Open World Council',
  'war-room': 'Open War Room',
};

function renderAgenda() {
  const data = featureState('agenda');
  if (!data?.objectives?.length) return '';
  const { guide, objectives, readyCount } = data;
  const guideHeader = guide?.active ? `<div class="guide-banner">
    <div class="card-title">
      <strong>Guided first session · ${guide.completed} / ${guide.total}</strong>
      ${sendButton('Hide guide', 'dismissOnboarding', {}, 'quiet')}
    </div>
    <progress max="${guide.total}" value="${guide.completed}" aria-label="First session progress"></progress>
  </div>` : '';

  return `<section class="card agenda-card" aria-label="Your agenda">
    <div class="card-title">
      <h3>Your Agenda</h3>
      ${readyCount ? `<span class="positive small">${readyCount} reward${readyCount === 1 ? '' : 's'} ready</span>` : '<span class="small subtle">3 current objectives</span>'}
    </div>
    ${guideHeader}
    <div class="agenda-list">${objectives.map(item => `<article class="agenda-item${item.done ? ' done' : ''}">
      <div class="agenda-head">
        <h4>${html(item.title)}</h4>
        <span class="agenda-reward">${html(item.reward.label)}</span>
      </div>
      <p class="small subtle">${html(item.description)}</p>
      <div class="actions">
        ${item.done
          ? sendButton(`Claim ${item.reward.label}`, 'claimAgenda', { objective: item.id }, 'primary')
          : item.tab && item.tab !== 'office'
            ? button(TAB_LABELS[item.tab] ?? 'Open', 'tab', { id: item.tab })
            : '<span class="small subtle">In progress</span>'}
      </div>
    </article>`).join('')}</div>
  </section>`;
}

function renderOfficeAgenda() {
  const data = featureState('agenda');
  if (!data?.objectives?.length) return '';
  if (data.guide?.active) return renderAgenda();
  const ready = data.readyCount;
  return `<div class="agenda-link">${button(ready ? `${ready} agenda reward${ready === 1 ? '' : 's'} ready` : 'Open your agenda', 'tab', { id: 'agenda' }, ready ? 'primary' : '')}</div>`;
}

export default {
  id: 'agenda',
  tab: ['agenda', 'Agenda'],
  render: () => renderAgenda() || '<p class="subtle">No objectives are open right now.</p>',
  before: { office: renderOfficeAgenda },
  badge: { agenda: () => featureState('agenda')?.readyCount ?? 0 },
  messages: {
    claimAgenda: 'Agenda reward claimed!',
    dismissOnboarding: 'First-session guide hidden.',
  },
};
