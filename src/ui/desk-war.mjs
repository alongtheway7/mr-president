// The War Room: where each war stands, what the advisor recommends, and manual orders for when the player disagrees.
import { BATTLE_STANCES, contestedFrontFraction, frontControl, FRONT_SECTORS } from '../diplomacy.mjs';
import { sectorUnit } from '../sectors.mjs';
import {
  amount, app, battleControllerName, battleTerritoryName, button, clamp, coalitionName, due, html, movementText,
  sectorName, sendButton, warRoomWars,
} from './store.mjs';
import { joinButtons, peaceTermsText, warAimText } from './desk-diplomacy.mjs';
import { renderAdvice, renderAdviceLog } from './features/war-advisor.mjs';

const name = battleControllerName;
const sideOf = (war, id) => war.attackers.includes(id) ? 'attackers' : war.defenders.includes(id) ? 'defenders' : null;
const leads = (war, id) => war.attacker === id || war.defender === id;
const signed = value => `${value > 0 ? '+' : '−'}${amount(Math.abs(value))}`;

function renderOutcome(war) {
  const result = war.result === 'peace' ? 'Peace agreed' : ['attackers', 'defenders'].includes(war.result)
    ? `${coalitionName(war, war.result)} won` : war.result === 'cancelled' ? 'Declaration cancelled' : 'War ended';
  const heading = war.result === 'peace' ? 'Territory after peace' : 'Territory after the war';
  let territory = '';
  if (war.territoryOutcome) {
    territory = war.territoryOutcome.map(change => `${battleTerritoryName(change)}: ${name(change.from)} → ${name(change.to)}`).join('; ')
      || 'No sector changed permanent control.';
  } else if (war.settlement) {
    const holder = war.settlement.side === 'attackers' ? war.attacker : war.defender;
    const region = holder === war.attacker ? war.defender : war.attacker;
    territory = `${name(holder)} kept ${war.settlement.count} sectors in ${name(region)}.`;
  } else if (war.result === 'peace') territory = 'No sectors were awarded.';
  return `<p><strong>${html(result)}</strong></p>${territory ? `<p class="small"><strong>${heading}</strong> · ${html(territory)}</p>` : ''}`;
}

function renderFront(nation, war) {
  if (war.noticePending) return '<p>Waiting for the declaration email to send.</p>';
  if (war.status === 'warning') return `<p>Fighting begins in ${due(war.startsAt)} real time.</p>`;
  if (!war.fightingSince) return '<p>Waiting for combat.</p>';
  const control = frontControl(war);
  const own = sideOf(war, nation.id);
  const front = clamp((war.progress ?? 0) - (war.defenseProgress ?? 0), -1, 1);
  const ahead = control.side;
  const holder = ahead === 'attackers' ? war.attacker : war.defender;
  const ground = ahead === 'attackers' ? war.defender : war.attacker;
  const motion = war.status === 'active' && ['attackers', 'defenders'].includes(war.frontMovement) ? war.frontMovement : 'holding';
  const arrow = motion === 'attackers' ? '▶' : motion === 'defenders' ? '◀' : '‖';
  const position = `${50 + front * 50}%`;
  const heading = movementText(war);
  const total = control.total ?? war.sectorCounts?.[ground] ?? FRONT_SECTORS;
  const unit = sectorUnit(total);
  const unitSingular = sectorUnit(total, false);
  let territory = `The front is at the border. No ${unitSingular} has fallen.`;
  if (control.count) {
    const who = own === ahead ? leads(war, nation.id) ? 'You hold' : 'Your side holds' : `${coalitionName(war, ahead)} holds`;
    territory = `${who} ${control.count} of ${total} ${unit} in ${ground === nation.id ? 'your country' : name(ground)}.`;
  } else if (ahead && Math.abs(front) > 1e-4) {
    const pct = Math.round((contestedFrontFraction(war, total) ?? 0) * 100);
    const order = war.sectorOrder?.[ground];
    const rawLabel = order ? sectorName(ground, order[0]) : `border ${unitSingular}`;
    const sectorLabel = total === 50 ? rawLabel : rawLabel.toLowerCase();
    const groundLabel = total === 50 ? `${sectorLabel} (${ground === nation.id ? 'your country' : name(ground)})`
      : `${ground === nation.id ? 'your' : `${name(ground)}’s`} ${sectorLabel}`;
    territory = pct > 0
      ? `No ${unitSingular} has fallen — ${coalitionName(war, ahead)} holds ${pct}% of ${groundLabel}.`
      : `No ${unitSingular} has fallen — fighting in ${groundLabel}.`;
  }
  const summary = war.status === 'active' && war.theater?.summary ? `<p class="small subtle">${html(war.theater.summary)}</p>` : '';
  const activeFronts = (war.engagements ?? []).length > 1
    ? `<div class="war-fronts-box"><p class="small"><strong>Active fronts (${war.engagements.length} of ${war.frontCapacity ?? war.engagements.length} capacity)</strong></p>
      <ul class="war-fronts-list">${war.engagements.map(eng => `<li><span>${html(eng.sectorName || eng.name)}</span><span class="subtle">${Math.round((eng.forceShare ?? 0) * 100)}% force</span></li>`).join('')}</ul></div>`
    : '';
  return `<div class="war-tug">
      <div class="war-tug-sides"><span data-side="attackers">${html(coalitionName(war, 'attackers'))}</span><span data-side="defenders">${html(coalitionName(war, 'defenders'))}</span></div>
      <div class="war-tug-bar" role="img" aria-label="${html(`${heading}. ${territory}`)}">
        <div class="war-tug-fill" style="width:${position}"></div>
        <span class="war-tug-marker" data-motion="${motion}" style="left:${position}" aria-hidden="true">${arrow}</span>
      </div>
    </div>
    <p><strong>${html(heading)}.</strong> ${html(territory)}</p>${summary}${activeFronts}`;
}

