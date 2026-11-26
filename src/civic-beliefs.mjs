import data from './civic-beliefs.json' with { type: 'json' };
import { CIVIC_BELIEF_QUESTIONS } from './civic-belief-questions.mjs';

const wellcome = {
  'wellcome-2018': 'https://wellcome.org/insights/reports/wellcome-global-monitor/2018/appendix-country-level-data',
  'wellcome-2020': 'https://ourworldindata.org/grapher/share-people-trust-science',
  'wellcome-2025': 'https://wellcome.org/insights/reports/wellcome-global-monitor-2026/data',
};
const valuesSurvey = {
  'social-trust': 'https://ourworldindata.org/grapher/self-reported-trust-attitudes',
  'family-importance': 'https://ourworldindata.org/grapher/how-important-family-is-to-people-in-life',
};
const aliases = {
  'burma': 'MMR', 'byelarus': 'BLR', 'cape-verde': 'CPV', 'czech-republic': 'CZE',
  'democratic-republic-of-the-congo': 'COD', 'republic-of-the-congo': 'COG', 'east-timor': 'TLS', 'gambia-the': 'GMB',
  'korea-republic-of': 'KOR', 'republic-of-korea': 'KOR', 'republic-of-macedonia': 'MKD',
  'russian-federation': 'RUS', 'syrian-arab-republic': 'SYR', 'turkiye': 'TUR',
  'united-republic-of-tanzania': 'TZA', 'tanzania-united-republic-of': 'TZA',
  'united-states-of-america': 'USA', 'viet-nam': 'VNM',
};

function seriesFor(region, year) {
  const name = typeof region === 'string' ? region : region?.historicalName;
  const key = String(name ?? '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (['west-germany', 'east-germany', 'ussr', 'soviet-union', 'czechoslovakia', 'yugoslavia'].includes(key)) return null;
  if (year <= 1990 && key === 'germany') return null;
  if (year <= 1991 && key === 'russia') return null;
  const code = aliases[key] || data.names[key] || region?.isoA3;
  return Object.hasOwn(data.records, code) ? { code, metrics: data.records[code] } : null;
}

export function civicBeliefsFor(region, year) {
  if (!Number.isInteger(year)) return null;
  const series = seriesFor(region, year);
  if (!series) return null;
  const earliest = series.code === 'DEU' ? 1991 : series.code === 'RUS' ? 1992 : 0;
  const metrics = CIVIC_BELIEF_QUESTIONS.flatMap(({ id }) => {
    // A start opens on January 1. Dates denote completed surveys, or the end of a survey wave.
    const observation = series.metrics[id]?.findLast(([end]) => end >= earliest && end < year);
    if (!observation) return [];
    const [observedYear, share, sourceId, scope, n] = observation;
    const wave = sourceId === 'ivs';
    const source = wave ? 'Integrated Values Surveys via Our World in Data'
      : sourceId === 'wellcome-2020' ? 'Wellcome Global Monitor via Our World in Data' : 'Wellcome Global Monitor';
    return [{ id, share, year: observedYear, source, url: wave ? valuesSurvey[id] : wellcome[sourceId],
      dateLabel: wave ? `Survey wave ending ${observedYear}` : `${observedYear} survey`,
      ...(scope ? { scope } : {}), ...(n ? { n } : {}),
    }];
  });
  return metrics.length ? { metrics } : null;
}
