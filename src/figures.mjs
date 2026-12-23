// Famous people who are not heads of government. They turn up in the news of their country while they are active, and
// some of them can be drawn into politics.
//
// Each line: name | country code | born-died | field | "runs" if they may stand for office without being asked
// Codes are the ones in leaders-record.json. Anyone without a second year is alive, and is only ever given harmless news.
const LINES = `
Elon Musk|USA|1971-|industry|runs
Taylor Swift|USA|1989-|music
Oprah Winfrey|USA|1954-|screen|runs
Dwayne Johnson|USA|1972-|screen|runs
Beyoncé|USA|1981-|music
Bill Gates|USA|1955-|industry
Jeff Bezos|USA|1964-|industry
Mark Zuckerberg|USA|1984-|industry
Tim Cook|USA|1960-|industry
Sam Altman|USA|1985-|industry
Jensen Huang|USA|1963-|industry
Mark Cuban|USA|1958-|industry|runs
Arnold Schwarzenegger|USA|1947-|screen|runs
George Clooney|USA|1961-|screen|runs
Tom Hanks|USA|1956-|screen
Steven Spielberg|USA|1946-|screen
Kim Kardashian|USA|1980-|screen
Kanye West|USA|1977-|music|runs
Lady Gaga|USA|1986-|music
Dolly Parton|USA|1946-|music|runs
Bob Dylan|USA|1941-|music
LeBron James|USA|1984-|sport
Serena Williams|USA|1981-|sport
Michael Jordan|USA|1963-|sport
Simone Biles|USA|1997-|sport
MrBeast|USA|1998-|screen|runs
Joe Rogan|USA|1967-|screen
Stephen King|USA|1947-|letters
Neil deGrasse Tyson|USA|1958-|science
Alexandria Ocasio-Cortez|USA|1989-|cause|runs
Bernie Sanders|USA|1941-|cause|runs
Pete Buttigieg|USA|1982-|cause|runs
Gavin Newsom|USA|1967-|cause|runs
JD Vance|USA|1984-|cause|runs
Marco Rubio|USA|1971-|cause|runs
Michelle Obama|USA|1964-|cause|runs
Steve Jobs|USA|1955-2011|industry
Neil Armstrong|USA|1930-2012|science
Martin Luther King Jr.|USA|1929-1968|cause|runs
Muhammad Ali|USA|1942-2016|sport
Elvis Presley|USA|1935-1977|music
Marilyn Monroe|USA|1926-1962|screen
Michael Jackson|USA|1958-2009|music
Walt Disney|USA|1901-1966|screen
Albert Einstein|USA|1879-1955|science
Robert Oppenheimer|USA|1904-1967|science
Rosa Parks|USA|1913-2005|cause
Eleanor Roosevelt|USA|1884-1962|cause|runs
Louis Armstrong|USA|1901-1971|music
Ernest Hemingway|USA|1899-1961|letters
Amelia Earhart|USA|1897-1937|science
Babe Ruth|USA|1895-1948|sport
Henry Ford|USA|1863-1947|industry|runs
Orville Wright|USA|1871-1948|science
Harry Houdini|USA|1874-1926|screen
Thomas Edison|USA|1847-1931|industry
Mark Twain|USA|1835-1910|letters
Nikola Tesla|USA|1856-1943|science
Susan B. Anthony|USA|1820-1906|cause
Frederick Douglass|USA|1818-1895|cause|runs
Harriet Tubman|USA|1822-1913|cause
P. T. Barnum|USA|1810-1891|screen|runs
Edgar Allan Poe|USA|1809-1849|letters
David Beckham|GBR|1975-|sport
Adele|GBR|1988-|music
Paul McCartney|GBR|1942-|music
Elton John|GBR|1947-|music
J. K. Rowling|GBR|1965-|letters
David Attenborough|GBR|1926-|science
Ed Sheeran|GBR|1991-|music
Lewis Hamilton|GBR|1985-|sport
Emma Watson|GBR|1990-|screen
Richard Branson|GBR|1950-|industry
Nigel Farage|GBR|1964-|cause|runs
Angela Rayner|GBR|1980-|cause|runs
Kemi Badenoch|GBR|1980-|cause|runs
Stephen Hawking|GBR|1942-2018|science
David Bowie|GBR|1947-2016|music
John Lennon|GBR|1940-1980|music
Freddie Mercury|GBR|1946-1991|music
Alan Turing|GBR|1912-1954|science
Agatha Christie|GBR|1890-1976|letters
Charlie Chaplin|GBR|1889-1977|screen
Virginia Woolf|GBR|1882-1941|letters
Emmeline Pankhurst|GBR|1858-1928|cause
Arthur Conan Doyle|GBR|1859-1930|letters
Florence Nightingale|GBR|1820-1910|cause
Charles Darwin|GBR|1809-1882|science
Charles Dickens|GBR|1812-1870|letters
Ada Lovelace|GBR|1815-1852|science
Isambard Kingdom Brunel|GBR|1806-1859|industry
Jane Austen|GBR|1775-1817|letters
Bono|IRL|1960-|music
Conor McGregor|IRL|1988-|sport
Oscar Wilde|IRL|1854-1900|letters
Kylian Mbappé|FRA|1998-|sport
Zinedine Zidane|FRA|1972-|sport
Bernard Arnault|FRA|1949-|industry
Jordan Bardella|FRA|1995-|cause|runs
Marine Le Pen|FRA|1968-|cause|runs
Jean-Luc Mélenchon|FRA|1951-|cause|runs
Édith Piaf|FRA|1915-1963|music
Coco Chanel|FRA|1883-1971|art
Simone de Beauvoir|FRA|1908-1986|letters
Marie Curie|FRA|1867-1934|science
Claude Monet|FRA|1840-1926|art
Gustave Eiffel|FRA|1832-1923|industry
Louis Pasteur|FRA|1822-1895|science
Jules Verne|FRA|1828-1905|letters
Victor Hugo|FRA|1802-1885|letters|runs
Sarah Bernhardt|FRA|1844-1923|screen
Toni Kroos|DEU|1990-|sport
Hans Zimmer|DEU|1957-|music
Robert Habeck|DEU|1969-|cause|runs
Alice Weidel|DEU|1979-|cause|runs
Marlene Dietrich|DEU|1901-1992|screen
Bertolt Brecht|DEU|1898-1956|letters
Thomas Mann|DEU|1875-1955|letters
Karl Benz|DEU|1844-1929|industry
Karl Marx|PRU|1818-1883|letters
Alexander von Humboldt|PRU|1769-1859|science
Clara Schumann|SXN|1819-1896|music
Ludwig van Beethoven|AUE|1770-1827|music
Sigmund Freud|AUH|1856-1939|science
Gustav Klimt|AUH|1862-1918|art
Hedy Lamarr|AUT|1914-2000|screen
Roger Federer|CHE|1981-|sport
Gianluigi Buffon|ITA|1978-|sport
Andrea Bocelli|ITA|1958-|music
Elly Schlein|ITA|1985-|cause|runs
Sophia Loren|ITA|1934-|screen
Federico Fellini|ITA|1920-1993|screen
Enzo Ferrari|ITA|1898-1988|industry
Maria Montessori|ITA|1870-1952|science
Guglielmo Marconi|ITA|1874-1937|industry
Giuseppe Verdi|ITA|1813-1901|music
Rafael Nadal|ESP|1986-|sport
Rosalía|ESP|1992-|music
Penélope Cruz|ESP|1974-|screen
Pablo Picasso|ESP|1881-1973|art
Salvador Dalí|ESP|1904-1989|art
Federico García Lorca|ESP|1898-1936|letters
Cristiano Ronaldo|PRT|1985-|sport
Fernando Pessoa|PRT|1888-1935|letters
Erling Haaland|NOR|2000-|sport
Edvard Munch|NOR|1863-1944|art
Roald Amundsen|NOR|1872-1928|science
Greta Thunberg|SWE|2003-|cause|runs
Zlatan Ibrahimović|SWE|1981-|sport
Alfred Nobel|SWE|1833-1896|industry
Astrid Lindgren|SWE|1907-2002|letters
Björk|ISL|1965-|music
Hans Christian Andersen|DNK|1805-1875|letters
Niels Bohr|DNK|1885-1962|science
Linus Torvalds|FIN|1969-|science
Tove Jansson|FIN|1914-2001|letters
Max Verstappen|NLD|1997-|sport
Vincent van Gogh|NLD|1853-1890|art
Robert Lewandowski|POL|1988-|sport
Olga Tokarczuk|POL|1962-|letters
Iga Świątek|POL|2001-|sport
Novak Djokovic|SRB|1987-|sport
Luka Modrić|HRV|1985-|sport
Franz Liszt|HUN|1811-1886|music
Giannis Antetokounmpo|GRC|1994-|sport
Maria Callas|GRC|1923-1977|music
Vitali Klitschko|UKR|1971-|sport|runs
Valerii Zaluzhnyi|UKR|1973-|cause|runs
Garry Kasparov|RUS|1963-|sport|runs
Leo Tolstoy|RUS|1828-1910|letters
Fyodor Dostoevsky|RUS|1821-1881|letters
Pyotr Ilyich Tchaikovsky|RUS|1840-1893|music
Yuri Gagarin|SUN|1934-1968|science
Valentina Tereshkova|SUN|1937-|science
Dmitri Shostakovich|SUN|1906-1975|music
Andrei Sakharov|SUN|1921-1989|science|runs
Orhan Pamuk|TUR|1952-|letters
Ekrem İmamoğlu|TUR|1971-|cause|runs
Mohamed Salah|EGY|1992-|sport
Umm Kulthum|EGY|1904-1975|music
Naguib Mahfouz|EGY|1911-2006|letters
Gal Gadot|ISR|1985-|screen
Fairuz|LBN|1934-|music
Malala Yousafzai|PAK|1997-|cause|runs
Shah Rukh Khan|IND|1965-|screen
Virat Kohli|IND|1988-|sport
Priyanka Chopra|IND|1982-|screen
Rahul Gandhi|IND|1970-|cause|runs
A. R. Rahman|IND|1967-|music
Mahatma Gandhi|IND|1869-1948|cause
Rabindranath Tagore|IND|1861-1941|letters
Mother Teresa|IND|1910-1997|cause
B. R. Ambedkar|IND|1891-1956|cause|runs
Muhammad Yunus|BGD|1940-|cause|runs
Jackie Chan|HKG|1954-|screen
Bruce Lee|HKG|1940-1973|screen
Jack Ma|CHN|1964-|industry
Yao Ming|CHN|1980-|sport
Lu Xun|CHN|1881-1936|letters
Tu Youyou|CHN|1930-|science
Shohei Ohtani|JPN|1994-|sport
Hayao Miyazaki|JPN|1941-|screen
Haruki Murakami|JPN|1949-|letters
Naomi Osaka|JPN|1997-|sport
Shigeru Miyamoto|JPN|1952-|industry
Akira Kurosawa|JPN|1910-1998|screen
Katsushika Hokusai|JPN|1760-1849|art
Jungkook|KOR|1997-|music
Bong Joon-ho|KOR|1969-|screen
Son Heung-min|KOR|1992-|sport
Manny Pacquiao|PHL|1978-|sport|runs
Lisa|THA|1997-|music
Michelle Yeoh|MYS|1962-|screen
Celine Dion|CAN|1968-|music
Drake|CAN|1986-|music
Ryan Reynolds|CAN|1976-|screen
Justin Bieber|CAN|1994-|music
Pierre Poilievre|CAN|1979-|cause|runs
Margaret Atwood|CAN|1939-|letters
Terry Fox|CAN|1958-1981|cause
Margot Robbie|AUS|1990-|screen
Hugh Jackman|AUS|1968-|screen
Kylie Minogue|AUS|1968-|music
Peter Jackson|NZL|1961-|screen
Jacinda Ardern|NZL|1980-|cause|runs
Edmund Hillary|NZL|1919-2008|sport
Shakira|COL|1977-|music
Gabriel García Márquez|COL|1927-2014|letters
Lionel Messi|ARG|1987-|sport
Diego Maradona|ARG|1960-2020|sport
Eva Perón|ARG|1919-1952|cause|runs
Jorge Luis Borges|ARG|1899-1986|letters
Neymar|BRA|1992-|sport
Anitta|BRA|1993-|music
Pelé|BRA|1940-2022|sport
Oscar Niemeyer|BRA|1907-2012|art
Salma Hayek|MEX|1966-|screen
Guillermo del Toro|MEX|1964-|screen
Canelo Álvarez|MEX|1990-|sport
Frida Kahlo|MEX|1907-1954|art
Diego Rivera|MEX|1886-1957|art
Isabel Allende|CHL|1942-|letters
Pablo Neruda|CHL|1904-1973|letters|runs
María Corina Machado|VEN|1967-|cause|runs
Mario Vargas Llosa|PER|1936-2025|letters|runs
Luis Suárez|URY|1987-|sport
Bad Bunny|PRI|1994-|music
Usain Bolt|JAM|1986-|sport
Bob Marley|JAM|1945-1981|music
Rihanna|BRB|1988-|music
Celia Cruz|CUB|1925-2003|music
Trevor Noah|ZAF|1984-|screen
Charlize Theron|ZAF|1975-|screen
Desmond Tutu|ZAF|1931-2021|cause
Miriam Makeba|ZAF|1932-2008|music
Burna Boy|NGA|1991-|music
Chimamanda Ngozi Adichie|NGA|1977-|letters
Aliko Dangote|NGA|1957-|industry
Fela Kuti|NGA|1938-1997|music|runs
Peter Obi|NGA|1961-|cause|runs
Eliud Kipchoge|KEN|1984-|sport
Wangari Maathai|KEN|1940-2011|cause|runs
Didier Drogba|CIV|1978-|sport
Sadio Mané|SEN|1992-|sport
Youssou N'Dour|SEN|1959-|music|runs
Samuel Eto'o|CMR|1981-|sport
Haile Gebrselassie|ETH|1973-|sport
Bobi Wine|UGA|1982-|music|runs
George Weah|LBR|1966-|sport|runs
Angélique Kidjo|BEN|1960-|music
Asghar Farhadi|IRN|1972-|screen
Zaha Hadid|IRQ|1950-2016|art
`;

