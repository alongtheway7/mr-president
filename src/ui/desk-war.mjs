import { BATTLE_STANCES, frontControl, FRONT_SECTORS, SUPPORT_ACTIONS, supportChance } from '../diplomacy.mjs';
import { formatDollars as treasury } from '../domestic.mjs';
import { BATTLE_SCALES, UNIT_NAMES } from '../battle-units.mjs';
import {
  amount, app, battleControllerName, battleTerritoryName, button, coalitionName, dateFormat, due,
  gameDate, html, metric, sendButton, warRoomWars,
} from './store.mjs';
import { battleIntel, renderBattleIntel } from './battle-watch.mjs';
import { mergeDispatches } from './war-labels.mjs';
import { renderMilitaryPool } from './desk-domestic.mjs';
import { renderWar } from './desk-diplomacy.mjs';
import { compactCount } from './shell.mjs';

function battleDuration(days) {
  if (!Number.isFinite(days)) return '';
  if (days < 1 / 1440) return 'Less than 1 game minute of combat';
  const hours = days * 24;
  return hours < 1 ? `${Math.round(hours * 60)} game minutes of combat`
    : `${amount(hours)} game hours of combat`;
}

function battleTerritory(battle, war) {
  const events = battle.timeline ?? [];
  if (!battle.controlEnd && !events.length) return '';
  const changes = events.flatMap(event => event.type === 'control' ? event.changes : []);
  const regions = new Set(changes.map(change => change.region));
  if (battle.region) regions.add(battle.region);
  if (!regions.size) regions.add(war.defender);
  const name = battleControllerName;
  const summary = changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'} of sector control.`
    : battle.controlStart ? 'No sector changed hands during this battle.' : 'Opening control was not recorded for this engagement.';
  const controls = [...regions].map(id => (battle.controlEnd?.[id] ?? []).map((to, sector) => {
    const from = battle.controlStart?.[id]?.[sector];
    return `<div class="war-participant"><strong>${html(battleTerritoryName({ region: id, sector }))}</strong>
      <span>${from ? `Opened under ${html(name(from))} · ` : ''}${battle.endedAt ? 'Ended under' : 'Now held by'} ${html(name(to))}</span></div>`;
  }).join('')).join('');
  const timeline = events.length ? `<h5>Battle timeline</h5><ol class="war-dispatches">${events.map(event => {
    const time = dateFormat.format(gameDate(event.at));
    if (event.type === 'arrival') {
      const leader = name(event.side === 'defenders' ? war.defender : war.attacker);
      return `<li><time>${html(time)}</time><span>${html(name(event.id))} joined ${html(leader)}’s side${event.at < battle.startedAt ? ' before this engagement' : ''}.</span></li>`;
    }
    if (event.type === 'fleet') {
      return `<li><time>${html(time)}</time><span>${html(name(event.id))} naval task force arrived offshore for coastal bombardment.</span></li>`;
    }
    if (event.type === 'stance') {
      const label = BATTLE_STANCES[event.stance]?.label ?? event.stance;
      return `<li><time>${html(time)}</time><span>${html(name(event.id))} shifted tactical stance to ${html(label)}.</span></li>`;
    }
    return `<li><time>${html(time)}</time>${(event.changes ?? []).map(change =>
      `<span>${html(name(change.to))} ${change.to === change.region ? 'reclaimed' : 'captured'} ${html(battleTerritoryName(change))} from ${html(name(change.from))}.</span>`).join('')}</li>`;
  }).join('')}</ol>` : '';
  return `<div class="battle-territory"><h5>Sector control</h5><p class="small">${summary}</p>${controls}${timeline}</div>`;
}

function renderTerritoryOutcome(war) {
  if (war.status !== 'ended') return '';
  const heading = war.result === 'peace' ? 'Territory after peace' : 'Territory after the war';
  const outcome = war.territoryOutcome;
  if (!outcome && !war.settlement) return war.result === 'peace'
    ? `<p class="small"><strong>${heading}</strong> · No sectors were awarded.</p>` : '';
  if (!outcome) {
    const holder = war.settlement.side === 'attackers' ? war.attacker : war.defender;
    const region = holder === war.attacker ? war.defender : war.attacker;
    return `<p class="small"><strong>${heading}</strong> · ${html(battleControllerName(holder))} kept ${war.settlement.count} sectors in ${html(battleControllerName(region))}.</p>`;
  }
  return `<section class="card"><h3>${heading}</h3>${outcome.length ? outcome.map(change =>
    `<div class="war-participant"><strong>${html(battleTerritoryName(change))}</strong>
      <span>${html(battleControllerName(change.from))} → ${html(battleControllerName(change.to))}</span></div>`).join('')
    : '<p class="small">No sector changed permanent control.</p>'}</section>`;
}

