// Every colour, size and timing of the interface. The build writes these to public/tokens.css for the stylesheets.
// The interface is black and moonlight. Strong colour belongs to what is happening in the world.
export const color = Object.freeze({
  void: '#07090b', ink: '#0c1013', raise: '#151b1f', press: '#1e262b',
  land: '#222a2f', idle: '#171d21', shore: '#0a0d10',
  moon: '#edf1ee', mist: '#a3adad', dim: '#7f8a8a', hair: '#1f262a', edge: '#39444a',
  light: '#ffe9b8',
  war: '#ff6242', plague: '#bdd63c', revolt: '#ffb338', faith: '#78baff', thriving: '#58d6a8',
  uneasy: '#c9a77c', proud: '#ff9ecb', collapsed: '#b08a94', occupied: '#8c9aa3', strange: '#d5b8ff', alert: '#ff8a75',
});

// Country fills on the map: quieter than the signs above them.
export const conditionFill = Object.freeze({
  calm: color.land, thriving: '#1f4f42', uneasy: '#3f3830', revolt: '#7a5418', plague: '#565f1f', war: '#7b2f22', collapsed: '#3b2a31', occupied: '#323c42', proud: '#7d4a78',
});

// Rows run from low to high.
export const scale = Object.freeze({ low: '#4a2f2b', lower: '#3a3532', middle: '#2b363b', higher: '#27574c', high: '#3a8d74' });

// Data layers, distinguishable with common colour-vision differences and always named in the key.
export const data = Object.freeze({
  democracy: '#2f7fb5', republic: '#6fa9cf', monarchy: '#2f8f74', absoluteMonarchy: '#b0799b', colony: '#b98a3a', oneParty: '#b5583a', military: '#8f8040', centralized: '#59646a',
  mixed: '#5f9fc4', market: '#2f8f74', planned: '#b5583a', agrarian: '#b98a3a',
  christianity: '#2f7fb5', islam: '#2f8f74', buddhism: '#c4913a', hinduism: '#b5583a', judaism: '#b0799b', unaffiliated: '#6fa9cf',
  traditional: '#c9bd55', none: '#6fa9cf', newfaith: '#d5b8ff',
  otherReligion: '#c9bd55', mixedReligion: '#776f88', uninhabited: '#1b2226', noEvidence: '#2d353a',
  civicLow: '#1f3a4c', civicLowerMiddle: '#33617f', civicUpperMiddle: '#5f9fc4', civicHigh: '#b5d8ea',
  valley: '#2b363b', middle: '#4f6a78', peak: '#a9c3cf', ally: '#2f8f74', rival: '#b5583a', proposal: '#c4913a', neutral: '#2b363b',
});
export const tones = Object.freeze(['#2a343a', '#303a41', '#263137', '#343d42', '#2c383b', '#373c40', '#2f3b43', '#292f36']);
export const playerTones = Object.freeze(['#d99a2b', '#c0689c', '#3ba07c', '#c9b83a', '#8a80d0', '#cf7040', '#4a9cc4']);
export const sides = Object.freeze({ attackers: color.war, defenders: color.faith });

// The one gradient fill in the game.
export const rainbow = Object.freeze(['#d94b55', '#e08b3c', '#d9c04a', '#43a878', '#3f7fce', '#8a55b8']);
// Layers for what spreads, from none to all.
export const plagueScale = Object.freeze(['#222a2f', '#3a4420', '#586a22', '#84a02c', '#bdd63c']);
export const prideScale = Object.freeze(['#222a2f', '#33344a', '#56447a', '#8a55b8', '#c86aa8']);

// The colours of the other gods, used only on their signs.
export const hues = Object.freeze({ ember: '#ff8a6b', leaf: '#9ad4a0', violet: '#c3a6ff', frost: '#a9d6e8', gold: '#ecd08a' });

export const type = Object.freeze({ tiny: '12px', small: '14px', body: '16px', title: '20px', large: '28px', huge: '44px' });
export const time = Object.freeze({ quick: 150, panel: 400, headline: 2000 });

export function tokensCss() {
  const lines = [
    ...Object.entries(color).map(([key, value]) => `  --${key}: ${value};`),
    `  --rainbow: ${rainbow.join(', ')};`,
    ...Object.entries(type).map(([key, value]) => `  --t-${key}: ${value};`),
    ...Object.entries(time).map(([key, value]) => `  --${key}: ${value}ms;`),
  ];
  return `/* Written by scripts/build.mjs from src/ui/tokens.mjs. */\n:root {\n  color-scheme: dark;\n${lines.join('\n')}\n}\n`;
}