export const FIELDS = {
  industry: ['A name in business', [
    (p, city, land) => `${p} unveils a machine in ${city} that nobody asked for and everybody wants.`,
    (p, city, land) => `${p} promises ${land} a factory. Three towns are already fighting over it.`,
    (p, city, land) => `${p} sleeps on the workshop floor in ${city}, and by morning there is something new.`], { prosperity: 4 }],
  music: ['A voice everyone knows', [
    (p, city, land) => `${p} sings in ${city}, and people stand on rooftops outside to hear it.`,
    (p, city, land) => `A new song by ${p} is in every window of ${land}.`], { happiness: 5 }],
  screen: ['A face everyone knows', [
    (p, city, land) => `The queue to see ${p} in ${city} goes around the block twice.`,
    (p, city, land) => `${p} makes the whole of ${land} laugh on the same evening.`], { happiness: 4 }],
  sport: ['A champion', [
    (p, city, land) => `${p} wins, and ${city} does not go to bed.`,
    (p, city, land) => `Every child in ${land} wants to be ${p} this week.`], { happiness: 5, stability: 1 }],
  science: ['A great mind', [
    (p, city, land) => `${p} presents new work in ${city}. The newspapers run out of capital letters.`,
    (p, city, land) => `${p} explains the universe to a full hall in ${city}, with chalk.`], { prosperity: 2, happiness: 2 }],
  letters: ['A pen people wait for', [
    (p, city, land) => `A new book by ${p} sells out in ${city} before lunch.`,
    (p, city, land) => `Half of ${land} is reading ${p}, and the other half is pretending to.`], { happiness: 3 }],
  art: ['An artist', [
    (p, city, land) => `${p} shows new work in ${city}. Nobody agrees about it, and everybody goes.`], { happiness: 3 }],
  cause: ['A voice for a cause', [
    (p, city, land) => `${p} speaks in ${city}, and the crowd walks home taller.`,
    (p, city, land) => `${p} crosses ${land} by train, and there are people at every station.`], { happiness: 2, stability: 1 }],
};

export const FIGURES = LINES.trim().split('\n').map(line => {
  const [name, code, life, field, runs] = line.split('|');
  const [born, died] = life.split('-').map(Number);
  return { name, code, born, died: died || 0, field, runs: runs === 'runs' };
});
