// Le montage : repère les moments forts de la partie, essaie des dizaines de cadres pour chacun, garde la meilleure suite.
import { T as SOL, toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, mulberry, smooth } from '../core/noise.js';
import { BANDE, PAS, Piste, SEUIL, Scene, dir } from './scene.js';

export const DUREE = 60, NOEUDS = 33;
const DEG = Math.PI / 180, cloche = (v, m, s) => Math.exp(-.5 * ((v - m) / s) ** 2);

// ---------------------------------------------------------------- familles de cadres
// g : 'poste' (caméra posée, qui glisse à peine) ou 'suivi' (elle accompagne). Tirages entre deux bornes :
//   r distance au skieur, h hauteur au-dessus du sol ou el élévation vue du skieur (degrés), foc focale (mm, équivalent 24 x 36)
//   az cap skieur -> caméra (degrés, absolu) ou rel (par rapport à sa marche), ecart largeur du tirage, suit part de panoramique, t taille visée (part de la hauteur)
const C = {
  large: { g: 'poste', r: [24, 80], el: [3, 24], foc: [24, 38], suit: [0, .5], glisse: [.5, 3], t: .085, n: 46 },
  vigie: { g: 'poste', r: [12, 34], h: [1.1, 5], foc: [30, 60], suit: [.1, .7], glisse: [.2, 1], t: .16, n: 40 },
  ras: { g: 'poste', r: [2.6, 6.5], h: [.32, .6], foc: [22, 32], suit: [.15, .6], glisse: [.05, .3], t: .5, n: 34, min: .3 },
  rail: { g: 'suivi', r: [8, 17], el: [2, 10], foc: [35, 60], rel: 90, deux: true, ecart: 30, w: [-3, 3], t: .22, n: 34 },
  helico: { g: 'suivi', r: [18, 50], el: [10, 28], foc: [28, 45], w: [1.5, 4], deuxw: true, t: .1, n: 40, min: 4 },
  face: { g: 'suivi', r: [7, 14], el: [3, 13], foc: [40, 75], rel: 0, ecart: 32, w: [-3, 3], t: .3, n: 34 },
  dos: { g: 'suivi', r: [6, 12], el: [9, 20], foc: [24, 32], rel: 180, ecart: 26, w: [-3, 3], t: .22, n: 28 },
  contre: { g: 'poste', r: [12, 48], el: [-26, -5], foc: [35, 85], suit: [.1, .6], glisse: [.2, 1.2], t: .13, n: 60, min: .45 },
  tele: { g: 'poste', r: [110, 330], el: [-6, 5], foc: [150, 330], suit: [.3, .9], glisse: [1, 5], t: .15, n: 60, min: 1.5 },
  cime: { g: 'poste', r: [28, 50], el: [4.5, 9], foc: [52, 70], suit: [0, .3], glisse: [.4, 2], t: .19, n: 80, min: .6 },            // au sommet : lui et la Vierge de dos sur la mer de nuages, le mont Blanc en face
  zenith: { g: 'suivi', r: [12, 30], el: [72, 86], foc: [28, 40], w: [3, 8], deuxw: true, t: .14, n: 20, min: 6 },
};

