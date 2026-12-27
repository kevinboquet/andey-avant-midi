// Matière sonore du jeu, calculée une fois au chargement, dans un travailleur à part (aucune image perdue).
// Boucles de textures (neiges, vent, ruisseau, souffle) et sons brefs en plusieurs variantes, construits grain par grain.
// Tout sort au même niveau perçu (pondération K) : dans audio.js un gain de 1 vaut partout la même force.
import { T } from '../core/constants.js';
import { clamp, lerp, mulberry, smooth } from '../core/noise.js';
import { recettes as genepi } from './genepi.js';

export const SR = 48000;
const TAU = 2 * Math.PI, N = (s) => Math.round(s * SR), F = (n) => new Float32Array(n);

// --- Outils -----------------------------------------------------------------------------------------------------
// Filtre du second degré, appliqué sur place
export function bq(a, type, f, q = .707, db = 0) {
  const w = TAU * Math.min(f, SR * .49) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); let b0, b1, b2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (type === 'hp') { b1 = -1 - c; b0 = b2 = -b1 / 2; } else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else { const A = Math.pow(10, db / 40), s = 2 * Math.sqrt(A) * al; b0 = A * (A + 1 + (A - 1) * c + s); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - s); a0 = A + 1 - (A - 1) * c + s; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - s; } // hs : plateau aigu
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; let z1 = 0, z2 = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i], y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; a[i] = y; } return a;
}
// Filtre passe-bande à fréquence mobile f(i), réglé toutes les 24 valeurs
function balaye(a, f, q, o = F(a.length), g = 1) {
  let s1 = 0, s2 = 0, k = 0, a1 = 0, a2 = 0, a3 = 0; for (let i = 0; i < a.length; i++) { if (i % 24 === 0) { const w = Math.tan(Math.PI * Math.min(f(i), SR * .45) / SR); k = 1 / q; a1 = 1 / (1 + w * (w + k)); a2 = w * a1; a3 = w * a2; }
    const v3 = a[i] - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; o[i] += v1 * k * g; } return o;
}
const blanc = (n, r) => { const a = F(n); for (let i = 0; i < n; i++) a[i] = r() * 2 - 1; return a; };
const rose = (n, r) => { const a = F(n); let b0 = 0, b1 = 0, b2 = 0; for (let i = -3000; i < n; i++) { const w = r() * 2 - 1; b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913; if (i >= 0) a[i] = (b0 + b1 + b2 + w * .1848) * .3; } return a; };
const brun = (n, r) => { const a = F(n); let b = 0; for (let i = -3000; i < n; i++) { b = b * .9965 + (r() * 2 - 1) * .08; if (i >= 0) a[i] = b; } return a; };
// Courbe lisse au hasard, 0 à 1, hz sommets par seconde ; turb : somme d'octaves (rafales, ondulations)
function courbe(n, hz, r) { const a = F(n), p = SR / hz; let y0 = r(), y1 = r(), s = -r() * p; for (let i = 0; i < n; i++) { let u = (i - s) / p; if (u >= 1) { s += p; u = (i - s) / p; y0 = y1; y1 = r(); } a[i] = y0 + (y1 - y0) * u * u * (3 - 2 * u); } return a; }
function turb(n, hz, oct, r, k = .6) { const a = F(n); let g = 1, s = 0; for (let o = 0; o < oct; o++, hz *= 2.13, g *= k) { const c = courbe(n, hz, r); for (let i = 0; i < n; i++) a[i] += c[i] * g; s += g; } for (let i = 0; i < n; i++) a[i] /= s; return a; }
const mul = (a, f) => { for (let i = 0; i < a.length; i++) a[i] *= f(i); return a; };
const mix = (o, a, g = 1, d = 0) => { const n = Math.min(a.length, o.length - d); for (let i = 0; i < n; i++) o[i + d] += a[i] * g; return o; };
// Un grain : résonance amortie (f, d) mêlée de bruit (m). gl : glissement de la fréquence en octaves pendant d
function grain(o, p, f, d, g, m, r, gl = 0) {
  const L = Math.min(o.length - p, d * 6 * SR | 0), k = Math.exp(-1 / (d * SR)), dw = gl ? Math.pow(2, gl / (d * SR)) : 1; let w = TAU * f / SR, ph = r() * TAU, e = g, at = 1;
  if (p < 0) return; for (let i = 0; i < L; i++) { at *= .72; o[p + i] += Math.sin(ph) * e * (1 - at) * (m ? 1 - m + m * 1.6 * (r() * 2 - 1) : 1); ph += w; if (gl) w *= dw; e *= k; }
}
// Pluie de grains de Poisson entre deux instants (s). dens(u) par seconde, u = 0..1 ; fn(position, r, u)
function semis(o, t0, t1, dens, fn, r) { const D = typeof dens === 'number' ? () => dens : dens; let mx = 1; for (let u = 0; u <= 1; u += .05) mx = Math.max(mx, D(u)); for (let t = t0; ;) { t -= Math.log(1 - r()) / mx; if (t >= t1) break; const u = (t - t0) / (t1 - t0); if (r() * mx < D(u)) fn(N(t), r, u); } return o; }
const pui = (r, a) => Math.pow(r(), a), geo = (a, b, u) => a * Math.pow(b / a, u);        // tirage à queue lourde, interpolation géométrique
// Impulsions presque périodiques de fréquence f(i) : crissements, frottements qui collent puis glissent
function pulses(n, f, jit, r) { const a = F(n); for (let p = r() * 200; p < n;) { a[p | 0] = .4 + .6 * r(); p += SR / f(p | 0) * (1 + jit * (r() * 2 - 1)); } return a; }
const env = (t, a, h, d) => (t < 0 ? 0 : t < a ? t / a : t < a + h ? 1 : Math.exp(-(t - a - h) / d));

