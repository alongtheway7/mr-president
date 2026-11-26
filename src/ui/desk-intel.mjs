import {
  COUNTERINTEL, COVERAGE_MAX, INTELLIGENCE, INTEL_AGENCY_FOCUSES, INTEL_CATEGORIES,
  INTEL_FOCUS_COOLDOWN_DAYS, INTEL_MISSIONS, INTEL_PROGRAMS, INTEL_SPY_ASSIGNMENTS,
  LIVE_INTEL_LEVEL, intelligenceLevel, intelChance, intelCoverage, intelMissionDays,
  previewIntelProgram, spyPoints, spyRate,
} from '../intelligence.mjs';
import {
  amount, app, button, dateFormat, due, gameDate, html, intelMetricNames,
  label, metric, relation, sendButton, warRoomWars,
} from './store.mjs';

export function intelMissionTime(nation, mission) {
  const days = Number(intelMissionDays(nation, mission).toFixed(2));
  return `${days} game ${days === 1 ? 'day' : 'days'}`;
}

export function outreachProjection(caption, before, after, unit = '') {
  return `<div class="outreach-projection">
    <span>${html(caption)}</span><strong>${html(before)}${unit} <span aria-hidden="true">→</span><span class="visually-hidden"> to </span> ${html(after)}${unit}</strong>
  </div>`;
}

function intelFields(fields, at, showCategory = true) {
  return Object.entries(fields).map(([category, data]) => {
    const status = data.confidence === 'confirmed' ? 'Confirmed' : 'Estimated';
    const time = dateFormat.format(gameDate(data.at ?? at));
    const age = Math.max(0, (gameDate(Date.now() + app.clockOffset) - gameDate(data.at ?? at)) / 86_400_000);
    return `<div class="intel-field"><div>${showCategory ? `<strong>${INTEL_CATEGORIES[category]}</strong>` : ''}
      <span class="intel-confidence ${data.stale ? 'stale' : data.confidence}">${data.stale ? `Stale · previously ${status.toLowerCase()}` : status}</span></div>
      <p class="small subtle">As of ${html(time)} · ${age < 1 ? 'less than 1 game day old' : `${amount(Math.floor(age))} game days old`}</p>
      <dl>${Object.entries(data.metrics).map(([key, value]) => {
        const suffix = key === 'readiness' ? '%' : '';
        const change = data.changes?.[key];
        const low = Math.floor(value / (1 + data.margin));
        const high = Math.min(key === 'readiness' ? 100 : Infinity, Math.ceil(value / (1 - data.margin)));
        return `<div><dt>${html(intelMetricNames[key] ?? key)}</dt><dd>${amount(value)}${suffix}
          ${change ? `<span class="subtle">(${change > 0 ? '+' : ''}${amount(change)} since prior)</span>` : ''}
          ${Number.isFinite(data.margin) ? `<span class="subtle"> · advisor range ${amount(low)}–${amount(high)}${suffix}</span>` : ''}</dd></div>`;
      }).join('')}</dl></div>`;
  }).join('');
}

function intelWarLinks(warId) {
  const war = warRoomWars(app.state.nationId).find(entry => entry.id === warId);
  if (!war) return '';
  return `${button('Open War Room', 'intel-war', { id: warId })}
    ${war.status !== 'ended' ? button('Watch battle', 'watch-battle', { id: warId })
      : war.battles?.[0]?.coordinates ? button('Show last battle', 'battle-map', { id: warId, 'battle-number': war.battles[0].number }) : ''}`;
}