// ---------------------------------------------------------------- moments
// Chaque moment : durée de base (s), fenêtre de départ possible (s de jeu), vitesse, cadres, poids (3 = indispensable), goûts du score
function moments(P, j, auto) {
  const { alt, n } = P, M = [], ev = (t) => j.evts.filter((e) => e.type === t), iS = P.ph.findIndex((v) => v >= 1), tS = iS < 0 ? P.fin : iS * PAS, iD = P.ph.findIndex((v) => v >= 2), tD = iD < 0 ? P.fin : iD * PAS, iF = P.ph.findIndex((v) => v >= 3), tF = iF < 0 ? P.fin : iF * PAS;
  const haut = (a) => { let r = -1; for (let i = 0; i * PAS < tS && i < n; i++) if (alt[i] < a) r = i; return (r + 1) * PAS; }, bas = (a) => { for (let i = Math.max(0, tD / PAS | 0); i < n; i++) if (alt[i] < a) return i * PAS; return P.fin; };   // dernier passage en montant, premier en descendant
  const add = (nom, d, fen, prises, poids, o = {}) => { if (fen[1] < fen[0]) fen[1] = fen[0]; if (fen[0] < P.fin - 1) M.push({ nom, d, fen, prises, poids, rate: 1, ...o }); };
  // Meilleur centre d'une fenêtre pour une note par point de piste
  const pic = (a, b, f, l = 5) => { let bv = 0, bi = -1; for (let i = Math.max(l, a / PAS | 0); i < Math.min(n - l, b / PAS); i++) { let v = 0; for (let q = -l; q <= l; q++) v += f(i + q); if (v > bv) { bv = v; bi = i; } } return bi < 0 ? null : { t: bi * PAS, v: bv / (2 * l + 1) }; };
  const nuit = (a) => (a > 1440 && a < 1606 ? { clair: .42, brume: true } : {}), net = (i) => alt[i] > 1625 || alt[i] < 1400, neige = (i) => P.type[i] >= SOL.POWDER && P.type[i] !== SOL.WATER;

  add('aube', 5.2, [1, 9], [{ ...C.vigie, r: [5, 13], h: [.7, 2.6], foc: [22, 32], t: .34, suit: [.1, .6], n: 70 }, { ...C.dos, r: [6, 11], el: [4, 14], t: .3 }, { ...C.rail, r: [5, 10], el: [2, 10], foc: [24, 34], t: .32 }], 3, { ciel: .26, net: .92 });
  add('champs', 3.6, [haut(1072), haut(1125)], [C.rail, C.vigie, C.ras], 1.8, { ciel: .12 });
  add('hameau', 4, [haut(1192), haut(1244)], [{ ...C.vigie, r: [10, 30], h: [1.4, 6], foc: [28, 50], t: .16, n: 60 }, { ...C.rail, r: [9, 18], t: .2 }, { ...C.helico, r: [14, 32], el: [8, 24], t: .15 }], 2.6, { maison: 1.4, ciel: .15, net: .86 });   // les Nants : il passe entre les maisons
  add('foret', 4.2, [haut(1262), haut(1372)], [C.vigie, { ...C.rail, t: .2 }, { ...C.helico, r: [14, 30], t: .15 }], 3, { foret: 1, ciel: .12 });
  // Dépassement : le papi passe devant
  let double = -99; if (j.cles[1].length) { let best = null; for (let i = 6; i * PAS < tS - 3; i++) if (P.pi[i] && P.pi[i - 5]) { const f = (k) => { const [a, b] = dir(P.cap[k]); return (P.px[k] - P.x[k]) * a + (P.pz[k] - P.z[k]) * b; }, d = Math.hypot(P.px[i] - P.x[i], P.pz[i] - P.z[i]); if (f(i - 5) < 0 && f(i) >= 0 && d < 7 && (!best || d < best.d)) best = { t: i * PAS, d }; } if (best) double = best.t; if (best) add('papi', 3.8, [best.t - 2.6, best.t - 1.2], [C.rail, { ...C.vigie, r: [8, 20], t: .2 }, C.face, C.dos], 3, { deux: true, ...nuit(P.lit(P.alt, best.t)) }); }
  const K = ev('kickOK').filter((e) => e.t < tS && Math.abs(e.t - double) > 6 && (toAlt(e.y) > 1130 && toAlt(e.y) < 1440 || toAlt(e.y) > 1630)); K.sort((a, b) => cloche(toAlt(b.y), 1330, 90) - cloche(toAlt(a.y), 1330, 90)); if (K[0]) add('conversion', 3.2, [K[0].t - 1.8, K[0].t - 1.2], [{ ...C.vigie, r: [6, 14], t: .34 }, { ...C.contre, r: [6, 16], t: .34, foc: [35, 60] }, { ...C.rail, r: [6, 11], t: .34, w: [2, 5] }], 2.1);
  add('piquets', 4.6, [haut(1496), haut(1545)], [{ ...C.dos, r: [5, 9], t: .28 }, { ...C.rail, r: [5, 10], t: .3 }, { ...C.face, r: [5, 9], t: .3 }], 3, { clair: .55, brume: true });
  add('lueur', 3.6, [haut(1546), haut(1562)], [{ ...C.vigie, r: [6, 15], h: [.6, 3], t: .2 }, { ...C.contre, r: [7, 16], t: .2 }, { ...C.dos, t: .2 }], 2, { clair: .3, brume: true, contre: 1 });
  add('percee', 6.6, [haut(1558), haut(1592)], [{ ...C.large, el: [8, 24], r: [14, 32], foc: [22, 32], t: .17, n: 60 }, { ...C.helico, r: [13, 32], el: [7, 26], foc: [22, 32], t: .17, n: 420 }], 3, { mer: 1.2, mini: .2, blanc: .5, ciel: .22, mouv: 1, net: .9, perce: 1 });   // l'oeil est encore dans la nappe, il en sort pendant le plan
  add('pente', 4.4, [haut(1668), haut(1735)], [{ ...C.large, r: [18, 60], foc: [28, 50], t: .13 }, C.tele, { ...C.helico, r: [16, 44], t: .13 }], 1.8, { mer: .8, blanc: .35, ciel: .25, mouv: 1 });
  add('crete', 3.4, [haut(1800), haut(1848)], [C.contre], 2.1, { ciel: .6, contre: .6, net: .92 });
  if (tS < P.fin) {
    add('arrivee en haut', 4.4, [tS - 4.5, tS - 1], [{ ...C.helico, r: [11, 28], foc: [24, 35], el: [8, 22], t: .19 }, { ...C.large, r: [12, 30], t: .18 }], 3, { mer: 1.2, blanc: .7, ciel: .26, net: .93, vierge: .6 });
    add('sommet', 6, [tS + 3.8, tS + 4.2], [{ ...C.cime, az: 297.9, ecart: 4 }], 3, { mer: .8, blanc: 1.6, ciel: .3, rate: .85, vierge: .9 });
  }
  if (tD < P.fin) {
    add('plongeon', 3.6, [tD + .4, tD + 1.5], [{ ...C.vigie, r: [6, 18], h: [1, 4], foc: [24, 40], t: .24, suit: [0, .5], n: 60 }, { ...C.dos, t: .24 }], 3, { mer: 1, blanc: .8, ciel: .3, fuite: .5 });
    const d0 = tD + 3.5, dn = tF - 9;
    const g = pic(d0, dn, (i) => (neige(i) && !P.airborne[i] && net(i) ? (Math.abs(P.lean[i]) * .8 + P.brake[i] * .8) * smooth(4, 11, P.speed[i]) * (alt[i] > 1600 ? 1.3 : 1) * (P.type[i] === SOL.POWDER || P.type[i] === SOL.WIND || P.type[i] === SOL.SLAB ? 1.25 : 1) : 0)); if (g && g.v > .15) add('gerbe', 3, [g.t - .95, g.t - .6], [{ ...C.vigie, r: [5, 13], h: [.5, 1.6], foc: [50, 100], t: .36, suit: [.6, 1] }, { ...C.face, r: [6, 11], foc: [50, 85], t: .38 }], 2.2, { rate: .42, fuite: -.4, net: .93 });
    // Plus long saut
    let sa = null; for (let i = Math.max(1, d0 / PAS | 0); i < Math.min(n, dn / PAS); i++) if (P.airborne[i] && !P.airborne[i - 1]) { let e = i; while (e < n && P.airborne[e]) e++; const L = (e - i) * PAS; if (net(i) && L >= .3 && (!sa || L > sa.L)) sa = { t: i * PAS, L }; } if (sa) add('saut', 2.7, [sa.t + sa.L / 2 - .85, sa.t + sa.L / 2 - .6], [{ ...C.vigie, r: [6, 16], h: [.35, 1], foc: [35, 70], t: .3, suit: [.4, .9], min: .35 }, { ...C.contre, r: [7, 20], t: .28 }], 2.1, { rate: .5, net: .96 });
    const x = croisement(P, tD, dn); if (x) add('trace croisée', 2.8, [x.t - 1.6, x.t - 1.1], [C.zenith, { ...C.helico, el: [32, 55], r: [14, 30], t: .15 }], 2.2);
    add('courbes', 3, [tD + 6, bas(1690) - 3], [C.zenith, { ...C.large, el: [14, 40], r: [16, 44], t: .15 }, { ...C.helico, r: [12, 32], t: .15 }], 1.9, { mer: .7, blanc: .3 });
    add('face', 2.8, [tD + 5, bas(1640) - 3], [C.face, { ...C.dos, foc: [22, 28], n: 14 }], 2.15, { mer: .4, blanc: .2, ciel: .25 });
    add('sous-bois', 2.7, [bas(1385), Math.max(bas(1385), bas(1256) - 2.7)], [{ ...C.dos, t: .24 }, C.face, C.vigie], ev('fall').length ? 1.9 : 2.1, { foret: .6 });
    add('champs du bas', 2.6, [bas(1150), Math.max(bas(1150), tF - 9)], [C.ras, C.vigie, C.rail], 1);
  }
  for (const [e, nom] of [[ev('slab')[0], 'plaque'], [ev('fall').sort((a, b) => (b.v || 0) - (a.v || 0))[0], 'chute']]) if (e && net(P.k(e.t))) add(nom, nom === 'plaque' ? 4 : 2.8, [e.t - 1.4, e.t - .9], nom === 'plaque' ? [{ ...C.large, r: [24, 70], t: .09 }, C.helico] : [{ ...C.vigie, r: [6, 18], t: .28 }, C.rail, C.face, { ...C.helico, r: [9, 20], t: .24 }], nom === 'plaque' ? 3 : 2.1, nom === 'plaque' ? {} : { net: .9, bas: true });
  const va = auto ? Math.atan2(auto.x - P.lit(P.x, tF), P.lit(P.z, tF) - auto.z) / DEG : 0;   // de lui vers la voiture : l'oeil se met derrière elle, il arrive en face
  if (tF < P.fin) add('voiture', 4.6, [tF - 3.6, tF - 1.6], [{ ...C.vigie, az: va, ecart: 26, r: [18, 36], h: [1, 5.5], foc: [30, 55], t: .16, oy: [.15, .66], suit: [0, .6], n: 460 }, { ...C.vigie, r: [5, 26], h: [.9, 5], foc: [24, 50], t: .22, suit: [0, .7], n: 160 }], 3, { ciel: .06, auto: true });
  return M;
}
// La descente recoupe la trace de montée : point où l'angle, l'altitude et la vitesse sont les meilleurs
function croisement(P, tD, fin) {
  const G = new Map(), k = (x, z) => Math.round(x / 4) * 4096 + Math.round(z / 4); for (let i = 0; i * PAS < tD - 12; i += 2) G.set(k(P.x[i], P.z[i]), i); let r = null;
  for (let i = (tD + 4) / PAS | 0; i < fin / PAS; i++) { if (P.airborne[i] || P.speed[i] < 4 || P.alt[i] < 1630 && P.alt[i] > 1400) continue; const q = G.get(k(P.x[i], P.z[i])); if (q === undefined || Math.hypot(P.x[q] - P.x[i], P.z[q] - P.z[i]) > 2) continue; const a = Math.abs(Math.sin(P.capNet[i] - P.capNet[q])), v = a * (P.alt[i] > 1600 ? 1.5 : .7) * smooth(3, 10, P.speed[i]); if (a > .5 && (!r || v > r.v)) r = { t: i * PAS, v }; }
  return r;
}

