// Cohesive directional vector artwork for Battle Watch (48 × 32 viewBox, facing right).
// Defenders mirror horizontally via scale(-1, 1) so opposing formations face each other.
export const battleArt = {
  troops: [
    // Ground shadow
    ['M6 27h34a2 2 0 0 1 0 3H6a2 2 0 0 1 0-3z', '#071019'],
    // Rear rifleman
    ['M13 10a2.6 2.6 0 1 1 0-5.2A2.6 2.6 0 0 1 13 10z', 'currentColor'],
    ['M9.5 11.5h6.5l2.5 5.5-1.6 1-1.9-3.3v5.8l2 6.5h-2.5l-1.5-5-1.5 5H9l1.8-6.5V15l-1.8 2.2-1.4-1.2z', 'currentColor'],
    ['M15.5 13.5l8.5-1.5v1.6l-8.5 1.5z', '#dce7f5'],
    // Lead point infantry
    ['M28 11a2.8 2.8 0 1 1 0-5.6A2.8 2.8 0 0 1 28 11z', 'currentColor'],
    ['M24 12.5h7.2l3.4 4.2-1.4 1.3-2.4-2.5v5.8l2.5 6.7h-2.8l-1.9-5.1-1.9 5.1h-2.8l2.1-6.7v-5l-2 2.4-1.5-1.3z', 'currentColor'],
    ['M31 14.5l11-1.2v1.8l-11 1.2z', '#f4f8ff'],
    // Helmet highlight accents
    ['M11.4 6.5h3.2v1.2h-3.2zM26.2 7.2h3.6v1.3h-3.6z', '#ffffff'],
  ],
  tanks: [
    // Track base & lower hull
    ['M5 20h33l4.5 3.5v4.5H5.5L2 24.5v-3z', '#0d1926'],
    // Armored tracks outer rim
    ['M6 21h31l3.2 2.4v3.2H6.5L4 24.2v-2z', '#233548'],
    // Road wheels
    ['M9 23.2a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0M15.8 23.2a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0M22.6 23.2a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0M29.4 23.2a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0', '#9db3c9'],
    // Sloped hull glacis
    ['M6 19.5l5-5.5h21l5.5 4 4.5 2H6z', 'currentColor'],
    // Turret & commander cupola
    ['M13 14l4.5-6h11.5l3.5 6zM17 6.5h5.5V8H17z', 'currentColor'],
    // Main cannon barrel with muzzle brake
    ['M30.5 9.6h14v2.1h-14zM43.2 8.9h3.1v3.5h-3.1z', '#e8f1fb'],
    // Hull armor highlight
    ['M11 16.5h23l2.2 1.3H9.5z', '#ffffff55'],
  ],
  jets: [
    // Fuselage shadow/underbody
    ['M4 17.5l12-2.5h18l10 2.5-10 3.2H16z', '#122133'],
    // Swept main delta wings
    ['M17 15.2l-5.5-9.7h5l11.5 9.7zM17 19.8l-5.5 9.7h5l11.5-9.7z', 'currentColor'],
    // Tail stabilizers
    ['M6 15.2L3 10.5h3.8l4.2 4.7zM6 19.8L3 24.5h3.8l4.2-4.7z', 'currentColor'],
    // Main fuselage & nose cone
    ['M5 16h30l10.5 1.6L35 19.2H5z', 'currentColor'],
    // Cockpit canopy glass
    ['M29 15.6c3.5 0 6.5.8 7.5 1.9-1.2 1.1-4 1.4-7.5 1.4-1.2 0-1.6-1.1-1.6-1.6s.4-1.7 1.6-1.7z', '#e8f7ff'],
    // Afterburner glow
    ['M1.5 16.6h3.8v1.9H1.5z', '#ffcf7d'],
  ],
  ships: [
    // Waterline shadow & bow wake
    ['M2 25.5h44l-3 2.5H5z', '#081522'],
    ['M37 25.2l9 .3-4 1.6h-7z', '#bce9ff'],
    // Lower hull
    ['M4 21.2h40.5l-5.5 4.8H9.5z', '#1d3246'],
    // Upper armored hull
    ['M5 18.8h39l-3.5 3.4H8.5z', 'currentColor'],
    // Deckhouse, bridge & mast
    ['M12 18.8v-4.2h21v4.2zM16.5 14.6V10h11v4.6zM20 10V5.2h1.8V10zM17.5 7.4h7v1.1h-7z', 'currentColor'],
    // Fore & aft naval turrets
    ['M34 18.8v-2.4h4.5v2.4zM38.5 17.1h4.8v1h-4.8zM8.5 18.8v-2h3.5v2z', '#e3effb'],
    // Bridge windows & deck stripe
    ['M18 11.4h7.5v1.3H18zM10 19.8h29l-2 1.1H11.5z', '#ffffff55'],
  ],
};

