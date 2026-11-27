// Aggressor reputation, coalitions and the risk of an AI attack, on the Diplomacy and Office tabs.
import { AI_WAR, COALITION, REPUTATION } from '../../features/reputation.mjs';
import { app, button, featureState, html } from '../store.mjs';

const LEVELS = { respected: 'Respected', watched: 'Watched', aggressor: 'Aggressor' };
const SIGNS = {
  forces: 'your forces are still recovering from losses',
  occupations: 'you hold two or more countries',
  finances: 'upkeep takes all of your income',
};
const MOTIVES = { weakness: 'Far stronger than you', overextension: 'Strong enough to strike while you are stretched' };

const name = id => app.nations.get(id)?.name ?? id;
const names = ids => ids.map(name).join(', ');

function risk(own) {
  if (own.protected) return '<p class="small">New-leader protection keeps every government from attacking you for now.</p>';
  const stretched = own.overextended.length
    ? `<p class="small danger-text">You look stretched: ${html(own.overextended.map(sign => SIGNS[sign] ?? sign).join('; '))}.</p>` : '';
  const threats = own.threats.map(threat => `<div class="war-participant"><strong>${html(name(threat.id))}</strong>
    <span>${html(MOTIVES[threat.motive] ?? '')}</span>${button('Open diplomacy', 'foreign-select', { id: threat.id })}</div>`).join('');
  return `${stretched}${threats || '<p class="small">No neighbour or rival is currently placed to attack you.</p>'}`;
}

function panel(nation) {
  const state = featureState('reputation');
  const own = state?.own;
  if (!own) return '';
  const others = state.watched.filter(entry => entry.id !== nation.id);
  return `<section class="card"><h3>Aggressor reputation</h3>
    <p><strong>${own.score} / ${REPUTATION.max} · ${LEVELS[own.level]}</strong></p>
    <progress max="${REPUTATION.max}" value="${own.score}" aria-label="Aggressor reputation"></progress>
    <p class="small subtle">Declaring or joining an attack, taking territory and skirmishing raise it. It fades by ${REPUTATION.fadePerDay} points a real day, and each country you restore takes off ${REPUTATION.restore}. Above ${REPUTATION.allianceFree}, AI governments grow wary of alliances with you. At ${REPUTATION.aggressor} they form a coalition.</p>
    ${own.coalition ? `<p class="danger-text small"><strong>A coalition stands against you:</strong> ${html(names(own.coalition.members))}. Its members sanction you, refuse your alliances and trade, send up to ${COALITION.defenders} governments to defend anyone you attack, and may declare war on you or join a war against you. It disbands once your reputation falls below ${REPUTATION.settled}.</p>` : ''}
    <h4>Risk of AI attack</h4>
    ${risk(own)}
    <p class="small subtle">AI attacks are rare and come with 24 real hours of email warning. If the attacker takes ${AI_WAR.aimSectors} sectors, the war ends with reparations of 10% of your income for 14 days and no territory taken. A winning coalition also makes you give back every country you hold. Strong allies deter attackers, and a government allied with you or bound by a non-aggression pact never attacks.</p>
    ${others.length ? `<h4>Governments under watch</h4>${others.map(entry => {
      const coalition = state.coalitions.find(item => item.target === entry.id);
      return `<div class="war-participant">${button(`${name(entry.id)} · ${LEVELS[entry.level]}`, 'foreign-select', { id: entry.id })}
        ${coalition ? `<span>Coalition against them: ${html(names(coalition.members))}</span>` : ''}</div>`;
    }).join('')}` : ''}
  </section>`;
}

function officeAlert() {
  const coalition = featureState('reputation')?.own?.coalition;
  if (!coalition) return '';
  return `<div class="notice"><p><strong>A coalition has formed against you</strong> · ${html(names(coalition.members))}</p>
    <div class="actions">${button('Review your reputation', 'tab', { id: 'foreign' })}</div></div>`;
}

export default {
  id: 'reputation',
  before: { office: officeAlert },
  after: { foreign: panel },
  badge: { foreign: () => featureState('reputation')?.own?.coalition ? 1 : 0 },
};