// Garde 18 plans au plus et répartit 60 s exactement, en images (60 par seconde, nombres pairs)
function repartir(M) {
  M.sort((a, b) => a.fen[0] - b.fen[0]); while (M.length > 18) { let k = -1; for (let i = 0; i < M.length; i++) if (M[i].poids < 3 && (k < 0 || M[i].poids < M[k].poids || M[i].poids === M[k].poids && M[i].d < M[k].d)) k = i; if (k < 0) break; M.splice(k, 1); }
  const S = () => M.reduce((s, m) => s + m.f, 0); let a = .3, b = 4; for (let q = 0; q < 40; q++) { const k = (a + b) / 2; for (const m of M) m.f = clamp(m.d * k, 2.5, 7); if (S() > DUREE) b = k; else a = k; }
  for (const m of M) m.f = Math.round(m.f * 30) * 2; let r = DUREE * 60 - S(); for (let i = 0; r && i < 4000; i++) { const m = M[(i * 7) % M.length], d = Math.sign(r) * 2; if (m.f + d >= 150 && m.f + d <= 420) { m.f += d; r -= d; } } for (const m of M) m.d = m.f / 60; return M;
}

// ---------------------------------------------------------------- du tirage à la trajectoire : 33 noeuds [x, y, z, cap, tangage, focale]
function lisser(a, k, n) { for (let q = 0; q < n; q++) { let p = a[k]; for (let i = 6 + k; i < a.length - 6; i += 6) { const v = a[i]; a[i] = (p + 2 * v + a[i + 6]) / 4; p = v; } } }
export function cuire(p, P, Sc) {
  const N = new Float32Array(NOEUDS * 6), m = [0, 0, 0], S = [0, 0, 0], e = Math.cos(p.el), s = Math.sin(p.el), tm = p.t0 + p.rate * p.d / 2; P.point(m, P.doux, tm); let sur = 0, fixe = 0;
  const [bx, bz] = dir(p.a), [gx, gz] = dir(p.ga), y0 = p.h ? Sc.sol(m[0] + bx * p.r, m[2] + bz * p.r) + p.h : m[1] + p.r * s, r0 = p.h ? p.r : p.r * e;
  for (let k = 0; k < NOEUDS; k++) {
    const u = k / (NOEUDS - 1), t = p.t0 + p.rate * p.d * u, o = k * 6; let x, y, z;
    if (p.g === 'poste') { x = m[0] + bx * r0 + gx * p.gl * (u - .5); z = m[2] + bz * r0 + gz * p.gl * (u - .5); y = y0 + p.gy * (u - .5); }
    else { P.point(S, P.doux, t); const [ax, az] = dir((p.rel ? P.lit(P.cap, t) : 0) + p.a + p.w * p.d * (u - .5)), r = p.r * (1 + p.zoom * (u - .5)); x = S[0] + ax * r * e; z = S[2] + az * r * e; y = S[1] + r * s; }
    const g = Sc.sol(x, z) + p.min; if (y < g) { sur = Math.max(sur, g - y); if (p.g === 'poste') fixe = Math.max(fixe, g - y); else y = g; } N[o] = x; N[o + 1] = y; N[o + 2] = z;
  }
  if (sur > p.r * .45 + .5) return null; if (fixe) for (let k = 0; k < NOEUDS; k++) N[k * 6 + 1] += fixe;
  if (p.g === 'suivi') { lisser(N, 1, 14); for (let k = 0; k < NOEUDS; k++) { const o = k * 6; N[o + 1] = Math.max(N[o + 1], Sc.sol(N[o], N[o + 2]) + p.min * .85); } lisser(N, 1, 3); }
  // Visée : le skieur tombe au point voulu du cadre ; « suit » dose le panoramique autour du milieu du plan
  const tH = 18 / p.foc, dy = Math.atan(p.ox * tH), dp = Math.atan(p.oy * tH / BANDE); let c = 0;
  for (let k = 0; k < NOEUDS; k++) { const o = k * 6; P.point(S, P.net, p.t0 + p.rate * p.d * k / (NOEUDS - 1)); const x = S[0] - N[o], y = S[1] - N[o + 1], z = S[2] - N[o + 2], a = Math.atan2(x, -z); c = k ? c + angDiff(a, c) : a; N[o + 3] = c; N[o + 4] = Math.atan2(y, Math.hypot(x, z)); N[o + 5] = p.foc * (1 + p.serre * k / (NOEUDS - 1)); }
  const M = (NOEUDS >> 1) * 6, a0 = N[M + 3], b0 = N[M + 4], f = p.g === 'suivi' ? 1 : p.suit; for (let k = 0; k < NOEUDS; k++) { const o = k * 6; N[o + 3] = a0 + (N[o + 3] - a0) * f - dy; N[o + 4] = clamp(b0 + (N[o + 4] - b0) * f - dp, -1.5, 1.2); } const q = p.g === 'suivi' ? 6 : 3; lisser(N, 3, q); lisser(N, 4, q); return N;
}
export function oeil(N, u, o) { // Catmull-Rom entre les noeuds -> o = [x, y, z, cap, tangage, focale]
  const f = (NOEUDS - 1) * clamp(u), i = Math.min(NOEUDS - 2, Math.floor(f)), t = f - i, a = Math.max(0, i - 1) * 6, b = i * 6, c = b + 6, d = Math.min(NOEUDS - 1, i + 2) * 6;
  for (let k = 0; k < 6; k++) { const A = N[a + k], B = N[b + k], C_ = N[c + k], D = N[d + k]; o[k] = .5 * (2 * B + (C_ - A) * t + (2 * A - 5 * B + 4 * C_ - D) * t * t + (3 * B - A - 3 * C_ + D) * t * t * t); } return o;
}

