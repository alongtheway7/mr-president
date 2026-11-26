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
