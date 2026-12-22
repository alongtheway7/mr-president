// One icon set: a 24 px grid, 1.8 px rounded lines, no fills except small dots.
import { color } from './tokens.mjs';

const dot = (x, y, r = 1.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
export const ICONS = {
  // Conditions
  war: '<path d="M5 4l13 13M19 4L6 17M4 14l6 6M20 14l-6 6M5 19l-1.500 1.500M19 19l1.500 1.500"/>',
  plague: '<circle cx="12" cy="12" r="4.500"/><path d="M12 7.500v-4M12 20.500v-4M8.100 9.800 4.600 7.800M19.400 16.200l-3.500-2M8.100 14.200l-3.500 2M19.400 7.800l-3.500 2"/>',
  revolt: '<path d="M12.500 3c.6 4.200 5.500 5.900 5.500 11a6 6 0 0 1-12 0c0-2.900 1.700-4.200 2.400-6.600 1.400.9 2.100 2.200 2.200 3.800C12.200 9 13 6.400 12.500 3z"/>',
  collapsed: '<path d="M4 20h16M6 20V9l4-3v5l3-2 1 4 4-2v9M10 20v-4"/>',
  occupied: '<path d="M6 21V4M6 5h11l-2.500 3.500L17 12H6M3.500 21h5"/>',
  uneasy: '<path d="M3 13c2-3 4-3 6 0s4 3 6 0 4-3 6 0"/><path d="M12 4v3M12 18v2.500"/>',
  thriving: '<path d="M12 21V11M12 12c0-4.500 3-7 8-7 0 4.700-3 7-8 7zM12 16c0-3.500-2.500-5.500-7-5.500 0 3.700 2.500 5.500 7 5.500z"/>',
  proud: '<path d="M3 19a9 9 0 0 1 18 0M6.500 19a5.500 5.500 0 0 1 11 0M10 19a2 2 0 0 1 4 0"/>',
  death: `<path d="M6 11.500a6 6 0 0 1 12 0c0 2.200-1 3.600-2.500 4.500v3h-7v-3C7 15.100 6 13.700 6 11.500zM11 19v-1.500M13.500 19v-1.500"/>${dot(9.700, 11.800, 1.300)}${dot(14.300, 11.800, 1.300)}`,
  temple: '<path d="M4 20h16M5.500 20v-8M18.500 20v-8M9.800 20v-8M14.200 20v-8M4 9.500 12 4l8 5.500z"/>',
  calm: '<circle cx="12" cy="12" r="7.500"/><path d="M8.500 13.500c2 1.700 5 1.700 7 0"/>',
  // Events
  vote: '<path d="M4 12h16v8H4zM8.500 12V4h7v8M8 16h8"/>',
  crown: '<path d="M4 18h16M4.500 15 3.500 7l5 3.500L12 5l3.500 5.500 5-3.500-1 8z"/>',
  law: '<path d="M12 4v16M8 20h8M5 7h14M5 7l-2.500 6a3 3 0 0 0 5 0zM19 7l-2.500 6a3 3 0 0 0 5 0z"/>',
  faith: '<path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 4v5.500M4.800 8.500l3 3M19.200 8.500l-3 3"/>',
  pact: '<path d="M8.500 12.500 12 9l3 3a1.800 1.800 0 0 1-2.500 2.500L11 13M3 8l4-2 5 2 5-2 4 2v7l-3 1-4 3.500a2 2 0 0 1-2.800 0L6 15l-3-1z"/>',
  quake: '<path d="M3 13h3.500L9 6l4 13 2.700-8 1.500 2H21"/>',
  storm: '<path d="M12 12a2.500 2.500 0 1 0 2.500 2.500C14.500 9 6 8.500 6 14.500M12 12c0-5 8-5 7.500 1.500M6 14.500C6 20 13 21.500 17 18.500M19.500 13.500C19 5.500 9 3.500 5.500 8"/>',
  market: '<path d="M4 20V5M4 20h16M7.500 15l3.500-4 3 2.500L20 7M16 7h4v4"/>',
  art: '<path d="M12 3.500l2.200 5.300 5.800.5-4.400 3.700 1.400 5.600L12 15.600 7 18.600l1.400-5.600L4 9.300l5.800-.5z"/>',
  idea: '<path d="M9 17.500h6M10 20.500h4M8.500 14.500a6 6 0 1 1 7 0V17h-7z"/>',
  world: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/>',
  strange: `<path d="M3 15c2.500 2 15.500 2 18 0-1-2-3-3-5-3.300M8 11.700C6 12 4 13 3 15M8 12.500a4 4 0 0 1 8 0"/>${dot(8, 19.500)}${dot(12, 20.500)}${dot(16, 19.500)}`,
  victory: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 5.500H4.500c0 3 1.500 4.500 3.700 4.700M16 5.500h3.500c0 3-1.500 4.500-3.700 4.700M12 13v4M8.500 20h7M10 17h4v3h-4z"/>',
  whisper: `${dot(5.500, 12, 1.500)}<path d="M10 8.200a6 6 0 0 1 0 7.600M14 5a10.500 10.500 0 0 1 0 14"/>`,
  ward: '<path d="M12 3l7.500 2.800v5.400c0 4.800-3 8-7.500 9.800-4.500-1.800-7.500-5-7.500-9.800V5.800z"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.300 4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z"/>',
  drought: '<circle cx="12" cy="8" r="3.500"/><path d="M12 1.800v.7M5.800 8h.7M17.500 8h.7M7.600 3.600l.5.5M16.400 3.600l-.5.5M3 17h5l2 3 2-3 2 3 2-3h5"/>',
  clash: '<path d="M4 12h5M20 12h-5M12 3l-1.500 5 3 1.500L11 14l2 2-1 5"/>',
  sickness: '<path d="M10 14.500V5a2 2 0 1 1 4 0v9.500a4 4 0 1 1-4 0zM12 10v7"/>',
  hand: '<path d="M7 12V6.500a1.500 1.500 0 0 1 3 0V11M10 10V4.500a1.500 1.500 0 0 1 3 0V11M13 10.500V6a1.500 1.500 0 0 1 3 0v6M16 10a1.500 1.500 0 0 1 3 0v4c0 4-2.500 7-6.500 7-3.500 0-5-1.800-6.500-4.500L4.500 13.500a1.500 1.500 0 0 1 2.500-1.500z"/>',
  sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', mute: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>',
  pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="M7 4.500v15l12-7.500z"/>',
  pride: '<path d="M3 19a9 9 0 0 1 18 0M6.500 19a5.500 5.500 0 0 1 11 0M10 19a2 2 0 0 1 4 0"/>',
  build: '<path d="M4 20V10l5-3v13M9 20h11V4l-6 3v13M17 9v.01M17 13v.01M17 17v.01"/>',
  // Interface
  watch: '<path d="M2.500 14c3.200-6 6.400-8.500 9.500-8.500s6.300 2.500 9.500 8.500"/><circle cx="12" cy="14.500" r="3.500"/>',
  country: '<path d="M12 21s-6.500-6-6.500-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.300"/>',
  history: '<path d="M4.500 8.500A8.500 8.500 0 1 1 3.500 13M4 4v4.500h4.500M12 7.500V12l3 2"/>',
  office: '<path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6M4 20h16"/>',
  search: '<circle cx="10.500" cy="10.500" r="6"/><path d="M15 15l5 5"/>',
  layers: '<path d="M12 4l9 5-9 5-9-5zM4.500 13l7.500 4.200 7.500-4.200"/>',
  star: '<path d="M12 4l2.400 5 5.600.8-4 3.900.9 5.500-4.900-2.600-4.900 2.600.9-5.500-4-3.900 5.600-.8z"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', home: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', next: '<path d="M4 12h15M13 6l6 6-6 6"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  tension: '<path d="M4 17a8.500 8.500 0 1 1 16 0M12 14l4-5"/>' + dot(12, 14.500, 1.600), spark: '<path d="M13.500 2.500 5 14h6l-1 7.500L19 10h-6.500z"/>',
  person: '<circle cx="12" cy="8" r="3.800"/><path d="M4.500 20.500c.8-4.500 3.700-6.500 7.500-6.500s6.700 2 7.500 6.500"/>',
};

const KINDS = {
  war: 'war', battle: 'war', victory: 'victory', diplomacy: 'pact', election: 'vote', government: 'crown', politics: 'person', reform: 'law', law: 'law', impeachment: 'law',
  revolution: 'revolt', disaster: 'quake', health: 'plague', faith: 'faith', culture: 'art', economy: 'market', research: 'idea', construction: 'build', strange: 'strange', murmur: 'watch',
  world: 'world', announcement: 'world', season: 'world', divine: 'hand', borders: 'layers', era: 'history',
};
const TYPES = {
  'pride-spreads': 'pride', gayest: 'pride', pushback: 'revolt', plague: 'plague', movement: 'law', heirs: 'crown', tsunami: 'storm', 'great-frost': 'storm', heatwave: 'drought', locusts: 'drought', 'great-fire': 'revolt', 'silent-spring': 'sickness', rescue: 'heart', 'spy-ring': 'watch', 'river-dispute': 'clash', jealous: 'clash', 'great-hatred': 'clash', 'civil-war': 'revolt', separatists: 'revolt', 'general-strike': 'revolt',
  'calm-succession': 'crown', 'power-struggle': 'crown', 'snap-election': 'vote', 'martyr-rises': 'faith',
  storm: 'storm', 'great-storm': 'storm', flood: 'storm', drought: 'faith', pride: 'pride', protest: 'revolt', crackdown: 'revolt', uprising: 'revolt', 'bread-riot': 'revolt',
  rebuilt: 'build', 'leader-ill': 'person', 'leader-dies': 'person', 'leader-recovers': 'person', boom: 'thriving', wildfire: 'revolt', pandemic: 'plague', depression: 'market', world_war: 'war',
};
const TINTS = {
  war: color.war, battle: color.war, victory: color.war, health: color.plague, borders: color.light, era: color.light, divine: color.light, revolution: color.revolt, politics: color.revolt, disaster: color.uneasy, faith: color.faith,
  economy: color.thriving, culture: color.thriving, construction: color.thriving, research: color.thriving, strange: color.strange,
};
export const iconFor = (kind, type) => TYPES[type] ?? KINDS[kind] ?? 'world';
// Bad news about money is not shown in the colour of thriving.
const GAY = new Set(['pride', 'pride-spreads', 'gayest', 'proud', 'rainbow']);
const SOUR = new Set(['layoffs', 'crash', 'bank-run', 'strike', 'panic']);
export const tintFor = (kind, type) => GAY.has(type) ? color.proud : SOUR.has(type) ? color.alert : TINTS[kind] ?? color.mist;
export const conditionTint = id => color[id] ?? color.mist;

export const icon = (name, extra = '') => `<svg class="i${extra ? ` ${extra}` : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.world}</svg>`;
export const mark = size => `<svg class="mark" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><path class="mark-lid" d="M5 39C14 21 23 13 32 13s18 8 27 26" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path class="mark-moon" d="M42.500 31.500A13 13 0 1 1 30 27a11 11 0 0 0 12.500 4.500z" fill="currentColor"/></svg>`;