function battleEndRecap(battle, sideName) {
  if (battle.result === 'ceasefire') return 'A ceasefire stopped the fighting.';
  if (battle.result === 'draw') return battle.endReason === 'campaign-limit'
    ? 'The campaign reached its time limit without a decisive advantage.'
    : 'Neither side gained enough ground for a decisive win.';
  const winner = sideName(battle.result);
  switch (battle.endReason) {
    case 'front-limit': return `${winner} advanced to the campaign’s victory threshold.`;
    case 'war-aim': return `${winner} took enough ground to dictate terms and end the war.`;
    case 'campaign-limit': return `The campaign reached its time limit. The final front position gave ${winner} the victory.`;
    case 'sector-change': return `${winner} gained enough ground to move the front into a different sector.`;
    case 'battle-day': return `${winner} gained enough ground to win by the end of the combat day.`;
    default: return battle.lead === battle.result ? `${winner} held the recorded advantage when the fighting ended.` : 'The recorded result closed the engagement.';
  }
}

function renderBattle(battle, war) {
  const name = id => app.nations.get(id)?.name ?? id;
  const sideName = side => coalitionName({ ...war, attackers: battle.attackers, defenders: battle.defenders }, side);
  const status = battle.endedAt
    ? battle.result === 'ceasefire' ? 'Ended by ceasefire' : battle.result === 'draw' ? 'No decisive winner' : `${sideName(battle.result)} won`
    : war.status === 'paused' ? 'Fighting paused' : !battle.lead || battle.lead === 'even' ? 'Fighting · evenly matched' : `Fighting · ${sideName(battle.lead)} ahead`;
  const recap = battle.endedAt ? battleEndRecap(battle, sideName) : '';
  const duration = battleDuration(battle.combatDays);
  const advance = Math.abs(battle.frontShift ?? 0) >= .001
    ? `${sideName(battle.frontShift > 0 ? 'attackers' : 'defenders')} advanced ${amount(Math.abs(battle.frontShift) * 100)} percentage points along the campaign front.` : '';
  const timestamp = time => dateFormat.format(gameDate(time));
  const losses = (ids, side) => `<div class="war-coalition"><h4>Losses · ${html(coalitionName(war, side))}</h4>${ids.map(id => {
    const tally = battle.losses?.[id];
    const committed = battle.committedTroops?.[id];
    const reinforced = battle.reinforcements?.[id];
    const units = Object.entries(tally ?? {}).filter(([, count]) => count > 0)
      .map(([type, count]) => `${amount(count)} ${UNIT_NAMES[type].toLowerCase()}`);
    const detail = units.length ? `${units.join(' · ')} lost` : tally ? 'No recorded losses' : 'Exact losses require reconnaissance';
    return `<div class="war-participant"><strong>${html(name(id))}</strong>
      ${committed !== undefined ? `<span>${amount(committed)} troops committed</span>` : ''}
      ${reinforced ? `<span>${amount(reinforced)} reinforcing troops</span>` : ''}
      <span>${html(detail)}</span></div>`;
  }).join('')}</div>`;
  const title = battle.coordinates
    ? `<button type="button" class="battle-map-link" data-cmd="battle-map" data-id="${html(war.id)}" data-battle-number="${battle.number}" title="Show on map">${html(battle.name)} <span aria-hidden="true">↗</span></button>`
    : html(battle.name);
  const scale = BATTLE_SCALES[battle.scale]?.label;
  return `<li class="battle-entry"><article><h4>${title}</h4><p class="small subtle">${html(battle.location)} · Engagement ${battle.number}${scale ? ` · ${scale} battle` : ''}</p>
    <p><strong>${html(status)}</strong></p><p class="small subtle">${html(timestamp(battle.startedAt))}${battle.endedAt ? ` → ${html(timestamp(battle.endedAt))}` : ''}</p>
    ${duration ? `<p class="small subtle">${duration}</p>` : ''}
    ${recap ? `<p class="small subtle"><strong>Why this battle ended</strong> · ${html(recap)}</p>` : ''}
    ${advance ? `<p class="small">${html(advance)}</p>` : ''}
    ${battleTerritory(battle, war)}
    <div class="war-coalitions">${losses(battle.attackers, 'attackers')}${losses(battle.defenders, 'defenders')}</div></article></li>`;
}

