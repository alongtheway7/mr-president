import { countryNameKey } from './profile-facts.mjs';

const indiaAct = 'Government of India Act 1935 and Indian Independence Act 1947';
const bangladeshHistory = 'Bangladesh Law and Justice Division / U.S. diplomatic archives';
const occupationHistory = 'U.S. Office of the Historian, postwar occupation records';
const archive = 'U.S. Office of the Historian, diplomatic records';

function administered(name, government, authority, source, leaderTitle = 'Administrator', extra = {}) {
  return { name, government, authority, source, leaderTitle, democratic: false, termYears: 0, legislature: null, court: null,
    party: 'Nonpartisan administration', ...extra };
}

export function historicalContextFor(name, year) {
  switch (countryNameKey(name)) {
    case 'china':
    case 'people-s-republic-of-china':
    case 'peoples-republic-of-china':
      if (year >= 1950 && year <= 2026) {
        const chair = year <= 1982;
        const leaders = [[1976, 'Mao Zedong'], [1981, 'Hua Guofeng'], [1987, 'Hu Yaobang'], [1989, 'Zhao Ziyang'],
          [2002, 'Jiang Zemin'], [2012, 'Hu Jintao'], [2026, 'Xi Jinping']];
        return {
          leaderTitle: chair ? 'CCP Chairman' : 'Party General Secretary',
          historicalLeader: leaders.find(([last]) => year <= last)[1],
          source: 'Communist Party of China congress records',
          sourceUrl: year >= 2013 ? 'https://english.www.gov.cn/news/topnews/202210/25/content_WS6357e5c6c6d0a757729e1c01.html'
            : 'https://www.china.org.cn/china/18th_cpc_congress/2012-09/25/content_26626798.htm',
        };
      }
      break;
    case 'quebec':
    case 'lower-canada':
      if (year <= 1840) return administered('Lower Canada', 'British colonial government', 'British Crown',
        'Parks Canada, Constitutional Act of 1791', 'Governor', { legislature: 'Legislative Assembly and Legislative Council' });
      if (year > 1840 && year < 1867) return administered('Canada East', 'Province of Canada', 'British Crown',
        'Department of Justice Canada, Union Act of 1840', 'Governor General', { legislature: 'Legislative Assembly and Legislative Council' });
      break;
    case 'india':
    case 'british-india':
    case 'british-raj':
    case 'pakistan':
    case 'bangladesh': {
      const key = countryNameKey(name);
      if (year >= 1937 && year <= 1947) {
        const localName = key === 'bangladesh' ? 'Bengal (British India)' : key === 'pakistan' ? 'Northwestern British India' : 'British India';
        return administered(localName, 'British Indian administration', 'British Crown', indiaAct, 'Viceroy',
          { legislature: 'Central Legislative Assembly and Council of State', court: 'Federal Court of India',
            historicalLeader: year === 1947 ? 'Archibald Wavell' : null });
      }
      if (key === 'bangladesh' && year >= 1948 && year <= 1971) {
        return administered(year < 1956 ? 'East Bengal' : 'East Pakistan', 'Province of Pakistan', 'Pakistan', bangladeshHistory,
          'Governor', { party: 'Provincial government' });
      }
      break;
    }
    case 'israel':
    case 'mandatory-palestine-gb':
      if (year >= 1923 && year <= 1948) return administered('Mandatory Palestine', 'British mandate', 'United Kingdom',
        'League of Nations mandate / U.S. Office of the Historian', 'High Commissioner');
      break;
    case 'korea-usa':
    case 'korea-ussr':
      if (year === 1945) return administered(name.endsWith('(USA)') ? 'Southern Korea under Japanese rule' : 'Northern Korea under Japanese rule',
        'Japanese colonial administration', 'Empire of Japan', occupationHistory, 'Governor-General');
      if (year >= 1946 && year <= 1948) return administered(name.endsWith('(USA)') ? 'U.S. occupation zone in Korea' : 'Soviet occupation zone in Korea',
        'Military occupation', name.endsWith('(USA)') ? 'United States' : 'Soviet Union', occupationHistory, 'Military administrator');
      break;
    case 'united-arab-emirates':
    case 'trucial-oman':
      if (year >= 1900 && year <= 1971) return administered('Trucial States', 'Treaty-protected emirates', 'British treaty protection',
        archive, 'Ruler');
      break;
    case 'namibia':
      if (year >= 1921 && year <= 1990) return administered(year <= 1968 ? 'South West Africa' : 'Namibia',
        year <= 1966 ? 'South African mandate' : 'South African administration under disputed authority',
        'South Africa', 'United Nations / International Court of Justice', 'Administrator');
      break;
    case 'eritrea':
      if (year >= 1953 && year <= 1962) return administered('Eritrea', 'Autonomous unit federated with Ethiopia', 'Ethiopia', archive,
        'Chief Executive', { legislature: 'Eritrean Assembly' });
      if (year >= 1963 && year <= 1991) return administered('Eritrea', 'Ethiopian administration and contested control', 'Ethiopia', archive);
      if (year === 1992 || year === 1993) return administered('Eritrea', 'Provisional government', null, archive, 'Secretary-General',
        { party: 'Eritrean People’s Liberation Front' });
      break;
    case 'malaysia':
      if (year >= 1958 && year <= 1963) return { name: 'Federation of Malaya', government: 'Federal constitutional monarchy', source: archive,
        historicalNotes: 'The atlas reference also shows later Malaysian territories.' };
      break;
    case 'vietnam':
      if (year >= 1955 && year <= 1976) return administered('Vietnam (divided)', 'North and South Vietnamese governments', null, archive,
        'Regional leader', { party: 'Separate governments', historicalNotes: 'The atlas groups the two states in one playable region.' });
      break;
    case 'yemen':
      if (year >= 1950 && year <= 1990) return administered('Yemen (divided)', 'Separate northern and southern authorities', null, archive,
        'Regional leader', { party: 'Separate governments', historicalNotes: 'The atlas groups the two parts of Yemen in one playable region.' });
      break;
  }
  return null;
}

export function economicSystemFor(name, year) {
  switch (countryNameKey(name)) {
    case 'north-korea':
    case 'korea-democratic-people-s-republic-of':
    case 'democratic-people-s-republic-of-korea':
      if (year >= 1973) return { name: 'Planned economy', source: 'DPRK Constitution, Article 34',
        url: 'https://www.constituteproject.org/constitution/Peoples_Republic_of_Korea_2016' };
      break;
    case 'cuba':
      if (year >= 1977) return { name: 'Planned economy', source: 'Constitution of Cuba', url: year <= 2019
        ? 'https://hrlibrary.law.umn.edu/research/cuba-constitution.html' : 'https://www.constituteproject.org/constitution/Cuba_2019?lang=en' };
      break;
    case 'vietnam':
      if (year >= 1977) return { name: year <= 1986 ? 'Planned economy' : 'Socialist-oriented market economy',
        source: 'OECD and Vietnam constitutional records',
        url: 'https://www.oecd.org/en/publications/oecd-review-of-the-corporate-governance-of-state-owned-enterprises-in-viet-nam_a22345d0-en/full-report/component-5.html' };
      break;
    case 'albania':
      if (year >= 1953 && year <= 1992) return { name: year < 1991 ? 'Planned economy' : 'Transition to a market economy',
        source: 'World Bank country evaluation', url: 'https://documents1.worldbank.org/curated/en/746131468768319009/pdf/Albania-Country-assistance-evaluation.pdf' };
      break;
  }
  return null;
}