function renderSupport(nation, war) {
  const support = war.support?.[nation.id];
  const trend = war.status === 'paused' ? undefined : war.supportTrend?.[nation.id];
  const [arrow, direction] = !Number.isFinite(trend) ? ['', ''] : trend > 0 ? ['▲', 'rising'] : trend < 0 ? ['▼', 'falling'] : ['▬', 'steady'];
  const stance = BATTLE_STANCES[war.ownStance] ?? BATTLE_STANCES.balanced;
  const action = war.supportAction;
  return `<p>${Number.isFinite(support) ? `Support <strong>${amount(support)}%</strong>${arrow ? ` <span class="${trend < 0 ? 'danger-text' : trend > 0 ? 'positive' : 'subtle'}" role="img" aria-label="${direction}">${arrow}</span>` : ''} · ` : ''}Orders: <strong>${html(stance.label)}</strong></p>
    ${action ? `<p class="small">${html(action.name)} · result in ${due(action.dueAt)} · ${action.chance}% success</p>` : ''}`;
}

function renderSince(war) {
  const since = war.warSince;
  if (!since) return '';
  const changes = [
    since.sectors ? `${signed(since.sectors)} sector${Math.abs(since.sectors) === 1 ? '' : 's'}` : '',
    since.troops ? `${signed(-since.troops)} troops` : '',
    since.support ? `support ${signed(since.support)}` : '',
  ].filter(Boolean);
  return `<p class="small subtle">Since your last visit: ${html(changes.join(', ') || 'no change')}</p>`;
}

function renderStatus(nation, war) {
  if (war.status === 'ended') return `<div class="war-strip">${renderOutcome(war)}${renderSince(war)}</div>`;
  const offer = sideOf(war, nation.id) ? war.peaceOfferedBy : null;
  const other = nation.id === war.attacker ? war.defender : war.attacker;
  const aim = warAimText(war);
  return `<div class="war-strip">${renderFront(nation, war)}
    ${sideOf(war, nation.id) ? renderSupport(nation, war) : ''}
    ${aim ? `<p class="small">${html(aim)}</p>` : ''}
    ${war.aidRequest ? `<p>${html(name(war.aidRequest.from))} asked you to join this war.</p>` : ''}
    ${offer ? `<p>${offer === nation.id ? `Your peace offer is waiting for ${html(name(other))}.` : `Peace offer from ${html(name(offer))}.`} ${html(peaceTermsText(war))}</p>
      ${war.peaceNote ? `<blockquote class="cable-quote">${html(war.peaceNote)}</blockquote>` : ''}` : ''}
    ${renderSince(war)}</div>`;
}

function renderManualOrders(nation, war) {
  const side = sideOf(war, nation.id);
  const stances = side ? `<div class="stance-grid">${Object.values(BATTLE_STANCES).map(stance => {
    const active = (war.ownStance ?? 'balanced') === stance.id;
    return `<button type="button" class="stance-option${active ? ' active' : ''}" data-cmd="act" data-action="setBattleStance" data-war-id="${html(war.id)}" data-stance="${stance.id}" aria-pressed="${active}">
      <strong>${html(stance.label)}</strong><span>${html(stance.summary)}</span></button>`;
  }).join('')}</div>` : '';
  const buttons = [];
  if (!side) buttons.push(...joinButtons(nation, war));
  else if (leads(war, nation.id)) {
    if (war.peaceOfferedBy && war.peaceOfferedBy !== nation.id) buttons.push(sendButton('Accept peace', 'acceptPeace', { 'war-id': war.id }));
    else buttons.push(button('Negotiate peace', 'peace-dialog', { 'war-id': war.id }));
  }
  if (side && war[side].length > 1) buttons.push(button('Send coalition dispatch', 'cable-dialog', { 'war-id': war.id }));
  return `<details class="card manual-orders" data-panel-key="manual-orders-${html(war.id)}"><summary>Manual orders</summary>
    ${stances}${buttons.length ? `<div class="actions">${buttons.join('')}</div>` : ''}</details>`;
}

export function renderWarRoom(nation) {
  const wars = warRoomWars(nation.id);
  const war = wars.find(item => item.id === app.warRoomWar) ?? wars[0];
  if (!war) return '<div class="nation-head"><h2>War Room</h2></div><p class="subtle">Your country is at peace.</p>';
  const ended = war.status === 'ended';
  const watch = ended ? '' : app.watchView?.warId === war.id
    ? button('Back to the world', 'close-battle-watch', {}, 'primary') : button('Watch battle', 'watch-battle', { id: war.id }, 'primary');
  const title = item => `${html(name(item.attacker))} vs. ${html(name(item.defender))}`;
  const picker = wars.length > 1 ? `<div class="war-picker" role="group" aria-label="Choose a war">${wars.map(item =>
    `<button type="button" class="war-chip" data-cmd="war-pick" data-id="${html(item.id)}" aria-pressed="${item === war}">${title(item)}${item.status === 'ended' ? ' · ended' : ''}</button>`).join('')}</div>` : '';
  return `<div class="nation-head war-head"><h2>War Room</h2>${watch}</div>
    ${picker}<h3 class="war-title">${title(war)}</h3>
    ${renderStatus(nation, war)}
    ${ended ? '' : renderAdvice(war)}
    ${renderAdviceLog(war)}
    ${ended ? '' : renderManualOrders(nation, war)}`;
}
