// Who the other gods are, and how many of them a world can have. The browser loads this; their play is in ./rivals.mjs.
export const PANTHEON = [
  { id: 'korrin', name: 'Korrin', title: 'the Red', nature: 'Loves war, and those who win them.', domain: 'war', loves: ['warlike', 'reckless'], hue: 'ember',
    likes: { tide: 5, arm: 4, fortify: 3, incite: 3, sabotage: 3, rally: 2, distrust: 4, whisper: 3, stir: 1, topple: 1, hatred: 4, divide: 1 }, lean: 'war' },
  { id: 'vesna', name: 'Vesna', title: 'the Gardener', nature: 'Protects the weak and feeds the hungry.', domain: 'earth', loves: ['reformer', 'beloved', 'pious'], hue: 'leaf',
    likes: { bless: 5, enrich: 3, flourish: 3, ceasefire: 4, soothe: 4, mend: 3, heal: 3, cure: 6, ward: 2, rainbow: 1, tide: 1, muse: 3, peace: 5 }, lean: 'peace' },
  { id: 'ilvane', name: 'Ilvane', title: 'the Whisperer', nature: 'Collects crowns, and the people under them.', domain: 'crowns', loves: ['paranoid', 'corrupt'], hue: 'violet',
    likes: { whisper: 5, sway: 5, enlighten: 2, sabotage: 2, regime: 3, sicken: 2, stir: 2, topple: 4, shield: 3, divide: 2 }, lean: 'order' },
  { id: 'morwen', name: 'Morwen', title: 'the Pale', nature: 'Believes that endings are beautiful.', domain: 'life', loves: ['frail', 'pious'], hue: 'frost',
    likes: { sicken: 4, blight: 4, sabotage: 2, plague: 1.5, death: 2, stir: 2, distrust: 1, cataclysm: 3, topple: 1 }, lean: 'reform' },
  { id: 'thessaly', name: 'Thessaly', title: 'the Devout', nature: 'Wants every bell in the world to ring at once.', domain: 'faith', loves: ['pious', 'beloved'], hue: 'gold',
    likes: { prophet: 6, ward: 3, fortify: 2, enlighten: 2, ceasefire: 2, soothe: 3, bless: 2, whisper: 1, muse: 2, unite: 1 }, lean: 'peace' },
];
export const TEMPERS = { off: { name: 'None', gods: 0, rate: 0 }, gentle: { name: 'Gentle', gods: 2, rate: .03 }, fierce: { name: 'Fierce', gods: 4, rate: .06 } };
export const natureOf = id => PANTHEON.find(god => god.id === id);