function nationalIntelMilestone(nation, current) {
  const level = intelligenceLevel(nation);
  if (level >= 10) return '';
  if (level >= LIVE_INTEL_LEVEL) {
    return '<p class="intel-milestone"><strong>Next milestone · Level 10</strong><span>Choose one agency focus to improve analysis, foreign coverage, or counterintelligence.</span></p>';
  }
  const activeRivals = new Set(current.map(report => report.target));
  const matureFiles = Object.entries(nation.intelFiles ?? {}).flatMap(([id, file]) => {
    const categories = Object.entries(INTEL_CATEGORIES).filter(([category]) => file.coverage?.[category] >= COVERAGE_MAX)
      .map(([, name]) => name.toLowerCase());
    return categories.length && app.nations.has(id) ? [{ id, categories }] : [];
  });
  const rival = matureFiles.find(file => activeRivals.has(file.id)) ?? matureFiles[0];
  const payoff = rival
    ? `See live wartime figures for ${app.nations.get(rival.id).name} in the War Room and Watch Battle (${rival.categories.join(', ')}).`
    : 'Unlock live War Room and Watch Battle figures once a rival category reaches 3/3 coverage.';
  return `<p class="intel-milestone"><strong>Next milestone · Level ${LIVE_INTEL_LEVEL}</strong><span>${html(payoff)}</span></p>`;
}

function renderAgencyFocus(nation) {
  const active = nation.intelAgencyFocus;
  const readyAt = nation.intelAgencyFocusReadyAt;
  const locked = readyAt > Date.now() + app.clockOffset;
  const earned = INTEL_MISSIONS.filter(mission => mission.gain && nation.intelPrograms?.[mission.id])
    .map(mission => `<li>${html(mission.name)} · ${nation.intelPrograms[mission.id]}/${INTEL_PROGRAMS[mission.id].maxCompletions}</li>`);
  return `<section class="card intel-capability"><h3>Agency focus</h3>
    <p class="small subtle">Level 10 · Choose one specialty for your intelligence agency.</p>
    <p class="small">${locked ? `Next change available in ${due(readyAt)}.`
    : `Choosing a focus starts a ${INTEL_FOCUS_COOLDOWN_DAYS}-game-day cooldown.`}</p>
    <div class="intel-programs">${Object.entries(INTEL_AGENCY_FOCUSES).map(([focus, option]) =>
    `<article class="intel-program${active === focus ? ' selected' : ''}" data-agency-focus="${focus}">
      <h4>${html(option.name)}</h4><p class="small subtle">${html(option.perk)}</p>
      ${active === focus ? '<strong class="intel-confidence confirmed">Active focus</strong>'
      : sendButton(`Choose ${option.name}`, 'setIntelAgencyFocus', { focus }, '', locked)}
    </article>`).join('')}</div>
    ${earned.length ? `<p class="small"><strong>Retained program bonuses</strong></p><ul class="small subtle">${earned.join('')}</ul>` : ''}
    </section>`;
}

function renderNationalCapability(nation, points, job, current) {
  const level = intelligenceLevel(nation);
  if (level >= 10) return renderAgencyFocus(nation);
  const programs = INTEL_MISSIONS.filter(mission => mission.gain)
    .map(mission => ({ mission, preview: previewIntelProgram(nation, mission) }));
  return `<section class="card intel-capability"><h3>Build national capability</h3>
    <div class="intel-capability-level"><strong>Level ${level}/10</strong><span>+${spyRate(nation)} spy points per active game day</span></div>
    <progress value="${level}" max="10" aria-label="National intelligence level"></progress>
    ${nationalIntelMilestone(nation, current)}
    <div class="intel-programs">${programs.map(({ mission, preview }) => {
      const program = INTEL_PROGRAMS[mission.id];
      const missing = Math.ceil((mission.cost - points) * 10) / 10;
      const reason = job ? `Mission already underway · ${due(job.endsAt)} remaining`
        : missing > 0 ? `Need ${amount(missing)} more spy points.` : '';
      const alternative = programs.filter(other => other.preview.nextLevel === preview.nextLevel &&
        other.mission.cost < mission.cost && intelMissionDays(nation, other.mission) <= intelMissionDays(nation, mission) &&
        other.preview.chance >= preview.chance).sort((a, b) => a.mission.cost - b.mission.cost)[0];
      return `<article class="intel-program" data-intel-program="${mission.id}"><h4>${html(mission.name)}</h4>
        <p class="intel-program-result"><strong>Level ${preview.level} → ${preview.nextLevel}</strong>
        <span>${preview.rate} → ${preview.nextRate} spy points per active game day</span></p>
        <p class="small">${mission.cost} spy points · ${intelMissionTime(nation, mission)} · ${preview.chance}% success</p>
        <p class="small subtle">${preview.perkApplied ? html(program.perk) : 'Specialty bonus already at maximum.'}
          · ${preview.completions}/${program.maxCompletions} program bonuses earned</p>
        ${preview.gain < mission.gain ? `<p class="small intel-cap-warning">Only +${preview.gain} of +${mission.gain} levels fit before Level 10.</p>` : ''}
        ${alternative ? `<p class="small subtle">${html(alternative.mission.name)} also reaches Level ${preview.nextLevel} for ${alternative.mission.cost} points.</p>` : ''}
        ${button('Review program', 'intel-program', { id: mission.id }, '', Boolean(reason))}
        ${reason ? `<p class="small subtle">${reason}</p>` : ''}
      </article>`;
    }).join('')}</div></section>`;
}

