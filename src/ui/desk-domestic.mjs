import { advisor, CIVIC_PRIORITIES, civicModifiers, constitutionOf, DEVELOPMENT_RULES, developmentLevel, ECONOMY_RULES,
  formatDollars as treasury, incomeBreakdown, projectCost, projectMaxed, religionPolicyLabel, researchCost, researchDuration,
  RULES, techCost } from '../domestic.mjs';
import { BRANCHES, DOCTRINE_RULES, doctrineFor, NATIONAL_DOCTRINES, programLevel, programName, PROGRAMS } from '../programs.mjs';
import { CIVIC_BELIEF_QUESTIONS } from '../civic-belief-questions.mjs';
import { GAME_SPEEDS } from '../clock.mjs';
import { TRAITS } from '../leaders.mjs';
import { UNIT_NAMES } from '../battle-units.mjs';
import { countryOverview } from '../features/agenda.mjs';
import {
  advisorMarkup, amount, app, briefingRows, button, dateFormat, due, evidenceLink,
  featureState, formatGameDuration, gameDate, html, label, metric, sendButton, shortDate, units,
} from './store.mjs';
import { religionMapLabel } from './map.mjs';
import { compactCount } from './shell.mjs';

function renderReligion(country) {
  const record = country.historicalEvidence?.religion;
  const policy = religionPolicyLabel(country.religionPolicy);
  const communities = record?.status !== 'uninhabited' && record?.communities?.join(', ');
  return `<section class="card belief-records" aria-label="Religion"><h3>Religion</h3>
    <p>${html(religionMapLabel(record))}</p>
    ${communities ? `<p class="small">${html(communities)}</p>` : ''}
    ${record ? `<p class="small subtle">${evidenceLink(record.source, record.sourceUrl)} · ${html(record.year)}</p>` : ''}
    ${record?.notes ? `<p class="small subtle">${html(record.notes)}</p>` : ''}
    ${policy ? `<p class="small"><strong>In-game religious policy</strong> · ${html(policy)}</p>` : ''}</section>`;
}

function renderCivicBeliefs(record) {
  const entries = CIVIC_BELIEF_QUESTIONS.map(question => {
    const reading = record?.metrics.find(entry => entry.id === question.id);
    return `<div><dt>${html(question.label)}</dt><dd>${reading ? `<strong>${amount(reading.share)}%</strong> <span class="small">${html(question.response)}</span>
      <div class="small subtle">${evidenceLink(reading.source, reading.url)} · ${html(reading.dateLabel ?? reading.year)}
      ${Number.isFinite(reading.n) ? ` · ${amount(reading.n)} responses` : ''}</div>
      ${reading.scope ? `<div class="small subtle">${html(reading.scope)}</div>` : ''}` : '<span class="small subtle">Survey unavailable</span>'}</dd></div>`;
  });
  return `<section class="card belief-records" aria-label="Civic beliefs"><h3>Civic beliefs</h3>
    ${record?.metrics.length ? `<p class="small subtle">Survey responses available for this starting year.</p><dl class="belief-surveys">${entries.join('')}</dl>`
      : '<p class="small subtle">No comparable survey record for this starting year.</p>'}</section>`;
}

