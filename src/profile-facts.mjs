import data from './profile-facts.json' with { type: 'json' };
import austlang from './austlang-atlas.json' with { type: 'json' };

const aliases = {
  'birma': 'MMR', 'burma': 'MMR', 'byelorussia': 'BLR', 'byelarus': 'BLR', 'ceylon': 'LKA',
  'congo-kinshasa': 'COD', 'congo-leopoldville': 'COD', 'democratic-republic-of-the-congo': 'COD',
  'east-germany': 'OWID_GDR', 'german-democratic-republic': 'OWID_GDR', 'german-federal-republic': 'OWID_GFR',
  'federal-republic-of-germany': 'OWID_GFR', 'federated-states-of-micronesia': 'FSM',
  'great-britain': 'GBR', 'imperial-japan': 'JPN', 'empire-of-japan': 'JPN', 'kingdom-of-italy': 'ITA',
  'korea-north': 'PRK', 'korea-south': 'KOR', 'democratic-peoples-republic-of-korea': 'PRK', 'republic-of-korea': 'KOR',
  'korea-democratic-people-s-republic-of': 'PRK', 'democratic-people-s-republic-of-korea': 'PRK', 'korea-republic-of': 'KOR',
  'north-yemen': 'YEM-NORTH', 'south-yemen': 'YEM-SOUTH',
  'kosovo': 'OWID_KOS', 'persia': 'IRN', 'republic-of-china-taiwan': 'TWN', 'republic-of-north-macedonia': 'MKD',
  'siam': 'THA', 'soviet-union': 'OWID_USS', 'union-of-soviet-socialist-republics': 'OWID_USS',
  'united-states-of-america': 'USA', 'vatican': 'VAT', 'vatican-city': 'VAT', 'west-germany': 'OWID_GFR',
  'western-sahara': 'ESH', 'zaire': 'COD',
};

const historicalAliases = {
  czechoslovakia: [1918, 1992], 'east-germany': [1949, 1990], 'west-germany': [1949, 1990],
  ussr: [1922, 1991], 'soviet-union': [1922, 1991], 'union-of-soviet-socialist-republics': [1922, 1991],
  yugoslavia: [1918, 2002], 'serbia-and-montenegro': [2003, 2006],
  'north-yemen': [1918, 1990], 'south-yemen': [1968, 1990],
  'north-vietnam': [1945, 1976], 'south-vietnam': [1955, 1976],
};

const factbookCommunities = {
  AND: [2020, true, 'Catholic Christianity'], ATG: [2011, true, 'Protestant Christianity', 'Catholic Christianity'],
  DMA: [2011, true, 'Catholic Christianity', 'Protestant Christianity', 'Religiously unaffiliated'],
  FLK: [2016, true, 'Christianity', 'Religiously unaffiliated'], FSM: [2010, true, 'Catholic Christianity', 'Protestant Christianity'],
  GRL: [2025, false, 'Lutheran Christianity', 'Traditional Inuit beliefs'],
  LIE: [2015, true, 'Catholic Christianity', 'Religiously unaffiliated', 'Reformed Protestantism', 'Islam'],
  MHL: [2021, true, 'Protestant Christianity', 'Catholic Christianity', 'Latter-day Saints'],
  MCO: [2025, false, 'Catholic Christianity'], NRU: [2021, true, 'Protestant Christianity', 'Catholic Christianity'],
  PLW: [2020, true, 'Catholic Christianity', 'Protestant Christianity', 'Modekngei', 'Islam'],
  KNA: [2011, true, 'Protestant Christianity', 'Religiously unaffiliated', 'Catholic Christianity'],
  LCA: [2010, true, 'Catholic Christianity', 'Protestant Christianity', 'Religiously unaffiliated'],
  SMR: [2025, false, 'Catholic Christianity'], TUV: [2017, true, 'Protestant Christianity', 'Baháʼí Faith'],
  VAT: [2025, false, 'Catholic Christianity'], VCT: [2012, true, 'Protestant Christianity', 'Religiously unaffiliated', 'Catholic Christianity', 'Rastafari'],
};

