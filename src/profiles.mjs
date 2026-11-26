// Historical institutional scaffolding, with deliberately abstract gameplay statistics.
// See docs/institutions-sources.md. Year-level scenarios approximate transition years.
import { usPresidentialParties } from './us-presidential-parties.mjs';
import { historicalPartyFor } from './historical-party.mjs';
import { historicalInstitutionsFor } from './historical-institutions.mjs';
import { countryNameKey, earlyCommunityFor, historicalFactsFor } from './profile-facts.mjs';
import { economicSystemFor, historicalContextFor } from './historical-context.mjs';
import { civicBeliefsFor } from './civic-beliefs.mjs';

export const TECHNOLOGIES = [
  { id: 'steam', name: 'Steam industry', year: 1769, cost: 180, days: 20, kind: 'economy', description: 'Adapt steam power to mills, mines and workshops.' },
  { id: 'vaccination', name: 'Vaccination', year: 1796, cost: 150, days: 16, kind: 'health', description: 'Build a vaccination service; discovery does not imply universal access.' },
  { id: 'rail', name: 'Railways', year: 1825, cost: 300, days: 30, kind: 'economy', description: 'Connect industrial centres with steam railways.' },
  { id: 'telegraph', name: 'Electric telegraph', year: 1837, cost: 250, days: 24, kind: 'government', description: 'Transmit news and official instructions over long distances.' },
  { id: 'sanitation', name: 'Modern sanitation', year: 1850, cost: 350, days: 28, kind: 'health', description: 'Expand clean water and sewer systems.' },
  { id: 'steel', name: 'Mass-produced steel', year: 1856, cost: 400, days: 32, kind: 'military', description: 'Develop modern steelmaking for industry and equipment.' },
  { id: 'electricity', name: 'Electric grids', year: 1882, cost: 550, days: 40, kind: 'economy', description: 'Move from demonstrations to practical public electricity supply.' },
  { id: 'radio', name: 'Wireless communications', year: 1895, cost: 450, days: 32, kind: 'government', description: 'Develop wireless communications and eventually broadcasting.' },
  { id: 'aviation', name: 'Powered aviation', year: 1903, cost: 650, days: 45, kind: 'military', description: 'Develop a domestic aviation industry.' },
  { id: 'antibiotics', name: 'Antibiotic production', year: 1941, cost: 750, days: 45, kind: 'health', description: 'Scale clinical antibiotic treatment; penicillin was discovered in 1928.' },
  { id: 'computers', name: 'Electronic computing', year: 1946, cost: 900, days: 55, kind: 'economy', description: 'Invest in practical electronic computing and training.' },
  { id: 'satellites', name: 'Satellite systems', year: 1957, cost: 1100, days: 65, kind: 'military', description: 'Develop access to satellite communications and observation.' },
  { id: 'internet', name: 'Public internet', year: 1991, cost: 1200, days: 60, kind: 'economy', description: 'Expand public digital networks and online services.' },
  { id: 'renewables', name: 'Modern renewable grid', year: 2000, cost: 1300, days: 65, kind: 'economy', description: 'Integrate modern wind, solar and grid management at national scale.' },
];

const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const B = (liberty, equality, tradition, nationalism) => ({ liberty, equality, tradition, nationalism });
const DEM = B(72, 60, 45, 50);
const MON = B(25, 25, 85, 70);
const SOC = B(22, 80, 35, 65);

function democracy(extra = {}) {
  return { government: 'Parliamentary democracy', democratic: true, leaderTitle: 'Prime Minister', legislature: 'Parliament', court: 'High courts', termYears: 4, beliefs: { ...DEM }, ...extra };
}
function monarchy(extra = {}) {
  return { government: 'Absolute monarchy', democratic: false, leaderTitle: 'Monarch', legislature: 'Royal council', court: 'Royal courts', termYears: 0, beliefs: { ...MON }, ...extra };
}
function authoritarian(extra = {}) {
  return { government: 'Authoritarian republic', democratic: false, leaderTitle: 'President', legislature: 'National assembly', court: 'High courts', termYears: 0, beliefs: B(20, 35, 70, 85), ...extra };
}
function socialist(extra = {}) {
  return authoritarian({ government: 'One-party socialist state', economy: 'Planned economy', leaderTitle: 'General Secretary', party: 'Communist Party', parties: ['Communist Party'], beliefs: { ...SOC }, ...extra });
}

