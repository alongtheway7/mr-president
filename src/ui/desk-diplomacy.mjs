import { ALLIANCE_OUTREACH_COST, ALLIANCE_OUTREACH_GAIN, frontControl, lendLeaseAmount, PEACE_CLAUSES, STATECRAFT } from '../diplomacy.mjs';
import { formatDollars as treasury } from '../domestic.mjs';
import {
  amount, app, button, dateFormat, due, featureState, gameDate, html, label, relation, sendButton, warsFor,
} from './store.mjs';

export function renderAidOffer(nation, war, ally) {
  if (!ally.offers?.length) return '';
  const fields = { target: ally.id, 'war-id': war.id };
  if (ally.player) return sendButton('Request to join war', 'callAlly', fields);
  const options = ally.offers.map(({ spend, chance }) => `<option value="${spend}"${spend > nation.influence ? ' disabled' : ''}>
    ${spend ? `${spend} influence` : 'Free request'} · ${chance}%</option>`).join('');
  return `<form class="form aid-offer" data-action="callAlly">
    <input type="hidden" name="target" value="${html(ally.id)}">
    <input type="hidden" name="warId" value="${html(war.id)}">
    <label>Advisor’s estimate<select name="spend" required>${options}</select></label>
    <div class="actions"><button type="submit" class="button"${ally.offers.every(offer => offer.spend > nation.influence) ? ' disabled' : ''}>Request to join war</button></div>
  </form>`;
}

// How a country outside a war can enter it: by answering an ally's call, or by backing a side.
export function joinButtons(nation, war) {
  const name = id => app.nations.get(id)?.name || id;
  if (war.aidRequest) {
    return [sendButton('Join the war', 'joinWar', { 'war-id': war.id, side: war.aidRequest.side }, 'primary'),
      sendButton('Decline request', 'declineAlly', { 'war-id': war.id })];
  }
  if (war.status === 'ended') return [];
  const attackers = war.attackers || [war.attacker];
  const defenders = war.defenders || [war.defender];
  return [['attackers', attackers, defenders], ['defenders', defenders, attackers]].flatMap(([side, friends, rivals]) => {
    const allied = friends.some(id => relation(nation.id, id)?.status === 'allied');
    const inConflict = rivals.some(id => relation(nation.id, id)?.status === 'rival');
    const opposingAlly = rivals.some(id => relation(nation.id, id)?.status === 'allied');
    return (allied || inConflict) && !opposingAlly
      ? [sendButton(`Join ${name(friends[0])}`, 'joinWar', { 'war-id': war.id, side })] : [];
  });
}

const countryName = id => app.nations.get(id)?.name || id;

export function peaceTermsText(war) {
  const terms = war.peaceTerms;
  const keeper = terms?.side === 'attackers' ? war.attacker : war.defender;
  const loser = terms?.side === 'attackers' ? war.defender : war.attacker;
  const sectors = terms?.count ? `${countryName(keeper)} keeps ${terms.count} held sector${terms.count === 1 ? '' : 's'} in ${countryName(loser)}.` : 'No new sectors change hands.';
  return terms?.clause && PEACE_CLAUSES[terms.clause] ? `${sectors} Clause: ${PEACE_CLAUSES[terms.clause].name}.` : sectors;
}

// A war an AI government started against a player has a limited aim.
export function warAimText(war) {
  if (!war.aim || war.status === 'ended' || !app.nations.get(war.defender)?.owner) return '';
  return war.aim.motive === 'coalition'
    ? `Coalition war. If the attackers hold ${war.aim.sectors} sectors, the war ends: ${countryName(war.defender)} pays reparations and gives back every country it holds.`
    : `Limited war. If ${countryName(war.attacker)} holds ${war.aim.sectors} sectors, the war ends: ${countryName(war.defender)} pays reparations and keeps its territory.`;
}