// The latest engagement is shown in full. Earlier ones open on request.
function renderEarlierBattle(battle, war) {
  const result = ['attackers', 'defenders'].includes(battle.result)
    ? `${coalitionName({ ...war, attackers: battle.attackers, defenders: battle.defenders }, battle.result)} won`
    : battle.result === 'ceasefire' ? 'Ceasefire' : 'No decisive winner';
  return `<li><details data-panel-key="battle-${html(war.id)}-${battle.number}"><summary><strong>${html(battle.name)}</strong> <span class="subtle small">${html(result)}</span></summary>
    <ol class="war-dispatches">${renderBattle(battle, war)}</ol></details></li>`;
}

function renderBattleFeed(war) {
  const entries = [war.engagement, ...(war.battles ?? [])].filter(Boolean);
  const status = war.status === 'ended' ? 'Recent engagements from the concluded war.' : war.status === 'paused'
    ? 'Fighting is paused. The feed updates when combat resumes.' : war.fightingSince ? 'Updates automatically as combat progresses.' : 'The first engagement will appear when fighting starts.';
  return `<section class="card"><h3>Battle feed</h3><p class="small subtle">${status}</p>${entries.length
    ? `<ol class="war-dispatches" aria-live="polite">${entries.map((battle, index) => index ? renderEarlierBattle(battle, war) : renderBattle(battle, war)).join('')}</ol>`
    : '<p class="subtle">No named battles yet.</p>'}</section>`;
}

function formatBriefingLosses(losses) {
  const names = { troops: 'troops', tanks: 'tanks', jets: 'aircraft', ships: 'ships' };
  return Object.entries(names).flatMap(([type, name]) => losses[type] ? [`${amount(losses[type])} ${name}`] : []).join(' · ') || 'No recorded losses';
}

function renderWarBriefing(report) {
  const name = battleControllerName;
  const date = at => dateFormat.format(gameDate(at));
  const allies = report.allies.reduce((total, member) => {
    for (const type of Object.keys(UNIT_NAMES)) total[type] = (total[type] ?? 0) + (member.losses[type] ?? 0);
    return total;
  }, {});
  const friendly = new Set([report.own.id, ...report.allies.map(member => member.id)]);
  const gains = report.sectors.filter(sector => friendly.has(sector.to) && !friendly.has(sector.from)).length;
  const losses = report.sectors.filter(sector => friendly.has(sector.from) && !friendly.has(sector.to)).length;
  const opponentDetail = report.opponents.map(member => {
    const estimate = member.estimate;
    const figures = member.losses ? formatBriefingLosses(member.losses)
      : estimate ? `About ${amount(estimate.troops)} troops · ${date(estimate.from)} to ${date(estimate.to)}` : 'Figures unavailable';
    return `<li><strong>${html(name(member.id))}</strong> · ${member.losses ? 'Confirmed · ' : estimate ? 'Estimated · ' : ''}${html(figures)}</li>`;
  }).join('');
  const sectorDetail = report.sectors.map(sector => `<li>
    <strong>${html(battleTerritoryName(sector))}</strong> · ${sector.from === sector.to
      ? `Retained by ${html(name(sector.to))}` : `${html(name(sector.from))} → ${html(name(sector.to))}`}
    ${sector.settled ? `<span class="return-outcome">${report.result === 'peace' ? 'Peace terms' : 'Final control'}</span>` : ''}</li>`).join('');
  const support = Number.isFinite(report.supportDelta)
    ? `${report.supportDelta > 0 ? '+' : ''}${amount(report.supportDelta)} pp` : 'Unavailable';
  const sides = { attacker: report.attackers[0], defender: report.defenders[0], attackers: report.attackers, defenders: report.defenders };
  const side = ['attackers', 'defenders'].includes(report.result) ? `${coalitionName(sides, report.result)} won` : '';
  const status = report.ended ? (report.result === 'peace' ? 'Peace agreed' : side || 'War ended')
    : report.status === 'warning' ? 'Awaiting combat' : 'War ongoing';
  return `<article class="return-briefing">
    <div class="return-briefing-heading">
      <div><h4>${html(name(report.attackers[0]))} vs. ${html(name(report.defenders[0]))}</h4>
        <p class="subtle">${html(date(report.from))} to ${html(date(report.to))} · game time</p></div><span>${html(status)}</span>
    </div>
    <dl class="return-losses">
      <div><dt>Your losses</dt><dd>${html(formatBriefingLosses(report.own.losses))}</dd></div>
      <div><dt>Allied losses</dt><dd>${report.allies.length ? html(formatBriefingLosses(allies)) : 'No allied forces'}</dd></div>
      <div><dt>Opposing losses</dt><dd>${opponentDetail ? `<ul>${opponentDetail}</ul>` : 'Figures unavailable'}</dd></div>
    </dl>
    <p class="return-territory"><strong>Territory</strong> · ${gains || losses ? `${gains} gained · ${losses} lost` : 'No net coalition change'}</p>
    ${sectorDetail ? `<ul class="return-sectors">${sectorDetail}</ul>` : ''}
    <div class="metric-grid">${metric('Your war spending', treasury(report.spending))}${metric('Your war support change', support)}</div>
    <div class="actions">${button('Mark briefing read', 'read-war-briefing', { id: report.id })}</div>
  </article>`;
}