function resolve(name) {
  const n = String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/^(?:united states(?: of america)?|u\.?s(?:\.?a)?\.?)$/.test(n)) return 'us';
  if (/united kingdom|great britain|british empire|^britain$|^england$/.test(n)) return 'uk';
  if (/\bfrance\b|french (republic|empire)|vichy/.test(n)) return 'france';
  if (/prussia/.test(n)) return 'prussia';
  if (/east germany|german democratic/.test(n)) return 'east-germany';
  if (/germany|german (empire|confederation)|west germany|weimar/.test(n)) return 'germany';
  if (/russia|soviet|\bussr\b/.test(n)) return 'russia';
  if (/taiwan|republic of china/.test(n) && !/people/.test(n)) return 'taiwan';
  if (/china|qing/.test(n)) return 'china';
  if (/japan/.test(n)) return 'japan';
  if (/^india$|british india|british raj/.test(n)) return 'india';
  if (/ottoman|turkey|turkiye/.test(n)) return 'turkey';
  if (/\bitaly\b|italian (kingdom|republic)|sardinia|piedmont/.test(n)) return 'italy';
  if (/spain/.test(n)) return 'spain';
  if (/brazil/.test(n)) return 'brazil';
  if (/mexico/.test(n)) return 'mexico';
  if (/canada/.test(n)) return 'canada';
  if (/australia/.test(n)) return 'australia';
  return null;
}