function renderRivalCoverage({ nation, target, points, job, coverage, current, reports }) {
  return Object.entries(INTEL_CATEGORIES).map(([category, title]) => {
    const level = intelCoverage(nation, target, category);
    const missing = Math.ceil((coverage.cost - points) * 10) / 10;
    const mature = level >= COVERAGE_MAX;
    const unlocked = mature && intelligenceLevel(nation) >= LIVE_INTEL_LEVEL;
    const remaining = COVERAGE_MAX - level;
    const status = unlocked ? 'Live wartime figures unlocked' : mature ? `Requires national Intelligence Level ${LIVE_INTEL_LEVEL} for live figures`
      : level > 0 ? `Estimates unlocked · ${remaining} ${remaining === 1 ? 'upgrade' : 'upgrades'} to mature coverage` : 'No standing coverage';
    const reason = !target ? 'Select a country to dispatch spies.' : mature ? '' : job ? `Mission already underway · ${due(job.endsAt)} remaining`
      : missing > 0 ? `Need ${amount(missing)} more spy points.` : '';
    const latest = current.map(entry => entry.fields[category]).filter(Boolean).sort((a, b) => b.at - a.at)[0];
    const archived = latest ? null : reports.filter(report => report.target === target && report.fields[category])
      .sort((a, b) => b.at - a.at)[0];
    const record = latest ?? (archived ? { ...archived.fields[category], at: archived.at, stale: true } : null);
    const evidence = record ? intelFields({ [category]: record }, record.at, false)
      : `<p class="small subtle">${current.length ? 'No figures reported yet.' : 'Reports become available during war.'}</p>`;
    return `<article class="intel-coverage-card" data-category="${category}">
      <header><h4>${title}</h4><span>${level}/${COVERAGE_MAX} coverage</span></header>
      <progress value="${level}" max="${COVERAGE_MAX}" aria-label="${title} coverage"></progress>
      <strong class="intel-coverage-status">${status}</strong>
      <p class="small subtle">${INTEL_SPY_ASSIGNMENTS[category].objective}</p>
      ${evidence}
      ${mature ? '' : button(`Dispatch spies · ${coverage.cost} points`, 'intel-dispatch', { mission: 'coverage', target, category }, '', Boolean(reason))}
      ${reason ? `<p class="small subtle">${reason}</p>` : ''}</article>`;
  }).join('');
}

function outreachAllianceButton(nation, target) {
  const pact = relation(nation.id, target.id);
  const fields = { target: target.id };
  if (pact?.status === 'proposed') {
    if (pact.proposedBy === target.id) return sendButton('Accept alliance', 'acceptAlliance', fields, 'primary');
    return '<span class="small subtle">Alliance proposal awaiting a reply.</span>';
  }
  return sendButton('Propose alliance', 'proposeAlliance', fields, 'primary',
    Boolean(target.allianceBlocker) || (!target.player && !target.currentAccepted));
}