export function renderWar(nation, war) {
  const name = countryName;
  const attackers = war.attackers || [war.attacker];
  const defenders = war.defenders || [war.defender];
  const ownSide = attackers.includes(nation.id) ? 'attackers' : defenders.includes(nation.id) ? 'defenders' : null;
  const buttons = [];
  if (war.status !== 'ended' && ownSide) {
    const opposing = ownSide === 'attackers' ? defenders : attackers;
    if (opposing.includes(war.peaceOfferedBy)) buttons.push(sendButton('Accept peace', 'acceptPeace', { 'war-id': war.id }, 'primary'));
    else if (!war.peaceOfferedBy && (nation.id === war.attacker || nation.id === war.defender)) {
      buttons.push(button('Offer peace', 'peace-dialog', { 'war-id': war.id }));
    }
  } else buttons.push(...joinButtons(nation, war));
  const percentages = Math.round(Math.max(war.progress ?? 0, war.defenseProgress ?? 0) * 100);
  const aim = warAimText(war);
  return `<article class="card"><h3>${html(name(war.attacker))} vs. ${html(name(war.defender))}</h3>
    <p class="subtle">${html(attackers.map(name).join(', '))} / ${html(defenders.map(name).join(', '))}</p>
    ${war.noticePending ? '<p>Waiting for the declaration email to send.</p>' : war.status === 'warning' ? `<p>Fighting begins in ${due(war.startsAt)} real time.</p>` : `<p>${label(war.status)} · ${percentages}% campaign progress</p><progress max="100" value="${percentages}" aria-label="Campaign progress"></progress>`}
    ${aim ? `<p class="small">${html(aim)}</p>` : ''}
    ${Number.isFinite(war.support?.[nation.id]) ? `<p>Public support: ${amount(war.support[nation.id])}%</p>` : ''}
    ${war.peaceOfferedBy ? `<p>Peace offer from ${html(name(war.peaceOfferedBy))}. ${html(peaceTermsText(war))}</p>${war.peaceNote ? `<blockquote class="cable-quote">${html(war.peaceNote)}</blockquote>` : ''}` : ''}
    ${war.aidRequest ? `<p class="small">${html(name(war.aidRequest.from))} asked you to join the war.</p>` : ''}
    ${buttons.length ? `<div class="actions">${buttons.join('')}</div>` : ''}</article>`;
}

function renderStatecraftControls(nation, other) {
  const sc = app.state.statecraft;
  const target = other.id;
  const pair = [nation.id, target].sort().join('|');
  const trade = sc?.trade?.find(entry => entry.countries.join('|') === pair);
  const sanctioning = sc?.sanctions?.some(entry => entry.from === nation.id && entry.to === target);
  const sanctionedBy = sc?.sanctions?.some(entry => entry.from === target && entry.to === nation.id);
  const rel = relation(nation.id, target);
  const targetWar = (app.state.world?.wars ?? []).find(war => war.status !== 'ended' && (war.attackers.includes(target) || war.defenders.includes(target)));
  const ownSideInWar = targetWar && (targetWar.attackers.includes(nation.id) ? 'attackers' : targetWar.defenders.includes(nation.id) ? 'defenders' : null);
  const targetSideInWar = targetWar && (targetWar.attackers.includes(target) ? 'attackers' : 'defenders');
  const canLendLease = Boolean(targetWar && ownSideInWar !== (targetSideInWar === 'attackers' ? 'defenders' : 'attackers'));
  const cooldownDays = sc?.lendLeaseCooldowns?.[target] ?? 0;
  const holdsTerritory = other.occupiedBy === nation.id || other.puppetOf === nation.id || other.territoryHoldings?.includes(nation.id);

  const buttons = [];
  if (trade?.status === 'active') {
    buttons.push(sendButton('End trade agreement', 'endTrade', { target }));
  } else if (trade?.status === 'proposed') {
    if (trade.proposedBy === target) buttons.push(sendButton('Accept trade agreement', 'acceptTrade', { target }, 'primary'));
    buttons.push(sendButton(trade.proposedBy === target ? 'Decline trade' : 'Withdraw trade offer', 'endTrade', { target }));
  } else if (!sanctioning && !sanctionedBy && !rel?.rivalBy?.length) {
    buttons.push(sendButton(`Propose trade (+${STATECRAFT.tradeBonusPct}% income)`, 'proposeTrade', { target }));
  }

  if (sanctioning) {
    buttons.push(sendButton('Lift sanctions', 'liftSanctions', { target }));
  } else if (rel?.status !== 'allied') {
    buttons.push(sendButton(`Impose sanctions · ${STATECRAFT.sanctionCost} inf`, 'imposeSanctions', { target }, '', nation.influence < STATECRAFT.sanctionCost));
  }

  if (holdsTerritory) {
    buttons.push(sendButton('Restore sovereignty', 'releaseOccupied', { target }));
  }

  const lendLeaseMarkup = canLendLease ? `<div class="statecraft-lend-lease">
    <p class="small subtle">Wartime lend-lease sends treasury and boosts ${html(other.name)}’s replenishment by 50% for ${STATECRAFT.lendLeaseBoostDays} game days.${cooldownDays ? ` Cooldown: ${cooldownDays} game days.` : ''}</p>
    <div class="actions">${STATECRAFT.lendLeaseDays.map(days => {
      const sum = lendLeaseAmount(nation, days);
      return sendButton(`Send ${days} days of income · ${treasury(sum)}`, 'sendLendLease', { target, days }, '', Boolean(cooldownDays) || nation.treasury < sum);
    }).join('')}</div></div>` : '';

  const badges = [
    trade?.status === 'active' ? 'Trade partner (+4% income)' : trade?.status === 'proposed' ? 'Trade proposal pending' : null,
    sanctioning ? 'You sanction this country (−6% their income, −2% yours)' : null,
    sanctionedBy ? 'Sanctioning you (−6% your income)' : null,
  ].filter(Boolean);

  return `<div class="statecraft-box">
    <h4>Economic statecraft</h4>
    ${badges.length ? `<p class="small">${badges.map(text => html(text)).join(' · ')}</p>` : ''}
    <div class="actions">${buttons.join('')}</div>
    ${lendLeaseMarkup}
  </div>`;
}