const BRIEFINGS_SHOWN = 2;

export function renderWarBriefings() {
  const briefings = app.state.warBriefings;
  if (!briefings?.length) return '';
  const older = briefings.slice(BRIEFINGS_SHOWN);
  return `<section class="card return-briefings" aria-labelledby="return-briefings-heading">
    <h3 id="return-briefings-heading" tabindex="-1">While you were away</h3>
    ${briefings.slice(0, BRIEFINGS_SHOWN).map(renderWarBriefing).join('')}
    ${older.length ? `<details data-panel-key="older-briefings"><summary>${older.length} more briefing${older.length === 1 ? '' : 's'}</summary>${older.map(renderWarBriefing).join('')}</details>` : ''}</section>`;
}

function renderCoalitionAid(war) {
  if (!war.coalitionAid?.length) return '';
  const statuses = { available: 'Available to invite', considering: 'Considering', joined: 'Joined', declined: 'Declined', ineligible: 'Ineligible' };
  return `<section class="card"><h3>Allied response</h3>
    <p class="small subtle">Send requests from Diplomacy → Allies & rivals.</p>${war.coalitionAid.map(ally => `<div class="war-participant">
    <strong>${html(app.nations.get(ally.id)?.name ?? ally.id)}</strong>
    <span>${html(statuses[ally.status])}${ally.reason ? ` · ${html(ally.reason)}` : ''}</span>
    ${ally.closeness != null ? `<span>Closeness ${ally.closeness} / 100</span>` : ''}
    ${ally.retryDays > 0 ? `<span>Retry in ${ally.retryDays} game days</span>` : ''}
    ${ally.spent > 0 ? `<span>${ally.spent} influence spent</span>` : ''}
    </div>`).join('')}</section>`;
}

const WAR_TABS = [['overview', 'Overview'], ['battles', 'Battles'], ['forces', 'Forces'], ['support', 'Support']];

function renderDispatches(war) {
  const name = id => app.nations.get(id)?.name ?? id;
  const intel = war.intel ? { at: war.intel.at, message: war.intel.margin === undefined ? 'Weekly intelligence estimate received.' : `Intelligence Advisor: these estimates may be off by about ±${Math.round(war.intel.margin * 100)}%.` } : null;
  const rows = mergeDispatches([...(war.reports ?? []), ...(intel ? [intel] : []), ...(war.supportResult ? [war.supportResult] : [])]);
  const items = rows.map(report => {
    const losses = Object.entries(report.losses).map(([id, count]) => `${name(id)}: ${amount(count)}`);
    const equipment = Object.entries(report.unitLosses).flatMap(([id, tally]) => Object.entries(tally).filter(([type]) => type !== 'troops').map(([type, count]) => `${name(id)}: ${amount(count)} ${UNIT_NAMES[type].toLowerCase()} lost`));
    const commitment = Object.entries(report.committedTroops ?? {}).map(([id, count]) => `${name(id)}: ${amount(count)}`);
    const scale = BATTLE_SCALES[report.scale]?.label;
    const when = dateFormat.format(gameDate(report.at));
    return `<li><time>${html(when)}${report.count > 1 ? ` · ×${report.count} since ${html(dateFormat.format(gameDate(report.from)))}` : ''}</time><span>${html(report.text)}</span>
      ${scale ? `<span class="subtle">${scale} battle${commitment.length ? ` · Committed troops · ${html(commitment.join(' · '))}` : ''}</span>` : ''}
      ${losses.length ? `<span class="subtle">Casualties · ${html(losses.join(' · '))}</span>` : ''}${equipment.length ? `<span class="subtle">${html(equipment.join(' · '))}</span>` : ''}</li>`;
  }).join('');
  return items ? `<section class="card"><h3>War dispatches</h3><ol class="war-dispatches" aria-live="polite">${items}</ol></section>` : '';
}