// --- Mise à niveau ----------------------------------------------------------------------------------------------
const kpond = (a) => bq(bq(a.slice(), 'hs', 1682, .71, 4), 'hp', 38, .5);
function niveau(ch, boucle) { // boucle : puissance moyenne ; son bref : fenêtre de 50 ms la plus forte
  const k = ch.map(kpond), n = ch[0].length, w = boucle ? n : N(.05), h = boucle ? n : w >> 2; let mx = 1e-12;
  for (let s = 0; s === 0 || s + w <= n; s += h) { let e = 0; for (const a of k) for (let i = s, z = Math.min(n, s + w); i < z; i++) e += a[i] * a[i]; mx = Math.max(mx, e / w); }
  const g = .1 / Math.sqrt(mx); for (const a of ch) for (let i = 0; i < n; i++) a[i] *= g; return ch;
}
// Boucle sans couture : la fin est fondue dans le début, à puissance constante
function boucle(sec, chans, make) {
  const n = N(sec), x = N(.15), ch = []; for (let c = 0; c < chans; c++) { const a = make(n + x, c), o = a.slice(0, n); for (let i = 0; i < x; i++) { const k = i / x * Math.PI / 2; o[i] = a[i] * Math.sin(k) + a[n + i] * Math.cos(k); } ch.push(o); } return niveau(ch, true);
}
function bref(a) { let n = a.length, pk = 0; bq(a, 'hp', 28, .6); for (const v of a) pk = Math.max(pk, Math.abs(v)); while (n > 2400 && Math.abs(a[n - 1]) < pk * 6e-4) n--; a = a.slice(0, n); const x = Math.min(n >> 2, N(.012)); for (let i = 0; i < x; i++) a[n - 1 - i] *= i / x; return niveau([a], false); } // sans silence au bout, fin toujours à zéro

// --- Neiges : ce que l'on entend en glissant dessus ---------------------------------------------------------------
const NEIGE = [];
NEIGE[T.GRASS] = (n, r) => { // tiges sèches qui fouettent, petits craquements
  const m = turb(n, 11, 4, r), a = mul(bq(bq(blanc(n, r), 'hp', 1300), 'lp', 6200), (i) => .10 + 5 * Math.max(0, m[i] - .42) ** 1.6), o = F(n); semis(o, 0, n / SR, 55, (p) => grain(o, p, geo(1500, 5200, r()), lerp(.0004, .003, r()), .9 * pui(r, 3), .6, r), r);
  return mix(o, a, .9);
};
NEIGE[T.ROCK] = (n, r) => { // calcaire : chocs de cailloux, raclement grenu
  const o = F(n), g = courbe(n, 14, r); semis(o, 0, n / SR, 62, (p) => { const f = geo(560, 2900, r()), d = lerp(.002, .008, r()), a = pui(r, 3.4); grain(o, p, f, d, a, .15, r); grain(o, p, f * 1.63, d * .7, a * .6, .15, r); grain(o, p, f * 2.41, d * .5, a * .4, .2, r); }, r);
  semis(o, 0, n / SR, 7, (p) => { const f = geo(260, 620, r()); grain(o, p, f, .014, 1.2 * r(), .1, r); grain(o, p, f * 2.7, .006, .6 * r(), .2, r); }, r); const c = bq(blanc(n, r), 'lp', 75), s = bq(blanc(n, r), 'bp', 2700, .6); return mix(o, mul(s, (i) => Math.min(1, Math.abs(c[i]) * 30) * (.08 + 1.5 * g[i] ** 3)), .55);
};
NEIGE[T.POWDER] = (n, r) => { // feutrée : souffle grave et lisse, à peine un voile de cristaux
  const m = turb(n, 3, 3, r), a = bq(bq(rose(n, r), 'lp', 850, .6), 'hp', 130, .6); mul(a, (i) => .75 + .5 * m[i]); return mix(a, bq(blanc(n, r), 'bp', 3800, .5), .035);
};
NEIGE[T.CRUST] = (n, r) => { // plaques qui cèdent l'une après l'autre, puis les éclats
  const o = F(n); semis(o, 0, n / SR, 15, (p) => { const a = .5 + r(); rupture(o, p, a, r); semis(o, p / SR, p / SR + .09, (u) => 520 * (1 - u), (q) => grain(o, q, geo(2100, 8200, r()), lerp(.0002, .0011, r()), .75 * a * pui(r, 3), .6, r), r); }, r);
  semis(o, 0, n / SR, 260, (p) => grain(o, p, geo(1800, 8000, r()), lerp(.0002, .0012, r()), .45 * pui(r, 3), .6, r), r); return mix(o, bq(blanc(n, r), 'bp', 4200, .6), .10);
};
function rupture(o, p, a, r) { grain(o, p, 3800, .0006, a * .9, .9, r); const f = geo(620, 1700, r()); for (let k = 0; k < 4; k++) grain(o, p + (r() * 90 | 0), f * (1 + k * (.55 + .3 * r())), lerp(.006, .020, r()) / (1 + k * .5), a * .5 / (1 + k * .6), .25, r); }
NEIGE[T.ICE] = (n, r) => { // raclement clair et dur, les carres broutent (~40 fois par seconde)
  const o = F(n), h = bq(bq(blanc(n, r), 'hp', 3100), 'lp', 10500), fb = courbe(n, 2, r), e = F(n); for (let p = 0; p < n;) { const g = .3 + .7 * r(), L = N(.016); for (let i = 0; i < L && p + i < n; i++) e[p + i] = Math.max(e[p + i], g * Math.exp(-i / (.006 * SR))); p += SR / (28 + 26 * fb[p | 0]) * (.7 + .6 * r()) | 0; }
  mix(o, mul(h, (i) => .22 + e[i]), .8); semis(o, 0, n / SR, 90, (p) => grain(o, p, geo(2800, 7800, r()), lerp(.0004, .0022, r()), .7 * pui(r, 3), .15, r), r); return o;
};
NEIGE[T.WIND] = (n, r) => { // compacte et creuse, elle couine comme du polystyrène
  const o = F(n), f = courbe(n, 5, r), g = courbe(n, 6, r), q = pulses(n, (i) => 135 + 110 * f[i], .22, r), c = mix(bq(q.slice(), 'bp', 920, 2.6), bq(q, 'bp', 1650, 4), .6); mix(o, mul(c, (i) => smooth(.45, .8, g[i])), 7);
  semis(o, 0, n / SR, 330, (p) => grain(o, p, geo(480, 2400, r()), lerp(.0008, .003, r()), .38 * pui(r, 3), .5, r), r); return mix(o, bq(bq(blanc(n, r), 'bp', 850, .6), 'lp', 2600), .16);
};
NEIGE[T.HEAVY] = (n, r) => { // mouillée : chuintement grave, bulles et paquets
  const m = turb(n, 5, 3, r), a = bq(bq(blanc(n, r), 'lp', 560, .6), 'hp', 90); mul(a, (i) => .35 + 1.5 * m[i] * m[i]); const o = mix(F(n), a, 1.6);
  semis(o, 0, n / SR, 46, (p) => grain(o, p, geo(230, 900, r()), lerp(.006, .018, r()), .22 * pui(r, 2), .1, r, .10), r); return mix(o, mul(bq(blanc(n, r), 'bp', 1900, .8), (i) => m[i] ** 3), .30);
};
NEIGE[T.SLAB] = (n, r) => { // plaque à vent : la même croûte soufflée, posée sur du vide
  const o = NEIGE[T.WIND](n, r), b = blanc(n, r), t = mix(mix(bq(b.slice(), 'bp', 118, 5), bq(b.slice(), 'bp', 197, 6), .7), bq(b, 'bp', 322, 6), .4), m = turb(n, 6, 3, r); bq(o, 'lp', 1100); mul(t, (i) => .15 + 2.2 * m[i] ** 2); return mix(o, t, 2.6);
};
NEIGE[T.WATER] = (n, r) => { const o = F(n); semis(o, 0, n / SR, 230, (p) => grain(o, p, geo(420, 3000, r()), lerp(.003, .012, r()), .35 * pui(r, 3), .05, r, .08), r); return mix(o, mul(bq(blanc(n, r), 'bp', 1700, .5), ((m) => (i) => .3 + m[i])(turb(n, 9, 3, r))), .22); };

