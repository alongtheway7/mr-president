import { profileFor } from '../src/profiles.mjs';
import { historicalAtlasForYear } from '../src/world.mjs';

const count = () => ({ regions: 0, institutions: 0, officeholders: 0, affiliation: 0, population: 0,
  religion: 0, affiliationShares: 0, civic: 0, technology: 0, language: 0 });
const totals = count();
const requestedYears = process.argv.slice(2).map(Number);
const latest = new Date().getUTCFullYear();
const first = 1800;
const checkpoints = new Set(requestedYears.length ? requestedYears : [1800, 1815, 1878, 1900, 1945, 1960, 1970, 1992, 2012, latest]);
const results = [];

for (let year = first; year <= latest; year++) {
  const row = count();
  for (const region of historicalAtlasForYear(year).nations) {
    const { historicalEvidence: evidence, historicalLeader } = profileFor(region, year);
    row.regions++;
    if (evidence.institution) row.institutions++;
    if (historicalLeader) row.officeholders++;
    if (evidence.party) row.affiliation++;
    if (evidence.population) row.population++;
    if (evidence.religion) row.religion++;
    if (['majority', 'mixed'].includes(evidence.religion?.status)) row.affiliationShares++;
    if (evidence.civicBeliefs?.metrics.length) row.civic++;
    if (Object.keys(evidence.technology).length) row.technology++;
    if (evidence.identity) row.language++;
  }
  for (const field of Object.keys(row)) totals[field] += row[field];
  if (checkpoints.has(year)) results.push({ year, ...row });
}

results.push({ year: `${first}–${latest}`, ...totals });
console.table(results);