function targetActions(nation, other) {
  const data = relation(nation.id, other.id);
  const response = [];
  const aidOptions = [];
  const target = other.id;
  if (data?.status === 'allied') {
    response.push(sendButton('End alliance', 'breakAlliance', { target }));
    if (data.closeness < 100) {
      response.push(sendButton(`Strengthen alliance · ${ALLIANCE_OUTREACH_COST} influence`, 'strengthenAlliance',
        { target }, '', nation.influence < ALLIANCE_OUTREACH_COST));
    }
    for (const war of warsFor(nation.id)) {
      const ally = war.coalitionAid?.find(candidate => candidate.id === target);
      if (ally) aidOptions.push(renderAidOffer(nation, war, ally));
    }
  } else if (data?.status === 'proposed') {
    if (data.proposedBy === target) response.push(sendButton('Accept alliance', 'acceptAlliance', { target }, 'primary'));
    response.push(sendButton(data.proposedBy === target ? 'Decline proposal' : 'Withdraw proposal', 'breakAlliance', { target }));
  } else {
    response.push(other.owner
      ? button('Propose alliance', 'alliance-dialog', { target })
      : sendButton('Propose alliance', 'proposeAlliance', { target }));
  }
  if (data?.status !== 'allied') {
    if (data?.rivalBy?.includes(nation.id) || (data?.historical && data.status === 'rival')) response.push(sendButton('Withdraw rivalry', 'clearRival', { target }));
    else response.push(sendButton('Declare rival', 'rival', { target }));
    const shielded = Boolean(featureState('protection')?.shielded.some(entry => entry.id === target));
    response.push(button('Skirmish', 'skirmish', { target }, '', shielded));
    response.push(button('Declare war', 'war', { target }, 'danger', shielded || Boolean(other.owner && app.state.mailReady === false)));
  }
  response.push(button('Send cable', 'cable-dialog', { target }));
  return `<p class="subtle">${label(data?.status || 'Neutral')}${other.owner ? ' · Player government' : ' · AI government'}</p>
    ${data?.note ? `<blockquote class="cable-quote">${html(data.note)}</blockquote>` : ''}
    ${data?.historical ? `<p class="small subtle">${html(data.historical)} · Game year ${app.state.world.historicalDiplomacyYear}</p>` : ''}
    ${data?.closeness != null ? `<p class="small">Closeness ${data.closeness} / 100 · Outreach adds up to ${ALLIANCE_OUTREACH_GAIN} points.</p>` : ''}
    <div class="actions">${response.join('')}</div>
    ${aidOptions.some(Boolean) ? '<p class="small subtle">Influence is spent when an eligible AI ally decides.</p>' : ''}${aidOptions.join('')}
    ${featureState('protection')?.shielded.some(entry => entry.id === target) ? '<p class="small subtle">This leader is under new-leader protection.</p>' : ''}
    ${other.owner && app.state.mailReady === false ? '<p class="small subtle">Player war declarations require active email delivery.</p>' : ''}
    ${renderStatecraftControls(nation, other)}`;
}