// --- Pas : le pied s'enfonce (talon), puis pousse (pointe) ----------------------------------------------------------
const PAS = [];
const choc = (o, t, f, d, g, r) => { const p = N(t), a = bq(blanc(N(d * 6), r), 'lp', f * 3); mix(o, mul(a, (i) => env(i / SR, .003, 0, d)), g * .8, p); grain(o, p, f, d, g, 0, r, -.22); }; // poids du corps
const tasse = (o, t0, t1, n, f0, f1, d0, d1, g, m, r) => semis(o, t0, t1, (u) => n * Math.pow(Math.sin(Math.PI * Math.min(1, u * .96 + .04)), .7) * (1 - .6 * u), (p) => grain(o, p, geo(f0, f1, r()), lerp(d0, d1, r()), g * pui(r, 3), m, r), r);
const nappe = (o, t0, a, d, type, f, q, g, r) => mix(o, mul(bq(blanc(N(a + d * 6), r), type, f, q), (i) => env(i / SR, a, 0, d)), g, N(t0));
PAS[T.GRASS] = (o, r) => { choc(o, 0, 88, .028, .42, r); const L = N(.36), m = turb(L, 38, 3, r), a = bq(bq(blanc(L, r), 'hp', 1500), 'lp', 6400); mix(o, mul(a, (i) => (env(i / SR, .02, .03, .05) + .7 * env(i / SR - .17, .02, .02, .04)) * 3 * Math.max(0, m[i] - .3)), .8); tasse(o, 0, .28, 210, 1500, 5400, .0004, .003, .9, .6, r); };
PAS[T.ROCK] = (o, r) => { choc(o, 0, 120, .016, .5, r); for (let k = 0; k < 6; k++) { const p = N(k ? .012 + r() * .26 : 0), f = geo(650, 2700, r()), a = k ? .8 * r() : .9; for (let j = 0; j < 3; j++) grain(o, p, f * [1, 1.63, 2.41][j], .008 / (1 + j * .5), a / (1 + j * .6), .12, r); } tasse(o, .01, .3, 190, 900, 4200, .0008, .004, .5, .35, r); };
PAS[T.POWDER] = (o, r) => { choc(o, 0, 72, .04, .40, r); tasse(o, .01, .26, 1500, 380, 2300, .0008, .003, .28, .6, r); nappe(o, 0, .05, .055, 'lp', 780, .6, 1.0, r); nappe(o, .16, .04, .05, 'lp', 1000, .6, .5, r); bq(o, 'lp', 2700, .6); };
PAS[T.CRUST] = (o, r) => { choc(o, .02, 85, .03, .45, r); rupture(o, 0, 1.1, r); rupture(o, N(.018 + .02 * r()), .8, r); if (r() < .6) rupture(o, N(.19 + .04 * r()), .55, r); tasse(o, .005, .20, 1700, 900, 6000, .0004, .0024, .80, .5, r); tasse(o, .17, .38, 1100, 800, 5200, .0004, .0024, .55, .5, r); nappe(o, .004, .01, .05, 'bp', 2100, .5, .30, r); };
PAS[T.ICE] = (o, r) => { choc(o, 0, 170, .010, .40, r); for (const f of [2300, 3700, 5600]) grain(o, 0, f * (1 + .1 * r()), .004, .55, .2, r); nappe(o, .010, .014, .040, 'hp', 3300, .7, .55, r); tasse(o, .02, .19, 420, 2600, 7600, .0003, .0018, .55, .2, r); nappe(o, .17, .008, .02, 'hp', 4200, .7, .18, r); };
PAS[T.WIND] = (o, r) => { choc(o, 0, 98, .026, .5, r); const L = N(.30), f0 = 150 + 70 * r(), q = pulses(L, (i) => f0 * (1 + .6 * Math.sin(2.6 * i / L)), .20, r), c = mix(bq(q.slice(), 'bp', 780 + 300 * r(), 3), bq(q, 'bp', 1700, 4), .5); mix(o, mul(c, (i) => Math.sin(Math.PI * i / L) ** 1.5), 6); tasse(o, 0, .28, 620, 500, 2700, .0007, .003, .42, .5, r); };
PAS[T.HEAVY] = (o, r) => { choc(o, 0, 66, .045, .5, r); nappe(o, 0, .03, .05, 'lp', 620, .7, 1.1, r); semis(o, .02, .30, 90, (p) => grain(o, p, geo(260, 950, r()), lerp(.005, .014, r()), .32 * pui(r, 2), .1, r, .12), r); const L = N(.13), b = blanc(L, r), s = balaye(b, (i) => geo(380, 1350, i / L), 3.5); mix(o, mul(s, (i) => Math.sin(Math.PI * i / L) ** 1.3), 1.1, N(.24)); }; // la semelle se décolle
PAS[T.SLAB] = (o, r) => { PAS[T.WIND](o, r); bq(o, 'lp', 1700); for (const [f, g] of [[108, .9], [176, .5], [292, .3]]) grain(o, 40, f * (1 + .06 * r()), .055, g * .8, 0, r); };
PAS[T.WATER] = (o, r) => { nappe(o, 0, .006, .05, 'bp', 1500, .5, 1.1, r); tasse(o, .01, .40, 300, 480, 3200, .003, .012, .32, .05, r); choc(o, 0, 95, .02, .35, r); };