function renderOutreachCampaign(campaign, plans) {
  const name = app.nations.get(campaign.target)?.name ?? campaign.target;
  const plan = plans.find(item => item.id === campaign.plan);
  return `<article class="outreach-record">
    <h5>${html(name)} <span>· ${html(campaign.legacy ? 'Public outreach' : plan?.name ?? 'Public outreach')}</span></h5>
    ${campaign.status === 'active' ? `<p class="small">Alliance bonus active · expires in ${due(campaign.endsAt)} real time.</p>
      ${campaign.outcome ? `<p class="small positive">${html(campaign.outcome)}</p>` : ''}`
      : `<p class="small subtle">${html(campaign.outcome || 'Campaign completed.')}</p>
        <p class="small subtle">${html(dateFormat.format(gameDate(campaign.endsAt)))} game time</p>`}
  </article>`;
}

function renderOutreachInvitations(nation, entries, targets, jointPlan) {
  return entries.map(invitation => {
    const incoming = invitation.to === nation.id;
    const partner = incoming ? invitation.from : invitation.to;
    const name = app.nations.get(partner)?.name ?? partner;
    const target = targets.find(item => item.id === partner);
    const fields = { id: invitation.id, target: partner };
    const status = { pending: 'Pending', accepted: 'Accepted', declined: 'Declined', expired: 'Expired', unavailable: 'Unavailable' };
    return `<article class="outreach-record outreach-invitation">
      <h5>${incoming ? 'Invitation from' : 'Invitation to'} ${html(name)}</h5>
      ${invitation.status === 'pending' ? `<p class="small">Joint initiative · expires in ${due(invitation.endsAt)} real time.</p>`
        : `<p class="small subtle">${html(status[invitation.status])}${invitation.closenessGain ? ` · +${invitation.closenessGain} alliance closeness` : ''}</p>`}
      ${incoming && invitation.status === 'pending' ? `
        ${target?.closeness != null ? outreachProjection('Alliance closeness / 100', target.closeness, target.afterCloseness) : ''}
        ${jointPlan ? `<p class="small subtle">${html(name)} pays ${jointPlan.cost} spy points on acceptance.</p>` : ''}
        <div class="actions">
        ${button('Accept initiative', 'outreach-reply', { ...fields, accept: true }, 'primary')}
        ${button('Decline initiative', 'outreach-reply', { ...fields, accept: false })}</div>` : ''}
    </article>`;
  }).join('');
}

function renderAlliedOutreach(target, plan, points) {
  if (!plan) return '';
  const lock = target.jointBlocker || (points < plan.cost ? `Requires ${plan.cost} spy points.` : '');
  const aid = (target.aid ?? []).map(({ warId, before, after, spend }) => {
    const war = app.state.world.wars.find(item => item.id === warId);
    if (!war) return '';
    const names = [war.attacker, war.defender].map(id => app.nations.get(id)?.name ?? id).join(' / ');
    return `<div class="outreach-aid">${outreachProjection(`Aid response · ${names}`, before, after, '%')}
      <p class="small subtle">${spend ? `With ${spend} influence offered.` : 'With no influence offered.'}</p></div>`;
  }).join('');
  return `<div class="outreach-plan-list"><article class="outreach-plan">
    <h5>${html(plan.name)}</h5>
    ${outreachProjection('Alliance closeness / 100', target.closeness, target.afterCloseness)}
    <p class="small subtle">${plan.cost} spy points${target.player ? ' on acceptance' : ''}</p>
    <p class="small subtle">${target.player ? 'Your ally decides whether to participate.' : 'This builds closeness with your ally.'}</p>
    ${aid || (target.player ? '' : '<p class="small subtle">Aid odds appear when you can call this ally into a war.</p>')}
    ${button(target.player ? 'Review joint invitation' : 'Review joint initiative',
      'outreach-brief', { id: plan.id, target: target.id }, '', Boolean(lock))}
    ${lock ? `<p class="small subtle">${html(lock)}</p>` : ''}
  </article></div>`;
}

