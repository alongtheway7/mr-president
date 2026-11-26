import history from '../public/data/institution-history.json' with { type: 'json' };
import factbook from '../public/data/factbook-institutions.json' with { type: 'json' };
import { curatedInstitutionsFor } from './curated-institutions.mjs';

const regimes = ['Closed autocracy', 'Electoral autocracy', 'Electoral democracy', 'Liberal democracy'];
const textKey = value => value.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function office([title, name, termYears] = []) {
  return title || name ? { title, name, termYears } : null;
}

function vdemRecord(key, year) {
  if (!Object.hasOwn(history.regions, key)) return null;
  const [code, first = 1800, last = 2026] = history.regions[key];
  if (year < first || year > last) return null;
  const band = history.series[code].find(([start, end]) => start <= year && year <= end);
  if (!band) return null;
  const [, , government, regime, state, ministry, hasGoverningPrimeMinister, legislature, court] = band;
  const headOfState = office(state ?? undefined);
  const headOfGovernment = office(ministry ?? undefined);
  const executive = (hasGoverningPrimeMinister ? headOfGovernment : headOfState) ?? headOfGovernment;
  return {
    government, institutionalRegime: regimes[regime] ?? null,
    ...(regime != null ? { democratic: regime >= 2 } : {}),
    headOfState, headOfGovernment,
    ...(executive?.title ? { leaderTitle: executive.title } : {}),
    ...(executive?.name ? { historicalLeader: executive.name } : {}),
    ...(executive?.termYears ? { termYears: executive.termYears } : {}),
    ...(legislature ? { legislature } : {}),
    ...(court ? { court } : {}),
    institutionSource: 'V-Dem v16', institutionSourceUrl: 'https://doi.org/10.23696/vdemds26',
    institutionYear: year - 1,
  };
}

function factbookRecord(key, year) {
  if (!Object.hasOwn(factbook.regions, key)) return null;
  const code = factbook.regions[key];
  const band = factbook.series[code].find(([first, last]) => first <= year && year <= last);
  if (!band) return null;
  const [, , government, democratic, state, ministry, legislature, court] = band;
  const headOfState = office(state ?? undefined);
  const headOfGovernment = office(ministry ?? undefined);
  const executive = headOfState?.title === 'Pope' ? headOfState : headOfGovernment ?? headOfState;
  return {
    government, ...(democratic != null ? { democratic } : {}), headOfState, headOfGovernment,
    ...(executive?.title ? { leaderTitle: executive.title } : {}),
    ...(executive?.name ? { historicalLeader: executive.name } : {}),
    ...(legislature ? { legislature } : {}), ...(court ? { court } : {}),
    institutionSource: 'CIA World Factbook (archived)', institutionYear: year - 1,
    institutionSourceUrl: `https://worldfactbookarchive.org/api/archive/${year - 1}/${code}`,
    historicalNotes: 'The Factbook provides an edition-level snapshot. Within-year changes and unnamed appointments may be missing.',
  };
}

const titlesAgree = (first, second) => first && second && textKey(first) === textKey(second);

export function historicalInstitutionsFor(region, year) {
  const name = typeof region === 'string' ? region : region?.historicalName;
  if (!name || !Number.isInteger(year)) return null;
  const key = textKey(name);
  const base = vdemRecord(key, year) ?? factbookRecord(key, year);
  const curated = curatedInstitutionsFor(key, year);
  if (!curated) return base;
  const merged = { ...base, ...curated };
  if (curated.institutionSource) merged.institutionYear = year;
  if (curated.leaderTitle && !titlesAgree(curated.leaderTitle, base?.leaderTitle) &&
      !Object.hasOwn(curated, 'historicalLeader')) {
    merged.historicalLeader = [base?.headOfGovernment, base?.headOfState]
      .find(item => titlesAgree(curated.leaderTitle, item?.title))?.name ?? null;
  }
  if (curated.historicalLeader) {
    for (const officeName of ['headOfState', 'headOfGovernment']) {
      if (titlesAgree(merged.leaderTitle, merged[officeName]?.title)) {
        merged[officeName] = { ...merged[officeName], name: curated.historicalLeader };
      }
    }
  }
  return merged;
}