// --- Matériel, corps, bois -----------------------------------------------------------------------------------------
const modes = (o, t, L, g, r, m = .1) => { for (const [f, d, a] of L) grain(o, N(t), f * (1 + .025 * (r() * 2 - 1)), d, a * g, m, r); };
const TALON = [[930, .007, .6], [1490, .006, .8], [2360, .005, .7], [3650, .003, .4], [185, .013, .5]], CALE = [[1180, .010, .5], [1930, .012, .8], [3120, .010, .7], [4850, .006, .4], [210, .014, .5]];
const RESSORT = [[1760, .010, .6], [2890, .014, .8], [4420, .011, .6], [6700, .006, .3], [330, .012, .5]], SKI = [[214, .030, .7], [468, .022, .6], [905, .015, .7], [1480, .011, .8], [2310, .008, .6], [3900, .004, .35]], TUBE = [[640, .030, .16], [1735, .034, .16], [3360, .020, .12]];
const BREFS = {
  talon: [5, .16, (o, r) => { modes(o, 0, TALON, 1, r); modes(o, .016 + .012 * r(), TALON, .28, r); }],                                   // talon sur la fixation, et son petit rebond
  cale: [5, .20, (o, r) => { modes(o, 0, CALE, 1, r); modes(o, .020 + .012 * r(), CALE, .34, r); modes(o, .048 + .012 * r(), CALE, .10, r); }],  // sur la cale de montée, métallique
  claque: [3, .5, (o, r) => { modes(o, 0, SKI, 1, r); nappe(o, 0, .001, .008, 'bp', 2100, .8, 2.2, r); nappe(o, .004, .004, .05, 'lp', 1300, .6, .9, r); modes(o, .026, CALE, .35, r); tasse(o, .01, .16, 420, 900, 5000, .0004, .002, .3, .5, r); }],
  patte: [3, .4, (o, r) => { choc(o, 0, 130, .03, .7, r); nappe(o, 0, .004, .045, 'lp', 800, .6, 1, r); modes(o, 0, SKI, .22, r); }],                                 // ski mal posé, mou
  fixation: [3, .32, (o, r) => { modes(o, 0, RESSORT, .45, r); nappe(o, .004, .02, .012, 'bp', 2600, 1.5, .25, r); modes(o, .075, RESSORT, 1, r); modes(o, .078, SKI, .35, r); }],
  baton: [4, .22, (o, r) => { nappe(o, 0, .008, .022, 'bp', 1500, .7, .9, r); tasse(o, 0, .10, 700, 700, 4200, .0004, .002, .5, .5, r); modes(o, .002, TUBE, .5, r, 0); }],     // pointe et rondelle dans la neige
  pique: [4, .26, (o, r) => { modes(o, 0, [[3150, .003, .8], [5200, .002, .6], [1450, .004, .4]], 1, r); modes(o, 0, TUBE, 1.5, r, 0); nappe(o, .004, .004, .012, 'hp', 3800, .7, .25, r); }], // carbure sur glace ou caillou
  passe: [4, .62, (o, r) => { const L = N(.5), a = bq(bq(blanc(L, r), 'bp', 1700, .45), 'lp', 4200), m = turb(L, 60, 2, r); mix(o, mul(a, (i) => Math.sin(Math.PI * (i / L) ** .75) ** 1.4 * (.6 + .6 * m[i]))); modes(o, .36, TALON, .10, r); }],
  tissu: [4, .3, (o, r) => { const L = N(.27), z = turb(L, 70, 2, r), a = bq(bq(blanc(L, r), 'hp', 2300), 'lp', 7500); mix(o, mul(a, (i) => Math.sin(Math.PI * i / L) ** 1.6 * (.4 + z[i]))); }],
  caillou: [5, .30, (o, r) => { choc(o, 0, 150, .018, .5, r); const f = geo(700, 1500, r()); for (let j = 0; j < 4; j++) grain(o, 0, f * [1, 1.58, 2.34, 3.6][j], .012 / (1 + .5 * j), .9 / (1 + .5 * j), .1, r); const L = N(.16), b = blanc(L, r), c = bq(blanc(L, r), 'lp', 160), s = balaye(b, (i) => geo(3600, 1500, i / L), 1.6); mix(o, mul(s, (i) => env(i / SR, .008, .05, .035) * Math.min(1, Math.abs(c[i]) * 12)), 1.6, N(.006)); }],
  derape: [3, .7, (o, r) => { const L = N(.6), b = blanc(L, r), s = balaye(b, (i) => geo(2600, 900, i / L), .9); mix(o, mul(s, (i) => env(i / SR, .02, .22, .10)), 1.3); tasse(o, 0, .5, 700, 900, 5200, .0004, .002, .4, .5, r); }],
  chute: [4, .5, (o, r) => { choc(o, 0, 62, .06, 1, r); nappe(o, 0, .01, .08, 'lp', 1100, .6, .9, r); nappe(o, .03, .03, .06, 'bp', 3200, .7, .22, r); }],
  reception: [3, .45, (o, r) => { choc(o, 0, 78, .055, 1, r); nappe(o, 0, .005, .07, 'lp', 900, .6, .8, r); modes(o, .003, SKI, .25, r); modes(o, .03, CALE, .06, r); }],
  branche: [3, .9, (o, r) => { const L = N(.85), m = turb(L, 16, 3, r), a = bq(bq(blanc(L, r), 'hp', 1700), 'lp', 7200); mix(o, mul(a, (i) => env(i / SR, .03, .25, .16) * m[i] ** 2), 2.2); semis(o, 0, .6, (u) => 60 * (1 - u), (p) => grain(o, p, geo(900, 4200, r()), lerp(.001, .006, r()), .8 * pui(r, 3), .3, r), r); rupture(o, N(.02 + .05 * r()), .8, r); choc(o, 0, 105, .03, .5, r); }],
  paquet: [4, 1.9, (o, r) => { // la neige glisse des branches, siffle entre les aiguilles, tombe en deux ou trois fois
    const L = N(1.1), m = turb(L, 9, 4, r), a = bq(bq(blanc(L, r), 'hp', 1500), 'lp', 6800); mix(o, mul(a, (i) => smooth(0, .75, i / L) ** 1.6 * smooth(1, .86, i / L) * m[i]), .8); for (let k = 0, t = .72; k < 4; k++, t += .06 + .16 * r()) { const g = [1, .7, .45, .3][k] * (.7 + .6 * r()); choc(o, t, 74 + 30 * r(), .045, .9 * g, r); nappe(o, t, .008, .07, 'lp', 700, .6, 1.2 * g, r); } nappe(o, .95, .12, .20, 'bp', 3000, .5, .16, r); }],
  goutte: [6, .12, (o, r) => { nappe(o, 0, .0015, .006, 'lp', 900 + 700 * r(), .8, 1, r); grain(o, 0, geo(260, 620, r()), .008, .6, .1, r, -.15); }],                      // dans la neige : un trou mat
  plic: [6, .16, (o, r) => { const f = geo(1150, 2700, r()); grain(o, 0, 5200, .0008, .25, .5, r); grain(o, N(.004 + .008 * r()), f, .011, .9, 0, r, .10); if (r() < .4) grain(o, N(.03 + .02 * r()), f * 1.3, .008, .4, 0, r, .10); }], // sur le caillou mouillé, dans l'eau
  claquement: [6, .12, (o, r) => { modes(o, 0, [[410, .010, .8], [780, .008, .9], [1320, .005, .6], [2250, .003, .4]], 1, r, .3); nappe(o, 0, .001, .006, 'bp', 1900, .8, .5, r); }],   // bout de ruban qui bat contre le piquet
  ouf: [3, .42, (o, r) => { const L = N(.36), b = rose(L, r), e = (i) => env(i / SR, .025, .06, .07); for (const [f, q, g] of [[520, 4, 1], [1180, 6, .5], [2500, 7, .28]]) mix(o, mul(balaye(b, (i) => f * (1.12 - .25 * i / L), q), e), g * 6); }],
  whoumpf: null, noire: null, boreale: null, charbon: null, pic: null, siffle: null, grogne: null,
};