function renderCables(nation) {
  const inbox = app.state.cables;
  if (!inbox) return '';
  const name = id => app.nations.get(id)?.name ?? id;
  const items = inbox.items ?? [];
  return `<section class="card cables-panel">
    <div class="card-title"><h3>Diplomatic cables${inbox.unread ? ` · ${inbox.unread} unread` : ''}</h3>
    ${inbox.unread ? sendButton('Mark all read', 'readCables', { 'cable-id': 'all' }) : ''}</div>
    ${items.length ? `<ol class="cable-list">${items.slice(0, 20).map(cable => {
      const outgoing = cable.from === nation.id;
      const scopeTag = cable.scope === 'coalition' ? 'Coalition' : cable.scope === 'peace' ? 'Peace terms' : cable.scope === 'proposal' ? 'Proposal' : cable.scope === 'lobby' ? 'Council lobbying' : 'Direct';
      const toNames = (cable.recipients ?? []).map(name).join(', ');
      return `<li class="cable-item${cable.unread ? ' unread' : ''}">
        <div class="cable-meta">
          <strong>${outgoing ? `To ${html(toNames)}` : html(cable.senderName ?? name(cable.from))}</strong>
          <span class="small subtle">${scopeTag} · ${html(dateFormat.format(gameDate(cable.at)))}</span>
        </div>
        <p>${html(cable.message)}</p>
        ${!outgoing ? `<div class="actions">${button('Reply', 'cable-dialog', { target: cable.from })}${cable.unread ? sendButton('Mark read', 'readCables', { 'cable-id': cable.id }) : ''}</div>` : ''}
      </li>`;
    }).join('')}</ol>` : '<p class="small subtle">No diplomatic cables yet. Select any country to send a private dispatch.</p>'}
  </section>`;
}

export function renderForeign(nation) {
  const country = app.nations.get(app.selected);
  const counterpart = country?.id !== nation.id ? country : null;
  const relations = Object.values(app.state.world.relations ?? {}).filter(item => item.countries.includes(nation.id));
  const sc = app.state.statecraft;
  const active = (app.state.world.wars ?? []).filter(war => war.status !== 'ended');
  return `<div class="nation-head"><p class="eyebrow">${html(nation.name)}</p><h2>Diplomacy</h2></div>
    <section class="card"><h3>${counterpart ? html(counterpart.name) : 'Foreign relations'}</h3>
      ${counterpart ? targetActions(nation, counterpart) : '<p class="subtle">Choose another country on the map to open diplomatic talks, trade agreements, or send a cable.</p>'}
    </section>
    ${renderCables(nation)}
    ${sc?.trade?.length || sc?.sanctions?.length ? `<section class="card"><h3>Trade & sanctions</h3>
      ${(sc.trade ?? []).map(item => {
        const target = item.countries.find(id => id !== nation.id);
        const partner = app.nations.get(target);
        return `<div class="war-participant">${button(`${partner?.name || target} · Trade (${label(item.status)})`, 'foreign-select', { id: target })}${item.status === 'proposed' && item.proposedBy === target ? sendButton('Accept trade', 'acceptTrade', { target }, 'primary') : ''}</div>`;
      }).join('')}
      ${(sc.sanctions ?? []).map(entry => {
        const otherId = entry.from === nation.id ? entry.to : entry.from;
        const otherName = app.nations.get(otherId)?.name ?? otherId;
        const caption = entry.from === nation.id ? `Sanctions on ${otherName}` : `Sanctioned by ${otherName}`;
        return `<div class="war-participant">${button(caption, 'foreign-select', { id: otherId })}${entry.from === nation.id ? sendButton('Lift', 'liftSanctions', { target: otherId }) : ''}</div>`;
      }).join('')}
    </section>` : ''}
    ${relations.length ? `<section class="card"><h3>Allies & rivals</h3>
      ${relations.map(item => {
        const target = item.countries.find(id => id !== nation.id);
        const partner = app.nations.get(target);
        return `<div class="war-participant">${button(`${partner?.name || target} · ${label(item.status)}`, 'foreign-select', { id: target })}${item.closeness != null ? `<span>Closeness ${item.closeness} / 100</span>` : ''}${item.historical ? `<span>${html(item.historical)}</span>` : ''}${item.status === 'proposed' && item.proposedBy === target ? sendButton('Accept', 'acceptAlliance', { target }) : ''}</div>`;
      }).join('')}
      ${relations.some(item => item.historical) ? '<p class="small"><a href="/data/historical-diplomacy-sources.txt" target="_blank" rel="noopener">Historical diplomacy sources</a></p>' : ''}
    </section>` : ''}
    <h3>World conflicts</h3>
    ${active.length ? active.map(war => renderWar(nation, war)).join('') : '<p class="subtle small">No active conflicts.</p>'}`;
}