function renderPeaceOutreach(nation, target, plans, points, rules) {
  const currentScore = target.currentScore;
  const score = currentScore == null ? '' : outreachProjection('Alliance score / 100', currentScore, target.afterScore);
  const verdict = target.allianceBlocker || (target.player ? 'Their player decides whether to accept an alliance.'
    : target.currentAccepted ? 'This government is ready to sign an alliance.'
      : 'This government would decline an alliance proposal today.');
  const forecast = !target.currentAccepted && target.afterAccepted === true
    ? 'The temporary boost would make this government willing to sign.'
    : target.afterAccepted === false ? 'They would still decline during the campaign.' : '';
  return `<div class="outreach-assessment">
    ${score}
    ${rules && currentScore != null ? `<p class="small subtle">AI acceptance requires a score of ${rules.allianceThreshold} and ${rules.happinessMinimum} public happiness in their country.</p>` : ''}
    <p class="outreach-verdict">${html(verdict)}</p>
    ${forecast ? `<p class="small ${target.afterAccepted ? 'positive' : 'subtle'}">${html(forecast)}</p>` : ''}
    <div class="actions">${outreachAllianceButton(nation, target)}</div>
  </div>
  ${target.outreachBlocker ? `<p class="small subtle">${html(target.outreachBlocker)}</p>` : ''}
  <div class="outreach-plan-list">${plans.filter(plan => plan.id !== 'joint').map(plan => `<article class="outreach-plan">
    <h5>${html(plan.name)}</h5>
    <p class="small subtle">${plan.cost} spy points · ${plan.hours} real hours · Up to +${plan.goodwill} goodwill</p>
    ${button('Review campaign', 'outreach-brief', { id: plan.id, target: target.id }, '',
      Boolean(target.outreachBlocker) || points < plan.cost)}
    ${points < plan.cost && !target.outreachBlocker ? `<p class="small subtle">Requires ${plan.cost} spy points.</p>` : ''}
  </article>`).join('')}</div>`;
}

function renderPublicOutreach(nation, points) {
  const desk = app.state.publicOutreach;
  if (!desk?.targets?.length) return '<section id="public-outreach" class="card outreach"><h3>Public outreach</h3><p class="small subtle">Loading outreach desk…</p></section>';
  const { plans, rules, campaigns = [], invitations = [] } = desk;
  const name = id => app.nations.get(id)?.name ?? id;
  const targets = [...desk.targets].sort((a, b) => name(a.id).localeCompare(name(b.id)));
  const target = [app.outreachTarget, app.selected, invitations.find(item => item.to === nation.id && item.status === 'pending')?.from,
    campaigns.find(item => item.status === 'active')?.target].map(id => targets.find(item => item.id === id)).find(Boolean) ?? targets[0];
  const options = items => items.map(item => `<option value="${html(item.id)}"${item.id === target.id ? ' selected' : ''}>${html(name(item.id))}</option>`).join('');
  const allies = options(targets.filter(item => item.relation === 'ally'));
  const others = options(targets.filter(item => item.relation !== 'ally'));
  const active = campaigns.filter(item => item.status === 'active');
  const completed = campaigns.filter(item => item.status === 'completed');
  const pending = invitations.filter(item => item.status === 'pending');
  const closed = invitations.filter(item => item.status !== 'pending');
  const joint = plans.find(plan => plan.id === 'joint');
  return `<section id="public-outreach" class="card outreach">
    <h3>Public outreach</h3>
    ${pending.length ? `<div class="outreach-status"><h4>Joint initiative invitations</h4>${renderOutreachInvitations(nation, pending, targets, joint)}</div>` : ''}
    <label class="intel-selector">Country<select id="outreach-target">
      ${allies ? `<optgroup label="Allies">${allies}</optgroup>` : ''}
      ${others ? `<optgroup label="Other countries">${others}</optgroup>` : ''}
    </select></label>
    <div class="outreach-counterpart"><h4>${html(name(target.id))}</h4>
      <span class="small subtle">${target.player ? 'Player government' : 'AI government'} · ${html(label(target.relation))}</span></div>
    ${rules ? `<p class="small subtle"><strong>Goodwill ${amount(target.goodwill)} / ${rules.goodwillCap}</strong> · Completed campaigns build goodwill. It adds to AI alliance scores and fades by 1 point every ${rules.goodwillDecayDays} game days.</p>` : ''}
    ${target.relation === 'ally' ? renderAlliedOutreach(target, joint, points)
      : renderPeaceOutreach(nation, target, plans, points, rules)}
    ${active.length ? `<div class="outreach-status"><h4>Active campaigns</h4>${active.map(item => renderOutreachCampaign(item, plans)).join('')}</div>` : ''}
    ${completed.length || closed.length ? `<details id="outreach-log" data-panel-key="outreach-log">
      <summary>Outreach history · ${completed.length + closed.length}</summary>
      ${completed.map(item => renderOutreachCampaign(item, plans)).join('')}${renderOutreachInvitations(nation, closed, targets, joint)}</details>` : ''}
  </section>`;
}

