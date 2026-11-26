const source = (institutionSource, institutionSourceUrl) => ({ institutionSource, institutionSourceUrl });
const hawaii = source('Hawaiʻi State Archives', 'https://ags.hawaii.gov/wp-content/uploads/2022/06/hsa_leg_fa_20220629revCK.pdf');
const hawaiiRulers = source('State of Hawaiʻi Department of Defense', 'https://dod.hawaii.gov/hawaii-national-guard-history/');
const hawaiiAnnexation = source('U.S. congressional records', 'https://www.govinfo.gov/content/pkg/STATUTE-107/pdf/STATUTE-107-Pg1510.pdf');
const tonga = source('Parliament of Tonga', 'https://www.parliament.gov.to/en/about-parliament/history');
const brunei = source('Government of Brunei', 'https://www.mfa.gov.bn/uk-london/SitePages/bruneiintroduction.aspx');
const andorra = source('Government of Andorra', 'https://www.govern.ad/ca/tematiques/cultura-i-esports/patrimoni-cultural/coneixer-el-patrimoni-cultural/historia-d-andorra');
const sanMarino = source('Government of San Marino', 'https://www.gov.sm/pub1/GovSM/dam/jcr%3Af41d96d3-5286-46ef-9a9d-35060f0d16d3/STORIA%20DELLA%20REPUBBLICA%20DI%20SAN%20MARINO%20Profili%20Generali.pdf');
const puertoRico = source('House of Representatives of Puerto Rico', 'https://www.camara.pr.gov/en/history/');
const greenland = source('Prime Minister’s Office of Denmark', 'https://english.stm.dk/the-prime-ministers-office/the-unity-of-the-realm/greenland/');
const caledonia = source('Government of New Caledonia', 'https://gouv.nc/gouvernement-et-institutions/un-peu-d-histoire');
const falklands = source('Falkland Islands Legislative Assembly', 'https://assembly.gov.fk/the-constitution/about');
const sokoto = source('Oxford World History of Empire', 'https://academic.oup.com/book/39071/chapter-abstract/338399135');
const tibet = source('Office of the Dalai Lama', 'https://dalailama.com/the-dalai-lama/events-and-awards/chronology-of-events');

