import { ALERTS, ESPIONAGE, OPERATIONS } from '../../features/espionage.mjs';
import { spyPoints } from '../../intelligence.mjs';
import { app, dateFormat, due, featureState, gameDate, html, sendButton } from '../store.mjs';

const name = id => app.nations.get(id)?.name ?? id;
const when = at => dateFormat.format(gameDate(at));

function renderOperation(plan, operation, nation, state) {
  const targets = [...state.targets].sort((a, b) => name(a.id).localeCompare(name(b.id)));
  const open = targets.filter(target => !target.blocked[plan]);
  const reason = state.mission ? 'Wait for your current operation to report.'
    : spyPoints(nation) < operation.cost ? `Requires ${operation.cost} spy points.`
      : open.length ? '' : 'No government is open to this operation right now.';
  const options = targets.map(target => `<option value="${html(target.id)}"${target.blocked[plan] ? ' disabled' : ''}>${html(name(target.id))}${target.blocked[plan] ? ` · ${html(target.blocked[plan])}` : ''}</option>`).join('');
  return `<article class="intel-program" data-operation="${plan}"><h4>${html(operation.name)}</h4>
    <p class="small subtle">${html(operation.description)}</p>
    <p class="small">${operation.cost} spy points · ${ESPIONAGE.missionDays} game day · ${state.odds[plan]}% success against an equal service on no alert</p>
    <form data-action="espionageLaunch" class="form"><input type="hidden" name="plan" value="${plan}">
      <label>Target government<select name="target" required>${options}</select></label>
      <button type="submit" class="button"${reason ? ' disabled' : ''}>Order ${html(operation.name.toLowerCase())}</button></form>
    ${reason ? `<p class="small subtle">${html(reason)}</p>` : ''}</article>`;
}

function renderOperations(nation, state) {
  const mission = state.mission;
  const reports = state.reports.map(report => `<li><strong>${html(OPERATIONS[report.plan]?.name ?? report.plan)} · ${html(name(report.target))}</strong>
    <span class="subtle">${html(when(report.at))}</span><br>${html(report.message)}</li>`).join('');
  return `<section class="card"><h3>Covert operations</h3>
    <p class="small subtle">Run against player governments you are not at war or allied with. If your agents are caught, the target learns who sent them, the world hears of it, and you lose ${ESPIONAGE.caughtInfluence} influence and ${ESPIONAGE.caughtApproval} approval.</p>
    <p class="small subtle">A leader can be targeted ${ESPIONAGE.perWindow} times per ${ESPIONAGE.windowHours} real hours by everyone combined, and by you once per ${ESPIONAGE.pairHours} real hours. Leaders away for ${ESPIONAGE.absentHours} real hours are left alone.</p>
    ${featureState('protection')?.until ? '<p class="notice">Ordering an operation ends your new-leader protection for good.</p>' : ''}
    ${mission ? `<p><strong>In the field · ${html(OPERATIONS[mission.plan].name)} · ${html(name(mission.target))}</strong> · Report due in ${due(mission.endsAt)} real time</p>` : ''}
    ${state.targets.length ? `<div class="intel-programs">${Object.entries(OPERATIONS).map(([plan, operation]) =>
    renderOperation(plan, operation, nation, state)).join('')}</div>` : '<p class="subtle">No other player governments to target.</p>'}
    ${reports ? `<p class="small"><strong>Your debriefs</strong></p><ul class="small">${reports}</ul>` : ''}</section>`;
}

function renderDefense(nation, state) {
  const active = state.alert ? ALERTS[state.alert.level] : null;
  const incidents = state.incidents.map(incident => `<li><span class="subtle">${html(when(incident.at))}</span><br>${html(incident.message)}</li>`).join('');
  return `<section class="card"><h3>Counterintelligence</h3>
    <p class="small">${active ? `<strong>${html(active.name)}</strong> for another ${due(state.alert.until)} real time.`
    : 'No alert in force. Your intelligence level and Intelligence Advisor still protect you.'}</p>
    <p class="small subtle">An alert lasts ${ESPIONAGE.alertDays} game days. It lowers the odds of hostile operations and raises the chance of catching their agents.</p>
    <div class="actions">${Object.entries(ALERTS).map(([level, alert]) => sendButton(
    `${alert.name} · ${alert.cost} points · −${alert.defense}% success, +${alert.detection}% detection`, 'espionageDefense', { level }, '',
    spyPoints(nation) < alert.cost || (active?.defense ?? 0) >= alert.defense)).join('')}</div>
    ${incidents ? `<p class="small"><strong>Incidents against ${html(nation.name)}</strong></p><ul class="small">${incidents}</ul>` : ''}</section>`;
}

function render(nation) {
  const state = featureState('espionage');
  return state ? renderOperations(nation, state) + renderDefense(nation, state) : '';
}

export default {
  id: 'espionage',
  after: { intel: render },
  messages: { espionageLaunch: 'Operation ordered.', espionageDefense: 'Counterintelligence alert raised.' },
};