// --- Oiseaux : sifflements purs, à peine une seconde harmonique -----------------------------------------------------
// notes : [début, durée, f0, f1, niveau]
function siffle(o, notes, r, h2 = .05) { for (const [t, d, f0, f1, g] of notes) { const L = N(d), p = N(t); let ph = 0; for (let i = 0; i < L && p + i < o.length; i++) { const u = i / L; ph += TAU * geo(f0, f1, u) * (1 + .004 * Math.sin(TAU * 27 * i / SR)) / SR; const e = Math.sin(Math.PI * Math.pow(u, .7)) ** 1.2 * g; o[p + i] += (Math.sin(ph) + h2 * Math.sin(2 * ph)) * e; } } }
BREFS.noire = [3, 2.2, (o, r) => { const n = 5 + (r() * 3 | 0), k = .96 + .08 * r(), P = .25 + .03 * r(), L = []; for (let i = 0; i < n; i++) L.push([i * P, .075, 6300 * k, 5350 * k, .8 + .2 * r()], [i * P + .105, .095, 4350 * k, 4650 * k, 1]); siffle(o, L, r); }];
BREFS.boreale = [3, 2.2, (o, r) => { const n = 5 + (r() * 2 | 0), f = 4050 + 380 * r(), P = .30 + .03 * r(), L = []; for (let i = 0; i < n; i++) L.push([i * P, .185, f * 1.012, f * .985, Math.min(1, .55 + .15 * i)]); siffle(o, L, r, .03); }];
BREFS.charbon = [3, 2.2, (o, r) => { const n = 4 + (r() * 3 | 0), k = .95 + .1 * r(), P = .36 + .03 * r(), L = []; for (let i = 0; i < n; i++) L.push([i * P, .11, 5250 * k, 5050 * k, 1], [i * P + .165, .13, 3800 * k, 3720 * k, .85]); siffle(o, L, r, .07); }];
BREFS.pic = [3, 1.1, (o, r) => { const n = 11 + (r() * 5 | 0), f = geo(820, 1250, r()); let t = .005, dt = .056; for (let i = 0; i < n; i++) { const g = (i < 2 ? .75 + .12 * i : 1) * Math.pow(1 - i / n, .55); modes(o, t, [[f, .012, 1], [f * 1.52, .009, .7], [f * 2.37, .005, .45], [f * .48, .014, .4]], g, r, .12); t += dt * (.98 + .04 * r()); dt *= .972; } }]; // tambourinage : une dizaine de coups qui s'accélèrent et meurent