// Start dates represent January 1 after a midyear change unless the change took effect on January 1.
const institutions = {
  andorra: [
    [1800, 1981, { ...andorra, government: 'Co-principality', leaderTitle: 'Co-Princes', legislature: 'General Council' }],
    [1982, 1993, { ...andorra, government: 'Co-principality with executive council', leaderTitle: 'Head of Government', legislature: 'General Council' }],
    [1994, 2026, { ...andorra, government: 'Parliamentary co-principality', democratic: true, leaderTitle: 'Prime Minister', legislature: 'General Council' }],
  ],
  asante: [
    [1800, 1896, { ...source('History of Ashanti Kings', 'https://www.jstor.org/stable/jj.31510226'),
      government: 'Asante confederated monarchy', leaderTitle: 'Asantehene', legislature: 'Council of chiefs', democratic: false }],
    [1805, 1822, { historicalLeader: 'Osei Bonsu' }],
    [1889, 1896, { historicalLeader: 'Agyeman Prempeh I' }],
  ],
  australia: [
    [1901, 1901, { ...source('Parliament of Australia', 'https://handbook.aph.gov.au/ministries/government-ministries/1'),
      government: 'Federal parliamentary monarchy', leaderTitle: 'Prime Minister', historicalLeader: 'Edmund Barton',
      legislature: 'Federal Parliament', court: 'Colonial and state courts', democratic: true,
      historicalNotes: 'The federation began on 1 January 1901. The first federal Parliament met in May.' }],
  ],
  'austria-hungary': [
    [1868, 1918, { ...source('Austrian Parliament', 'https://www.parlament.gv.at/verstehen/historisches/1848-1918/index.html'),
      government: 'Dual constitutional monarchy', leaderTitle: 'Emperor and King',
      legislature: 'Imperial Council (Austria) / Diet of Hungary', court: null,
      historicalNotes: 'Austria and Hungary shared the monarch and certain ministries. Each half had its own parliament and courts.' }],
    [1868, 1916, { historicalLeader: 'Franz Joseph I' }],
    [1917, 1918, { historicalLeader: 'Charles I of Austria and IV of Hungary' }],
  ],
  belize: [
    [1982, 2026, { ...source('Government of Belize', 'https://ifsc.gov.bz/why-belize/'),
      government: 'Parliamentary constitutional monarchy', leaderTitle: 'Prime Minister',
      legislature: 'House of Representatives / Senate', democratic: true }],
    [1982, 2010, { court: 'Supreme Court of Belize / Judicial Committee of the Privy Council' }],
    [2011, 2026, { court: 'Caribbean Court of Justice (final appeals)' }],
    [2021, 2026, { ...source('Belize Ministry of Finance', 'https://mof.gov.bz/minister-profile/'), historicalLeader: 'John Briceño' }],
  ],
  bhutan: [
    [1800, 1907, { ...source('Royal Bhutanese Embassy', 'https://www.mfa.gov.bt/rbedelhi/bhutan-at-glance/history/'),
      government: 'Dual religious and civil government', leaderTitle: 'Druk Desi', democratic: false,
      historicalNotes: 'The Druk Desi held temporal office and the Je Khenpo headed the religious order.' }],
  ],
  brunei: [
    [1800, 1888, { ...brunei, government: 'Hereditary sultanate', leaderTitle: 'Sultan', democratic: false }],
    [1889, 1983, { ...brunei, government: 'Sultanate under British protection', leaderTitle: 'Sultan', democratic: false }],
    [1960, 1984, { legislature: 'Legislative Council' }],
    [1968, 2026, { ...source('Brunei Ministry of Defence', 'https://www.mindef.gov.bn/his-majesty/'),
      historicalLeader: 'Hassanal Bolkiah' }],
    [1984, 2026, { ...brunei, government: 'Absolute monarchy', leaderTitle: 'Sultan', democratic: false,
      court: 'Supreme Court of Brunei Darussalam' }],
    [1985, 2004, { legislature: 'Legislative Council dissolved' }],
    [2005, 2026, { legislature: 'Legislative Council (Majlis Mesyuarat Negara)' }],
  ],
  buganda: [
    [1800, 1900, { ...source('Kingdom of Buganda historical account', 'https://buganda.or.ug/wp-content/uploads/2025/04/Final-Print-BRIEF-HISTORY-OF-THE-KINGDOM-OF-BUGANDA-3.pdf'),
      government: 'Buganda monarchy', leaderTitle: 'Kabaka', legislature: 'Lukiiko', democratic: false }],
    [1901, 1962, { ...source('Kingdom of Buganda', 'https://buganda.or.ug/the-great-lukiiko/'),
      government: 'Buganda monarchy under British indirect rule', leaderTitle: 'Kabaka', legislature: 'Lukiiko', democratic: false }],
  ],
  dahomey: [
    [1800, 1894, { ...source('UNESCO Royal Palaces of Abomey', 'https://whc.unesco.org/en/list/323/'),
      government: 'Royal government of Dahomey', leaderTitle: 'King', democratic: false }],
    [1800, 1818, { historicalLeader: 'Adandozan' }],
    [1819, 1858, { historicalLeader: 'Ghézo' }],
    [1859, 1889, { historicalLeader: 'Glélé' }],
    [1890, 1894, { ...source('French defense historical archives', 'https://www.servicehistorique.sga.defense.gouv.fr/en/thematic-topics/conquest-dahomey-1890-1894'),
      historicalLeader: 'Béhanzin' }],
    [1895, 1900, { ...source('French defense historical archives', 'https://www.servicehistorique.sga.defense.gouv.fr/en/thematic-topics/conquest-dahomey-1890-1894'),
      government: 'Monarchy under French protection', leaderTitle: 'King', historicalLeader: 'Agoli-Agbo', democratic: false }],
  ],
  'falkland-islands': [
    [1841, 1985, { ...falklands, government: 'British colonial administration', leaderTitle: 'Governor', legislature: 'Legislative Council' }],
    [1986, 2002, { ...falklands, government: 'British dependent territory with elected council', leaderTitle: 'Governor',
      legislature: 'Legislative Council', democratic: true }],
    [2003, 2008, { ...falklands, government: 'British overseas territory with elected council', leaderTitle: 'Governor',
      legislature: 'Legislative Council', democratic: true }],
    [2009, 2026, { ...falklands, government: 'Self-governing British overseas territory', leaderTitle: 'Governor',
      legislature: 'Legislative Assembly', court: 'Supreme Court / Court of Appeal', democratic: true }],
    [2018, 2022, { ...source('UK Foreign, Commonwealth & Development Office', 'https://www.gov.uk/government/news/new-falklands-governor-sworn-in'),
      historicalLeader: 'Nigel Phillips' }],
    [2023, 2025, { ...source('UK Foreign, Commonwealth & Development Office', 'https://www.gov.uk/government/people/alison-blake'),
      historicalLeader: 'Alison Blake' }],
    [2026, 2026, { ...source('UK Foreign, Commonwealth & Development Office', 'https://www.gov.uk/government/people/colin-reynolds'),
      historicalLeader: 'Colin Martin-Reynolds' }],
  ],
  'federated-states-of-micronesia': [
    [1980, 2026, { ...source('Constitution of the Federated States of Micronesia', 'https://www.fsmlaw.org/fsm/constitution/article10.htm'),
      government: 'Federal republic with congressionally elected president', leaderTitle: 'President',
      legislature: 'Congress', court: 'Supreme Court', termYears: 4, democratic: true }],
  ],
  'french-southern-and-antarctic-lands': [
    [1956, 2026, { ...source('Terres australes et antarctiques françaises', 'https://taaf.fr/collectivites/presentation/'),
      government: 'French overseas administration', leaderTitle: 'Prefect and Senior Administrator',
      legislature: 'Consultative Council', democratic: false,
      historicalNotes: 'The islands have no permanent resident population or elected local legislature.' }],
    [2026, 2026, { ...source('French Official Journal', 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053010840'),
      historicalLeader: 'Mikaël Quimbert' }],
  ],
  germany: [
    [1933, 1933, { ...source('German Federal Archives', 'https://aktenreichskanzlei.bundesarchiv.de/'),
      government: 'Weimar parliamentary republic', leaderTitle: 'Reich Chancellor', historicalLeader: 'Kurt von Schleicher',
      historicalNotes: 'Kurt von Schleicher held office on 1 January. Adolf Hitler was appointed on 30 January.' }],
  ],
  greenland: [
    [1980, 2009, { ...greenland, government: 'Greenland Home Rule', leaderTitle: 'Prime Minister',
      legislature: 'Inatsisartut', democratic: true }],
    [2010, 2026, { ...greenland, government: 'Self-government within the Kingdom of Denmark', leaderTitle: 'Prime Minister',
      legislature: 'Inatsisartut', democratic: true }],
    [2026, 2026, { historicalLeader: 'Jens-Frederik Nielsen' }],
  ],
  india: [
    [1947, 1947, { ...source('UK Parliament and V-Dem', 'https://www.parliament.uk/about/living-heritage/evolutionofparliament/legislativescrutiny/parliament-and-empire/parliament-and-the-american-colonies-before-1765/government-of-the-raj-1858-1914/'),
      historicalNotes: 'British Crown rule still applied on 1 January. Independence and partition took effect in August 1947.' }],
  ],
  'kingdom-of-hawaii': [
    [1811, 1840, { ...hawaii, government: 'Hawaiian monarchy', leaderTitle: 'Monarch', democratic: false }],
    [1841, 1893, { ...hawaii, government: 'Hawaiian constitutional monarchy', leaderTitle: 'Monarch',
      legislature: 'Legislature of the Hawaiian Kingdom', democratic: false }],
    [1811, 1819, { ...hawaiiRulers, historicalLeader: 'Kamehameha I' }],
    [1820, 1824, { ...hawaiiRulers, historicalLeader: 'Kamehameha II' }],
    [1825, 1854, { ...hawaiiRulers, historicalLeader: 'Kamehameha III' }],
    [1855, 1863, { ...hawaiiRulers, historicalLeader: 'Kamehameha IV' }],
    [1864, 1872, { ...hawaiiRulers, historicalLeader: 'Kamehameha V' }],
    [1874, 1874, { ...hawaiiRulers, historicalLeader: 'Lunalilo' }],
    [1875, 1891, { ...hawaiiRulers, historicalLeader: 'Kalākaua' }],
    [1892, 1893, { ...hawaiiRulers, historicalLeader: 'Liliʻuokalani' }],
    [1894, 1894, { ...hawaiiAnnexation, government: 'Provisional Government of Hawaiʻi', leaderTitle: 'President',
      legislature: 'Advisory Council', democratic: false, historicalLeader: 'Sanford B. Dole' }],
    [1895, 1898, { ...hawaiiAnnexation, government: 'Republic of Hawaiʻi', leaderTitle: 'President',
      legislature: 'Legislature of the Republic', democratic: false, historicalLeader: 'Sanford B. Dole' }],
    [1899, 1900, { ...hawaiiAnnexation, government: 'Annexed Hawaiian administration', leaderTitle: 'President',
      legislature: 'Legislature of the Republic', democratic: false, historicalLeader: 'Sanford B. Dole' }],
    [1901, 1959, { ...hawaiiAnnexation, government: 'United States territory', leaderTitle: 'Territorial Governor',
      legislature: 'Territorial Legislature', democratic: false }],
  ],
  kiribati: [
    [1980, 2026, { ...source('Parliament of Kiribati', 'https://www.parliament.gov.ki/index.php/about/legislative-assembly'),
      government: 'Presidential republic', leaderTitle: 'President', legislature: 'Maneaba ni Maungatabu',
      termYears: 4, democratic: true }],
  ],
  'marshall-islands': [
    [1980, 2026, { ...source('Constitution of the Marshall Islands', 'https://rmicourts.org/wp-content/uploads/2025-Const.pdf'),
      government: 'Republic with a parliament-elected president', leaderTitle: 'President', legislature: 'Nitijela',
      court: 'Supreme Court', termYears: 4, democratic: true }],
  ],
  'new-caledonia': [
    [1854, 1946, { ...caledonia, government: 'French colonial administration', leaderTitle: 'Governor' }],
    [1947, 1999, { ...caledonia, government: 'French overseas territory', leaderTitle: 'High Commissioner' }],
    [2000, 2026, { ...caledonia, government: 'Self-governing French collectivity', leaderTitle: 'President of the Government',
      legislature: 'Congress of New Caledonia', democratic: true,
      historicalNotes: 'Under the Nouméa Accord, France retained jurisdiction over defense, justice and currency.' }],
    [2022, 2025, { historicalLeader: 'Louis Mapou' }],
    [2026, 2026, { historicalLeader: 'Alcide Ponga' }],
  ],
  'northern-cyprus': [
    [1986, 2026, { ...source('De facto Turkish Cypriot administration', 'https://pio.mfa.gov.ct.tr/en/administration/'),
      government: 'De facto Turkish Cypriot administration', leaderTitle: 'President', democratic: true,
      legislature: 'Assembly of the Republic', court: 'Supreme Court',
      historicalNotes: 'The de facto institutions are described independently of claims to sovereignty.' }],
    [2026, 2026, { ...source('United Nations human rights report', 'https://documents.un.org/api/symbol/access?l=en&s=A%2FHRC%2F61%2F21&t=pdf'),
      historicalLeader: 'Tufan Erhürman' }],
  ],
  palau: [
    [1982, 2026, { ...source('Constitution of Palau', 'https://www.palaugov.pw/about-palau/constitution/'),
      government: 'Presidential republic', leaderTitle: 'President', legislature: 'Olbiil Era Kelulau (National Congress)',
      court: 'Supreme Court', termYears: 4, democratic: true }],
  ],
  'puerto-rico': [
    [1901, 1917, { ...puertoRico, government: 'United States territorial administration', leaderTitle: 'Civil Governor',
      legislature: 'House of Delegates / Executive Council', court: 'Supreme Court of Puerto Rico', democratic: false }],
    [1918, 1948, { ...puertoRico, government: 'United States territorial administration', leaderTitle: 'Governor',
      legislature: 'House of Representatives / Senate', court: 'Supreme Court of Puerto Rico', democratic: false }],
    [1949, 1952, { ...puertoRico, government: 'United States territory with elected government', leaderTitle: 'Governor',
      legislature: 'House of Representatives / Senate', court: 'Supreme Court of Puerto Rico', termYears: 4, democratic: true }],
    [1953, 2026, { ...puertoRico, government: 'United States commonwealth', leaderTitle: 'Governor',
      legislature: 'Legislative Assembly (House of Representatives / Senate)', court: 'Supreme Court of Puerto Rico',
      termYears: 4, democratic: true }],
    [2026, 2026, { ...source('Office of the Governor of Puerto Rico', 'https://www.fortaleza.pr.gov/prensa/jenniffer-gonzalez-es-la-gobernadora-de-puerto-rico'),
      historicalLeader: 'Jenniffer González Colón' }],
  ],
  'san-marino': [
    [1800, 1922, { ...sanMarino, government: 'Republic with Captains Regent', leaderTitle: 'Captains Regent',
      legislature: 'Great and General Council' }],
    [1946, 2026, { ...sanMarino, government: 'Parliamentary republic with Captains Regent', leaderTitle: 'Captains Regent',
      legislature: 'Great and General Council', democratic: true, termYears: 0.5 }],
    [2003, 2026, { court: 'Court of the Republic / Guarantors’ Panel (constitutional review)' }],
    [2026, 2026, { ...source('San Marino Secretariat of State for Foreign Affairs', 'https://www.esteri.sm/pub2/EsteriSM/en/dam/jcr%3A524e167c-6daa-4754-bab2-0a074bb202fb/IN_%20Discorso%20Nunzio%20Apostolico.pdf'),
      historicalLeader: 'Matteo Rossi and Lorenzo Bugli',
      historicalNotes: 'The Great and General Council elects two Captains Regent for six months.' }],
  ],
  'sokoto-caliphate': [
    [1809, 1903, { ...sokoto, government: 'Caliphate of emirates', leaderTitle: 'Caliph of Sokoto', democratic: false,
      historicalNotes: 'The caliph presided over emirates, whose emirs retained authority in their own jurisdictions.' }],
    [1810, 1817, { historicalLeader: 'Usman dan Fodio' }],
    [1818, 1837, { historicalLeader: 'Muhammad Bello' }],
    [1903, 1903, { historicalLeader: 'Muhammadu Attahiru I' }],
  ],
  'sweden-norway': [
    [1815, 1905, { ...source('Norwegian Parliament', 'https://www.stortinget.no/en/In-English/About-the-Storting/historical-highlights/milestones-in-norways-democratic-history/'),
      government: 'Constitutional personal union', leaderTitle: 'King',
      legislature: 'Riksdag (Sweden) / Storting (Norway)', court: null,
      historicalNotes: 'Sweden and Norway shared a monarch while retaining separate governments and parliaments.' }],
    [1815, 1818, { historicalLeader: 'Charles XIII of Sweden and II of Norway' }],
    [1819, 1844, { historicalLeader: 'Charles XIV John of Sweden and III John of Norway' }],
    [1845, 1859, { historicalLeader: 'Oscar I' }],
    [1860, 1872, { historicalLeader: 'Charles XV of Sweden and IV of Norway' }],
    [1873, 1905, { historicalLeader: 'Oscar II' }],
  ],
  'the-bahamas': [
    [1974, 2026, { ...source('Constitution of The Bahamas', 'https://cdn.bahamas.gov.bs/tenant/tenantbngisc/documents/All%20Documents/1973-10801-20240627154256.pdf'),
      government: 'Parliamentary constitutional monarchy', leaderTitle: 'Prime Minister',
      legislature: 'House of Assembly / Senate', court: 'Supreme Court of The Bahamas', democratic: true }],
    [2022, 2026, { ...source('Office of the Prime Minister of The Bahamas', 'https://opm.gov.bs/prime-minister-hon-philip-davis-pledges-to-govern-in-the-interests-of-all-bahamians/'),
      historicalLeader: 'Philip Davis' }],
  ],
  tibet: [
    [1914, 1959, { ...tibet, government: 'Tibetan government under the Dalai Lama',
      leaderTitle: 'Dalai Lama', legislature: 'Kashag (Council of Ministers)', democratic: false,
      historicalNotes: 'This describes the Tibetan administration in Lhasa. Sovereignty and authority were disputed, including after the 1951 agreement.' }],
    [1914, 1933, { historicalLeader: 'Thubten Gyatso' }],
    [1934, 1950, { leaderTitle: 'Regent' }],
    [1951, 1959, { historicalLeader: 'Tenzin Gyatso' }],
  ],
  tonga: [
    [1846, 1875, { ...tonga, government: 'Unified Tongan monarchy', leaderTitle: 'King', historicalLeader: 'George Tupou I', democratic: false }],
    [1876, 1900, { ...tonga, government: 'Constitutional monarchy', leaderTitle: 'King',
      legislature: 'Legislative Assembly (Fale Alea)', democratic: false }],
    [1876, 1893, { historicalLeader: 'George Tupou I' }],
    [1901, 1970, { ...tonga, government: 'Constitutional monarchy under British protection', leaderTitle: 'Monarch',
      legislature: 'Legislative Assembly (Fale Alea)', democratic: false }],
    [1971, 2010, { ...tonga, government: 'Constitutional monarchy', leaderTitle: 'Monarch',
      legislature: 'Legislative Assembly (Fale Alea)', democratic: false }],
    [2011, 2026, { ...tonga, government: 'Parliamentary constitutional monarchy', leaderTitle: 'Prime Minister',
      legislature: 'Legislative Assembly (Fale Alea)', democratic: true }],
  ],
  'tui-tonga-empire': [
    [1800, 1845, { ...source('Kingdom of Tonga, written statement to the International Court of Justice', 'https://icj-web.leman.un-icc.cloud/sites/default/files/case-related/187/187-20240315-wri-01-00-en.pdf'),
      government: 'Rival Tongan chiefly lines', leaderTitle: 'Tuʻi Tonga', democratic: false,
      historicalNotes: 'The Tuʻi Tonga held spiritual authority. Competing chiefly lines exercised temporal power during civil wars.' }],
  ],
  'western-sahara': [
    [1964, 1976, { ...source('United Nations decolonization chronology', 'https://www.un.org/dppa/decolonization/en/nsgt/western-sahara'),
      government: 'Spanish colonial administration', leaderTitle: 'Governor-General', democratic: false }],
    [1977, 2026, { ...source('United Nations decolonization chronology', 'https://www.un.org/dppa/decolonization/en/nsgt/western-sahara'),
      government: 'Disputed non-self-governing territory', democratic: false,
      historicalNotes: 'The UN lists Western Sahara as non-self-governing. A single historical executive is not assigned to the whole territory.' }],
  ],
  zululand: [
    [1817, 1879, { ...source('National Archives of South Africa', 'https://www.nationalarchives.gov.za/node/3860718'),
      government: 'Zulu monarchy', leaderTitle: 'King', democratic: false }],
    [1817, 1828, { historicalLeader: 'Shaka kaSenzangakhona' }],
    [1873, 1879, { historicalLeader: 'Cetshwayo kaMpande' }],
  ],
};

institutions.bahamas = institutions['the-bahamas'];
institutions['british-raj'] = institutions.india;
institutions.swedennorway = institutions['sweden-norway'];

export function curatedInstitutionsFor(key, year) {
  const matching = Object.hasOwn(institutions, key)
    ? institutions[key].filter(([first, end]) => first <= year && year <= end)
    : [];
  return matching.length ? Object.assign({}, ...matching.map(([, , fields]) => fields)) : null;
}