function renderCoalitions(nation, war) {
  const name = id => app.nations.get(id)?.name ?? id;
  const ownCoalition = war.attackers.includes(nation.id) ? war.attackers : war.defenders;
  const coalition = (ids, side) => `<div class="war-coalition"><h4>${html(coalitionName(war, side))}</h4>${ids.map(id => {
    const exact = war.ratings?.[id];
    const estimate = war.intel?.estimates?.[id];
    const casualties = war.casualties?.[id];
    const power = exact ? `${amount(exact.power)} effective power`
      : estimate?.estimatedPower != null ? `Estimated power ${amount(estimate.estimatedPower)}` : '';
    const loss = casualties != null ? `${amount(casualties)} casualties`
      : estimate ? `Estimated casualties ${amount(estimate.estimatedCasualties)}` : '';
    const detail = !exact && casualties == null && estimate
      ? `Weekly estimate · ${estimate.estimatedPower == null ? 'Power unknown' : `${amount(estimate.estimatedPower)} power`} · ${amount(estimate.estimatedCasualties)} casualties`
      : [power, loss].filter(Boolean).join(' · ') || 'Combat figures unavailable';
    const opponent = (war.attackers.includes(nation.id) ? war.defenders : war.attackers).includes(id);
    return `<div class="war-participant"><strong>${html(name(id))}</strong>
      <span>${html(detail)}</span>
      ${opponent ? button('Intelligence file', 'intel-file', { id }) : ''}</div>`;
  }).join('')}</div>`;
  return `<section class="card"><h3>Current coalitions</h3>
    ${ownCoalition.length > 1 ? `<div class="actions">${button('Send coalition dispatch', 'cable-dialog', { 'war-id': war.id })}</div>` : ''}
    ${war.theater?.summary ? `<p class="small war-theater-summary">${html(war.theater.summary)}</p>` : ''}
    <div class="war-coalitions">${coalition(war.attackers, 'attackers')}${coalition(war.defenders, 'defenders')}</div>
  </section>`;
}

function renderFront(war) {
  const name = id => app.nations.get(id)?.name ?? id;
  const control = frontControl(war);
  const ahead = control.side ? coalitionName(war, control.side) : null;
  const objective = control.side === 'defenders' ? war.attacker : war.defender;
  const intensity = Math.max(war.progress ?? 0, war.defenseProgress ?? 0);
  const territories = control.count ? `${ahead} holds ${control.count} of ${FRONT_SECTORS} sectors in ${name(objective)}.` : 'Neither side holds enemy sectors.';
  return `<section class="card war-front"><h3>${ahead ? `${html(ahead)} is ahead` : war.fightingSince ? 'The front is even' : 'Waiting for combat'}</h3>
    <p>${html(territories)}</p><progress max="100" value="${Math.round(intensity * 100)}" aria-label="Frontline progress"></progress></section>`;
}

function renderForces(nation, war) {
  const rating = war.ratings?.[nation.id];
  const ownStance = war.ownStance ?? 'balanced';
  return `<div class="war-stance-card"><h4>Tactical orders</h4>
      <p class="small subtle">Adjust how your deployed forces press the front, manage losses, and spend war funds.</p>
      <div class="stance-grid">${Object.values(BATTLE_STANCES).map(stance => {
        const active = ownStance === stance.id;
        return `<button type="button" class="stance-option${active ? ' active' : ''}" data-cmd="act" data-action="setBattleStance" data-war-id="${html(war.id)}" data-stance="${stance.id}" aria-pressed="${active}">
          <strong>${html(stance.label)}</strong><span>${html(stance.summary)}</span></button>`;
      }).join('')}</div></div>
    <div class="metric-grid">${metric('Your effective power', rating ? amount(rating.power) : 'Awaiting combat')}${metric('Unit readiness', rating ? `${Math.round(rating.readiness * 100)}%` : 'Pending')}${metric('Cost per combat day', war.dailyCost ? treasury(war.dailyCost[nation.id] ?? 0) : 'Pending')}${metric('Spent so far', treasury(war.spent?.[nation.id] ?? 0))}
      ${metric('Your casualties', compactCount(Math.round(war.casualties?.[nation.id] ?? 0)))}</div>
    ${renderMilitaryPool(nation)}`;
}