// --- Le papi ----------------------------------------------------------------------------------------------------------
// Quatre petites phrases en ré majeur, à trois temps, comme on sifflote sans y penser. [demi-tons depuis ré5, durée en croches]
const AIRS = [[[0, 2], [4, 1], [7, 3], [9, 1], [7, 1], [4, 1], [2, 3], [4, 1], [2, 1], [0, 1], [-3, 2], [0, 4]], [[7, 1], [9, 1], [7, 1], [4, 2], [2, 1], [4, 3], [-5, 1], [0, 1], [2, 1], [4, 2], [2, 1], [0, 4]], [[4, 3], [2, 1], [4, 1], [5, 1], [7, 3], [4, 3], [2, 2], [0, 1], [2, 4]], [[0, 1], [2, 1], [4, 1], [7, 2], [4, 1], [9, 2], [7, 1], [4, 3], [2, 1], [4, 1], [2, 1], [0, 5]]];
BREFS.siffle = [4, 5.2, (o, r, v) => { // sifflé entre les lèvres : sinus, souffle à la même hauteur, notes liées, justesse approximative
  const E = .205, A = AIRS[v], P = []; let t = .05; for (const [s, d] of A) { P.push([t, d * E * (.97 + .06 * r()), 1174.7 * Math.pow(2, (s + .16 * (r() - .5)) / 12), .75 + .25 * r()]); t = P.at(-1)[0] + P.at(-1)[1]; }
  const n = Math.min(o.length, N(t + .1)), b = blanc(n, r), fr = F(n), am = F(n); let k = 0, f = P[0][2] * .93, a = 0; for (let i = 0; i < n; i++) { const q = i / SR; while (k < P.length - 1 && q >= P[k + 1][0]) k++; const [s, d, c, g] = P[k], u = q - s; f += (c - f) * 1 / (.016 * SR); const tenue = u > 0 && u < d ? g * Math.min(1, .35 + u / .07) * (1 - .35 * smooth(.12, 1.1, u)) * (1 - .92 * smooth(d - .075, d, u)) : 0; a += (tenue - a) / (.010 * SR); fr[i] = f * (1 + .0055 * smooth(.15, .4, u) * Math.sin(TAU * 5.3 * q)); am[i] = a; }
  const s = balaye(b, (i) => fr[i], 14); let ph = 0; for (let i = 0; i < n; i++) { ph += TAU * fr[i] / SR; o[i] += am[i] * (Math.sin(ph) + .035 * Math.sin(2 * ph) + .75 * s[i]); } mix(o, mul(bq(b, 'bp', 3200, .7), (i) => am[i]), .03);
}];
const VOY = [[380, 1400, 2300], [430, 860, 2400], [520, 1650, 2450], [300, 800, 2250], [590, 1080, 2400], [255, 1050, 2150]]; // eu, o, è, ou, an, m
BREFS.grogne = [6, 1.7, (o, r, v) => { // il marmonne : cordes vocales, trois formants, bouche presque fermée
  const nb = 3 + v % 4, P = []; let t = .03; for (let i = 0; i < nb; i++) { const d = lerp(.11, .21, r()) * (i === nb - 1 ? 1.5 : 1); P.push([t, d, VOY[i === 0 && r() < .5 ? 5 : r() * 5 | 0], 122 * (1 - .20 * i / nb) * (.94 + .12 * r()), .65 + .35 * r()]); t += d + lerp(.015, .06, r()); }
  const n = Math.min(o.length, N(t + .12)), src = F(n), am = F(n), F1 = F(n), F2 = F(n), F3 = F(n), j = turb(n, 22, 2, r); let k = 0, ph = 0, f0 = P[0][3], a = 0, gp = 0, [f1, f2, f3] = VOY[5];
  for (let i = 0; i < n; i++) { const q = i / SR; while (k < P.length - 1 && q >= P[k + 1][0] - .02) k++; const [s, d, V, h, g] = P[k], u = (q - s) / d, y = 1 / (.028 * SR); f0 += (h * (1.06 - .14 * clamp(u)) - f0) * y; f1 += (V[0] - f1) * y; f2 += (V[1] - f2) * y; f3 += (V[2] - f3) * y; a += ((u > 0 && u < 1 ? g * Math.min(1, .5 + 2 * u) : .05) - a) / (.013 * SR);
    ph += f0 * (1 + .035 * (j[i] - .5)) / SR; const c = ph - Math.floor(ph), G = c < .42 ? .5 - .5 * Math.cos(Math.PI * c / .42) : c < .60 ? Math.cos(Math.PI / 2 * (c - .42) / .18) : 0; src[i] = (G - gp) * 14 + (r() * 2 - 1) * .035 * (.3 + G); gp = G; am[i] = a * (.86 + .28 * j[i]); F1[i] = f1; F2[i] = f2; F3[i] = f3; }
  mul(src, (i) => am[i]); balaye(src, (i) => F1[i], 5, o, 1); balaye(src, (i) => F2[i], 8, o, .5); balaye(src, (i) => F3[i], 9, o, .22); mix(o, bq(src, 'lp', 260), .35); bq(o, 'lp', 2600, .7);
}];

