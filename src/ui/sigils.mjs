// Each god's own sign. It gains a ring with every rank, so that power can be seen.
import { RANKS } from '../watcher/levels.mjs';
import { hues } from './tokens.mjs';

const SHAPES = {
  eclipse: '<circle cx="24" cy="24" r="8"/><path d="M24 16a8 8 0 0 1 0 16 11 11 0 0 0 0-16z" fill="currentColor"/>',
  thorn: '<path d="M24 13v22M24 20l-7-5M24 26l7-5M24 32l-7-5"/>',
  wave: '<path d="M13 21c4-5 7-5 11 0s7 5 11 0M13 28c4-5 7-5 11 0s7 5 11 0"/>',
  flame: '<path d="M24.500 13c.7 5 7 7 7 13a7.500 7.500 0 0 1-15 0c0-4 2.500-5.500 3.400-8.500 1.800 1 2.700 2.800 2.800 5 1.600-2 2.400-5 1.800-9.500z"/>',
  key: '<circle cx="24" cy="18" r="4.500"/><path d="M24 22.500V35M24 30h4M24 34h5"/>',
  feather: '<path d="M16 34c1-11 7-18 17-20 0 9-5 15-14 16M16 34l10-12"/>',
  // The rivals'
  korrin: '<path d="M24 12l4 9 8 1-6 6 2 8-8-4-8 4 2-8-6-6 8-1z"/>', vesna: '<path d="M24 35V22M24 22c0-5 3-8 9-8 0 5-3 8-9 8zM24 28c0-4-3-6-8-6 0 4 3 6 8 6z"/>',
  ilvane: '<path d="M13 24c4-6 7-8 11-8s7 2 11 8c-4 6-7 8-11 8s-7-2-11-8z"/><circle cx="24" cy="24" r="3" fill="currentColor"/>',
  morwen: '<path d="M18 13h12M18 35h12M19 13c0 6 10 8 10 11s-10 5-10 11M29 13c0 6-10 8-10 11s10 5 10 11"/>',
};
export const SIGIL_NAMES = { eclipse: 'Eclipse', thorn: 'Thorn', wave: 'Wave', flame: 'Flame', key: 'Key', feather: 'Feather' };

export function sigil(id, { rank = 'shade', size = 48, hue } = {}) {
  const rings = RANKS.findIndex(item => item.id === rank) + 1;
  const ring = Array.from({ length: rings }, (_, index) => {
    const r = 22.500 - index * 1.900;
    return `<circle cx="24" cy="24" r="${r}" stroke-width="${index ? .7 : 1.4}"${index % 2 ? ' stroke-dasharray="1.500 3"' : ''} opacity="${1 - index * .13}"/>`;
  }).join('');
  return `<svg class="sigil" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"${hue ? ` style="color:${hues[hue]}"` : ''}><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ring}<g transform="translate(24 24) scale(${(1 - (rings - 1) * .05).toFixed(2)}) translate(-24 -24)">${SHAPES[id] ?? SHAPES.eclipse}</g></g></svg>`;
}