function institution(key, y) {
  switch (key) {
    case 'us': {
      const { party, parties, context } = usPresidentialParties(y);
      const historicalNotes = [
        'The starting presidential party follows the incumbent on January 1 of the start year. Parties can change through play.',
        context,
        'Early suffrage was restricted. Slavery and unequal civil rights are reflected in low initial equality.',
      ].filter(Boolean).join(' ');
      return democracy({
        government: 'Presidential republic', leaderTitle: 'President', legislature: 'Congress', court: 'Supreme Court', termYears: 4,
        economy: y < 1933 ? 'Market economy' : 'Mixed economy', religion: 'Christianity; religious freedom', party, parties,
        beliefs: B(y < 1865 ? 48 : y < 1965 ? 63 : 78, y < 1865 ? 15 : y < 1965 ? 38 : 60, 55, 65), historicalNotes,
      });
    }
    case 'uk': return democracy({ government: 'Constitutional monarchy', termYears: 5, court: y >= 2009 ? 'Supreme Court' : 'House of Lords / senior courts', economy: y < 1945 ? 'Market economy' : 'Mixed economy', religion: 'Christianity; religious minorities', party: y < 1834 ? 'Whigs' : 'Conservative Party', parties: y < 1834 ? ['Whigs', 'Tories'] : y < 1900 ? ['Conservative Party', y < 1859 ? 'Whigs' : 'Liberal Party'] : ['Conservative Party', 'Labour Party', 'Liberal tradition'], beliefs: B(y < 1832 ? 38 : y < 1918 ? 52 : y < 1928 ? 65 : 78, y < 1918 ? 30 : 62, 65, 60), historicalNotes: 'Constitutional monarchy with parliamentary government; franchise broadens through nineteenth- and twentieth-century reforms. The monarch is not treated as an elected president.' });
    case 'france': {
      const base = { religion: 'Catholic Christianity; other faiths and secular citizens', economy: y < 1945 ? 'Market economy' : 'Mixed economy' };
      if (y <= 1804) return authoritarian({ ...base, government: 'Consulate', leaderTitle: 'First Consul', legislature: 'Tribunate and Legislative Body', court: 'Court of Cassation', party: 'Bonapartist administration', parties: ['Bonapartists', 'Republicans', 'Royalists'] });
      if (y < 1815) return monarchy({ ...base, government: 'Empire', leaderTitle: 'Emperor', legislature: 'Legislative Corps', court: 'Court of Cassation', party: 'Bonapartists', parties: ['Bonapartists', 'Royalists', 'Republicans'] });
      if (y < 1848) return monarchy({ ...base, government: 'Constitutional monarchy', leaderTitle: 'King', legislature: 'Chambers', court: 'Court of Cassation', party: y < 1830 ? 'Royalists' : 'Orleanists', parties: ['Royalists', 'Liberals', 'Republicans'] });
      if (y < 1852) return democracy({ ...base, government: 'Presidential republic', leaderTitle: 'President', legislature: 'National Assembly', court: 'Court of Cassation', party: 'Party of Order', parties: ['Party of Order', 'Republicans', 'Montagne'] });
      if (y < 1870) return monarchy({ ...base, government: 'Empire', leaderTitle: 'Emperor', legislature: 'Legislative Corps', court: 'Court of Cassation', party: 'Bonapartists', parties: ['Bonapartists', 'Republicans', 'Royalists'] });
      if (y >= 1940 && y < 1944) return authoritarian({ ...base, government: 'Authoritarian regime', leaderTitle: 'Chief of State', legislature: 'Suspended legislature', court: 'State courts', party: 'Vichy administration', parties: ['Vichy administration', 'Resistance'], historicalNotes: 'Wartime occupation and rival claims are simplified; the profile does not endorse the regime.' });
      if (y < 1958) return democracy({ ...base, government: y < 1940 ? 'Parliamentary republic' : 'Parliamentary republic / reconstruction', leaderTitle: 'President of the Council', legislature: 'Parliament', court: 'Court of Cassation', party: 'Republican coalition', parties: ['Republicans', 'Socialists', 'Conservatives'], termYears: 4 });
      return democracy({ ...base, government: 'Semi-presidential republic', leaderTitle: 'President', legislature: 'Parliament', court: 'Constitutional Council', termYears: y < 2000 ? 7 : 5, party: 'Republican coalition', parties: ['Liberal bloc', 'Socialist bloc', 'Conservative bloc'], historicalNotes: 'Fifth Republic. Broad blocs are gameplay categories rather than a claim about the incumbent party.' });
    }
    case 'prussia': return monarchy({ government: y < 1850 ? 'Absolute monarchy' : 'Constitutional monarchy', leaderTitle: 'King', legislature: y < 1850 ? 'Royal council' : 'Landtag', court: 'Prussian high courts', economy: 'Market economy', religion: 'Protestant and Catholic Christianity', party: 'Royal administration', parties: ['Royal administration', 'Liberals', 'Conservatives'], historicalNotes: 'Prussia is distinct from a united Germany; political camps are simplified before mass-party politics.' });
    case 'east-germany': return socialist({ legislature: 'Volkskammer', court: 'Supreme Court', religion: 'Christianity and secular citizens', party: 'Socialist Unity Party', parties: ['Socialist Unity Party', 'Bloc parties'], historicalNotes: 'German Democratic Republic, 1949–1990; no competitive national election mechanic at the historical start.' });
    case 'germany': {
      if (y < 1871) return monarchy({ government: 'German states / confederation', leaderTitle: 'Head of State', legislature: 'Federal assembly', religion: 'Protestant and Catholic Christianity', party: 'Ruling house', parties: ['Conservatives', 'Liberals'], historicalNotes: 'No unified German nation-state existed before 1871. A map feature using Germany is a simplified scenario region.' });
      if (y < 1919) return monarchy({ government: 'Constitutional empire', leaderTitle: 'Chancellor', legislature: 'Reichstag and Bundesrat', court: y >= 1879 ? 'Reichsgericht' : 'High courts', economy: 'Market economy', religion: 'Protestant and Catholic Christianity', party: 'Conservatives', parties: ['Conservatives', 'Centre Party', 'Social Democrats', 'National Liberals'] });
      if (y <= 1933) return democracy({ government: 'Parliamentary republic', leaderTitle: 'Chancellor', legislature: 'Reichstag', court: 'Reichsgericht', religion: 'Christianity; religious minorities', party: 'Social Democratic Party', parties: ['Social Democratic Party', 'Centre Party', 'German People’s Party'], historicalNotes: 'Weimar Republic. The scenario simplifies presidential emergency powers and coalition formation.' });
      if (y <= 1945) return authoritarian({ government: 'Totalitarian dictatorship', leaderTitle: 'Chancellor', legislature: 'Reichstag under dictatorship', court: 'Politicized courts', economy: 'State-directed market economy', religion: 'Christianity; persecuted religious minorities', party: 'Nazi Party', parties: ['Nazi Party'], historicalNotes: 'Historical dictatorship responsible for the Holocaust and aggressive war. The 1945 atlas may show later Allied occupation zones.' });
      if (y < 1949) return authoritarian({ government: 'Allied occupation', leaderTitle: 'Civil Administrator', legislature: 'Occupation authorities', court: 'Occupation and regional courts', economy: 'Reconstruction economy', religion: 'Christianity; other faiths and secular citizens', party: 'Reconstruction administration', parties: ['Reconstruction administration'], historicalNotes: 'Occupied Germany is simplified until the separate states formed in 1949.' });
      return democracy({ government: 'Federal parliamentary republic', leaderTitle: 'Chancellor', legislature: 'Bundestag and Bundesrat', court: y < 1951 ? 'Regional high courts' : 'Federal Constitutional Court', economy: 'Social market economy', religion: 'Christianity; other faiths and secular citizens', party: 'Christian Democratic Union', parties: ['Christian Democratic Union', 'Social Democratic Party', y >= 1980 ? 'Greens' : 'Free Democratic Party'], historicalNotes: y < 1990 ? 'Federal Republic profile describes West Germany; East Germany is separate where represented on the map.' : 'Federal Republic. Coalition and vote shares are gameplay values.' });
    }
    case 'russia': {
      if (y < 1917) return monarchy({ government: y < 1906 ? 'Absolute monarchy' : 'Constitutional monarchy', leaderTitle: 'Emperor', legislature: y < 1906 ? 'State Council' : 'State Duma', court: 'Governing Senate / high courts', economy: y < 1861 ? 'Agrarian estate economy' : 'State-directed market economy', religion: 'Orthodox Christianity; other faiths', party: 'Imperial administration', parties: y < 1905 ? ['Imperial administration', 'Reformist circles'] : ['Conservatives', 'Constitutional Democrats', 'Socialists'] });
      if (y < 1922) return authoritarian({ government: 'Revolutionary transition', leaderTitle: 'Head of Government', legislature: 'Revolutionary councils', economy: 'War economy', religion: 'Orthodox Christianity; other faiths and secular citizens', party: 'Bolsheviks', parties: ['Bolsheviks', 'Socialist rivals', 'White movement'], historicalNotes: '1917–1921 includes competing governments and civil war; year-level profile is deliberately simplified.' });
      if (y < 1992) return socialist({ legislature: y < 1938 ? 'Congress of Soviets' : 'Supreme Soviet', court: 'Supreme Court', religion: 'State secularism; diverse religious communities', party: 'Communist Party of the Soviet Union', parties: ['Communist Party of the Soviet Union'] });
      return authoritarian({ government: 'Federal presidential republic', leaderTitle: 'President', legislature: 'Federal Assembly', court: 'Constitutional Court', termYears: y < 2012 ? 4 : 6, economy: 'Mixed economy', religion: 'Orthodox Christianity; Islam and other faiths', party: y >= 2001 ? 'United Russia' : 'Reformist bloc', parties: y >= 2001 ? ['United Russia', 'Communist Party', 'Liberal Democratic Party'] : ['Reformist bloc', 'Communist Party', 'Nationalist bloc'], historicalNotes: 'Constitutional institutions and political competition are simplified. Party choice is a scenario default.' });
    }
    case 'china': {
      if (y < 1912) return monarchy({ government: 'Imperial monarchy', leaderTitle: 'Emperor', legislature: 'Grand Council', court: 'Imperial courts', economy: 'Agrarian estate economy', religion: 'Chinese folk religion, Buddhism, Daoism and other faiths', party: 'Qing court', parties: ['Qing court', 'Reformist circles'] });
      if (y <= 1949) return authoritarian({ government: 'Republic / fragmented rule', leaderTitle: 'President', legislature: 'National legislature', court: 'High courts', economy: 'Mixed agrarian economy', religion: 'Chinese folk religion, Buddhism, Daoism and other faiths', party: y < 1928 ? 'Republican administration' : 'Kuomintang', parties: y < 1921 ? ['Republican factions', 'Regional factions'] : ['Kuomintang', 'Communist Party'], historicalNotes: 'Republican China includes warlord fragmentation, invasion and civil war; control is a game abstraction.' });
      return socialist({ economy: y < 1978 ? 'Planned economy' : 'Socialist market economy', leaderTitle: 'Party General Secretary', legislature: y < 1954 ? 'Central People’s Government' : 'National People’s Congress', court: 'Supreme People’s Court', religion: 'State secularism; folk religion, Buddhism, Daoism and other faiths', party: 'Communist Party of China', parties: ['Communist Party of China'], historicalNotes: 'Party-led state. Post-1978 reforms are represented through a socialist market economy; dates describe initial conditions only.' });
    }
    case 'taiwan': return y < 1987 ? authoritarian({ government: 'Republic under martial law', leaderTitle: 'President', legislature: 'Legislative Yuan', court: 'Judicial Yuan', economy: 'Mixed economy', religion: 'Buddhism, Daoism, folk religion and other faiths', party: 'Kuomintang', parties: ['Kuomintang'], historicalNotes: 'Republic of China institutional profile; territorial disputes are not adjudicated by the game.' }) : democracy({ government: 'Semi-presidential republic', leaderTitle: 'President', legislature: 'Legislative Yuan', court: 'Judicial Yuan', termYears: 4, economy: 'Mixed economy', religion: 'Buddhism, Daoism, folk religion and other faiths', party: 'Kuomintang', parties: ['Kuomintang', 'Democratic Progressive Party'], historicalNotes: 'Democratic transition is represented coarsely from the end of martial law; direct presidential elections began in 1996.' });
    case 'japan': {
      const religion = 'Shinto, Buddhism and other faiths';
      if (y < 1868) return monarchy({ government: 'Shogunate', leaderTitle: 'Shogun', legislature: 'Shogunal council', court: 'Domain and shogunal courts', economy: 'Agrarian estate economy', religion, party: 'Tokugawa administration', parties: ['Shogunal administration', 'Domain factions'] });
      if (y <= 1890) return monarchy({ government: 'Imperial restoration', leaderTitle: y >= 1886 ? 'Prime Minister' : 'Head of Government', legislature: 'Imperial council', court: 'Imperial courts', economy: 'State-directed market economy', religion, party: 'Meiji administration', parties: ['Meiji administration', 'Constitutional reformers'] });
      if (y === 1946 || y === 1947) return monarchy({ government: 'Constitutional monarchy under Allied occupation', leaderTitle: 'Prime Minister', legislature: 'Imperial Diet', court: 'Great Court of Cassation', economy: 'Reconstruction economy', religion, parties: ['Liberal Party', 'Socialist Party'], historicalNotes: 'The new constitution took effect in May 1947.' });
      if (y < 1947) return monarchy({ government: y >= 1931 ? 'Imperial military-dominated government' : 'Constitutional empire', leaderTitle: 'Prime Minister', legislature: 'Imperial Diet', court: 'Great Court of Cassation', economy: 'State-directed market economy', religion, party: y >= 1940 ? 'Imperial Rule Assistance Association' : 'Imperial governing bloc', parties: y >= 1940 ? ['Imperial Rule Assistance Association'] : ['Imperial governing bloc', 'Constitutional parties'] });
      return democracy({ government: 'Constitutional monarchy', leaderTitle: 'Prime Minister', legislature: 'National Diet', court: 'Supreme Court', termYears: 4, economy: 'Mixed economy', religion, party: y >= 1955 ? 'Liberal Democratic Party' : 'Conservative coalition', parties: y >= 1955 ? ['Liberal Democratic Party', 'Opposition parties'] : ['Liberal Party', 'Socialist Party'], historicalNotes: 'Postwar constitution entered into force in 1947. The prime minister is chosen by the Diet; imperial succession is separate.' });
    }
    case 'india': {
      const religion = 'Hinduism, Islam, Sikhism, Christianity, Buddhism, Jainism and other faiths';
      if (y < 1858) return monarchy({ government: 'Company rule / princely states', leaderTitle: 'Governor-General', legislature: 'Company and princely councils', court: 'Company and local courts', economy: 'Colonial agrarian economy', religion, party: 'Company administration', parties: ['Company administration', 'Princely courts'], historicalNotes: 'British India and princely states were not one independent sovereign state; map regions are simplified.' });
      if (y < 1947) return monarchy({ government: 'Colonial administration', leaderTitle: 'Viceroy', legislature: y < 1861 ? 'Governor-General’s council' : 'Imperial Legislative Council', court: y >= 1937 ? 'Federal Court' : 'High courts', economy: 'Colonial agrarian economy', religion, party: 'Colonial administration', parties: y >= 1906 ? ['Colonial administration', 'Indian National Congress', 'All-India Muslim League'] : y >= 1885 ? ['Colonial administration', 'Indian National Congress'] : ['Colonial administration', 'Reformist circles'] });
      return democracy({ government: y <= 1950 ? 'Parliamentary dominion' : 'Federal parliamentary republic', leaderTitle: 'Prime Minister', legislature: y <= 1950 ? 'Constituent Assembly' : 'Parliament', court: y <= 1950 ? 'Federal Court' : 'Supreme Court', termYears: 5, economy: y < 1991 ? 'Mixed planned economy' : 'Mixed economy', religion, party: y >= 1980 ? 'Bharatiya Janata Party' : 'Indian National Congress', parties: y >= 1980 ? ['Bharatiya Janata Party', 'Indian National Congress', 'Regional parties'] : ['Indian National Congress', 'Socialist parties', 'Regional parties'], historicalNotes: 'Independence began in August 1947. The republican constitution took effect in January 1950.' });
    }
    case 'turkey': {
      const religion = 'Islam; Christian, Jewish and other communities';
      if (y < 1923) return monarchy({ government: (y >= 1876 && y < 1878) || y >= 1908 ? 'Constitutional monarchy' : 'Absolute monarchy', leaderTitle: 'Sultan', legislature: (y >= 1876 && y < 1878) || y >= 1908 ? 'General Assembly' : 'Imperial council', court: 'Imperial and religious courts', economy: 'Agrarian estate economy', religion, party: y >= 1908 ? 'Committee of Union and Progress' : 'Imperial administration', parties: y >= 1908 ? ['Committee of Union and Progress', 'Liberal opposition'] : ['Imperial administration', 'Reformist circles'], historicalNotes: 'Ottoman institutions; 1920–1922 rival Ankara government is simplified at year resolution.' });
      if (y < 1950) return authoritarian({ government: 'One-party republic', leaderTitle: 'President', legislature: 'Grand National Assembly', court: 'Court of Cassation', economy: 'State-directed market economy', religion, party: 'Republican People’s Party', parties: ['Republican People’s Party'] });
      return democracy({ government: y < 2018 ? 'Parliamentary republic' : 'Presidential republic', leaderTitle: y < 2018 ? 'Prime Minister' : 'President', legislature: 'Grand National Assembly', court: y >= 1962 ? 'Constitutional Court' : 'Court of Cassation', termYears: 5, economy: 'Mixed economy', religion, party: y >= 2001 ? 'Justice and Development Party' : 'Centre-right bloc', parties: y >= 2001 ? ['Justice and Development Party', 'Republican People’s Party', 'Other parliamentary parties'] : ['Centre-right bloc', 'Republican People’s Party'], historicalNotes: 'Republic from 1923; competitive-party era from 1950. Military interruptions and competitive conditions are simplified.' });
    }
    case 'italy': {
      const base = { religion: 'Catholic Christianity; other faiths and secular citizens', economy: 'Mixed economy' };
      if (y < 1861) return monarchy({ ...base, government: 'Italian states / monarchy', leaderTitle: 'Monarch', party: 'Royal administration', parties: ['Royal administration', 'Liberals', 'Republicans'], historicalNotes: 'Before unification, Italy was not one sovereign state; a scenario region is a simplification.' });
      if (y < 1922) return monarchy({ ...base, government: 'Constitutional monarchy', leaderTitle: 'Prime Minister', legislature: 'Parliament', court: 'Court of Cassation', party: 'Liberal bloc', parties: ['Liberal bloc', 'Socialists', 'Catholic political movement'] });
      if (y < 1945) return authoritarian({ ...base, government: 'Fascist dictatorship', leaderTitle: 'Head of Government', legislature: y < 1939 ? 'Subordinated parliament' : 'Chamber of Fasces and Corporations', court: 'Politicized courts', party: 'National Fascist Party', parties: ['National Fascist Party'], historicalNotes: 'Historical dictatorship and wartime occupation are simplified. No endorsement of fascist ideology.' });
      return democracy({ ...base, government: y < 1946 ? 'Transitional monarchy' : 'Parliamentary republic', leaderTitle: 'President of the Council', legislature: 'Parliament', court: y < 1956 ? 'Court of Cassation' : 'Constitutional Court', termYears: 5, party: y < 1994 ? 'Christian Democracy' : 'Governing coalition', parties: y < 1994 ? ['Christian Democracy', 'Communist Party', 'Socialist Party'] : ['Conservative coalition', 'Centre-left coalition', 'Other parliamentary parties'] });
    }
    case 'spain': {
      const base = { religion: 'Catholic Christianity; other faiths and secular citizens', economy: 'Mixed economy' };
      if (y < 1931) return monarchy({ ...base, government: y >= 1873 && y < 1875 ? 'Republican transition' : y >= 1834 ? 'Constitutional monarchy' : 'Monarchy', leaderTitle: y >= 1834 ? 'Head of Government' : 'Monarch', legislature: 'Cortes', court: 'High courts', party: 'Governing bloc', parties: ['Conservatives', 'Liberals', 'Republicans'], historicalNotes: 'Restorations, the Napoleonic invasion, the First Republic and the Primo de Rivera dictatorship are compressed into broad eras.' });
      if (y < 1939) return democracy({ ...base, government: 'Parliamentary republic', leaderTitle: 'Prime Minister', legislature: 'Cortes', court: 'Tribunal of Constitutional Guarantees', party: 'Republican coalition', parties: ['Republican coalition', 'Socialists', 'Conservatives'], historicalNotes: 'Second Republic; civil war from 1936 produces competing territorial authorities.' });
      if (y < 1977) return authoritarian({ ...base, government: 'Francoist dictatorship', leaderTitle: 'Head of State', legislature: 'Cortes under dictatorship', court: 'High courts', party: 'National Movement', parties: ['National Movement'] });
      return democracy({ ...base, government: 'Constitutional monarchy', leaderTitle: 'President of the Government', legislature: 'Cortes Generales', court: y >= 1980 ? 'Constitutional Court' : 'Supreme Court', termYears: 4, party: 'Governing coalition', parties: ['Spanish Socialist Workers’ Party', y >= 1989 ? 'People’s Party' : 'Conservative bloc', 'Regional parties'] });
    }
    case 'brazil': {
      const base = { religion: 'Catholic and Protestant Christianity; Afro-Brazilian and other traditions', economy: 'Mixed economy' };
      if (y < 1822) return monarchy({ ...base, government: 'Portuguese colonial / royal administration', leaderTitle: 'Royal Administrator', legislature: 'Royal council', party: 'Portuguese administration', parties: ['Portuguese administration', 'Local reformers'] });
      if (y < 1889) return monarchy({ ...base, government: 'Constitutional empire', leaderTitle: 'Emperor', legislature: 'General Assembly', court: 'Supreme Court of Justice', party: 'Conservative Party', parties: ['Conservative Party', 'Liberal Party'] });
      if ((y >= 1937 && y < 1945) || (y >= 1964 && y < 1985)) return authoritarian({ ...base, government: y < 1945 ? 'Estado Novo dictatorship' : 'Military dictatorship', leaderTitle: 'President', legislature: y < 1945 ? 'Suspended legislature' : 'National Congress under military rule', court: 'Supreme Federal Court', party: y < 1945 ? 'State administration' : 'Military governing bloc', parties: y < 1945 ? ['State administration'] : ['Government bloc', 'Permitted opposition'] });
      return democracy({ ...base, government: 'Federal presidential republic', leaderTitle: 'President', legislature: 'National Congress', court: 'Supreme Federal Court', termYears: y >= 1994 ? 4 : 5, party: 'Governing coalition', parties: y >= 1980 ? ['Workers’ Party', 'Brazilian Democratic Movement', 'Conservative bloc'] : ['Republican bloc', 'Opposition bloc'], historicalNotes: 'Oligarchic restrictions before 1930 and transitional periods are simplified; the four-year modern presidential term is modeled from the 1994 reform.' });
    }
    case 'mexico': {
      const base = { religion: 'Catholic Christianity; other faiths and secular citizens', economy: 'Mixed economy' };
      if (y < 1821) return monarchy({ ...base, government: 'Spanish colonial administration', leaderTitle: 'Viceroy', legislature: 'Viceregal council', court: 'Royal Audiencia', party: 'Colonial administration', parties: ['Colonial administration', 'Independence movement'] });
      if ((y >= 1822 && y < 1824) || (y >= 1864 && y < 1867)) return monarchy({ ...base, government: 'Empire', leaderTitle: 'Emperor', party: 'Imperial administration', parties: ['Imperial administration', 'Republicans'] });
      if (y >= 1876 && y < 1911) return authoritarian({ ...base, government: 'Authoritarian presidential republic', leaderTitle: 'President', legislature: 'Congress', court: 'Supreme Court', party: 'Porfirian governing bloc', parties: ['Porfirian governing bloc', 'Liberal opposition'] });
      return democracy({ ...base, government: y >= 1929 && y < 2000 ? 'Dominant-party presidential republic' : 'Federal presidential republic', leaderTitle: 'President', legislature: 'Congress of the Union', court: 'Supreme Court', termYears: y >= 1928 ? 6 : 4, party: y >= 1946 ? 'Institutional Revolutionary Party' : y >= 1929 ? 'National Revolutionary Party' : 'Republican bloc', parties: y >= 2014 ? ['Institutional Revolutionary Party', 'National Action Party', 'Morena'] : y >= 1939 ? ['Institutional Revolutionary tradition', 'National Action Party'] : ['Liberal bloc', 'Conservative bloc'], historicalNotes: 'Revolutions, centralist periods and dominant-party competition are simplified. Parties do not imply an actual incumbent.' });
    }
    case 'canada': return democracy({ government: y < 1867 ? 'British colonies' : 'Federal parliamentary monarchy', leaderTitle: y < 1867 ? 'Colonial Administrator' : 'Prime Minister', legislature: y < 1867 ? 'Colonial assemblies' : 'Parliament', court: y < 1875 ? 'Colonial high courts' : 'Supreme Court', termYears: 4, democratic: y >= 1848, economy: 'Mixed economy', religion: 'Christianity; Indigenous traditions and other faiths', party: y < 1867 ? 'Colonial governing bloc' : 'Liberal Party', parties: y < 1867 ? ['Colonial governing bloc', 'Reformers'] : ['Liberal Party', 'Conservative tradition', y >= 1961 ? 'New Democratic Party' : 'Progressive parties'], historicalNotes: 'Federation from 1867. Earlier colonies, Indigenous sovereignty and the evolution of responsible government are simplified; universal suffrage must not be inferred.' });
    case 'australia': return democracy({ government: y < 1901 ? 'British colonies' : 'Federal parliamentary monarchy', leaderTitle: y < 1901 ? 'Colonial Governor' : 'Prime Minister', legislature: y < 1901 ? 'Colonial councils' : 'Federal Parliament', court: y < 1903 ? 'Colonial high courts' : 'High Court', termYears: 3, democratic: y >= 1856, economy: 'Mixed economy', religion: 'Christianity; Aboriginal traditions and other faiths', party: y < 1901 ? 'Colonial governing bloc' : 'Australian Labor Party', parties: y < 1901 ? ['Colonial governing bloc', 'Reformers'] : ['Australian Labor Party', y >= 1944 ? 'Liberal Party' : 'Non-Labor coalition'], historicalNotes: 'Federation from 1901. Colonial boundaries, Indigenous sovereignty and exclusions from voting are simplified.' });
    default: return null;
  }
}

