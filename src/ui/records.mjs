// What is known about a country in the year its world began, with sources.
import { religionPolicyLabel } from '../domestic.mjs';
import { CIVIC_BELIEF_QUESTIONS } from '../civic-belief-questions.mjs';
import { TECHNOLOGIES } from '../technologies.mjs';
import { amount, briefingRows, evidenceLink, html, units } from './store.mjs';
import { religionMapLabel } from './map.mjs';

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
  const tech = TECHNOLOGIES.flatMap(({ id, name }) => {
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

// The sourced starting record of a country, kept apart from what has happened to it in this world.
export function countryRecords(country) {
  const evidence = country.historicalEvidence;
  const population = evidence?.population;
  const historicalName = country.startingName ?? country.historicalName;
  const rows = [
    ['Name at the start', historicalName === country.name ? null : historicalName],
    ['Leader at the start', country.historicalLeader],
    ['Legislature', country.legislature], ['Court', country.court], ['Economy', country.economy],
    ['Population at the start', population ? `${units(population.value)}, ${population.kind}` : 'No estimate available'],
    ['Authority at the start', country.startingAuthority],
  ];
  return `${briefingRows(rows)}${renderReligion(country)}${renderCivicBeliefs(evidence?.civicBeliefs)}
    <p class="small subtle">${html(country.historicalNotes || 'This country uses modelled starting conditions.')}</p>${renderHistorySources(evidence)}`;
}