// Era-specific silhouettes chosen by game year:
// early (1800–1859): line infantry with shakos & bayonets, sailing ship-of-the-line
// industrial (1860–1914): kepi riflemen, ironclad steamship, early armored car & biplane
// worldwar (1915–1944): steel-helmet infantry, medium tank, prop fighter, dreadnought battleship
// modern (1945+): default battleArt
export const BATTLE_ERAS = ['early', 'industrial', 'worldwar', 'modern'];

export function battleEra(year) {
  const y = Number(year);
  if (!Number.isFinite(y)) return 'modern';
  if (y < 1860) return 'early';
  if (y < 1915) return 'industrial';
  if (y < 1945) return 'worldwar';
  return 'modern';
}

export const battleArtByEra = {
  early: {
    troops: [
      ['M6 27h34a2 2 0 0 1 0 3H6a2 2 0 0 1 0-3z', '#071019'],
      // Tall shako hats with plumes
      ['M10.8 2.2h4.4v4.2h-4.4zM25.6 2.6h4.6v4.4h-4.6z', '#1c2b3c'],
      ['M12.4 1h1.2v1.6h-1.2zM27.3 1.2h1.2v1.8h-1.2z', '#f4d58d'],
      // Rear & lead line infantry in coats
      ['M13 10.4a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6z', 'currentColor'],
      ['M9.8 11.4h6.2l1.6 8.6h-2l.8 7h-2.3l-1.1-6-1.1 6H9.6l.8-7H8.8z', 'currentColor'],
      ['M28 11.2a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z', 'currentColor'],
      ['M24.2 12.2h7l2 8.4h-2.1l.9 6.6h-2.4l-1.6-5.8-1.6 5.8H24l1-6.6h-1.8z', 'currentColor'],
      // Long muskets & fixed bayonets
      ['M14.5 14l10.5-3.2v1.3L14.5 15.3zM24.8 10.6l3.2-1v.8l-3.2 1z', '#dce7f5'],
      ['M29.5 14.5l12.5-3.2v1.4l-12.5 3.2zM41.8 11.1l3.6-1v.9l-3.6 1z', '#f4f8ff'],
      // Cross-belt sash
      ['M25.5 13l4.5 5.2-1 .9-4.5-5.2z', '#ffffff88'],
    ],
    tanks: [
      // Field artillery carriage (fallback if armor appears early)
      ['M5 26.5h36a1.5 1.5 0 0 1 0 2.5H5a1.5 1.5 0 0 1 0-2.5z', '#071019'],
      ['M7 23l13-5 2 2-11 6z', '#233548'],
      ['M15 15.5l22-3.5.6 3.2-21.6 3.8z', 'currentColor'],
      ['M36.5 11.8l4.5-.8.4 2.4-4.5.8z', '#e8f1fb'],
      ['M20 21.5a5.5 5.5 0 1 0 11 0 5.5 5.5 0 1 0-11 0', 'currentColor'],
      ['M22.5 21.5a3 3 0 1 0 6 0 3 3 0 1 0-6 0', '#0d1926'],
    ],
    jets: [
      // Observation balloon (fallback if air appears early)
      ['M17 11a8 8 0 1 1 14 0c0 4.5-3.5 7.8-7 9.5-3.5-1.7-7-5-7-9.5z', 'currentColor'],
      ['M21 23h6v4h-6z', '#233548'],
      ['M20 19l1.5 4M28 19l-1.5 4', '#dce7f5'],
    ],
    ships: [
      // Waterline & bow wake
      ['M3 26h42l-3 2.5H6z', '#081522'],
      ['M36 25.6l9 .4-4 1.5h-7z', '#bce9ff'],
      // Wooden hull & gunports
      ['M6 20h35l4 2-4.5 4.5H10L6 20z', 'currentColor'],
      ['M12 22h3v1.4h-3zM18 22h3v1.4h-3zM24 22h3v1.4h-3zM30 22h3v1.4h-3z', '#0d1926'],
      // Bowsprit & three masts
      ['M39 20.5l7.5-3.5.5 1-7.5 3.5z', '#dce7f5'],
      ['M14 20V7h1.4v13zM23 20V4h1.6v16zM32 20V8h1.4v12z', '#1d3246'],
      // Billowing square sails
      ['M10.5 9.5h8.2c1.2 2.4 1.2 5.4 0 8h-8.2c1.2-2.6 1.2-5.6 0-8z', '#eef5ff'],
      ['M19 6.5h9.5c1.5 3.2 1.5 7.4 0 11H19c1.5-3.6 1.5-7.8 0-11z', '#f8fbff'],
      ['M29 10.5h7.8c1.1 2.2 1.1 4.8 0 7H29c1.1-2.2 1.1-4.8 0-7z', '#e2eefc'],
      // Pennant
      ['M24.6 4.2l5 1.3-5 1.3z', 'currentColor'],
    ],
  },
  industrial: {
    troops: [
      ['M6 27h34a2 2 0 0 1 0 3H6a2 2 0 0 1 0-3z', '#071019'],
      // Kepi / peaked caps
      ['M10.5 4.8h5.2l1.6 1.4h-6.8zM25.4 5.2h5.5l1.7 1.5h-7.2z', '#1c2b3c'],
      ['M13 10.2a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z', 'currentColor'],
      ['M9.5 11.4h6.6l2.4 5.2-1.5 1-1.8-3v6l1.8 6.4h-2.4l-1.4-5.2-1.4 5.2H9.4l1.6-6.4V15l-1.6 2.1-1.4-1.1z', 'currentColor'],
      ['M28 11a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4z', 'currentColor'],
      ['M24 12.4h7.2l3.2 4.2-1.4 1.3-2.3-2.5v5.8l2.3 6.6h-2.7l-1.8-5.1-1.8 5.1h-2.7l2-6.6v-5l-1.9 2.3-1.4-1.2z', 'currentColor'],
      // Bolt-action rifles with long bayonets
      ['M15.2 13.6l10.5-1.6v1.4l-10.5 1.6z', '#dce7f5'],
      ['M30.5 14.4l13-1.4v1.6l-13 1.4z', '#f4f8ff'],
    ],
    tanks: [
      // Early rhomboid landship / armored car
      ['M5 19l5-5h26l6 5v6.5l-5 3H10l-5-3z', '#0d1926'],
      ['M7 19.5l4-4h24l5 4v5l-4 2.5H11l-4-2.5z', 'currentColor'],
      ['M11 23h26v2.5H11z', '#233548'],
      ['M21 15.5h10v4H21z', '#1d3246'],
      ['M31 16.8h10v1.8H31z', '#e8f1fb'],
      ['M13 17.5h15v1.3H13z', '#ffffff55'],
    ],
    jets: [
      // Biplane
      ['M6 16.5h28l6 1.5-6 1.8H6z', 'currentColor'],
      ['M16 9.5h11v3H16zM16 22.5h11v3H16z', 'currentColor'],
      ['M19 12.5v10h1.4v-10zM24 12.5v10h1.4v-10z', '#dce7f5'],
      ['M4 13h5v3.5H4zM4 19.8h5v3.2H4z', 'currentColor'],
      ['M39.5 13.5h1.6v9h-1.6z', '#ffcf7d'],
    ],
    ships: [
      // Ironclad / pre-dreadnought steam warship with twin funnels
      ['M2 25.5h44l-3 2.5H5z', '#081522'],
      ['M37 25.2l9 .3-4 1.6h-7z', '#bce9ff'],
      ['M4 21h41l-5 5H9z', '#1d3246'],
      ['M5 18.5h39l-3 3.2H8z', 'currentColor'],
      // Twin tall funnels & smoke wisps
      ['M16 18.5V9.5h3.2v9zM23 18.5V9.5h3.2v9z', '#233548'],
      ['M15.5 8.5c-2.5-1.5-5.5-1-8 .5 2.5-2.8 6.5-3.2 9.5-1.2zM22.5 8.5c-2-1.4-4.8-1-7 .4 2.2-2.6 5.8-3 8.5-1.1z', '#9db3c988'],
      // Casemate & fore/aft gun barrels
      ['M12 18.5v-3.5h22v3.5z', 'currentColor'],
      ['M34 17.5h8.5v1.3H34zM6 17.5h6v1.3H6z', '#e3effb'],
    ],
  },
  worldwar: {
    troops: battleArt.troops,
    tanks: [
      // WW2 medium tank (higher hull, rounded turret, long barrel)
      ['M5 20.5h33l3.5 3v4.5H6L3 24.5v-2.5z', '#0d1926'],
      ['M6.5 21.5h30l2.5 2v3H7L4.8 24v-1.8z', '#233548'],
      ['M9.5 23.6a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M16 23.6a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M22.5 23.6a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M29 23.6a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0', '#9db3c9'],
      ['M6 20l4-6h23l5.5 6H6z', 'currentColor'],
      ['M14 14c1-4.5 3.5-6.5 8-6.5h6c3 0 4.5 2.2 5 6.5z', 'currentColor'],
      ['M32.5 9.8h12.5v2H32.5z', '#e8f1fb'],
      ['M11 16.8h22v1.3H11z', '#ffffff55'],
    ],
    jets: [
      // WW2 propeller fighter (straight elliptical wings & nose prop)
      ['M5 17.2l10-2h20l8 2-8 2.4H15z', '#122133'],
      ['M18 15.2l-1.5-10.2h6.5l3 10.2zM18 19.8l-1.5 10.2h6.5l3-10.2z', 'currentColor'],
      ['M6 15.4l-1.5-5h4l2.5 5zM6 19.6l-1.5 5h4l2.5-5z', 'currentColor'],
      ['M5 16h31l7 1.6-7 1.6H5z', 'currentColor'],
      ['M21 15.8c2.8 0 5.2.6 6 1.7-.9 1-3.2 1.3-6 1.3-1 0-1.4-.9-1.4-1.5s.4-1.5 1.4-1.5z', '#e8f7ff'],
      ['M42.5 12.2h1.8v10.8h-1.8z', '#ffcf7d'],
    ],
    ships: [
      // WW2 battleship / cruiser with pagoda mast & twin superfiring turrets
      ['M2 25.5h44l-3 2.5H5z', '#081522'],
      ['M37 25.2l9 .3-4 1.6h-7z', '#bce9ff'],
      ['M4 21.2h40.5l-5.5 4.8H9.5z', '#1d3246'],
      ['M5 18.8h39l-3.5 3.4H8.5z', 'currentColor'],
      ['M14 18.8v-4.5h18v4.5zM18 14.3V9h9v5.3zM21 9V4.5h2.2V9z', 'currentColor'],
      ['M31 18.8v-3h5.5v3zM36.5 16.5h6.5v1.2h-6.5zM28 15.8v-2.2h4v2.2zM32 14.3h5.5v1h-5.5zM8 18.8v-2.5h5v2.5zM3.5 17h4.5v1H3.5z', '#e3effb'],
      ['M19 10.5h6.5v1.3H19z', '#ffffff55'],
    ],
  },
  modern: battleArt,
};

export function battleArtForYear(year) {
  return battleArtByEra[battleEra(year)] ?? battleArt;
}