export function renderIntel(nation) {
  const points = spyPoints(nation);
  const job = nation.intelMission;
  const name = id => app.nations.get(id)?.name ?? id;
  const targets = [...app.nations.values()].filter(other => other.id !== nation.id).sort((a, b) => a.name.localeCompare(b.name));
  const recon = INTEL_MISSIONS.find(mission => mission.id === 'recon');
  const coverage = INTEL_MISSIONS.find(mission => mission.id === 'coverage');
  const intelligence = app.state.intelligence ?? {};
  const current = intelligence.current ?? [];
  const reports = intelligence.reports ?? [];
  const fileIds = new Set([...current.map(row => row.target), ...Object.keys(nation.intelFiles ?? {}), ...reports.map(report => report.target)]);
  const target = targets.some(other => other.id === app.intelTarget) ? app.intelTarget
    : current[0]?.target ?? Object.keys(nation.intelFiles ?? {})[0] ?? targets[0]?.id;
  const options = groups => groups.map(other => `<option value="${html(other.id)}"${other.id === target ? ' selected' : ''}>${html(other.name)}</option>`).join('');
  const store = current.filter(entry => entry.target === target);
  const overview = store.map(entry => {
    const war = app.state.world.wars.find(other => other.id === entry.warId);
    const fields = { 'war-id': war.id, target };
    const pressure = (war.supportPressure?.[target] ?? 0) > war.battleDays;
    const cooldown = (entry.counterReadyAt ?? 0) > Date.now() + app.clockOffset;
    return `<div class="intel-brief"><h4>${html(name(war.attacker))} / ${html(name(war.defender))}</h4>
      ${entry.disruptionEndsAt ? `<p class="notice">Opponent counterintelligence is delaying live figures · resumes ${due(entry.disruptionEndsAt)}</p>` : ''}
      ${entry.reconEndsAt ? `<p class="small">Temporary recon active · expires ${due(entry.reconEndsAt)}</p>` : ''}
      ${store.length > 1 && Object.keys(entry.fields).length ? intelFields(entry.fields) : ''}
      <div class="actions">${intelWarLinks(war.id)}
      ${button(`Dispatch recon team · ${recon.cost} points`, 'intel-dispatch', { ...fields, mission: 'recon' }, '', Boolean(job) || points < recon.cost)}
      ${sendButton(cooldown ? 'Counterintelligence on cooldown' : `Delay their intel · ${COUNTERINTEL.cost} points`,
    'counterIntel', fields, '', cooldown || points < COUNTERINTEL.cost || !war.fightingSince)}
      ${sendButton(pressure ? 'Pressure active' : `Public support pressure · ${INTELLIGENCE.pressureCost} points`,
    'spyPressure', fields, '', pressure || points < INTELLIGENCE.pressureCost)}</div>
      <p class="small subtle">Recon: ${intelMissionTime(nation, recon)} · ${intelChance(nation, recon)}% success · 7 game days of exact data.
      Counterintelligence delays opposing updates for up to ${COUNTERINTEL.days} game days${cooldown ? ` · ready ${due(entry.counterReadyAt)}` : ''}.</p></div>`;
  });
  const recipients = (intelligence.recipients ?? []).map(id => `<option value="${html(id)}">${html(name(id))}</option>`).join('');
  const archive = [...reports].sort((a, b) => Number(b.unread) - Number(a.unread)).slice(0, app.intelReportLimit)
    .map(report => `<details class="intel-report" data-intel-report="${html(report.id)}" data-panel-key="intel-report-${html(report.id)}">
    <summary><strong>${html(name(report.target))}</strong> <span>${report.final ? 'Final report' : 'War report'} · ${html(dateFormat.format(gameDate(report.at)))}</span>
      ${report.unread ? '<span class="intel-confidence confirmed">Unread</span>' : ''}
      ${report.source ? `<span>Shared by ${html(report.sourceName ?? name(report.source))}</span>` : ''}</summary>
    <div class="intel-report-body">${intelFields(report.fields, report.at)}
      <div class="actions">${intelWarLinks(report.warId)}
        ${report.unread ? sendButton('Mark read', 'readIntelReport', { 'report-id': report.id }) : ''}</div>
      ${!report.source && recipients ? `<form data-action="shareIntelReport" class="form intel-share-form">
        <input type="hidden" name="reportId" value="${html(report.id)}">
        <label>Share dated report with<select name="target" required>${recipients}</select></label><button type="submit" class="button">Share report</button></form>` : ''}
    </div></details>`).join('');
  return `<div class="nation-head"><h2>Intelligence Center</h2></div>
    <div class="metric-grid">${metric('Spy points', `${amount(points)} / ${INTELLIGENCE.cap}`, 'spyPoints')}${metric('Per active game day', `+${spyRate(nation)}`)}${metric('Intelligence level', `${intelligenceLevel(nation)} / 10`)}</div>
    <section class="card"><h3>Mission desk</h3>
      ${job ? `<p><strong>${html(job.name)}${job.target ? ` · ${html(name(job.target))}` : ''}${job.category ? ` · ${INTEL_CATEGORIES[job.category]}` : ''}</strong></p>
        <p class="small subtle">${job.target ? 'Team in the field' : 'Mission underway'} · Report due in ${due(job.endsAt)} · ${job.chance}% success</p>` : '<p class="subtle">No mission in progress.</p>'}
      ${nation.lastIntelResult ? `<p class="subtle"><strong>Latest debrief</strong> · ${html(nation.lastIntelResult)}</p>` : ''}</section>
    <section class="card"><h3>Rival files</h3>
      <label class="intel-selector">Rival country<select id="intel-target">${fileIds.size ? `<optgroup label="Active wars and saved files">${options(targets.filter(other => fileIds.has(other.id)))}</optgroup>` : ''}
        <optgroup label="Other countries">${options(targets.filter(other => !fileIds.has(other.id)))}</optgroup></select></label>
      <p class="small subtle">Coverage carries across elections and wars. Level ${LIVE_INTEL_LEVEL} plus mature coverage unlocks live wartime figures in that category.</p>
      <p class="small subtle">Spy assignment · ${intelMissionTime(nation, coverage)} · ${intelChance(nation, coverage)}% success</p>
      <div class="intel-coverage">${renderRivalCoverage({ nation, target, points, job, coverage, current: store, reports })}</div>
      ${overview.join('')}</section>
    <section class="card"><h3>Report archive${intelligence.unread ? ` · ${intelligence.unread} ${intelligence.unread === 1 ? 'nation' : 'nations'} with unread reports` : ''}</h3>
      <div class="actions">${button(intelligence.acceptsSharing ? 'Stop receiving allied reports' : 'Opt in to allied reports', 'intel-sharing',
    { enabled: !intelligence.acceptsSharing })}${intelligence.unread ? sendButton('Mark all read', 'readIntelReport', { 'report-id': 'all' }) : ''}</div>
      ${archive || '<p class="subtle">Wartime and shared reports will appear here.</p>'}
      ${reports.length > app.intelReportLimit ? button('Show older reports', 'intel-older') : ''}</section>
    ${renderNationalCapability(nation, points, job, current)}
    ${renderPublicOutreach(nation, points)}`;
}
