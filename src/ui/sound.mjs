// Quiet sounds, made on the spot and off until asked for: one for each family of events, and a low hum of night beneath.
const KEY = 'watcher-sound';
const GAP = 3500;
let audio = null;
let out = null;
let hum = null;
let last = 0;
let on = null;

export const soundOn = () => on ??= (() => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } })();

function start() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return false;
  if (!audio) {
    audio = new Audio();
    out = audio.createGain();
    out.gain.value = .5;
    out.connect(audio.destination);
  }
  audio.resume();
  if (!hum) hum = night();
  return true;
}

// Two slow voices a fifth apart, breathing.
function night() {
  const level = audio.createGain();
  level.gain.setValueAtTime(0, audio.currentTime);
  level.gain.linearRampToValueAtTime(.035, audio.currentTime + 5);
  const soft = audio.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 260;
  const breath = audio.createOscillator();
  const depth = audio.createGain();
  breath.frequency.value = .06;
  depth.gain.value = 110;
  breath.connect(depth).connect(soft.frequency);
  const voices = [55, 82.6, 110.4].map(pitch => { const voice = audio.createOscillator(); voice.type = 'triangle'; voice.frequency.value = pitch; voice.connect(soft); voice.start(); return voice; });
  breath.start();
  soft.connect(level).connect(out);
  return { stop() { level.gain.linearRampToValueAtTime(0, audio.currentTime + .6); for (const voice of [...voices, breath]) voice.stop(audio.currentTime + .7); } };
}

// [pitch, starts after, lasts, how loud, shape]
const FAMILIES = {
  war: [[73, 0, 1.1, .5, 'sine'], [69, .28, 1.3, .45, 'sine']], disaster: [[49, 0, 1.8, .55, 'sine'], [52, .1, 1.6, .3, 'triangle']], health: [[233, 0, 1.2, .1, 'sine'], [220, .3, 1.5, .1, 'sine']],
  politics: [[147, 0, .5, .16, 'triangle'], [139, .2, .8, .16, 'triangle']], revolution: [[98, 0, .6, .24, 'sawtooth'], [147, .2, .6, .18, 'sawtooth'], [196, .4, 1, .16, 'sawtooth']], faith: [[523, 0, 2.6, .12, 'sine'], [784, .02, 2.2, .06, 'sine']],
  culture: [[392, 0, .5, .1, 'triangle'], [494, .14, .5, .1, 'triangle'], [587, .28, .9, .1, 'triangle']], economy: [[330, 0, .4, .09, 'triangle'], [440, .14, .8, .09, 'triangle']], diplomacy: [[262, 0, 1, .1, 'sine'], [392, .12, 1.2, .08, 'sine']],
  strange: [[415, 0, 1.6, .08, 'sine'], [440, .1, 1.6, .08, 'sine']], epoch: [[65, 0, 4, .5, 'sine'], [131, .2, 3.8, .22, 'triangle'], [196, .6, 3.4, .14, 'triangle'], [294, 1.1, 3, .09, 'sine']], cast: [[110, 0, 1.4, .3, 'sine'], [330, .08, 1.6, .12, 'sine'], [495, .22, 1.8, .08, 'sine']],
};
const SAME = { battle: 'war', victory: 'war', election: 'politics', government: 'politics', reform: 'politics', law: 'politics', impeachment: 'politics', research: 'economy', construction: 'economy', borders: 'epoch', era: 'epoch', world: 'epoch', divine: 'cast' };

export function playSound(kind) {
  if (!soundOn() || !audio || document.hidden) return;
  const urgent = kind === 'cast' || kind === 'epoch';
  if (!urgent && performance.now() - last < GAP) return;
  last = performance.now();
  const now = audio.currentTime + .02;
  for (const [pitch, after, lasts, loud, shape] of FAMILIES[SAME[kind] ?? kind] ?? FAMILIES.diplomacy) {
    const voice = audio.createOscillator();
    const level = audio.createGain();
    voice.type = shape;
    voice.frequency.value = pitch;
    level.gain.setValueAtTime(0, now + after);
    level.gain.linearRampToValueAtTime(loud * .5, now + after + .03);
    level.gain.exponentialRampToValueAtTime(.0004, now + after + lasts);
    voice.connect(level).connect(out);
    voice.start(now + after);
    voice.stop(now + after + lasts + .05);
  }
}

export function switchSound() {
  on = !soundOn();
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* Storage can be unavailable. */ }
  if (on) { on = start(); if (on) playSound('cast'); } else { hum?.stop(); hum = null; }
  return on;
}
// Browsers allow sound only after a touch or a key.
export function wakeSound() { if (soundOn() && !hum) start(); }
