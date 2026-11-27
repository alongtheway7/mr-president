import { formatDollars } from '../../domestic.mjs';
import { amount, app, briefingRows, button, featureState, html, metric, pendingAdvice, sendButton } from '../store.mjs';

function duration(ms) {
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

const change = ([before, after], suffix = '') => `${amount(before)}${suffix} → ${amount(after)}${suffix}`;

function list(title, items, empty = '') {
  if (!items.length && !empty) return '';
  return `<h4>${title}</h4>${items.length ? `<ul class="return-sectors">${items.map(text => `<li>${html(text)}</li>`).join('')}</ul>`
    : `<p class="small subtle">${empty}</p>`}`;
}

function renderReport(nation) {
  const report = featureState('returnReport');
  if (!report) return '';
  const messages = entries => entries.map(entry => entry.message);
  const advice = pendingAdvice(nation.id);
  const atWar = (app.state.world?.wars ?? []).some(war => war.status !== 'ended' &&
    (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)));
  return `<section class="card return-briefings" aria-label="While you were away">
    <h3>While you were away</h3>
    <p class="small subtle">What happened in ${html(nation.name)} between your visits.</p>
    <div class="metric-grid">
      ${metric('Net income earned', formatDollars(report.earned))}
      ${metric('Real time away', duration(report.away))}
    </div>
    ${briefingRows([
      ['Treasury', `${formatDollars(report.treasury[0])} → ${formatDollars(report.treasury[1])}`],
      ['Happiness', change(report.happiness, '%')],
      ['Approval', change(report.approval, '%')],
      ['Influence', change(report.influence)],
    ])}
    ${list('Completed', messages(report.done), 'No projects, research or reforms finished.')}
    ${list('Notable events', messages(report.events))}
    ${list('Threats', [...report.standing, ...messages(report.threats)], 'Nothing urgent.')}
    ${report.omitted ? `<p class="small subtle">${amount(report.omitted)} older entries are not shown.</p>` : ''}
    ${advice ? `<p class="small">Your war advisor has ${advice} recommendation${advice === 1 ? '' : 's'}.</p>` : ''}
    ${advice || atWar ? `<div class="actions">${button('Open the War Room', 'tab', { id: 'war-room' })}</div>` : ''}
    <h4>Suggested next actions</h4>
    ${report.next.map(item => `<article class="office-decision"><p class="small">${html(item.text)}</p>
      ${item.tab === 'office' || item.tab === 'war-room' ? '' : `<div class="actions">${button({ council: 'Open Council', economy: 'Open Development', foreign: 'Open Diplomacy', intel: 'Open Intelligence' }[item.tab] ?? 'Open', 'tab', { id: item.tab })}</div>`}</article>`).join('')}
    <div class="actions">${sendButton('Dismiss report', 'dismissReturnReport', { report: report.id }, 'primary')}</div>
  </section>`;
}

export default {
  id: 'returnReport',
  before: { office: renderReport },
  messages: { dismissReturnReport: 'Return report dismissed.' },
};