// ---------------------------------------------------------------- note d'un cadre : 0 = à jeter
export function noter(p, N, P, Sc, m) {
  const S = [0, 0, 0], Q = [0, 0, 0], O = [0, 0, 0]; let vis = 0, dans = 0, brume = 0, fond = 0, prev = null, vx = 0, vmax = 0, px = 0, deux = 0; const J = 9, tm = p.t0 + p.rate * p.d / 2;
  for (let i = 0; i < J; i++) {
    const o = Math.round(i / (J - 1) * (NOEUDS - 1)) * 6, t = p.t0 + p.rate * p.d * i / (J - 1); O[0] = N[o]; O[1] = N[o + 1]; O[2] = N[o + 2]; P.point(S, { x: P.x, y: P.y, z: P.z }, t);
    if (Sc.dedans(O[0], O[1], O[2])) return 0; const c = O[1] - Sc.sol(O[0], O[2]); if (c < p.min * .6 - .1) return 0;
    const q = Sc.projeter(O[0], O[1], O[2], N[o + 3], N[o + 4], 18 / N[o + 5], S), ok = q.f > 1.4 && Math.abs(q.x) < .92 && q.y < .86 && q.y > Math.min(-.2, N[o + 5] * BANDE / (18 * q.f) - .96);   // les pieds aussi
    if (ok) dans++; if (i === J >> 1 && !ok) return 0;
    if (ok && i % 2 === 0) { Q[0] = S[0]; Q[1] = S[1] + .55; Q[2] = S[2]; let w = .4 * Sc.libre(O, S) + .3 * Sc.libre(O, Q); Q[1] = S[1] - .55; w += .3 * Sc.libre(O, Q); vis += w; if (w < .6 && i > 0 && i < J - 1) return 0; } if (i % 4 === 0) fond += Sc.fond(O, S) / 3; if (i % 4 === 0) brume += Sc.brume(O, S, m.clair || 0) / 3; if (prev !== null) { vx += q.x - prev; vmax = Math.max(vmax, Math.abs(q.x - prev)); } prev = q.x; if (i === 0) px = q.x;
    { const a = P.k(t); if (P.pi[a] && Math.hypot(P.px[a] - O[0], P.pz[a] - O[2]) < Math.min(4.5, p.r * .55) && Math.abs(P.y[a] - O[1]) < 5) return 0; }   // le papi traverserait la caméra
    if (m.deux) { const a = P.k(t); if (P.pi[a]) { const r = Sc.projeter(O[0], O[1], O[2], N[o + 3], N[o + 4], 18 / N[o + 5], [P.px[a], S[1], P.pz[a]]); if (r.f > 1.4 && Math.abs(r.x) < .96 && Math.abs(r.y) < .9) deux += 1 / J; } }
  }
  // La voiture en entier, assez grande, lui à côté et non devant
  if (m.auto && Sc.auto) { const A = Sc.auto; deux = 0; for (const u of [.5, .95]) { const o = Math.round(u * (NOEUDS - 1)) * 6, C = [N[o], N[o + 1], N[o + 2]], h = 18 / N[o + 5], a = { ...Sc.projeter(...C, N[o + 3], N[o + 4], h, [A.x, A.y + .7, A.z]) }, s = Sc.projeter(...C, N[o + 3], N[o + 4], h, P.point(S, P, p.t0 + p.rate * p.d * u)); deux += .5 * Sc.voiture(C, N[o + 3], N[o + 4], h) ** 3 * smooth(.08, .24, 1.8 / (a.f * h)) * (s.f > a.f + 2 ? 1 : .3 + .7 * smooth(.1, .3, Math.abs(a.x - s.x))); } }
  vis /= (J + 1) / 2; dans /= J; if (vis < (m.net || .78) || dans < .77 || brume < (m.brume ? .22 : .55)) return 0; if (m.deux && deux < .6) return 0;
  const pq = (Sc.w.poles || []).filter((q) => Math.hypot(q.x - O[0], q.z - O[2]) < p.r + 12); let barre = 0; const pp = { x: 0, y: 0, z: 0 }, pl = [pp];
  // Entre deux relevés aussi : un sapin passe devant le skieur en un tiers de seconde
  for (let i = 1; i < J * 5 - 5; i++) if (i % 5) { const u = i / (J * 5 - 5), f = u * (NOEUDS - 1), a = Math.min(NOEUDS - 2, f | 0) * 6, g = f - a / 6; for (let k = 0; k < 3; k++) O[k] = lerp(N[a + k], N[a + 6 + k], g); P.point(S, P, p.t0 + p.rate * p.d * u); if (Sc.libre(O, S) < .55 || pq.length && Sc.barre(pq, O, S) && ++barre > 3) return 0; { const a = P.k(p.t0 + p.rate * p.d * u); if (P.pi[a]) { pp.x = P.px[a]; pp.z = P.pz[a]; pp.y = Sc.sol(pp.x, pp.z); if (Math.hypot(pp.x - S[0], pp.z - S[2]) > 1 && Sc.barre(pl, O, S, .62) && ++barre > 2) return 0; } } if (m.bas) { S[1] -= .65; if (Sc.libre(O, S) < .55) return 0; } }   // bas : il finit couché
  // La Vierge entière dans l'image, à l'écart de lui ; un peu de ciel au-dessus du mont Blanc
  if (m.vierge) { const o = (NOEUDS >> 1) * 6, V = Sc.vierge, q = (x, y, z) => ({ ...Sc.projeter(N[o], N[o + 1], N[o + 2], N[o + 3], N[o + 4], 18 / N[o + 5], [x, y, z]) }), a = q(V.x, V.y - .1, V.z), b = q(V.x, V.y + V.h, V.z), s = q(P.lit(P.x, tm), P.lit(P.y, tm) + 1, P.lit(P.z, tm)); deux = a.f > 3 && Math.max(Math.abs(a.x), Math.abs(b.x)) < .85 && a.y > -.92 && b.y < .88 ? smooth(.05, .14, Math.abs(a.x - s.x)) : 0; const M = q(...Sc.blanc); if (M.f > 0 && Math.abs(M.x) < .95) deux *= smooth(.97, .84, M.y) * (.4 + .6 * smooth(.95, .78, Math.abs(M.x))); }
  const auto = m.auto ? .04 + .96 * deux : m.vierge ? 1 - m.vierge * (1 - deux) : 1;
  const o = (NOEUDS >> 1) * 6, d = Math.hypot(N[o] - P.lit(P.x, p.t0 + p.rate * p.d / 2), N[o + 1] - P.lit(P.y, p.t0 + p.rate * p.d / 2) - 1, N[o + 2] - P.lit(P.z, p.t0 + p.rate * p.d / 2)), taille = 1.8 * p.foc * BANDE / (36 * d);
  if (taille < .06 || taille < .13 && (vis < .92 || fond < .5) || fond < .15) return 0; let pano = 0; for (let k = 1; k < NOEUDS; k++) pano = Math.max(pano, Math.abs(N[k * 6 + 3] - N[k * 6 - 3]) / (p.d / (NOEUDS - 1)) / (36 / p.foc)); if (pano > .75) return 0;   // balayage trop vif, en largeurs d'image par seconde
  let v = (m.perce ? .5 + m.perce * cloche(N[1], SEUIL - .5, 1.3) : 1) * cloche(Math.log(taille / p.tv), 0, .42) * (.3 + .7 * vis * vis) * (.4 + .6 * dans) * (m.brume ? lerp(.6, 1, clamp(cloche(brume, .5, .25))) : brume) * lerp(taille < .16 ? .2 : .65, 1, clamp(fond) ** 2) * (m.mouv && p.g === 'suivi' ? 1.25 : 1);
  v *= .8 + .2 * cloche(Math.abs(p.ox), .34, .2) + .12 * (vx * px < 0 ? 1 : 0); if (p.g === 'poste') v *= .8 + .2 * smooth(.02, .2, Math.abs(vx)); v *= 1 - .4 * smooth(.35, .7, vmax * (J - 1) / p.d);
  const bo = Sc.bouche(N[o], N[o + 1], N[o + 2], N[o + 3], N[o + 4], 18 / N[o + 5]); if (bo > .2) return 0; v *= 1 - 1.6 * bo; const R = Sc.regard(N[o], N[o + 1], N[o + 2], N[o + 3], N[o + 4], 18 / N[o + 5]), al = P.lit(P.alt, p.t0), s = Sc.soleil(P.lit(P.clk, tm)); if (al > 1600) { let q = 0; for (const u of [.15, .5, .85]) q += Sc.jour(P.point(S, P.net, p.t0 + p.rate * p.d * u), P.lit(P.clk, tm)) / 3; v *= .4 + .6 * q; }
  if (m.ciel !== undefined) v *= .45 + .55 * cloche(R.ciel, m.ciel, .16); if (m.mini) v *= lerp(.04, 1, smooth(m.mini * .4, m.mini, R.mer)); if (m.perce) v *= smooth(.01, .12, R.ciel); if (m.mer) v *= 1 + m.mer * (smooth(.02, .22, R.mer) - .3 * smooth(.45, .7, R.mer)); if (m.blanc) v *= 1 + m.blanc * R.blanc * (.4 + .6 * smooth(0, .12, R.loin)); if (m.foret) v *= .7 + m.foret * .5 * smooth(.05, .4, R.foret); if (m.maison) v *= .25 + m.maison * Sc.maisons(N[o], N[o + 1], N[o + 2], N[o + 3], N[o + 4], 18 / N[o + 5]);
  if (al > 1600 && p.el < 1.2) { const c = Math.cos(N[o + 3] - s.cap); v *= m.contre ? 1 + m.contre * .5 * c : .85 + .3 * cloche(c, .35, .5); } else if (m.contre) v *= 1 + .3 * Math.cos(N[o + 3] - s.cap);
  if (m.fuite) { const c = Math.cos(N[o + 3] - P.lit(P.capNet, p.t0 + p.rate * p.d / 2)); v *= 1 + m.fuite * c; } return v * auto;
}

