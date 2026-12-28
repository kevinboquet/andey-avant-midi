// Constantes partagées. Unités de jeu : 1 unité = 1 m de jeu.
// Le relief réel est réduit par similitude (même facteur dans les 3 axes) :
// les distances sont compressées, les formes et les angles de pente sont intacts.
export const S = 0.3;            // m de jeu par m réel
export const ALT0 = 1000;        // altitude réelle de y = 0
export const E0 = 965348;        // Lambert-93 de x = 0
export const N0 = 6554836;       // Lambert-93 de z = 0 (nord = -z)

export const toX = (E) => (E - E0) * S;
export const toZ = (N) => -(N - N0) * S;
export const toY = (alt) => (alt - ALT0) * S;
export const toAlt = (y) => y / S + ALT0;

// Grille proche (relief LiDAR HD, 2 m réels = 0,6 m de jeu)
export const NEAR = { w: 2048, h: 1536, cell: 2 * S };
NEAR.x0 = -NEAR.w * NEAR.cell / 2;   // bord ouest
NEAR.z0 = -NEAR.h * NEAR.cell / 2;   // bord nord
// Grille de neige (4 m réels = 1,2 m de jeu), même emprise que NEAR
export const SNOW = { w: 1024, h: 768, cell: 4 * S, x0: NEAR.x0, z0: NEAR.z0 };

// Horloge : 1 s de jeu = 30 s de matinée. Départ 7 h 20 : midi tombe à 9 min 20 de jeu.
export const CLOCK0 = 7 * 3600 + 5 * 60;
export const CLOCK_RATE = 30;

// Nuages : plafond et sommet de la couche (altitudes réelles)
export const CLOUD = { base: 1405, dense0: 1490, dense1: 1560, top: 1615 };

// Types de neige (lus par la physique, le rendu et le son)
export const T = { GRASS: 0, ROCK: 1, POWDER: 2, CRUST: 3, ICE: 4, WIND: 5, HEAVY: 6, SLAB: 7, WATER: 8 };
export const T_NAMES = ['herbe', 'cailloux', 'poudre', 'croûte', 'glace', 'neige soufflée', 'lourde', 'plaque à vent', 'ruisseau'];