const localPopulation = {
  'french-southern-and-antarctic-lands': { source: 'French Southern and Antarctic Lands administration', kind: 'no permanent residents', points: [[1956, 0]] },
  'northern-cyprus': { source: 'Turkish Cypriot Statistics Institute', kind: 'projection', points: [[2020, 419810], [2021, 448268], [2022, 462747], [2023, 476214], [2024, 489308]] },
  somaliland: { source: 'Government of Somaliland', kind: 'government estimate', points: [[2021, 5700000], [2024, 6200000]] },
};

const religionSources = {
  'World Religion Project': 'https://correlatesofwar.org/data-sets/world-religion-data/',
  'Pew Research Center': 'https://www.pewresearch.org/dataset/dataset-of-global-religious-composition-estimates-for-2010-and-2020/',
  'Archived CIA World Factbook': 'https://worldfactbookarchive.org/',
};

const northKoreaReligion = [
  {
    year: 2002, status: 'limited', source: 'DPRK submission to the UN Human Rights Committee',
    sourceUrl: 'https://digitallibrary.un.org/record/473261/files/CCPR_CO_72_PRK_Add-1-EN.pdf',
    communities: ['Buddhism', 'Cheondoism', 'Christianity'],
    notes: 'The government reported some religious communities. Their shares of the population are unknown.',
  },
  {
    year: 2023, status: 'limited', source: 'U.S. International Religious Freedom Report',
    sourceUrl: 'https://2021-2025.state.gov/reports/2023-report-on-international-religious-freedom/north-korea/',
    communities: ['Buddhism', 'Cheondoism', 'Christianity', 'Korean folk traditions'],
    notes: 'Available estimates vary widely. Population shares and a nationwide majority are unverified.',
  },
];

const localReligion = {
  'french-southern-and-antarctic-lands': {
    year: 1956, status: 'uninhabited', source: 'French Southern and Antarctic Lands administration',
    sourceUrl: 'https://taaf.fr/collectivites/presentation/', communities: ['No permanent residents'],
  },
  'northern-cyprus': {
    year: 2023, status: 'limited', source: 'U.S. International Religious Freedom Report',
    sourceUrl: 'https://2021-2025.state.gov/reports/2023-report-on-international-religious-freedom/cyprus/',
    communities: ['Sunni Islam', 'Alevi communities', 'Christianity'],
    notes: 'The report documents religious communities. Official population shares are unavailable.',
  },
  somaliland: {
    year: 2001, status: 'limited', source: 'Somaliland Constitution, Article 5', sourceUrl: 'https://rimap.unhcr.org/node/61604',
    communities: ['Islam (official religion)'], notes: 'The constitution records a state religion. Population shares are unavailable.',
  },
};

function historicalReligionRecord(key, code, year) {
  if (code === 'CAN' && year >= 2021) return {
    year: 2021, status: 'majority', majority: 'Christianity', majorityShare: 53.3,
    source: 'Statistics Canada, 2021 Census', sourceUrl: 'https://www150.statcan.gc.ca/n1/daily-quotidien/221026/dq221026b-eng.htm',
    communities: ['Christianity', 'Religiously unaffiliated', 'Islam', 'Hinduism', 'Sikhism', 'Buddhism', 'Judaism', 'Traditional Indigenous spirituality'],
  };
  if (code === 'CAN' && year >= 1871 && year < 1945) {
    const censusYear = [1871, 1881, 1891, 1901, 1911, 1921, 1931, 1941].findLast(observed => observed <= year);
    return {
      year: censusYear, source: 'Statistics Canada, historical censuses', sourceUrl: 'https://doi.org/10.25318/1710007301-eng',
      communities: ['Catholic Christianity', 'Protestant Christianity'],
      ...(censusYear > 1871 ? { status: 'majority', majority: 'Christianity' } : {
        status: 'limited', notes: 'The 1871 census covers Canada’s original four provinces.',
      }),
    };
  }
  if (code === 'IRL' && year >= 1926 && year < 1945) return {
    year: year >= 1936 ? 1936 : 1926, status: 'majority', majority: 'Christianity',
    source: 'Central Statistics Office, historical Irish census',
    sourceUrl: 'https://www.cso.ie/en/media/csoie/census/census1981results/volume5/C_1981_V5_Entire_Vol.pdf',
    communities: ['Catholic Christianity', 'Church of Ireland', 'Presbyterian Christianity', 'Methodist Christianity', 'Judaism'],
  };
  if (['british-raj', 'british-india'].includes(key) && year >= 1881 && year <= 1947) return {
    year: 1881, status: 'limited', source: 'Census of India, historical religion tables',
    sourceUrl: 'https://mospi.gov.in/sites/default/files/national_data_bank/census_data_pro/Religion-2001/Introduction_2001_religion.pdf',
    communities: ['Hinduism', 'Islam', 'Sikhism', 'Christianity', 'Jainism', 'Buddhism', 'Judaism', 'Zoroastrianism'],
    notes: 'The colonial census lists these communities across territories that differ from the atlas region.',
  };
  return null;
}