// ---------------------------------------------------------------- tirage
function tirer(c, m, r, P, Sc) {
  const e = (b) => lerp(b[0], b[1], r()), t0 = lerp(m.fen[0], m.fen[1], r()), poste = c.g === 'poste', sg = () => (r() < .5 ? -1 : 1);
  const p = { g: c.g, nom: m.nom, genre: c.nom, t0, d: m.d, rate: m.rate, clair: m.clair || 0, foc: Math.round(e(c.foc)), el: c.el ? e(c.el) * DEG : 0, h: c.h ? e(c.h) : 0, min: c.min ?? 1, tv: c.t, serre: r() < .5 ? .05 * r() : 0, suit: c.suit ? e(c.suit) : 1, gl: 0, gy: 0, ga: 0, w: 0, zoom: (r() - .5) * .16, rel: c.rel !== undefined };
  p.r = clamp(1.8 * p.foc * BANDE / (36 * c.t) * lerp(.72, 1.4, r()), c.r[0], c.r[1]);   // la distance découle de la taille voulue
  p.a = c.rel !== undefined ? (c.rel * (c.deux ? sg() : 1) + (r() * 2 - 1) * c.ecart) * DEG : c.az !== undefined ? (c.az + (r() * 2 - 1) * c.ecart) * DEG : r() * Math.PI * 2; if (c.w) p.w = e(c.w) * (c.deuxw ? sg() : 1) * DEG;
  if (poste) { const l = e(c.glisse); p.gl = l * sg(); p.ga = p.a + (r() < .6 ? Math.PI / 2 : 0); p.gy = r() < .4 ? l * .6 * (r() < .7 ? 1 : -1) : 0; }
  p.ox = (r() * 2 - 1) * .55; p.oy = lerp(-.62, .28, r()); if (c.el && c.el[0] > 60) p.oy = lerp(-.3, .3, r()); if (c.oy) p.oy = e(c.oy); return p;
}
// Générateur : rend la main après chaque essai. Résultat : { plans, piste, scene }
export function* monter(journal, world, props, snow, graine = 7) {
  for (const k in C) C[k].nom = k; const P = new Piste(journal, world); yield; const Sc = new Scene(world, props, snow); yield; const M = repartir(moments(P, journal, Sc.auto)); yield; const r = mulberry(graine), L = [];
  for (const m of M) { // les meilleurs cadres de chaque moment, sans quasi-doublons
    let top = []; for (const c of m.prises) for (let i = 0; i < c.n * 2; i++) { const p = tirer({ nom: c.g, ...c }, m, r, P, Sc), N = p.t0 + p.rate * p.d < journal.fin ? cuire(p, P, Sc) : null, v = N ? noter(p, N, P, Sc, m) : 0; if (v > 0) { p.N = N; p.v = v; top.push(p); } yield; }
    top.sort((a, b) => b.v - a.v); const K = []; for (const p of top) { if (K.length >= 14) break; if (!K.some((q) => q.g === p.g && Math.abs(q.t0 - p.t0) < 2.5 && q.tv === p.tv && Math.abs(angDiff(q.a, p.a)) < .35 && Math.abs(Math.log(q.r / p.r)) < .25)) K.push(p); }
    if (!K.length) { const p = secours(m, P, Sc, journal.fin); if (p) K.push(p); } m.essais = top.length; K.m = m; if (K.length) L.push(K);
  }
  // Montage : les moments datés d'abord, les autres se glissent entre eux ; puis on échange les cadres tant que la suite y gagne
  const cout = (a, b) => { const g = Math.abs(angDiff(cap(a), cap(b))), t = Math.abs(Math.log(taille(a) / taille(b))); return (g < .5 && t < .5 ? .5 : 0) + (a.genre === b.genre ? .25 : 0) + (t < .3 ? .15 : 0) - .1 * Math.min(1, t); }, choix = new Map(), ordre = [...L].sort((a, b) => a.m.fen[1] - a.m.fen[0] - b.m.fen[1] + b.m.fen[0]);
  const valeur = () => { const S = [...choix.values()].sort((a, b) => a.t0 - b.t0); let v = 0; for (let i = 0; i < S.length; i++) { v += S[i].v / S[i].best; for (let q = i + 1; q < S.length; q++) if (S[q].t0 < S[i].t0 + S[i].rate * S[i].d + .3) v -= 3; if (i) v -= cout(S[i - 1], S[i]); } return v; };
  for (const K of L) for (const p of K) p.best = K[0].v; for (let q = 0; q < 5; q++) { let gain = false; for (const K of ordre) { let b = choix.get(K), bv = b ? valeur() : -1e9; for (const p of K) { choix.set(K, p); const v = valeur(); if (v > bv + 1e-6) { bv = v; b = p; gain = true; } } choix.set(K, b); yield; } if (!gain) break; }
  return { plans: [...choix.values()].sort((a, b) => a.t0 - b.t0), piste: P, scene: Sc, moments: M };
}
const cap = (p) => p.N[(NOEUDS >> 1) * 6 + 3], taille = (p) => p.foc / p.r;
// Rien n'a marché : une caméra qui accompagne de haut, elle passe partout
function secours(m, P, Sc, fin) {
  const t0 = Math.min(m.fen[0], fin - m.rate * m.d - .05); let b = null; if (t0 < 0) return null; for (let i = 0; i < 96; i++) { const c = { ...C.helico, nom: 'secours' }, p = { g: 'suivi', nom: m.nom, genre: c.nom, t0, d: m.d, rate: m.rate, clair: m.clair || 0, foc: 28, el: (22 + 11 * (i % 6)) * DEG, h: 0, min: 2, tv: .12, serre: 0, suit: 1, w: .04, zoom: 0, rel: false, r: m.brume ? 8 : 11 + 5 * (i % 3), a: i / 16 * Math.PI * 2, ox: .15, oy: -.1, gl: 0, gy: 0, ga: 0 }, N = cuire(p, P, Sc); if (!N) continue; const v = noter(p, N, P, Sc, { ...m, ciel: undefined, deux: false }); p.N = N; p.v = Math.max(v, 1e-4); if (!b || p.v > b.v) b = p; } return b;
}