// --- La plaque part -----------------------------------------------------------------------------------------------------
// Fissure qui file, « whoumpf » de l'air chassé, un temps suspendu, puis le grondement qui enfle et se couche
function whoumpf(r) {
  const n = N(9), ch = [F(n), F(n)], com = brun(n, r), g1 = turb(n, 5, 3, r), roule = (t) => smooth(.35, 1.9, t) * Math.pow(1 - smooth(2.6, 8.6, t), 1.5);
  ch.forEach((o, c) => {
    const p = c ? .004 : 0; rupture(o, N(p), 2.2, r); rupture(o, N(p + .022), 1.6, r); semis(o, p, .55, (u) => 90 * (1 - u) ** 2, (q) => rupture(o, q, .9 * r(), r), r); // la fissure court
    let ph = 0; for (let i = 0; i < N(.9); i++) { const t = i / SR; ph += TAU * (33 + 44 * Math.exp(-t / .09)) / SR; o[i] += Math.sin(ph) * env(t, .012, .06, .15) * 3.2; } nappe(o, .01, .02, .11, 'lp', 210, .7, 9, r); nappe(o, .03, .05, .14, 'bp', 520, .6, 2.6, r);
    const gr = bq(mix(brun(n, r), com, .7), 'lp', 190), mi = bq(rose(n, r), 'bp', 430, .5), ha = bq(blanc(n, r), 'bp', 2300, .5), g2 = turb(n, 7, 3, r); for (let i = 0; i < n; i++) { const e = roule(i / SR); if (e > 0) o[i] += e * (gr[i] * 3.6 * (.45 + g1[i]) + mi[i] * 5.5 * (.3 + 1.3 * g2[i]) + ha[i] * .60 * e * g2[i]); }
    semis(o, .5, 8, (u) => 46 * roule(.5 + u * 7.5), (q) => { const a = pui(r, 2.5); grain(o, q, geo(75, 520, r()), lerp(.012, .05, r()), 1.5 * a, .55, r); }, r); // blocs
    for (let i = 0; i < N(.05); i++) o[n - 1 - i] *= i / N(.05);
  }); return niveau(ch, false);
}

