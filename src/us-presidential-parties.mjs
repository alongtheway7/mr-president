const FEDERALIST = 'Federalist Party';
const DEMOCRATIC_REPUBLICAN = 'Democratic-Republican Party';
const NATIONAL_REPUBLICAN = 'National Republican Party';
const DEMOCRATIC = 'Democratic Party';
const WHIG = 'Whig Party';
const REPUBLICAN = 'Republican Party';
const UNAFFILIATED = 'Unaffiliated';

// Each boundary is the first January 1 with this party in the presidency.
// Inaugurations later in a year affect the following January 1 start.
const STARTING_PARTIES = [
  [1800, FEDERALIST],          // John Adams
  [1802, DEMOCRATIC_REPUBLICAN], // Jefferson, Madison, Monroe
  [1826, NATIONAL_REPUBLICAN], // John Quincy Adams and the Adams–Clay faction
  [1830, DEMOCRATIC],          // Jackson, Van Buren
  [1842, UNAFFILIATED],        // Tyler after his expulsion from the Whigs in 1841
  [1846, DEMOCRATIC],          // Polk
  [1850, WHIG],                // Taylor, Fillmore
  [1854, DEMOCRATIC],          // Pierce, Buchanan
  [1862, REPUBLICAN],          // Lincoln, including January 1 before his Union-ticket second term
  [1866, DEMOCRATIC],          // Andrew Johnson, who succeeded Lincoln on the National Union ticket
  [1870, REPUBLICAN],          // Grant, Hayes, Garfield, Arthur
  [1886, DEMOCRATIC],          // Cleveland's first term
  [1890, REPUBLICAN],          // Benjamin Harrison
  [1894, DEMOCRATIC],          // Cleveland's second term
  [1898, REPUBLICAN],          // McKinley, Theodore Roosevelt, Taft
  [1914, DEMOCRATIC],          // Wilson
  [1922, REPUBLICAN],          // Harding, Coolidge, Hoover
  [1934, DEMOCRATIC],          // Franklin Roosevelt, Truman
  [1954, REPUBLICAN],          // Eisenhower
  [1962, DEMOCRATIC],          // Kennedy, Lyndon Johnson
  [1970, REPUBLICAN],          // Nixon, Ford
  [1978, DEMOCRATIC],          // Carter
  [1982, REPUBLICAN],          // Reagan, George H. W. Bush
  [1994, DEMOCRATIC],          // Clinton
  [2002, REPUBLICAN],          // George W. Bush
  [2010, DEMOCRATIC],          // Obama
  [2018, REPUBLICAN],          // Trump's first term
  [2022, DEMOCRATIC],          // Biden
  [2026, REPUBLICAN],          // Trump's second term
];

const SCENARIO_PARTIES = [
  [1800, [DEMOCRATIC_REPUBLICAN, FEDERALIST]],
  [1825, [NATIONAL_REPUBLICAN, 'Jacksonian faction']],
  [1829, [DEMOCRATIC, NATIONAL_REPUBLICAN]],
  [1834, [DEMOCRATIC, WHIG]],
  [1855, [DEMOCRATIC, WHIG, REPUBLICAN]],
  [1856, [DEMOCRATIC, REPUBLICAN]],
];

export function usPresidentialParties(year) {
  const party = (STARTING_PARTIES.findLast(([firstYear]) => year >= firstYear) || STARTING_PARTIES[0])[1];
  const rivals = (SCENARIO_PARTIES.findLast(([firstYear]) => year >= firstYear) || SCENARIO_PARTIES[0])[1];
  const parties = [...new Set([party, ...rivals])];
  const context = year >= 1826 && year <= 1829
    ? 'The National Republican label represents John Quincy Adams’s faction as it split from the Democratic-Republicans.'
    : year >= 1866 && year <= 1869
      ? 'Andrew Johnson was a Democrat who took office after being elected vice president on the National Union ticket.'
      : '';
  return { party, parties, context };
}