function renderHistorySources(evidence) {
  if (!evidence) return '';
  const { institution, institutionYear, institutionUrl, regime, identity, party, partyUrl, population, economy, agriculture, technology } = evidence;
  const tech = RULES.technologies.flatMap(({ id, name }) => {
    const observation = technology?.[id];
    return observation ? [[name, `${observation[0]} · ${observation[1]}`]] : [];
  });
  const rows = [
    ['Institutional history', institution && `${institution} · ${institutionYear} record`],
    ['Language community', identity && `${identity.name} · ${identity.source} ${identity.code}`],
    ['Historical regime classification', regime], ['Starting party', party],
    ['Population', population && `${population.source} · ${population.year}`],
    ['Starting economic system', economy && `${economy.name} · ${economy.source}`],
    ['Agriculture, forestry and fishing', agriculture && `${agriculture[1]}% of GDP · World Development Indicators (${agriculture[0]})`],
  ];
  if (!tech.length && !rows.some(([, value]) => value)) return '';
  const links = [[institutionUrl, 'Institution source'], [partyUrl, 'Party source'], [economy?.url, 'Economy source'], [identity?.url, 'AustLang record']]
    .filter(([url]) => /^https:\/\//i.test(url ?? ''))
    .map(([url, text]) => `<a href="${html(url)}" target="_blank" rel="noopener">${text}</a>`);
  return `<details class="card" data-panel-key="history-sources"><summary>Historical sources</summary>${briefingRows(rows)}
    ${tech.length ? `<h3>Technology observations</h3>${briefingRows(tech)}` : ''}
    ${links.length ? `<p class="small">${links.join(' · ')}</p>` : ''}</details>`;
}

function renderMilitaryPool(nation) {
  const pool = nation.militaryPool;
  if (!pool) return '';
  const startYear = app.state.world.startYear;
  const source = pool.sourceYear === null ? 'Personnel are a game estimate for this start.'
    : pool.sourceYear === startYear ? `Personnel baseline from Correlates of War, ${pool.sourceYear}.`
      : `Personnel baseline from ${pool.sourceYear}, carried forward as an estimate for ${startYear}.`;
  const lendLease = app.state.statecraft?.lendLeaseActive;
  return `<section class="card"><h3>National forces</h3>
    <p>Military establishment <strong data-live-metric="militaryStrength">${amount(nation.militaryStrength)} / ${amount(nation.military)}</strong>${lendLease ? ' · <span class="positive small">Lend-lease +50% replenishment</span>' : ''}</p>
    <div class="metric-grid">${Object.entries(UNIT_NAMES).filter(([key]) => pool.baseline[key] > 0 || pool.available[key] >= 1).map(([key, name]) =>
      metric(`${name} · Current / full`, `${compactCount(Math.floor(pool.available[key]))} / ${compactCount(pool.baseline[key])}`, `pool-${key}`),
    ).join('')}</div>
    <p>Defense readiness <strong>${amount(nation.defenseLevel ?? 0)} / ${ECONOMY_RULES.maxDefenseLevel}</strong> · Combat strength <strong data-live-metric="combatStrength">${amount(nation.combatStrength)}</strong></p>
    <p class="small subtle">${html(source)} Equipment counts are gameplay estimates. Combat strength reflects force size, technology and readiness. Small populations can field only part of a large force.</p>
  </section>`;
}

function renderMoodOutlook(nation) {
  const outlook = nation.moodBaseline;
  if (!outlook) return '';
  const signed = value => `${value > 0 ? '+' : ''}${amount(value)}`;
  return `<details class="card" data-panel-key="mood-outlook"><summary>Public mood is settling toward ${amount(outlook.happiness)}% happiness and ${amount(outlook.approval)}% approval</summary>
    <p class="small subtle">Both drift toward these levels every game day. Public services, laws and events move them in the meantime.</p>
    ${briefingRows([['Starting point', '55 happiness · 52 approval'], ...outlook.factors.map(item => [item.label, `${signed(item.happiness)} happiness · ${signed(item.approval)} approval`])])}</details>`;
}

function renderOfficeDecisions() {
  if (!app.state.officeDecisions?.length) return '';
  return `<section class="card office-decisions"><h3>Needs your attention</h3>${app.state.officeDecisions.map(item => {
    const country = app.nations.get(item.country);
    const name = country?.name ?? item.country;
    const coalition = item.kind === 'coalition';
    const title = coalition ? `${name} joined the opposing coalition` : `${name} launched a border skirmish`;
    const guidance = coalition ? 'Your country is already at war with this coalition member.'
      : item.declarationBlock || (country?.owner && app.state.mailReady === false ? 'Player declarations require email delivery.' : '');
    const controls = coalition ? [
      button('Review war', 'tab', { id: 'war-room' }, 'primary'),
      button('Open alliances', 'tab', { id: 'foreign' }),
    ] : guidance ? [] : [button('Consider declaring war', 'war', { target: item.country }, 'danger')];
    return `<article class="office-decision">
      <h4>${html(title)}</h4>
      ${item.at ? `<p class="small subtle">${html(dateFormat.format(gameDate(item.at)))}</p>` : ''}
      ${guidance ? `<p class="small">${html(guidance)}</p>` : ''}
      <div class="actions">${controls.join('')}${sendButton('Dismiss', 'dismissOfficeDecision', { 'alert-id': item.id })}</div>
    </article>`;
  }).join('')}</section>`;
}

function renderIncomeBreakdownDetails(nation) {
  const breakdown = nation.incomeBreakdown ?? incomeBreakdown(nation);
  const rows = [
    ['Base daily income', treasury(breakdown.base)],
    [`Economy tier (${breakdown.tier})`, `×${breakdown.economyMultiplier.toFixed(2)}`],
    ['Finance Minister', breakdown.financeMultiplier > 1 ? '+12%' : 'Not appointed'],
    ['Trade agreements', breakdown.tradePartners ? `+${Math.round(breakdown.tradeBonus * 100)}% (${breakdown.tradePartners} active)` : 'None'],
    ['Occupied deep-water ports', breakdown.portBonus > 0 ? `+${Math.round(breakdown.portBonus * 100)}% (${breakdown.occupiedPorts})` : null],
    ['Sanctions received', breakdown.sanctionedBy ? `−${Math.round(breakdown.sanctionPenalty * 100)}% (${breakdown.sanctionedBy})` : null],
    ['Sanctions imposed', breakdown.sanctioning ? `−${Math.round(breakdown.sanctionCost * 100)}% (${breakdown.sanctioning})` : null],
    ['Occupation penalty', breakdown.occupiedPenalty ? '−25% (occupied)' : null],
    ['Puppet tribute paid', breakdown.puppetBurden ? '−12% (puppet state)' : null],
    ['Occupation revenue', breakdown.occupationTribute > 0 ? `+${treasury(breakdown.occupationTribute)}` : null],
    ['Puppet tribute received', breakdown.puppetTribute > 0 ? `+${treasury(breakdown.puppetTribute)}` : null],
    ['War reparations received', breakdown.reparationsReceived > 0 ? `+${treasury(breakdown.reparationsReceived)}` : null],
    ['War reparations paid', breakdown.reparationsPaid > 0 ? `−${treasury(breakdown.reparationsPaid)}` : null],
    ['Occupied manpower bonus', breakdown.occupiedManpower > 0 ? `+${Math.round(breakdown.occupiedManpower * 100)}% replenishment` : null],
    ['Effective daily income', treasury(breakdown.effective)],
    ['Army upkeep', breakdown.upkeep ? `−${treasury(breakdown.upkeep.military)}` : null],
    ['Cabinet upkeep', breakdown.upkeep?.cabinet ? `−${treasury(breakdown.upkeep.cabinet)}` : null],
    ['Occupation upkeep', breakdown.upkeep?.occupation ? `−${treasury(breakdown.upkeep.occupation)}` : null],
    ['Net daily income', breakdown.upkeep ? treasury(breakdown.net) : null],
  ];
  return `<details class="card" data-panel-key="income-breakdown"><summary>Daily income breakdown · <strong data-live-metric="effectiveIncome">${treasury(breakdown.effective)}</strong></summary>${briefingRows(rows)}</details>`;
}

export function renderBrief(country, feature, own) {
  if (!country && !feature) {
    return `<div class="nation-head"><p class="eyebrow">NATION BRIEFING</p><h2>Choose your nation</h2></div>
      <p class="subtle">${app.state.world ? 'Select a country on the map or search by name. AI governs nations available to claim.' : 'Explore the preview map. The shared world will open after the administrator chooses its starting year.'}</p>
      ${own ? button(`Open ${own.name}`, 'tab', { id: 'office' }, 'primary') : ''}`;
  }
  const historicalName = country?.startingName ?? (country || feature).historicalName;
  const name = country?.name ?? historicalName;
  const mine = country && country.id === app.state.nationId;
  const status = country ? mine ? 'Your government' : country.owner ? 'Player government' : 'AI government' : 'Atlas preview';
  const overview = country ? countryOverview(country, [...app.nations.values()]) : null;
  const diffChip = overview ? `<span class="difficulty-chip ${overview.rating.toLowerCase()}" title="${html(overview.tierTag)}">${html(overview.rating)}</span>` : '';
  const lead = `<div class="nation-head"><p class="eyebrow">NATION BRIEFING</p><h2 title="${html(historicalName)}">${html(name)}</h2>
    ${name !== historicalName ? `<p class="small subtle">Historical name: ${html(historicalName)}</p>` : ''}
    <div class="brief-chips"><span class="status-chip${mine ? ' mine' : ''}">${status}</span>${diffChip}</div></div>
    ${overview ? `<p class="brief-summary">${html(overview.summary)}</p>` : ''}`;
  if (!country) return `${lead}<p class="small subtle">The starting year determines which countries and historical regions are available.</p>`;
  const evidence = country.historicalEvidence;
  const population = evidence?.population;
  const incumbent = country.startingOffice && country.historicalLeader;
  const standing = featureState('reputation')?.watched.find(entry => entry.id === country.id);
  const rows = [
    [country.leaderTitle ?? 'Leader', incumbent || country.leader],
    ['Leader’s character', country.life?.traits.map(id => TRAITS[id]?.name).filter(Boolean).join(', ')],
    ['Living conditions', country.life && (country.life.prosperity >= 70 ? 'Thriving' : country.life.prosperity >= 45 ? 'Steady' : country.life.prosperity >= 25 ? 'Hard' : 'Desperate')],
    ['Order', country.life && (country.life.stability >= 65 ? 'Firm' : country.life.stability >= 40 ? 'Holding' : country.life.stability >= 25 ? 'Shaky' : 'Close to collapse')],
    ['Starting officeholder', country.startingOffice ? null : country.historicalLeader],
    ['Government', country.government], ['Legislature', country.legislature], ['Court', country.court], ['Economy', country.economy],
    ['Party', country.party],
    ['National doctrine', doctrineFor(country.doctrine)?.name],
    ['Aggressor reputation', standing && label(standing.level)],
    ['Population at start', population ? `${units(population.value)} · ${population.kind}` : 'Historical estimate unavailable'],
    ['Starting authority', country.startingAuthority],
    ['Atlas reference authority', !country.startingName && country.historicalAuthority !== historicalName ? country.historicalAuthority : null],
    ['Occupied by', country.occupiedBy ? app.nations.get(country.occupiedBy)?.name : null],
  ];
  const statusMetrics = `<div class="metric-grid">${metric('Combat strength', amount(country.combatStrength))}${metric('Technology', amount(country.techLevel))}</div>`;
  const choices = [];
  if (mine) choices.push(button('Open your office', 'tab', { id: 'office' }, 'primary'));
  else if (own) choices.push(button('Open diplomacy', 'tab', { id: 'foreign' }));
  if (!country.owner && app.state.user) choices.push(button(own ? 'Switch to this nation' : 'Take office', 'claim', { id: country.id }, own ? '' : 'primary'));
  if (!app.state.user && !country.owner) choices.push(`<p class="subtle small">${app.state.googleClientId || app.state.development ? 'Sign in to take office in this nation.' : 'Sign-in must be configured before you can take office.'}</p>`);
  return `${lead}${statusMetrics}${briefingRows(rows)}
    ${renderReligion(country)}${renderCivicBeliefs(evidence?.civicBeliefs)}
    <p class="small subtle">${html(country.historicalNotes || 'This nation uses modeled starting conditions for gameplay.')}</p>
    ${renderHistorySources(evidence)}
    ${choices.length ? `<div class="actions">${choices.join('')}</div>` : ''}`;
}

export function renderOffice(nation) {
  const choice = nation.nextElectionAt ? advisor(nation, 'election') : null;
  const electionDate = nation.nextElectionAt ? gameDate(nation.nextElectionAt) : null;
  const constitution = nation.constitution ?? constitutionOf(nation);
  const breakdown = nation.incomeBreakdown ?? incomeBreakdown(nation);
  const { leader, leaderTitle } = nation;
  const alreadyTitled = leader.toLowerCase().startsWith(`${leaderTitle.toLowerCase()} `);
  const displayName = alreadyTitled ? leader : `${leaderTitle} ${leader}`;
  const occupiedList = app.state.statecraft?.occupied ?? [];
  return `<div class="nation-head"><p class="eyebrow">YOUR OFFICE</p><h2>${html(nation.name)}</h2><p class="subtle">${html(displayName)}</p></div>
    ${renderOfficeDecisions()}
    <div class="metric-grid">
      ${metric('Happiness', `${amount(nation.happiness)}%`, 'happiness')}
      ${metric('Approval', `${amount(nation.approval)}%`, 'approval')}
      ${metric('Influence', amount(nation.influence), 'influence')}
      ${metric('Daily influence', `+${amount(nation.influenceRate)}`, 'influenceRate')}
    </div>
    <div class="metric-grid">
      ${metric('Treasury', treasury(nation.treasury), 'treasury')}
      ${metric('Net daily income', treasury(breakdown.net ?? breakdown.effective), 'officeEffectiveIncome')}
    </div>
    ${renderMoodOutlook(nation)}
    ${nation.bill?.stage === 'review' && constitution.executiveReview ? `<section class="card"><h3>A bill is on your desk</h3><p>${html(nation.bill.name)} becomes law in ${due(nation.bill.endsAt)} real time unless you act.</p>
      <div class="actions">${sendButton('Sign into law', 'sign', {}, 'primary')}${sendButton('Veto', 'veto', {}, 'danger')}</div></section>` : ''}
    ${briefingRows([['Governing party', nation.party], ['Constitutional model', label(constitution.archetype)]])}
    ${renderIncomeBreakdownDetails(nation)}
    ${occupiedList.length ? `<section class="card"><h3>Occupied & client territories</h3>
      <p class="small subtle">Occupied land provides proportional income (15–20% with resource hubs), deep-water port bonuses, and manpower for force replenishment. Puppet states pay 12% tribute.</p>
      ${occupiedList.map(item => `<div class="war-participant"><strong>${html(app.nations.get(item.id)?.name ?? item.id)}</strong>
        <span>${item.full ? 'Full occupation' : item.puppet ? 'Puppet state' : `${item.sectors} held sectors`}${item.traits?.length ? ` · ${html(item.traits.join(', '))}` : ''}</span>
        ${sendButton('Restore sovereignty', 'releaseOccupied', { target: item.id })}</div>`).join('')}
    </section>` : ''}
    ${renderMilitaryPool(nation)}
    ${choice ? `<section class="card"><h3>Next election</h3>
        <p>${due(nation.nextElectionAt)} real (${shortDate.format(electionDate)} in game)</p>
        ${advisorMarkup(choice)}
        <div class="actions">
          ${nation.candidate ? '<p class="positive">Your candidacy is active.</p>' : sendButton(`Run for election · ${RULES.campaignCost} influence`, 'campaign', {}, 'primary', nation.influence < RULES.campaignCost)}
          ${constitution.snapElection ? sendButton(`Call snap election · ${RULES.snapElectionCost} influence`, 'snapElection', {}, '', nation.influence < RULES.snapElectionCost) : ''}
        </div>
      </section>` : ''}
    ${nation.impeachment ? `<section class="card"><h3 class="danger-text">Impeachment proceedings</h3><p>${html(label(nation.impeachment.stage))} · vote in ${due(nation.impeachment.endsAt)} real time. Build legislative backing before then.</p></section>` : ''}
    ${nation.confidenceMotion ? `<section class="card"><h3 class="danger-text">Vote of no confidence</h3><p>${html(nation.legislature)} votes on your government in ${due(nation.confidenceMotion.endsAt)} real time. Rally legislative backing above 45% or call a snap election.</p></section>` : ''}
    ${constitution.eliteRisk && (nation.coupDays ?? 0) >= 2 ? `<p class="danger-text small">Elite faction backing is critically low (${amount(nation.legislatureSupport)}%). Strengthen council support to avert a leadership coup.</p>` : ''}
    ${nation.unrestDays >= 10 ? '<p class="danger-text small">Discontent is building. Public services and popular legislation can help restore approval.</p>' : ''}
    <section class="card"><h3>National name</h3>
      <p class="subtle">Your historical name, ${html(nation.historicalName)}, stays in the atlas.</p>
      <form class="form" data-action="rename"><label>New name<input name="name" maxlength="${RULES.maxNameLength}" required></label>
      <div class="actions"><button type="submit" class="button"${nation.influence < RULES.renameCost ? ' disabled' : ''}>Rename · ${RULES.renameCost} influence</button></div></form>
    </section>
    ${button('Step down', 'release', {}, 'danger')}`;
}

export function reformOptions(category, nation) {
  const current = category === 'religion' ? nation?.religionPolicy : nation?.[category];
  const options = RULES.reforms[category]?.filter(value => value !== current);
  if (!options) return '<option value="1">Raise priority</option><option value="-1">Lower priority</option>';
  return options.map(value => `<option value="${html(value)}">${html(category === 'religion' ? religionPolicyLabel(value) : value)}</option>`).join('');
}

export function renderCouncil(nation) {
  const constitution = nation.constitution ?? constitutionOf(nation);
  const mods = nation.civicModifiers ?? civicModifiers(nation);
  const firstKind = nation.legislature ? 'legislature' : 'court';
  const hasInstitutions = Boolean(nation.legislature || nation.court);
  const swayLimit = Math.max(RULES.swayMin, Math.min(RULES.swayMax, Math.floor(nation.influence)));
  const priorities = Object.entries(CIVIC_PRIORITIES).filter(([category]) => Object.hasOwn(nation.beliefs ?? {}, category));
  const choices = [['government', 'Government'], ['economy', 'Economy'], ['religion', 'Religious policy'], ...priorities];
  const reformValue = nation.pendingReform;
  const reformName = choices.find(([category]) => category === reformValue?.category)?.[1] ?? label(reformValue?.category);
  const confirmedBillStages = { debate: 'In debate', judicial: 'Under court review', review: 'On your desk', override: 'Veto override vote' };
  const decreeCost = !nation.democratic && nation.legislatureSupport < 40 ? RULES.lowBackingDecreeCost : RULES.proposalCost;
  const researchPct = Math.round((1 - mods.researchSpeed) * 100);
  const unrestPct = Math.round((1 - mods.unrestFactor) * 100);
  return `<div class="nation-head"><p class="eyebrow">${html(nation.name)}</p><h2>Cabinet & Institutions</h2></div>
    ${briefingRows([
      ['Constitutional system', `${nation.government} (${label(constitution.archetype)})`],
      ['Legislature / council', nation.legislature],
      ['Chamber party', nation.chamberParty],
      ['Chamber backing', `${amount(nation.legislatureSupport)}%`],
      ['Court', nation.court],
      ['Court backing', `${amount(nation.courtSupport)}%`],
    ])}
    ${hasInstitutions ? `<section class="card"><h3>${nation.democratic ? 'Institutional backing' : 'Council & elite backing'}</h3>
    ${constitution.eliteRisk ? '<p class="small subtle">Low council backing raises decree costs and risks an elite faction coup if approval also falls.</p>' : ''}
    <form class="form" data-action="sway">
      <label>Institution<select name="kind">${nation.legislature ? `<option value="legislature">${html(nation.legislature)}</option>` : ''}${nation.court ? `<option value="court">${html(nation.court)}</option>` : ''}</select></label>
      <label>Influence committed <span id="sway-points">${RULES.swayMin}</span><input name="spend" type="range" min="${RULES.swayMin}" max="${swayLimit}" value="${RULES.swayMin}"></label>
      <div id="sway-advice">${advisorMarkup(advisor(nation, firstKind))}</div>
      <div class="actions"><button type="submit" class="button"${nation.influence < RULES.swayMin ? ' disabled' : ''}>Seek backing</button></div>
    </form></section>` : ''}
    ${nation.democratic ? `<section class="card"><h3>Legislation</h3>
      ${nation.bill ? `<p><strong>${html(nation.bill.name)}</strong> · ${html(confirmedBillStages[nation.bill.stage] || label(nation.bill.stage))} · ${due(nation.bill.endsAt)} real time</p>
        ${nation.bill.stage === 'review' && constitution.executiveReview ? `<div class="actions">${sendButton('Sign into law', 'sign', {}, 'primary')}${sendButton('Veto', 'veto', {}, 'danger')}</div>` : ''}`
        : `<form class="form" data-action="propose"><label>Bill<select name="policy">${RULES.policies.map(policy => `<option value="${policy.id}">${html(policy.name)}</option>`).join('')}</select></label>
         <p class="subtle" id="policy-description">${html(RULES.policies[0].description)}</p>
         <div class="actions"><button type="submit" class="button"${nation.influence < RULES.proposalCost ? ' disabled' : ''}>Propose · ${RULES.proposalCost} influence</button></div></form>`}
      ${nation.lastLaw ? `<p class="small subtle">Last law: ${html(nation.lastLaw.name)}${nation.lastLaw.overturned ? ' · struck down' : ''}</p>` : ''}
      ${nation.court && nation.lastLaw && !nation.bill && !nation.lastLaw.challenged ? sendButton('Request court review', 'challenge') : ''}
    </section>` : `<section class="card"><h3>Issue a decree</h3>
      <form class="form" data-action="propose"><label>Policy<select name="policy">${RULES.policies.map(policy => `<option value="${policy.id}">${html(policy.name)}</option>`).join('')}</select></label>
        <p class="subtle" id="policy-description">${html(RULES.policies[0].description)}</p>
        <div class="actions"><button type="submit" class="button"${nation.influence < decreeCost ? ' disabled' : ''}>Issue decree · ${decreeCost} influence</button></div>
      </form></section>`}
    <section class="card"><h3>National reforms</h3>
      ${briefingRows([['Religious policy', religionPolicyLabel(nation.religionPolicy) ?? 'No in-game policy enacted']])}
      <h4>Civic priorities & active effects</h4>
      <p class="small subtle">Reforms directly shape research speed, unrest resilience, institutional sway, and wartime public rally.</p>
      ${briefingRows([
        ...priorities.map(([category, name]) => [name, `${amount(nation.beliefs[category])} / 100`]),
        ['Research speed', `${researchPct >= 0 ? '+' : ''}${researchPct}%`],
        ['Daily influence bonus', `${mods.influenceBonus >= 0 ? '+' : ''}${amount(mods.influenceBonus)}`],
        ['Institutional sway odds', `${mods.swayBonus >= 0 ? '+' : ''}${mods.swayBonus}%`],
        ['Unrest resistance', `${unrestPct >= 0 ? '+' : ''}${unrestPct}%`],
        ['War rally modifier', `${mods.warRallyBonus >= 0 ? '+' : ''}${amount(mods.warRallyBonus)} pts`],
        ['Religious policy effect', mods.religionEffect],
      ])}
      ${reformValue ? `<p><strong>${html(reformName)}</strong> · Reform completes in ${due(reformValue.endsAt)} while active.</p>`
        : `<form class="form" data-action="reform">
          <label>Subject<select name="category">${choices.map(([value, name]) => `<option value="${value}">${html(name)}</option>`).join('')}</select></label>
          <label>Proposal<select name="value">${reformOptions('government', nation)}</select></label>
          <div class="actions"><button type="submit" class="button"${nation.influence < RULES.reformCost ? ' disabled' : ''}>Begin reform · ${RULES.reformCost} influence</button></div>
        </form>`}
    </section>
    <h3>Cabinet appointments</h3>
    ${RULES.roles.map(role => {
      const hired = nation.cabinet.some(entry => entry.role === role.id);
      return `<article class="card"><div class="card-title"><h3>${html(role.name)}</h3>${hired ? '<span class="positive small">Appointed</span>' : ''}</div>
        <p>${html(role.person)} · ${html(role.description)}</p>
        ${hired ? '' : sendButton(`Appoint · ${role.cost} influence`, 'hire', { role: role.id }, '', nation.influence < role.cost)}</article>`;
    }).join('')}`;
}

function renderDevelopment(nation) {
  const learning = developmentLevel(nation, 'schools') * DEVELOPMENT_RULES.researchPerSchool;
  const stability = developmentLevel(nation, 'institutions');
  const factories = nation.factories ?? 0;
  return `<section class="card"><h3>National development</h3>
    <p class="small subtle">Each completed project adds a lasting level, and each level costs 15% more than the one before.</p>
    ${briefingRows([
      [`Economy · Infrastructure level ${amount(developmentLevel(nation, 'infrastructure'))}`, 'Each level added 6% to base income'],
      [`Manpower · Military factories ${amount(factories)}`, `+${Math.min(400, factories * 5)}% force replenishment`],
      [`Learning · Schools level ${amount(developmentLevel(nation, 'schools'))}`, `+${Math.round(learning * 100)}% research speed`],
      [`Stability · Civic institutions level ${amount(stability)}`, `+${amount(stability)} happiness and approval baselines`],
    ])}</section>`;
}

function renderResearch(nation, year) {
  const known = new Set(nation.knownTech ?? []);
  const research = (id, cost) => sendButton(`Research · ${treasury(cost)}`, 'research', { tech: id }, '', Boolean(nation.research) || nation.treasury < cost);
  const branch = ({ id, name, kinds }) => {
    const program = PROGRAMS.find(entry => entry.branch === id);
    const level = programLevel(nation, id);
    const full = level >= program.maxLevel;
    return `<h4>${name} branch</h4>
      <div class="card"><div class="card-title"><h3>${html(programName(program, year))}</h3><span class="small subtle">Level ${level} / ${program.maxLevel}</span></div>
        <p class="subtle">Repeatable national program. Each level gives ${html(program.effect)}.${full ? '' : ` The next takes ${formatGameDuration(researchDuration(nation, program))}.`}</p>
        ${full ? '<p class="positive small">Complete</p>' : research(program.id, researchCost(nation, program))}</div>
      ${RULES.technologies.filter(tech => kinds.includes(tech.kind)).map(tech => {
        if (known.has(tech.id)) return `<div class="card-title"><p>${html(tech.name)}</p><span class="positive small">Known</span></div>`;
        if (tech.year > year) return `<div class="card-title"><p>${html(tech.name)}</p><span class="small subtle">${tech.year}</span></div>`;
        return `<div class="card"><h3>${html(tech.name)}</h3><p class="subtle">${html(tech.description)} ${formatGameDuration(researchDuration(nation, tech))}.</p>
          ${research(tech.id, techCost(nation, tech))}</div>`;
      }).join('')}`;
  };
  return `<section class="card"><h3>Research</h3>
    ${nation.research ? `<p>Researching ${html(nation.research.name)} · ${due(nation.research.endsAt)}</p>` : '<p class="subtle">Choose a technology or a national program.</p>'}
    ${BRANCHES.map(branch).join('')}
  </section>`;
}

function renderDoctrine(nation) {
  const adopted = doctrineFor(nation.doctrine);
  const intro = adopted ? `Yours is <strong>${html(adopted.name)}</strong>.`
    : `Reach level ${DOCTRINE_RULES.programLevels} in a branch program to choose one.`;
  return `<section class="card"><h3>National doctrine</h3>
    <p class="small subtle">A country follows one doctrine at a time. ${intro} Adopting or changing it costs ${DOCTRINE_RULES.cost} influence.</p>
    ${NATIONAL_DOCTRINES.map(doctrine => {
      const level = programLevel(nation, doctrine.branch);
      const current = nation.doctrine === doctrine.id;
      const choice = current ? '' : level < DOCTRINE_RULES.programLevels
        ? `<p class="small subtle">Needs ${doctrine.branch} program level ${DOCTRINE_RULES.programLevels} (now ${level}).</p>`
        : sendButton(`Adopt · ${DOCTRINE_RULES.cost} influence`, 'setNationalDoctrine', { doctrine: doctrine.id }, '', nation.influence < DOCTRINE_RULES.cost);
      return `<div class="card"><div class="card-title"><h3>${html(doctrine.name)}</h3>${current ? '<span class="positive small">Adopted</span>' : ''}</div>
        <p>${html(doctrine.effect)}.</p>${choice}</div>`;
    }).join('')}
  </section>`;
}

export function renderEconomy(nation) {
  const year = gameDate(Date.now() + app.clockOffset)?.getUTCFullYear();
  const breakdown = nation.incomeBreakdown ?? incomeBreakdown(nation);
  const infraGain = Math.round((nation.income ?? 0) * 0.06);
  return `<div class="nation-head"><p class="eyebrow">${html(nation.name)}</p><h2>Development</h2></div>
    <div class="metric-grid">${metric('Treasury', treasury(nation.treasury), 'devTreasury')}${metric('Net daily income', treasury(breakdown.net ?? breakdown.effective), 'devEffectiveIncome')}</div>
    ${renderIncomeBreakdownDetails(nation)}
    <section class="card"><h3>Construction</h3>
      ${nation.projects.length ? nation.projects.map(project => `<p>${html(project.name)} · ${due(project.endsAt)}</p>`).join('') : '<p class="subtle">No projects under construction.</p>'}
      <form class="form" data-action="invest">
        <label>Project<select name="project">${RULES.projects.map(project => `<option value="${project.id}"${projectMaxed(nation, project) ? ' disabled' : ''}>${html(project.name)} · ${projectMaxed(nation, project) ? 'highest level' : treasury(projectCost(nation, project))}</option>`).join('')}</select></label>
        <p id="project-description" class="subtle">${html(RULES.projects[0].description)} ${formatGameDuration(RULES.projects[0].days)}.</p>
        <p class="small subtle">Infrastructure adds +${treasury(infraGain)} base daily income. Each permanent project costs 15% more than your previous one of the same kind.</p>
        <div class="actions"><button type="submit" class="button primary">Start construction</button></div>
      </form>
    </section>
    ${renderDevelopment(nation)}
    ${renderResearch(nation, year)}
    ${renderDoctrine(nation)}`;
}

export function renderAdmin() {
  if (!app.state.user?.admin) return '';
  const current = app.state.world;
  const latest = app.state.maxStartYear || new Date().getUTCFullYear();
  return `<div class="nation-head"><p class="eyebrow">ADMINISTRATION</p><h2>${current ? 'World administration' : 'Open the shared world'}</h2></div>
    <section class="card">
      <h3>${current ? 'Reset the world' : 'Choose a starting year'}</h3>
      <p class="subtle">${current ? 'A reset replaces the shared campaign, including claims, developments, and wars.' : 'Every player will use this timeline. The map uses the closest available historical reference.'}</p>
      <form class="form" data-action="${current ? 'reset' : 'init'}">
        <label>Starting year<input type="number" name="year" min="1800" max="${latest}" value="${current?.startYear ?? latest}" required></label>
        ${current ? '<label>Type RESET to confirm<input name="confirm" required pattern="RESET" autocomplete="off"></label>' : ''}
        <div class="actions"><button class="button ${current ? 'danger' : 'primary'}" type="submit">${current ? 'Reset shared world' : 'Open shared world'}</button></div>
      </form>
    </section>
    ${current ? `<section class="card"><h3>Game speed</h3>
      <form class="form" data-action="setSpeed">
        <label>World clock<select name="speed">${GAME_SPEEDS.map(speed => `<option value="${speed}"${speed === current.speed ? ' selected' : ''}>${speed}× real time</option>`).join('')}</select></label>
        <p class="subtle small">Player war warnings and inactivity limits use real time.</p>
        <div class="actions"><button class="button" type="submit">Set game speed</button></div>
      </form></section><section class="card"><h3>Login announcement</h3>
      <form class="form" data-action="announce">
        <label>Message<textarea name="message" maxlength="700" required></textarea></label>
        <div class="actions"><button class="button" type="submit">Publish announcement</button></div>
      </form></section>` : ''}`;
}