// --- Air, eau, souffle ------------------------------------------------------------------------------------------------
const LOOPS = {
  vent: [9.7, 2, (n, c, r, S) => { const b = S.vent || (S.vent = rose(n, r)), a = mix(rose(n, r), b, .7), m = turb(n, 2.3, 5, r, .66); return mul(a, (i) => .45 + 1.1 * m[i]); }], // l'air bouillonne : de 2 à 40 variations par seconde
  aigu: [5.7, 2, (n, c, r) => mul(bq(blanc(n, r), 'hp', 1800, .6), ((m) => (i) => .3 + 1.4 * m[i] ** 1.5)(turb(n, 3.1, 4, r)))],
  tenu: [4.9, 1, (n, c, r) => blanc(n, r)],                                                                                                         // matière des sifflements du vent
  aspi: [5.9, 1, (n, c, r) => mul(mix(rose(n, r), blanc(n, r), .22), ((m) => (i) => .75 + .5 * m[i])(turb(n, 19, 3, r)))],
  peau: [5.3, 1, (n, c, r) => { const f = courbe(n, 4, r), z = bq(pulses(n, (i) => 105 + 70 * f[i], .25, r), 'lp', 420), a = bq(bq(blanc(n, r), 'bp', 1500, .42), 'lp', 5200); return mul(a, (i) => .8 + Math.min(.6, 4 * Math.max(0, z[i]))); }], // le poil frotte
  ruisseau: [6.3, 2, (n, c, r) => { const o = F(n), m = turb(n, 4, 3, r); semis(o, 0, n / SR, 300, (p) => { const f = geo(330, 3300, r()); grain(o, p, f, 2.2 / f + .002, .8 * pui(r, 3.5) * Math.sqrt(500 / f), .02, r, .06); }, r); mix(o, mul(bq(rose(n, r), 'bp', 620, .5), (i) => .4 + m[i]), .30); return mix(o, bq(blanc(n, r), 'bp', 2600, .5), .018); }],
  cri: [6.1, 1, (n, c, r) => { // la carre qui colle et glisse sur la glace : cris brefs et rauques, jamais deux fois la même note
    const o = F(n), b = bq(blanc(n, r), 'lp', 320), fr = F(n), am = F(n); for (let t = .02; t < n / SR - .3; t += .02 + .16 * r() * r()) { const L = N(lerp(.04, .20, r())), f = geo(1250, 2900, r()), gl = (r() - .4) * .5, g = .25 + .75 * r(), tr = 38 + 34 * r(), p = N(t); let ph = 0; for (let i = 0; i < L; i++) { const u = i / L, w = f * Math.pow(2, gl * u) * (1 + 2.2 * b[p + i]), e = g * Math.sin(Math.PI * u) ** .8 * (.55 + .45 * Math.sin(TAU * tr * i / SR)); ph += TAU * w / SR; fr[p + i] = w; am[p + i] = e; o[p + i] += e * .55 * (Math.sin(ph) + .5 * Math.sin(2 * ph + 1) + .35 * Math.sin(3 * ph + 2) + .2 * Math.sin(4 * ph)); } t += L / SR; }
    for (let i = 1; i < n; i++) if (!fr[i]) fr[i] = fr[i - 1] || 1800; const w = blanc(n, r), h = F(n); balaye(w, (i) => fr[i], 9, h, 3.2); balaye(w, (i) => fr[i] * 2.1, 7, h, 1.8); return mix(mix(o, mul(h, (i) => am[i])), bq(blanc(n, r), 'hp', 3500), .05); }],
  arrache: [3.1, 1, (n, c, r) => { const o = F(n), m = turb(n, 26, 3, r); semis(o, 0, n / SR, 1500, (p) => grain(o, p, geo(900, 6200, r()), lerp(.0002, .001, r()), (.25 + m[p] ** 2 * 2) * pui(r, 2), .5, r), r); return bq(o, 'hp', 650); }], // colle qui lâche
};

// --- Réverbération de la forêt : quelques troncs, puis un fond diffus et sourd ----------------------------------------------
function echo(r) {
  const n = N(.62), ch = [F(n), F(n)]; for (const o of ch) { for (let k = 0; k < 34; k++) { const t = .007 + .085 * r() ** 1.3; grain(o, N(t), geo(500, 3200, r()), .0012, .9 * (1 - t * 7) * (r() < .5 ? -1 : 1), .4, r); }
    mix(o, mul(bq(blanc(n, r), 'lp', 1300), (i) => Math.exp(-i / SR / .11)), .32); mix(o, mul(bq(blanc(n, r), 'bp', 3000, .6), (i) => Math.exp(-i / SR / .055)), .25); for (let i = 0; i < 2400; i++) o[n - 1 - i] *= i / 2400; } return ch;
}

// --- Liste des recettes : [nom, variante, fabrique] ---------------------------------------------------------------------
export function recettes() {
  const L = [], add = (nom, v, f) => L.push([nom, v, () => f(mulberry(1877 + L.length * 7919 + nom.length * 131 + v * 17))]);
  for (const k in LOOPS) { const S = {}; add(k, 0, (r) => boucle(LOOPS[k][0], LOOPS[k][1], (n, c) => LOOPS[k][2](n, c, r, S))); }
  NEIGE.forEach((f, t) => add('neige' + t, 0, (r) => boucle([6.3, 7.1, 4.1, 7.7, 5.3, 6.1, 5.7, 4.9, 3.7][t], 1, (n) => f(n, r)))); // plus long quand le grain se remarque
  add('echo', 0, echo);   // les 18 premières suffisent pour monter le graphe
  PAS.forEach((f, t) => { for (let v = 0; v < 4; v++) add('pas' + t, v, (r) => { const o = F(N(.62)); f(o, r); return bref(o); }); });
  for (const k in BREFS) if (BREFS[k]) for (let v = 0; v < BREFS[k][0]; v++) add(k, v, (r) => { const o = F(N(BREFS[k][1])); BREFS[k][2](o, r, v); return bref(o); });
  add('whoumpf', 0, whoumpf); return L.concat(genepi({ N, F, SR, TAU, bq, blanc, mix, mul, env, grain, balaye, bref }));
}
// Dans le travailleur : on fabrique et on envoie, son par son
if (typeof document === 'undefined' && typeof WorkerGlobalScope !== 'undefined') { for (const [nom, v, f] of recettes()) { const ch = f(); postMessage({ nom, v, ch }, ch.map((a) => a.buffer)); } postMessage({ fin: true }); }