const WEIGHTS = {
  us: [335, 88, -3], uk: [68, 73, -7], france: [68, 70, -3], germany: [84, 72, -2], prussia: [18, 70, 0],
  'east-germany': [17, 56, 5], russia: [145, 84, 8], china: [1410, 85, 12], taiwan: [23, 52, 8],
  japan: [124, 65, 4], india: [1430, 73, 20], turkey: [85, 58, 15], italy: [59, 55, 5], spain: [48, 50, 8],
  brazil: [216, 53, 14], mexico: [128, 46, 14], canada: [40, 48, -1], australia: [27, 47, 1],
};

const undocumented = {
  government: 'Government records unavailable', democratic: false, leaderTitle: 'Leader', legislature: null,
  court: null, termYears: 0, beliefs: B(50, 50, 50, 50),
};

function startingOffice(model, record) {
  if (!record) return null;
  if (!model) return record.historicalLeader ?? null;
  const title = countryNameKey(model.leaderTitle);
  const fits = office => {
    const actual = countryNameKey(office?.title);
    return actual && (actual === title || actual.endsWith(`-${title}`) || actual.startsWith(`${title}-`) ||
      (actual === 'prime-minister' && ['president-of-the-council', 'president-of-the-government'].includes(title)));
  };
  const office = [record.headOfGovernment, record.headOfState].find(fits);
  return office?.name ?? (title === countryNameKey(record.leaderTitle) ? record.historicalLeader : null) ?? null;
}

