// What nations can discover. Kept apart from ./profiles.mjs, whose historical tables are too large for a browser.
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