function religionFor(key, code, year) {
  const local = localReligion[key];
  if (local?.year <= year) return local;
  const historical = historicalReligionRecord(key, code, year);
  if (historical) return historical;
  if (code === 'PRK') {
    const record = northKoreaReligion.findLast(observation => observation.year <= year);
    if (record) return record;
  }
  const record = data.religion[code]?.findLast(([observed]) => observed <= year);
  const factbook = factbookCommunities[code];
  if (factbook && factbook[0] <= year && (!record || factbook[0] >= record[0])) {
    const [year, christianMajority, ...communities] = factbook;
    return {
      year, communities, source: 'Archived CIA World Factbook', sourceUrl: religionSources['Archived CIA World Factbook'],
      ...(christianMajority ? { status: 'majority', majority: 'Christianity' } : {
        status: 'limited', notes: 'This edition describes religious traditions qualitatively.',
      }),
    };
  }
  if (!record) return null;
  const [observed, [source, communities, status, majority, majorityShare, notes]] = record;
  return { year: observed, source, sourceUrl: religionSources[source], communities, status,
    ...(majority && { majority, majorityShare }), ...(notes && { notes }) };
}

export function countryNameKey(text) {
  return String(text ?? '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function earlyCommunityFor(region, year) {
  if (year < 1800 || year >= 1878) return null;
  const key = typeof region === 'string' ? countryNameKey(region) : region.id;
  const reference = austlang[year < 1815 ? 1800 : 1815];
  const entry = Object.hasOwn(reference, key) ? reference[key] : null;
  return entry ? { code: entry[0], name: entry[1], source: 'AIATSIS AustLang',
    url: `https://collection.aiatsis.gov.au/austlang/language/${entry[0].toLowerCase()}` } : null;
}

function codeFor(region, year) {
  const key = countryNameKey(region.historicalName);
  const interval = historicalAliases[key];
  if (interval && (year < interval[0] || year > interval[1])) return null;
  // Historical atlas labels name the predecessor or local territory, not necessarily a modern state.
  if (key === 'russia' && year >= 1922 && year <= 1991) return 'OWID_USS';
  if (key === 'germany' && year >= 1949 && year <= 1989 && !region.isoA3) return null;
  if (key === 'british-india' || key === 'austria-hungary' || key === 'ottoman-empire' || key === 'russian-empire') return null;
  return region.isoA3 || aliases[key] || (Object.hasOwn(data.codes, key) ? data.codes[key] : null);
}

export function historicalFactsFor(region, year) {
  const entry = typeof region === 'string' ? { historicalName: region } : region;
  const key = countryNameKey(entry.historicalName);
  const code = codeFor(entry, year);
  const [first, populationValues] = data.population[code] ?? [];
  const size = populationValues?.[year - first] ?? null;
  const local = Object.hasOwn(localPopulation, key) && localPopulation[key];
  const count = local && local.points.findLast(([observed]) => observed <= year);
  const population = count ? { year: count[0], value: count[1], source: local.source, kind: local.kind } : size === null ? null : {
    value: size,
    source: code?.startsWith('OWID_') && code !== 'OWID_KOS' ? 'Gapminder / Our World in Data' : year < 1950 ? 'Gapminder / Clio Infra' : 'UN World Population Prospects',
    kind: year < 1950 || (code?.startsWith('OWID_') && code !== 'OWID_KOS') ? 'historical estimate' : year >= 2024 ? 'projection' : 'estimate',
    year,
  };
  const religion = religionFor(key, code, year);
  const agriculture = data.agriculture[code]?.findLast(([observed]) => observed <= year);
  const technology = data.technology[code] ?? {};
  return { population, religion, agriculture, technology };
}