export function profileFor(region, year) {
  const numericYear = Number(year);
  const y = Number.isFinite(numericYear) ? Math.floor(numericYear) : 2026;
  const { historicalName: name } = typeof region === 'string' ? { historicalName: region } : region;
  const key = resolve(name);
  const weights = WEIGHTS[key] ?? [12, 34, 24];
  const model = institution(key, y);
  const reference = historicalInstitutionsFor(region, y);
  const context = historicalContextFor(name, y);
  const { name: startingName, authority: startingAuthority, source: contextSource, sourceUrl: contextUrl,
    historicalLeader: contextLeader, party: contextParty, ...contextInstitutions } = context ?? {};
  const facts = historicalFactsFor(region, y);
  const community = earlyCommunityFor(region, y);
  const frontier = y < 1825 ? 8 : y < 1850 ? 17 : y < 1882 ? 28 : y < 1914 ? 40 : y < 1946 ? 53 : y < 1970 ? 67 : y < 1991 ? 78 : y < 2010 ? 90 : 98;
  const adoptionLag = y < 1950 ? weights[2] : Math.round(weights[2] / 2);
  const knownTech = TECHNOLOGIES.filter(tech => {
    if (tech.year > y) return false;
    const observed = facts.technology[tech.id]?.[0];
    if (observed !== undefined) return observed <= y;
    return model && tech.year + Math.max(3, adoptionLag) <= y;
  }).map(tech => tech.id);
  const technology = Object.fromEntries(knownTech.filter(id => facts.technology[id]).map(id => [id, facts.technology[id]]));
  const popScale = y < 1850 ? .13 : y < 1900 ? .23 : y < 1950 ? .38 : y < 1980 ? .58 : y < 2000 ? .78 : 1;
  const population = facts.population?.value ?? Math.max(100000, Math.round(weights[0] * 1e6 * popScale));
  const military = Math.round(clamp(weights[1] * (.55 + frontier / 220), 15, 98));
  const income = Math.round((35 + Math.sqrt(population / 100000) * (1 + frontier / 70)) * 100000);
  const base = { ...(model ?? {
    ...undocumented,
    government: reference?.government ?? (community ? 'Aboriginal community governance' : undocumented.government),
    democratic: reference?.democratic ?? false,
    leaderTitle: reference?.leaderTitle ?? (community ? 'Community representative' : undocumented.leaderTitle),
    legislature: reference?.legislature ?? (reference?.democratic ? 'Legislature' : null),
    court: reference?.court ?? null,
    termYears: reference?.democratic ? (reference.termYears ?? 4) : 0,
  }), ...contextInstitutions };
  const record = key === 'us' ? null : historicalPartyFor(name, y, typeof region === 'string' ? undefined : region);
  const party = contextParty ?? (key === 'us' ? base.party : record?.party ?? (community ? 'No state party recorded' : 'Historical party unknown'));
  const partySource = contextParty ? contextSource : key === 'us' ? 'National Archives' : record?.source ?? null;
  const options = [...new Set([party, ...(base.parties ?? ['Reform coalition', 'Traditionalist coalition'])])];
  const economyEvidence = economicSystemFor(name, y);
  const economy = economyEvidence?.name ?? base.economy ?? (y < 1850 || facts.agriculture?.[1] >= 35 ? 'Agrarian economy' : 'Mixed economy');
  const religion = facts.religion?.communities.join(', ') ?? base.religion ?? 'Religious composition unavailable';
  const institutionalRegime = contextInstitutions.government ? null : reference?.institutionalRegime ?? null;
  const historicalLeader = contextInstitutions.leaderTitle ? contextLeader ?? null : startingOffice(model, reference);
  const historicalEvidence = {
    institution: contextSource ?? reference?.institutionSource ?? (model ? 'Curated institutional history' : null),
    institutionYear: context ? y : reference?.institutionYear ?? y,
    institutionUrl: contextSource ? contextUrl ?? null : reference?.institutionSourceUrl ?? null,
    regime: institutionalRegime,
    identity: community,
    party: partySource,
    partyUrl: contextParty ? null : key === 'us' ? 'https://www.archives.gov/research/census/presidents' : record?.sourceUrl ?? null,
    population: facts.population,
    religion: facts.religion,
    civicBeliefs: civicBeliefsFor(region, y),
    economy: economyEvidence,
    agriculture: facts.agriculture ?? null,
    technology,
  };
  const historicalNotes = [
    base.historicalNotes,
    !context && reference?.historicalNotes,
    community && 'The atlas shows a language or community region. Local laws and leadership varied. A single leader is a game role.',
    !community && !historicalEvidence.institution && 'Historical government and office records are unavailable for this atlas region.',
    !partySource && 'Historical starting party unavailable.',
    'Military strength is a game rating. Research includes historical observations and modeled starting technologies.',
  ].filter(Boolean).join(' ');
  return {
    ...base,
    economy, religion, historicalLeader, historicalEvidence,
    ...(startingName ? { startingName, startingAuthority } : {}),
    beliefs: { ...base.beliefs }, party, parties: options, partySource,
    techLevel: Math.round(clamp(frontier - Math.max(0, adoptionLag) / 2, 3, 100)), knownTech,
    population, military, treasury: income * 25, income,
    historicalNotes, verified: Boolean(historicalEvidence.institution),
  };
}
