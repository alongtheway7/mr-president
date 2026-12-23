// The traits that steer a leader's choices, and invented leaders for countries where no real person is on record (./people.mjs).
import { pick, stream } from './seeded.mjs';

export const TRAITS = Object.freeze({
  warlike: { name: 'Warlike', mood: 0, standing: 1, stability: -2 },
  pious: { name: 'Pious', mood: 1, standing: 2, stability: 2 },
  corrupt: { name: 'Corrupt', mood: -4, standing: -7, stability: -7 },
  reformer: { name: 'Reformer', mood: 3, standing: 3, stability: 2 },
  paranoid: { name: 'Paranoid', mood: -4, standing: -5, stability: -5 },
  beloved: { name: 'Beloved', mood: 6, standing: 11, stability: 8 },
  reckless: { name: 'Reckless', mood: -1, standing: 0, stability: -4 },
  frail: { name: 'Frail', mood: 0, standing: 0, stability: -1 },
  shrewd: { name: 'Shrewd', mood: 0, standing: 2, stability: 2 },
  stubborn: { name: 'Stubborn', mood: -1, standing: 0, stability: 1 },
  charming: { name: 'Charming', mood: 2, standing: 5, stability: 1 },
});
const OPPOSED = [['corrupt', 'beloved'], ['corrupt', 'reformer'], ['paranoid', 'beloved']];

const split = text => text.split(' ');
const NAMES = {
  'North America': [split('Avery Morgan Casey Ellis Rowan Harper Quinn Blake Logan Reese Jordan Taylor Dana Frances Marion Sidney'),
    split('Whitlock Ferris Holloway Tremblay Prescott Gagnon Langford Mercer Ashby Colburn Rourke Delacroix Winslow Hargrove Bouchard Sterling')],
  'Latin America': [split('Lucía Mateo Valentina Joaquín Camila Emilio Renata Tomás Inés Rafael Paloma Andrés Beatriz Thiago Marisol Gael'),
    split('Arrieta Montoya Quiroga Vasconcelos Ibarra Salcedo Peralta Figueroa Zamora Carvalho Olmedo Bustamante Cisneros Teixeira Luna Robledo')],
  Europe: [split('Anneliese Matthias Ingrid Lucien Klara Stefan Elena Henrik Margit Piotr Sofia Anton Greta Marek Celeste Oskar'),
    split('Lindqvist Baumgart Moreau Kowalczyk Varga Santoro Novotny Aldén Petrov Vermeer Hallas Ferrante Dragan Castellan Reinholt Jansen')],
  'Middle East': [split('Layla Karim Yasmin Tariq Nadia Farid Samira Hadi Rania Omid Dalia Selim Zahra Idris Mina Kemal'),
    split('Haddad Rahmani Al-Masri Demir Khoury Benali Tehrani Nasser Yilmaz Bouzid Darwish Safavi Mansour Aydin Zeroual Qasim')],
  Africa: [split('Amara Kwame Zainab Tendai Adaeze Sekou Naledi Jabari Fatou Chidi Makena Themba Awa Kofi Imani Desta'),
    split('Okonjo Diallo Mensah Ndlovu Abebe Kamau Traoré Mwangi Osei Banda Keita Moyo Tshisola Bekele Sesay Nkemelu')],
  'South Asia': [split('Anjali Rohan Priya Arjun Nusrat Vikram Meera Imran Kavita Sanjay Tara Dev Ayesha Nikhil Leela Farhan'),
    split('Chaudhry Rao Perera Banerjee Thapa Malik Iyer Rahman Deshmukh Karzai Gurung Siddiqui Menon Wickram Bhandari Joshi')],
  'East Asia': [split('Mei Hiro Linh Jun Suda Bayu Hana Minh Ploy Wei Sora Thant Citra Kenji Yuna Rizal'),
    split('Tanaka Zhao Nguyen Suwan Hartono Kwon Lim Sato Pham Reyes Aung Liang Moriyama Santoso Bautista Chanda')],
  Steppe: [split('Aigerim Timur Darya Nursultana Alexei Gulnara Bolat Vera Ruslan Altan Zarina Mikhail Saule Davit Oyun Farhod'),
    split('Volkov Akhmetov Sultanov Orlova Batbayar Karimov Morozov Zhaksy Petrosyan Rakhimov Sokolov Ganbold Nazarov Beridze Lebedev Tursun')],
  Oceania: [split('Leilani Tama Moana Sione Mere Kai Talia Manu Ruby Tevita Isla Nikau Sina Lachlan Vai Aroha'),
    split('Tupou Marlowe Faleolo Ngata Kerrigan Waqa Taumata Hollis Leota Parata Kaipo Drummond Vakatini Rangi Somare Whitford')],
};

// Broad parts of the world, by map centre.
export function regionOf(nation) {
  const [lon, lat] = nation?.centroid?.every?.(Number.isFinite) ? nation.centroid : [10, 48];
  if ((lon > 130 && lat < 0) || (lon > 155 && lat < 20) || (lon < -130 && lat < 15)) return 'Oceania';
  if (lon < -30) return lat >= 25 ? 'North America' : 'Latin America';
  if (lon >= 26 && lon < 45 && lat >= 36 && lat < 42) return 'Middle East';
  if (lat >= 36 && lon < 44) return 'Europe';
  if ((lat >= 50 && lon >= 44) || (lon >= 43 && lon < 75 && lat >= 36) || (lat >= 44 && lon < 115)) return 'Steppe';
  if (lat >= 12 && lon >= 42 && lon < 60) return 'Middle East';
  if (lat >= 20 && lon < 60) return 'Middle East';
  if (lon < 60) return 'Africa';
  if (lon < 92 && lat < 37) return 'South Asia';
  return 'East Asia';
}

// Filled in by ./people.mjs, which only the server loads: the record of real people is too large to send to a browser.
export const REAL = { seat: () => false, isSpared: () => false, callable: () => [], callUp: () => false };

export const REGIONS = Object.keys(NAMES);

export function inventLeader(nation, key) {
  const next = stream(`leader:${key}`);
  const [first, last] = NAMES[regionOf(nation)];
  let name = `${pick(first, next())} ${pick(last, next())}`;
  if (name === nation.leader) name = `${pick(first, next())} ${last[(last.indexOf(name.split(' ').at(-1)) + 1) % last.length]}`;
  return name;
}

export function inventTraits(key) {
  const next = stream(`traits:${key}`);
  const ids = Object.keys(TRAITS);
  const first = pick(ids, next());
  const others = ids.filter(id => id !== first && !OPPOSED.some(pair => pair.includes(first) && pair.includes(id)));
  return [first, pick(others, next())];
}

export const hasTrait = (nation, trait) => Boolean(nation?.life?.traits?.includes(trait));
export const traitSum = (nation, key) => (nation?.life?.traits ?? []).reduce((sum, id) => sum + (TRAITS[id]?.[key] ?? 0), 0);