function renderSupport(nation, war) {
  const support = war.support?.[nation.id];
  const trend = war.supportTrend?.[nation.id];
  const trendText = war.status === 'paused' ? 'Combat paused' : !Number.isFinite(trend) ? 'Awaiting report' : trend === 0 ? 'Steady' : `${trend > 0 ? 'Gaining' : 'Losing'} ${amount(Math.abs(trend))} pts / combat day`;
  return `<div class="metric-grid">${metric('Public support', Number.isFinite(support) ? `${amount(support)}% · ${support >= 52 ? 'Approves' : 'Unpopular'}` : 'Pending')}${metric('Support trend', trendText)}</div>
    <section class="card"><h3>Raise public support</h3>${war.supportAction ? `<p>${html(war.supportAction.name)} · ${due(war.supportAction.dueAt)} · ${war.supportAction.chance}% success</p>` : ''}
      ${SUPPORT_ACTIONS.map(plan => `<div class="card"><h4>${html(plan.name)}</h4><p class="small subtle">${plan.days} game days · ${supportChance(nation, plan)}% success · +${plan.boost} support on success</p>${sendButton(`Start · ${plan.cost} influence`, 'warSupportAction', { 'war-id': war.id, plan: plan.id }, '', Boolean(war.supportAction) || nation.influence < plan.cost)}</div>`).join('')}
    </section>`;
}

export function renderWarRoom(nation) {
  const name = id => app.nations.get(id)?.name ?? id;
  const head = '<div class="nation-head"><h2>War Room</h2></div>';
  const wars = warRoomWars(nation.id);
  const war = wars.find(item => item.id === app.warRoomWar) ?? wars[0];
  if (!war) return `${head}${renderWarBriefings()}${renderMilitaryPool(nation)}`;
  const ended = war.status === 'ended';
  const tabs = ended ? WAR_TABS.slice(0, 2) : WAR_TABS;
  const tab = tabs.some(([id]) => id === app.warTab) ? app.warTab : 'overview';
  const picker = wars.length > 1 ? `<div class="war-picker" role="group" aria-label="Choose a war">${wars.map(item =>
    `<button type="button" class="war-chip" data-cmd="war-pick" data-id="${html(item.id)}" aria-pressed="${item === war}">${html(name(item.attacker))} vs. ${html(name(item.defender))}${item.status === 'ended' ? ' · ended' : ''}</button>`).join('')}</div>` : '';
  const watch = ended ? '' : app.watchView?.warId === war.id
    ? button('Back to atlas', 'close-battle-watch', {}, 'primary') : button('Watch battle', 'watch-battle', { id: war.id }, 'primary');
  const bar = `<div class="war-bar">${picker}
    <div class="war-bar-title"><strong>${html(name(war.attacker))} vs. ${html(name(war.defender))}</strong>${watch}</div>
    <div class="war-tabs" role="group" aria-label="War Room sections">${tabs.map(([id, title]) =>
      `<button type="button" data-cmd="war-tab" data-id="${id}" aria-pressed="${id === tab}">${title}</button>`).join('')}</div></div>`;
  const body = {
    overview: () => `${renderWarBriefings()}${renderWar(nation, war, true)}${ended ? renderTerritoryOutcome(war)
      : `${renderFront(war)}${renderCoalitions(nation, war)}${renderCoalitionAid(war)}`}`,
    battles: () => {
      const reports = battleIntel(war);
      const intelligence = reports.length ? `<section class="card battle-intelligence"><h3>${ended ? 'Archived field intelligence' : 'Field intelligence'}</h3>
        ${reports.map(renderBattleIntel).join('')}</section>` : '';
      return `${intelligence}${renderBattleFeed(war)}${ended ? '' : renderDispatches(war)}`;
    },
    forces: () => renderForces(nation, war),
    support: () => renderSupport(nation, war),
  }[tab]();
  return `${head}${bar}${body}`;
}
