import history from '../public/data/ruling-parties.json' with { type: 'json' };

const sources = {
  'v-dem': ['V-Dem', 'https://doi.org/10.23696/vdemds26'],
  'leaders-global': ['Leaders Global', 'https://doi.org/10.7910/DVN/Z6V1ST'],
  'official-history': ['official government records', null],
  ...history.sources,
};

export function countryIdentityKey(name) {
  return String(name).normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function partySeriesCode(name) {
  const key = countryIdentityKey(name);
  return Object.hasOwn(history.regions, key) ? history.regions[key] : null;
}

export function historicalPartyFor(name, year, region = {}) {
  const key = countryIdentityKey(name);
  const window = history.identityYears?.[key];
  if (window && (year < window[0] || year > window[1])) return null;
  const code = Object.hasOwn(history.regions, key) ? history.regions[key] : null;
  const iso = region?.isoA3;
  const series = history.series[code] ?? (Object.hasOwn(history.series, iso) ? history.series[iso] : undefined);
  const band = series?.find(([first, last]) => year >= first && year <= last);
  if (!band) return null;
  const [, , party, sourceKey, category] = band;
  const [source, sourceUrl] = sources[sourceKey];
  const kind = category ?? ({ 'Nonpartisan government': 'nonpartisan', Independent: 'independent' }[party] ?? 'party');
  return { party, kind, source, sourceUrl };
}
