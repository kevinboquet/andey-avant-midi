// Corps du skieur et du papi : volumes implicites (champs de distance fondus) maillés au chargement, pondérés sur un squelette commun.
// Pose de repos : debout, face à -z (nord), x = droite, bras à 30° du corps. Unités : mètres de jeu.
import * as THREE from 'three';
import { clamp, lerp, smooth, vnoise } from '../core/noise.js';

const hyp = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);   // Math.hypot coûte dix fois plus

// ---------------------------------------------------------------- squelette
export const B = { PELVIS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4, CLAV: 5, UARM: 7, FARM: 9, HAND: 11, THIGH: 13, SHIN: 15, FOOT: 17, UTW: 19, SAC: 21, N: 22 }; // CLAV.. : +0 gauche, +1 droite. UTW : haut du bras sans vrille, pour que l'épaule reste pleine. SAC : le sac, accroché au buste
const n3 = (x, y, z) => { const l = 1 / hyp(x, y, z); return [x * l, y * l, z * l]; };
const UA = n3(.49, -.87, -.06); export const FA = n3(.40, -.87, -.28);
export const L = { thigh: .41, shin: .40, uarm: .285, farm: .255, grip: .072 };
export const J = (() => { // articulations de repos, [gauche, droite] pour les membres
  const m = (f) => [f(-1), f(1)], add = (a, d, l, s) => [a[0] + d[0] * l * s, a[1] + d[1] * l, a[2] + d[2] * l];
  const sh = m((s) => [.174 * s, 1.438, .015]), el = m((s) => add(sh[s > 0 ? 1 : 0], UA, L.uarm, s)), wr = m((s) => add(el[s > 0 ? 1 : 0], FA, L.farm, s));
  return { pelvis: [0, .98, .0], spine: [0, 1.10, .0], chest: [0, 1.28, .01], neck: [0, 1.50, .015], head: [0, 1.58, .005], shoulder: sh, elbow: el, wrist: wr, hip: m((s) => [.095 * s, .93, 0]), knee: m((s) => [.1 * s, .52, -.012]), ankle: m((s) => [.1 * s, .12, .03]) };
})();
export const TOE = [0, .02, -.18];   // axe de pivot du pied (inserts avant), dans le repère de la chaussure (sous la cheville, sol = 0)
export const ANKLE = [0, .12, .03];
// Repère d'os : y le long de l'os, z = « devant » (côté rotule, côté pli du coude, côté pouce)
export function frame(m, o, dir, front) {
  let xx = dir[1] * front[2] - dir[2] * front[1], xy = dir[2] * front[0] - dir[0] * front[2], xz = dir[0] * front[1] - dir[1] * front[0]; const l = 1 / hyp(xx, xy, xz); xx *= l; xy *= l; xz *= l;
  return m.set(xx, dir[0], xy * dir[2] - xz * dir[1], o[0], xy, dir[1], xz * dir[0] - xx * dir[2], o[1], xz, dir[2], xx * dir[1] - xy * dir[0], o[2], 0, 0, 0, 1);
}
const sub = (a, b) => n3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const REST = (() => {
  const r = Array.from({ length: B.N }, () => new THREE.Matrix4()), T = (k, p) => r[k].makeTranslation(p[0], p[1], p[2]);
  T(B.PELVIS, J.pelvis); T(B.SPINE, J.spine); T(B.CHEST, J.chest); T(B.NECK, J.neck); T(B.HEAD, J.head); T(B.SAC, J.chest);
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1; T(B.CLAV + i, J.shoulder[i]); T(B.UTW + i, J.shoulder[i]);
    frame(r[B.UARM + i], J.shoulder[i], [UA[0] * s, UA[1], UA[2]], [0, 0, -1]); frame(r[B.FARM + i], J.elbow[i], [FA[0] * s, FA[1], FA[2]], [0, 0, -1]); frame(r[B.HAND + i], J.wrist[i], [FA[0] * s, FA[1], FA[2]], [0, 0, -1]);
    frame(r[B.THIGH + i], J.hip[i], sub(J.knee[i], J.hip[i]), [0, 0, -1]); frame(r[B.SHIN + i], J.knee[i], sub(J.ankle[i], J.knee[i]), [0, 0, -1]); T(B.FOOT + i, J.ankle[i]);
  }
  return r;
})();

// ---------------------------------------------------------------- primitives de distance
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k), gauss = (v, w) => Math.exp(-(v * v) / (w * w));
const cone = (a, b, ra, rb) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], q = 1 / (bx * bx + by * by + bz * bz); return (x, y, z) => { const t = clamp(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) * q); return hyp(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t) - ra - (rb - ra) * t; }; };
const ell = (cx, cy, cz, rx, ry, rz) => (x, y, z) => { const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k = hyp(a, b, c), g = hyp(a / rx, b / ry, c / rz); return g < 1e-6 ? -Math.min(rx, ry, rz) : k * (k - 1) / g; };
const rbox = (cx, cy, cz, hx, hy, hz, r) => (x, y, z) => { const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r; return hyp(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r; };
const inv = REST.map((m) => m.clone().invert());
const local = (k, f) => { const e = inv[k].elements; return (x, y, z) => f(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); };
// Repère cylindrique d'un membre : abscisse le long de l'os, orientation de la normale (f : devant, x : côté)
const lc = { s: 0, f: 0, x: 0 };
const axe = (a, b, fr) => { const d = sub(b, a), X = n3(d[1] * fr[2] - d[2] * fr[1], d[2] * fr[0] - d[0] * fr[2], d[0] * fr[1] - d[1] * fr[0]), F = [X[1] * d[2] - X[2] * d[1], X[2] * d[0] - X[0] * d[2], X[0] * d[1] - X[1] * d[0]]; return (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const f = x * F[0] + y * F[1] + z * F[2], c = x * X[0] + y * X[1] + z * X[2], r = 1 / (hyp(f, c) || 1); lc.s = x * d[0] + y * d[1] + z * d[2]; lc.f = f * r; lc.x = c * r; }; };
// Pli d'étoffe : crêtes rondes qui se rejoignent en Y, creux plus étroits. u en travers des plis, v le long (unité : un pli). Moyenne nulle, amplitude 1
const pli = (u, v, s) => { const w = vnoise(u * .5 + 3.1, v * .8, s) - .5, n = vnoise(u + w * 1.9, v * .42 + w * .8, s + 1), r = 1 - Math.abs(2 * n - 1); return r * r * (3 - 2 * r) * 1.35 - .85; };

// ---------------------------------------------------------------- volumes
// Bras et jambes : [rayon haut, milieu, bas] ; torse : [y, demi-largeur, demi-profondeur, centre z]
const TAILLE = {
  joueur: { torse: [[.80, .181, .140, .012], [.87, .190, .148, .012], [.95, .189, .146, .008], [1.00, .183, .139, .005], [1.035, .173, .130, .004], [1.08, .186, .141, .002], [1.17, .189, .142, .002], [1.30, .196, .147, .008], [1.38, .180, .136, .014], [1.44, .156, .114, .014], [1.485, .108, .092, .012], [1.55, .078, .082, .004]], bras: [.057, .058, .050], clav: .053, bas: .80 },
  papi: { torse: [[.80, .150, .106, .016], [.90, .160, .116, .014], [1.00, .150, .104, .006], [1.08, .137, .095, .002], [1.17, .146, .101, .000], [1.30, .157, .112, .006], [1.38, .148, .104, .016], [1.44, .120, .090, .018], [1.485, .088, .076, .016], [1.55, .064, .068, .008]], bras: [.049, .040, .034], clav: .042, bas: .90 },
};
function habits(tenue) {
  const t = TAILLE[tenue], P = tenue === 'papi', T = t.torse, [r0, r1, r2] = t.bras;
  const torso = (x, y, z) => { let i = 1; while (i < T.length - 1 && T[i][0] < y) i++; const A = T[i - 1], C = T[i]; let k = clamp((y - A[0]) / (C[0] - A[0])); k = (k + k * k * (3 - 2 * k)) * .5; const w = lerp(A[1], C[1], k), d = lerp(A[2], C[2], k), a = Math.abs(x) / w, b = Math.abs(z - lerp(A[3], C[3], k)) / d, r = Math.pow(a * a * Math.sqrt(a) + b * b * Math.sqrt(b), .4); return smax((r - 1) * Math.min(w, d) * .95, Math.max(t.bas + .01 - y, y - 1.545), .02); };
  const dA = [0, 1].map((i) => { const u = cone(J.shoulder[i], J.elbow[i], r0, r1), f = cone(J.elbow[i], J.wrist[i], r1 + .002, r2); return (x, y, z) => smin(u(x, y, z), f(x, y, z), .03); }), cl = [0, 1].map((i) => cone([i ? .05 : -.05, P ? 1.456 : 1.466, .012], J.shoulder[i], t.clav + .002, t.clav));
  const raw = (x, y, z) => { const i = x > 0 ? 1 : 0; return smin(torso(x, y, z), smin(dA[i](x, y, z), cl[i](x, y, z), .05), P ? .06 : .085); };
  // Manche : le coude se comprime côté saignée, le poignet se tasse, le haut vrille depuis l'épaule
  const ax = [0, 1].map((i) => [axe(J.shoulder[i], J.elbow[i], [0, 0, -1]), axe(J.elbow[i], J.wrist[i], [0, 0, -1])]);
  const bras = (i, x, y, z) => { const e = J.elbow[i], te = (x - e[0]) * (UA[0] + FA[0]) * (i ? .5 : -.5) + (y - e[1]) * (UA[1] + FA[1]) * .5 + (z - e[2]) * (UA[2] + FA[2]) * .5; ax[i][te > 0 ? 1 : 0](x, y, z); if (te > 0) lc.s += L.uarm; };
  const manche = (i, x, y, z) => {
    bras(i, x, y, z); const { s, f, x: c } = lc, E = gauss(s - L.uarm, .085), po = smooth(.43, .52, s), h = smooth(.02, .10, s);
    return .0165 * E * (.45 + .55 * f) * pli(s / .038 + .5 * c, c * 1.5 + f * .5, 11 + i) + (1 - E) * h * .0125 * pli(s / .064 + 1.3 * f + (i ? .6 : -.6) * c, c * 1.1 - f * .8, 21 + i) + .0085 * po * pli(s / .026 + .6 * f, c * 1.6 - f, 31 + i);
  };
  const jacket = (x, y, z) => {
    let d = raw(x, y, z); if (Math.abs(d) > .035) return d; const i = x > 0 ? 1 : 0, dT = torso(x, y, z), a = smooth(.02, -.03, dA[i](x, y, z) - dT); if (a > 0) d -= a * manche(i, x, y, z);
    if (a < 1) { // torse : bouffant sur la ceinture, fronces dessous, plis en éventail depuis l'aisselle, sangles qui écrasent
      const ph = Math.atan2(x, -z), k = smooth(3.12, 2.8, Math.abs(ph)), X = Math.abs(x); let q = .0120 * gauss(y - 1.10, .055) * pli(y / .036 + .5 * Math.sin(ph * 2), ph * 2.0, 41) + .0135 * smooth(1.01, .90, y) * k * pli(ph * 2.7 + y * 5, y / .13, 43) + .0100 * smooth(1.10, 1.17, y) * smooth(1.44, 1.36, y) * pli((y + X * .9) / .052, (X - y * .5) / .14, 45 + i);
      const px = .098 + .03 * smooth(1.2, 1.05, y) - .02 * smooth(1.38, 1.5, y), sg = gauss(X - px, .034) * smooth(1.08, 1.14, y); q += -.0070 * sg + .0050 * gauss(X - px, .075) * smooth(1.08, 1.14, y); q += -.004 * gauss(y - .826, .006) + .004 * gauss(y - .803, .012); d -= (1 - a) * q; }
    return d;
  };
  const kn = P ? [.080, .056, .050] : [.092, .072, .079], bot = P ? .30 : .162;
  const haut = [0, 1].map((i) => { const s = i ? 1 : -1; return cone([(P ? .080 : .090) * s, .90, .006], J.knee[i], kn[0], kn[1]); }), tib = [0, 1].map((i) => { const s = i ? 1 : -1; return P ? cone(J.knee[i], [.1 * s, .20, .034], .054, .044) : cone(J.knee[i], [.1 * s, .19, .042], .070, kn[2]); });
  const mol = [0, 1].map((i) => P ? ell((i ? .1 : -.1), .405, .022, .052, .105, .056) : null), fes = [0, 1].map((i) => P ? ell((i ? .062 : -.062), .915, .044, .072, .086, .062) : ell((i ? .072 : -.072), .905, .058, .092, .092, .088)), hips = P ? ell(0, .935, .010, .148, .10, .108) : ell(0, .930, .012, .168, .112, .128);
  const legR = (i, x, y, z) => { const d = smin(haut[i](x, y, z), tib[i](x, y, z), .025); return P ? smin(d, mol[i](x, y, z), .03) : d; };
  const jambes = (x, y, z) => { const i = x > 0 ? 1 : 0; return smin(smin(hips(x, y, z), fes[i](x, y, z), .03), smin(legR(0, x, y, z), legR(1, x, y, z), P ? .016 : .012), P ? .06 : .05); };
  const ja = [0, 1].map((i) => { const a = J.knee[i], b = J.ankle[i]; return [axe(J.hip[i], a, [0, 0, -1]), axe(a, b, [0, 0, -1])]; }), jambe = (i, x, y, z) => { const bas = y < J.knee[i][1]; ja[i][bas ? 1 : 0](x, y, z); if (bas) lc.s += L.thigh; };
  const pants = (x, y, z) => { // creux du genou comprimé, plis tirés depuis l'entrejambe, étoffe qui casse sur la chaussure
    let d = jambes(x, y, z); if (Math.abs(d) < .035) { const i = x > 0 ? 1 : 0, o = i ? 1 : -1; jambe(i, x, y, z); const { s, f, x: c } = lc, G = gauss(s - L.thigh, .085), ca = smooth(.56, .69, s), cu = smooth(.02, .10, s) * smooth(.36, .20, s);
      d -= .0150 * G * (.40 - .55 * f) * pli(s / .036 + .5 * c, c * 1.5 - f * .6, 51 + i) + .0125 * cu * pli(s / .075 + 1.5 * o * c - .5 * f, c * 1.2 + f, 53 + i) + .0110 * (1 - G) * (1 - ca) * smooth(.40, .50, s) * pli(s / .058 - 1.1 * f + .5 * c, c * 1.3, 55 + i) + .0140 * ca * smooth(.795, .735, s) * pli(s / .034 + .8 * f - .5 * c, c * 1.4 + f * .8, 57 + i) - .004 * smooth(.20, .17, y); }
    return smax(d, bot - y - z * .10, .016);
  };
  // Combinaison d'une pièce : la peau du coureur, tendue ; juste quelques fronces aux articulations
  const combi = (x, y, z) => {
    const d = Math.min(9, y > .62 ? raw(x, y, z) : 9), j = y < 1.12 ? jambes(x, y, z) : 9; let e = smin(d, j, .035); if (Math.abs(e) > .03) return smax(e, bot - y, .01); const i = x > 0 ? 1 : 0;
    if (dA[i](x, y, z) < Math.min(j, torso(x, y, z))) { bras(i, x, y, z); const { s, f, x: c } = lc; e -= .0045 * gauss(s - L.uarm, .06) * (.45 + .55 * f) * pli(s / .024, c * 1.6, 61 + i) + .0030 * smooth(.42, .50, s) * pli(s / .020, c * 1.4 + f, 62); }
    else if (y < .90) { jambe(i, x, y, z); const { s, f, x: c } = lc; e -= .0050 * gauss(s - L.thigh, .06) * (.45 - .55 * f) * pli(s / .026, c * 1.6, 63 + i) ; }
    else e -= .0030 * gauss(y - 1.06, .07) * pli(y / .028, Math.atan2(x, -z) * 2, 65) + .0022 * gauss(y - 1.36, .05) * pli((y + Math.abs(x)) / .035, x / .08, 66);
    return smax(e, bot - y, .01);
  };
  return { torso, raw, dA, bras, jambe, jacket, jambes, pants, combi, radii: t.bras };
}
// Chaussure à coque : bas de coque, collier qui recouvre, languette, boucles, semelle à bascule
const boot = (() => {
  const c = .1, sole = rbox(c, .015, -.046, .044, .015, .154, .013), foot = cone([c, .064, .060], [c, .052, -.142], .053, .046), inst = cone([c, .150, .024], [c, .074, -.098], .052, .042), cuff = cone([c, .150, .044], [c, .325, .020], .0605, .066), lang = cone([c, .30, -.040], [c, .110, -.088], .030, .026), spoil = rbox(c, .30, .078, .034, .060, .014, .012), B1 = [[.092, -.100, .0], [.128, -.066, .1], [.215, -.032, .1], [.285, -.036, .1]].map(([y, z]) => [rbox(c, y, z, .060, .0085, .010, .005), rbox(c + .056, y + .004, z + .012, .008, .011, .026, .005)]);
  return (x, y, z) => { if (x < .1) x = c + (c - x) * 1.0; const rk = .30 * Math.max(0, -z - .115) ** 1.5 + .2 * Math.max(0, z - .06) ** 1.6, yy = y - rk; let lo = smin(foot(x, yy, z), inst(x, y, z), .035); lo = Math.max(lo, .010 - yy); lo = smin(lo, sole(x, yy, z), .006); let cu = smax(cuff(x, y, z), .118 - y - z * .25, .006); cu = smin(cu, spoil(x, y, z), .015); cu = smax(cu, y - .345 - z * .25, .008); let d = smin(lo, cu, .005); d = smin(d, lang(x, y, z), .010); for (const [a, b] of B1) d = smin(d, Math.min(a(x, y, z), b(x, y, z)), .004); return d; };
})();
// Gant : poing fermé autour du bâton, axe de préhension = z local à L.grip du poignet ; crispin par-dessus la manche
const glove = (P) => { const s = 1, palm = rbox(-.013 * s, .046, 0, .020, .042, .043, .018), cuff = P ? cone([0, -.035, 0], [0, .02, 0], .040, .036) : cone([0, -.080, 0], [0, .016, 0], .057, .041), thumb = cone([.002 * s, .026, .042], [.024 * s, .056, .044], .0155, .0135), th2 = cone([.024 * s, .056, .044], [.036 * s, .082, .030], .0135, .0115);
  return local(B.HAND + 1, (x, y, z) => { let d = smin(palm(x, y, z), Math.max(cuff(x, y, z), -.085 - y), .022); if (!P) d = smin(d, Math.max(Math.abs(hyp(x, z) - .056) - .0045, Math.abs(y + .078) - .006), .005); if (d > .05) return d; for (let k = 0; k < 4; k++) { const zz = z - (k - 1.5) * .0215 * (1 - .04 * k), a = Math.atan2(y - .074, x - .008 * s), r = hyp(x - .008 * s, y - .074) - .0240, jt = .0012 * Math.cos(a * 5); d = smin(d, hyp(r, zz) - .0122 - jt, .0045); } return smin(d, smin(thumb(x, y, z), th2(x, y, z), .008), .007); }); };
// Tête, symétrique : crâne, pommettes, mâchoire, nez, lèvres, orbites, oreilles
const tete = (P) => {
  const cr = ell(0, 1.702, .010, .0765, .094, .098), vi = ell(0, 1.640, -.028, P ? .056 : .060, .078, .064), ma = cone([.056, 1.642, .004], [.016, 1.585, -.071], .019, .0165), me = ell(0, 1.584, -.079, .021, .016, P ? .020 : .018), po = ell(.041, 1.655, -.060, .021, P ? .015 : .017, .022), ar = cone([0, 1.692, -.083], [.036, 1.691, -.074], .0125, .012);
  const n1 = P ? cone([0, 1.692, -.093], [0, 1.652, -.123], .0085, .0125) : cone([0, 1.690, -.092], [0, 1.655, -.117], .0075, .0112), n2 = ell(.0120, 1.650, -.106, .0085, .0078, .0105), l1 = cone([0, 1.6235, -.0935], [.023, 1.6195, -.080], .0040, .0026), l2 = cone([0, 1.6130, -.0925], [.021, 1.6165, -.080], .0052, .0028), or = ell(.031, 1.677, -.101, .017, .0115, .014), oe = ell(.031, 1.676, -.0775, .0125, .0125, .0125), co = cone([0, 1.46, .022], [0, 1.62, .014], P ? .049 : .055, P ? .047 : .052), o1 = ell(.080, 1.668, .016, .0085, .031, .0185), o2 = ell(.088, 1.671, .010, .0085, .019, .0100);
  return (x, y, z) => { x = Math.abs(x); let d = smin(cr(x, y, z), vi(x, y, z), .030); d = smin(d, smin(ma(x, y, z), me(x, y, z), .02), .022); d = smin(d, po(x, y, z), .018); d = smin(d, ar(x, y, z), .012); d = smin(d, co(x, y, z), .022); d = smax(d, -or(x, y, z), .010); d = Math.min(d, oe(x, y, z)); d = smin(d, n1(x, y, z), .009); d = smin(d, n2(x, y, z), .005); d = smin(d, l1(x, y, z), .004); d = smin(d, l2(x, y, z), .004); return smin(d, smax(o1(x, y, z), -o2(x, y, z), .004), .006); };
};
const skull = ell(0, 1.702, .010, .0765, .094, .098);
const hat = (() => { const e = ell(0, 1.716, .012, .0880, .100, .1085); return (x, y, z) => { const lim = 1.666 - z * .50, yy = y < 1.716 ? 1.716 + (y - 1.716) * .32 : y, d = e(x, yy, z) + .0028 * pli(y / .030 + x * 8, x / .05 + z * 9, 71) * smooth(1.72, 1.76, y), fo = Math.max(d - .0085, Math.abs(y - lim - .024) - .0225); return smin(smax(d, lim + .004 - y, .010), smax(fo, -d - .02, .008), .005); }; })();
const goggle = (() => { const e = ell(0, 1.680, -.002, .0935, .122, .1155); return (x, y, z) => { const X = Math.abs(x), a = Math.max(Math.abs(y - 1.685) - .0345, X - .084), cut = smax(a, z + .022, .01), n = .0135 - hyp(X * .85, y - 1.6485); return smax(smax(e(x, y, z), cut, .016), smax(n, .070 - hyp(X, z), .01), .010); }; })();
const strapG = (x, y, z) => { const b = Math.min(skull(x, y, z) - .002, hat(x, y, z)); return Math.max(Math.abs(b - .003) - .0045, Math.abs(y - 1.690 + z * .06) - .0145, -z - .046); }; // élastique du masque, par-dessus le bonnet
// Lunettes de soleil des années 80, larges, et leurs branches
const lunettes = (() => { const v = ell(0, 1.680, .020, .086, .110, .1280), b1 = cone([.060, 1.6835, -.0875], [.0805, 1.6845, -.040], .0040, .0034), b2 = cone([.0805, 1.6845, -.040], [.0815, 1.6830, .018], .0034, .0034); return (x, y, z) => { const X = Math.abs(x), g = (hyp((X - .0335) / .0305, (y - 1.6765 + (X - .0335) * .12) / .0235) - 1) * .022, ve = smax(Math.abs(v(x, y, z)) - .0038, g, .004), pt = Math.max(Math.abs(y - 1.688) - .004, X - .016, Math.abs(z + .1085) - .004), br = Math.min(b1(X, y, z), b2(X, y, z)); return Math.min(smin(ve, pt, .004), br); }; })();
const buff = (x, y, z) => { const r = hyp(x, (z - .008) * .92), w = lerp(.080, .069, smooth(1.49, 1.58, y)) + .0040 * pli(y / .020 + Math.atan2(x, -z) * .8, Math.atan2(x, -z) * 1.6, 73) * smooth(3.1, 2.7, Math.abs(Math.atan2(x, -z))); return smax(Math.abs(r - w) - .009, Math.max(1.485 - y, y - 1.580 - z * .18), .012); };
const colV = (P) => (x, y, z) => { const r = hyp(x, (z - .012) * .92), w = P ? lerp(.073, .063, smooth(1.48, 1.55, y)) : lerp(.110, .097, smooth(1.47, 1.555, y)), op = !P && Math.abs(x) < .012 && z < 0 ? .006 : 0; return smax(Math.abs(r - w) - (P ? .007 : .011) + op, Math.max((P ? 1.494 : 1.45) - y, y - (P ? 1.534 : 1.556) - z * .16), P ? .006 : .012); };
// Col montant et capuche roulée sur la nuque
const collar = (() => { const c = colV(false), h = ell(0, 1.478, .108, .128, .050, .058), h2 = cone([-.105, 1.482, .060], [.105, 1.482, .060], .032, .032); return (x, y, z) => { let d = c(x, y, z); if (z > -.02) { const g = smin(h(x, y, z), h2(x, y, z), .04) - .0105 * pli((y + z * .6) / .034, x / .055, 75); d = smin(d, g, .02); } return d; }; })();
// Sac de 30 litres : ventre plein, rabat, poche à pelle, sangles de compression qui mordent dans la toile
const pack = (() => {
  const lid = rbox(0, 1.487, .250, .139, .040, .102, .034), poc = rbox(0, 1.155, .352, .098, .128, .024, .023), pg = [rbox(-.142, 1.085, .235, .017, .080, .052, .016), rbox(.142, 1.085, .235, .017, .080, .052, .016)];
  return (x, y, z) => { const t = (y - 1.235) / .24, X = Math.abs(x), w = .139 - .016 * t * t - (t < 0 ? .010 * t * t : 0), dp = .091 - .012 * t * t, u = X / w, q = Math.abs(z - .254) / dp, r = Math.cbrt(u * u * u + q * q * q); let d = smax((r - 1) * dp * .95, Math.abs(y - 1.235) - .236, .055); if (d > .08) return d; d = smin(d, poc(x, y, z), .012); d = smin(d, Math.min(pg[0](x, y, z), pg[1](x, y, z)), .012); d = smin(d, lid(x, y + (z - .25) * .12, z), .006);
    if (Math.abs(d) < .03) { const li = smooth(1.452, 1.462, y), cx = X > .085 || z < .30 ? 1 : .35; d -= .0075 * (1 - .4 * li) * pli(y / .055 + x * 4, x / .085 + z * 6, 81) + .0035 * pli((y + x) / .026, (x - y) / .06, 83); for (const y0 of [1.115, 1.335]) d += cx * .0075 * gauss(y - y0, .013); d += .006 * gauss(X - .080, .010) * smooth(.30, .33, z) * (1 - li); }
    return d; };
})();
// Bretelles, ceinture ventrale matelassée, sangle de poitrine : coque plaquée sur la veste
const straps = (raw) => (x, y, z) => {
  const X = Math.abs(x), s = Math.abs(raw(x, y, z) - .003) - .0105 + .002 * smooth(.0, .022, Math.abs(X - .10)), px = .098 + .03 * smooth(1.2, 1.05, y) - .02 * smooth(1.38, 1.5, y), la = lerp(.012, .026, smooth(1.10, 1.19, y));
  const br = Math.max(Math.abs(X - px) - la, 1.095 - y, z - .15), bw = Math.max(Math.abs(y - 1.100 + (z + .06) * .28) - .009, .10 - X, z - .19, -z - .10), be = Math.max(Math.abs(y - 1.033 + X * .05) - lerp(.013, .030, smooth(.06, .13, X)), z - .19), po = Math.max(Math.abs(y - 1.325) - .0085, X - .1, z), bo = Math.max(Math.abs(y - 1.033) - .021, X - .030, z), b2 = Math.max(Math.abs(y - 1.325) - .013, X - .016, z);
  return Math.min(smax(s, Math.min(br, bw, be, po), .007), Math.max(s - .004, Math.min(bo, b2)));
};
// Corde lovée sous le rabat : un boudin de brins parallèles jeté en travers du sac
const rope = (x, y, z) => { const X = Math.abs(x), t = clamp((X - .085) / .06), yc = X < .112 ? 1.462 - .10 * Math.max(0, X - .07) : 1.458, px = X < .132 ? X : .132 + (X - .132), py = y - (X < .125 ? yc : Math.max(1.345, Math.min(yc, y))), xo = X > .125 ? px - .152 : 0, r = hyp(py, xo * 1.0, 0), rr = hyp(r, z - .262), an = Math.atan2(z - .262, X > .125 ? xo : py); void t; return Math.max(rr - .031 - .0035 * Math.abs(Math.sin(an * 4 + (X + y) * 9)), X - .19); };
// Papi : cheveux courts, sourcils, moustache, bandeau éponge, banane
const poils = (() => { const m1 = cone([.004, 1.6385, -.1045], [.030, 1.6260, -.086], .0092, .0058), m2 = cone([.024, 1.6285, -.091], [.041, 1.6205, -.071], .0062, .0030), s1 = cone([.015, 1.7085, -.0945], [.047, 1.7085, -.0760], .0064, .0050), e = ell(0, 1.704, .016, .0835, .0985, .1045), pt = ell(.0690, 1.682, -.006, .0052, .017, .012); return (x, y, z) => { const X = Math.abs(x), st = .0016 * Math.sin(x * 900 + 60 * vnoise(x * 60, y * 60, 5)); let d = Math.min(smin(m1(X, y, z), m2(X, y, z), .006), s1(X, y, z)) + st; const fr = Math.max(-(y - 1.754) * .72 - (z + .083) * .69, 1.630 - y + Math.max(0, .055 - z) * 1.1); let h = smax(e(x, y, z), fr, .012) - .0016 * pli(x / .016 + z * 5, z / .07 + y / .06, 91); h = smin(h, pt(X, y, z), .006); return Math.min(d, h); }; })();
const bandeau = (() => { const e = ell(0, 1.704, .012, .0865, .102, .1075); return (x, y, z) => { const y0 = 1.731 - z * .14; return smax(Math.abs(e(x, y, z)) - .0070, Math.abs(y - y0) - .0205, .009) - .0003 * (vnoise(x * 210 + 40, y * 210 + z * 130, 7) - .5); }; })();
const banane = (raw) => { const p = ell(0, 1.010, .128, .128, .056, .060), q = rbox(0, 1.000, .172, .070, .034, .014, .012); return (x, y, z) => { const s = Math.abs(raw(x, y, z) - .001) - .0045, be = Math.max(s, Math.abs(y - 1.028) - .0165), bo = Math.max(s - .005, Math.abs(y - 1.028) - .021, Math.abs(x) - .026, z); return Math.min(smin(p(x, y, z) - .004 * pli(x / .040, y / .035, 95), q(x, y, z), .010), be, bo); }; };

// ---------------------------------------------------------------- maillage (surface nets, projeté sur la surface)
function grille(f, [x0, y0, z0, x1, y1, z1], h) { // champ échantillonné ; les blocs loin de la surface ne coûtent qu'une évaluation
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1, g = new Float32Array(nx * ny * nz), S = 4, far = S * h * 1.4;
  for (let c = 0; c < nz; c += S) for (let b = 0; b < ny; b += S) for (let a = 0; a < nx; a += S) {
    const m = f(x0 + (a + S / 2) * h, y0 + (b + S / 2) * h, z0 + (c + S / 2) * h), skip = Math.abs(m) > far;
    for (let k = c; k < Math.min(c + S, nz); k++) for (let j = b; j < Math.min(b + S, ny); j++) for (let i = a; i < Math.min(a + S, nx); i++) g[(k * ny + j) * nx + i] = skip ? m : f(x0 + i * h, y0 + j * h, z0 + k * h);
  }
  return { g, nx, ny, nz };
}
const AR = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];   // arêtes d'un cube
function mesh(f, box, h) {
  const [x0, y0, z0] = box, { g, nx, ny, nz } = grille(f, box, h), id = new Int32Array(g.length).fill(-1), P = [], I = [];
  const at = (i, j, k) => g[(k * ny + j) * nx + i], e = h * .4, C = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let s0 = 0; const o = (k * ny + j) * nx + i; for (let q = 0; q < 8; q++) if ((C[q] = g[o + (q & 1) + (q >> 1 & 1) * nx + (q >> 2) * nx * ny]) < 0) s0++; if (!s0 || s0 === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0; for (let q = 0; q < 12; q++) { const [a, b] = AR[q], p = C[a], w = C[b]; if ((p < 0) === (w < 0)) continue; const t = p / (p - w); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++; }
    let x = x0 + (i + sx / n) * h, y = y0 + (j + sy / n) * h, z = z0 + (k + sz / n) * h, a = C[1] + C[3] + C[5] + C[7] - C[0] - C[2] - C[4] - C[6], b = C[2] + C[3] + C[6] + C[7] - C[0] - C[1] - C[4] - C[5], c = C[4] + C[5] + C[6] + C[7] - C[0] - C[1] - C[2] - C[3]; let l = clamp(f(x, y, z), -h * .6, h * .6) / (hyp(a, b, c) || 1); x -= a * l; y -= b * l; z -= c * l;
    const p = f(x + e, y - e, z - e), q = f(x - e, y - e, z + e), r = f(x - e, y + e, z - e), t = f(x + e, y + e, z + e); a = p - q - r + t; b = r + t - p - q; c = q + t - p - r; l = 1 / (hyp(a, b, c) || 1); id[o] = P.length / 6; P.push(x, y, z, a * l, b * l, c * l);
  }
  const V = (i, j, k) => id[(k * ny + j) * nx + i], quad = (a, b, c, d, fl) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (fl) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = at(i, j, k) < 0;
    if (s !== at(i + 1, j, k) < 0) quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j, k), V(i, j - 1, k), s);
    if (s !== at(i, j + 1, k) < 0) quad(V(i - 1, j, k - 1), V(i - 1, j, k), V(i, j, k), V(i, j, k - 1), s);
    if (s !== at(i, j, k + 1) < 0) quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i, j, k), V(i - 1, j, k), s);
  }
  return { P, I };
}
const miroir = (m) => { const P = m.P.slice(), I = m.I.slice(); for (let i = 0; i < P.length; i += 6) { P[i] = -P[i]; P[i + 3] = -P[i + 3]; } for (let i = 0; i < I.length; i += 3) { const a = I[i]; I[i] = I[i + 1]; I[i + 1] = a; } return { P, I }; };
// Tube le long de points [x, y, z, rayon, aplatissement], pour les objets trop fins pour la grille
function tube(pts, n = 8) {
  const P = [], I = []; pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = sub(b, a), up = Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0], X = n3(d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]), Y = [X[1] * d[2] - X[2] * d[1], X[2] * d[0] - X[0] * d[2], X[0] * d[1] - X[1] * d[0]], k = p[4] ?? 1; for (let j = 0; j <= n; j++) { const t = j / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), nn = n3(X[0] * c * k + Y[0] * s, X[1] * c * k + Y[1] * s, X[2] * c * k + Y[2] * s); P.push(p[0] + (X[0] * c + Y[0] * s * k) * p[3], p[1] + (X[1] * c + Y[1] * s * k) * p[3], p[2] + (X[2] * c + Y[2] * s * k) * p[3], ...nn); } });
  for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; I.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); } return { P, I };
}
const joindre = (...l) => { const P = [], I = []; for (const m of l) { const b = P.length / 6; for (const v of m.P) P.push(v); for (const v of m.I) I.push(v + b); } return { P, I }; };

// ---------------------------------------------------------------- poids de peau
const W = new Float32Array(B.N);
const spineW = (y, k = 1) => { const a = smooth(1.02, 1.14, y), b = smooth(1.16, 1.32, y); W[B.PELVIS] += k * (1 - a); W[B.SPINE] += k * a * (1 - b); W[B.CHEST] += k * b; };
const jacketW = (H, pan) => { const [r0, r1, r2] = H.radii, cu = [0, 1].map((i) => cone(J.shoulder[i], J.elbow[i], r0, r1)), cf = [0, 1].map((i) => cone(J.elbow[i], J.wrist[i], r1, r2)); return (x, y, z) => {
  const i = x > 0 ? 1 : 0, s = J.shoulder[i], e = J.elbow[i], t = (x - s[0]) * UA[0] * (i ? 1 : -1) + (y - s[1]) * UA[1] + (z - s[2]) * UA[2];
  const dA = Math.min(cu[i](x, y, z), cf[i](x, y, z)), a = smooth(-.065, .075, t) * smooth(.045, -.03, dA - Math.max(H.torso(x, y, z), -.05));
  const te = (x - e[0]) * (UA[0] + FA[0]) * (i ? .5 : -.5) + (y - e[1]) * (UA[1] + FA[1]) * .5 + (z - e[2]) * (UA[2] + FA[2]) * .5, fo = smooth(-.055, .055, te);
  const tw = smooth(.02, .20, t); W[B.UARM + i] += a * (1 - fo) * tw; W[B.UTW + i] += a * (1 - fo) * (1 - tw); W[B.FARM + i] += a * fo; const r = 1 - a, c = smooth(.05, .17, Math.abs(x)) * smooth(1.28, 1.42, y) * .85, th = pan * smooth(.95, .80, y) * smooth(0, .09, Math.abs(x)) * smooth(.12, -.02, z);
  W[B.CLAV + i] += r * c; W[B.THIGH + i] += r * (1 - c) * th; spineW(y, r * (1 - c) * (1 - th)); }; };
// nu : combinaison portée sans veste, le pli de l'aine s'étale sur une main de haut au lieu de casser net
function pantsW(x, y, z, nu) {
  const R = smooth(-.022, .022, x), up = nu ? smooth(.735, 1.015, y) : smooth(.80, .955, y + Math.max(0, -z) * .25);
  for (let i = 0; i < 2; i++) { const k = i ? R : 1 - R, kn = smooth(.575, .465, y); const kf = .62 * smooth(.215, .160, y); W[B.THIGH + i] += k * (1 - up) * (1 - kn); W[B.SHIN + i] += k * (1 - up) * kn * (1 - kf); W[B.FOOT + i] += k * (1 - up) * kn * kf; } W[B.PELVIS] += up;
}
const bootW = (i) => (x, y) => { const c = smooth(.115, .185, y); W[B.SHIN + i] += c; W[B.FOOT + i] += 1 - c; };
const rigid = (k) => () => { W[k] = 1; };
const neckW = (a, b, top, low) => (x, y) => { const t = smooth(a, b, y); W[B.HEAD] = t * top; W[B.NECK] = 1 - Math.abs(t * 2 - 1) * .5; W[B.CHEST] = (1 - t) * low; };

// ---------------------------------------------------------------- assemblage
export const PART = { PEAU: 0, VESTE: 1, PANTALON: 2, CHAUSSURE: 3, GANT: 4, BONNET: 5, VERRE: 6, SANGLE: 7, COL: 8, SAC: 9, POIL: 10, METAL: 11, CORDE: 12, COMBI: 13, EPONGE: 14, BANANE: 15 };
const cotes = (m, part, w) => [[miroir(m), part, w(0)], [m, part, w(1)]];
function pieces(tenue, H) {
  const w = J.wrist[1], gb = [w[0] - .10, w[1] - .14, w[2] - .10, w[0] + .13, w[1] + .11, w[2] + .10], bb = [.01, -.02, -.23, .19, .37, .13], P = tenue === 'papi', G = mesh(glove(P), gb, .0072), F = mesh(boot, bb, .0098), T = tete(P);
  const com = [...cotes(F, PART.CHAUSSURE, bootW), ...cotes(G, PART.GANT, (i) => rigid(B.HAND + i)), [mesh(T, [-.10, 1.47, -.15, .10, 1.82, .12], .0068), PART.PEAU, (x, y) => { const t = smooth(1.52, 1.60, y); W[B.HEAD] = t; W[B.NECK] = 1 - t; }]], tB = rigid(B.HEAD), tC = rigid(B.SAC);
  if (P) { const jw = jacketW(H, 0); return [...com, [mesh(H.combi, [-.52, .27, -.17, .52, 1.56, .17], .0125), PART.COMBI, (x, y, z) => (y > 1.015 || Math.abs(x) > .26 ? jw(x, y, z) : pantsW(x, y, z, true))], [mesh(colV(true), [-.10, 1.43, -.10, .10, 1.56, .12], .0090), PART.COMBI, neckW(1.48, 1.56, .4, .9)],
    [mesh(poils, [-.10, 1.60, -.13, .10, 1.82, .14], .0056), PART.POIL, tB], [mesh(bandeau, [-.11, 1.67, -.12, .11, 1.78, .14], .0062), PART.EPONGE, tB], [mesh(lunettes, [-.095, 1.645, -.125, .095, 1.71, .045], .0038), PART.VERRE, tB],
    [mesh(banane(H.raw), [-.19, .94, -.15, .19, 1.08, .21], .0090), PART.BANANE, (x, y) => spineW(y)]]; }
  // Piolet pendu tête en bas, sangles qui dépassent
  const px = .088, piolet = joindre(tube([[px, 1.035, .372, .0001], [px, 1.036, .372, .0105, .6], [px, 1.30, .382, .0098, .6], [px, 1.520, .374, .0095, .6], [px, 1.526, .374, .0068, .7], [px, 1.560, .373, .0008, .7]], 8), tube([[px - .115, 1.066, .380, .0012, 2], [px - .085, 1.046, .378, .0048, 1.9], [px - .045, 1.034, .375, .0062, 1.6], [px, 1.030, .372, .0110, 1.0], [px + .040, 1.030, .374, .0068, 1.3], [px + .066, 1.026, .376, .0032, 4], [px + .070, 1.026, .376, .0006, 6]], 8));
  const bouts = joindre(...[[-.150, 1.108, .30, .10], [.150, 1.326, .29, .13], [-.147, 1.328, .30, .07], [.03, 1.02, -.15, .09]].map(([x, y, z, l], i) => tube(Array.from({ length: 7 }, (_, k) => { const u = k / 6; return [x + (i < 3 ? Math.sign(x) * .010 * Math.sin(u * 3) : .02 * u), y - l * u, z + (i < 3 ? .012 * Math.sin(u * 4 + i) : -.008), .0062, .16]; }), 6)));
  return [...com,
    [mesh(H.jacket, [-.56, .75, -.22, .56, 1.60, .20], .0122), PART.VESTE, jacketW(H, .42)], [mesh(H.pants, [-.26, .13, -.19, .26, 1.07, .20], .0128), PART.PANTALON, pantsW],
    [mesh(hat, [-.12, 1.58, -.14, .12, 1.84, .15], .0080), PART.BONNET, tB], [mesh(goggle, [-.105, 1.64, -.14, .105, 1.73, -.005], .0062), PART.VERRE, tB], [mesh(strapG, [-.125, 1.66, -.07, .125, 1.73, .15], .0068), PART.SANGLE, tB],
    [mesh(buff, [-.11, 1.46, -.11, .11, 1.62, .11], .0090), PART.COL, neckW(1.50, 1.60, .6, .5)], [mesh(collar, [-.17, 1.40, -.13, .17, 1.60, .20], .0100), PART.VESTE, (x, y) => { const t = smooth(1.47, 1.56, y); W[B.CHEST] = 1 - t * .7; W[B.NECK] = t * .7; }],
    [mesh(pack, [-.19, .97, .13, .19, 1.55, .41], .0125), PART.SAC, tC], [mesh(straps(H.raw), [-.25, .97, -.21, .25, 1.56, .21], .0092), PART.SANGLE, (x, y) => spineW(y)],
    [mesh(rope, [-.21, 1.30, .20, .21, 1.52, .32], .0085), PART.CORDE, tC], [piolet, PART.METAL, tC], [bouts, PART.SANGLE, (x, y, z) => (z > 0 ? (W[B.SAC] = 1) : spineW(y))]];
}
// Géométrie : position = pose de repos ; aPart = (matière, occlusion) ; aLimb = (abscisse depuis le coude ou le genou, côté du pli, part du bras, présence du pli), pour les plis qui se creusent en mouvement.
// L'index contient deux finesses à la suite : userData.fin et userData.loin = [début, nombre]
export function buildBody(tenue = 'joueur') {
  const H = habits(tenue), P = tenue === 'papi', out = pieces(tenue, H); let nv = 0, ni = 0; for (const [m] of out) { nv += m.P.length / 6; ni += m.I.length; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), part = new Float32Array(nv * 2), limb = new Float32Array(nv * 4), si = new Uint8Array(nv * 4), sw = new Float32Array(nv * 4), idx = new Uint32Array(ni * 2);
  // Occlusion : distance à l'ensemble du corps, lue dans une grille grossière
  const T = tete(P), all = (x, y, z) => { let d = P ? H.combi(x, y, z) : Math.min(H.raw(x, y, z), y < 1.05 ? H.jambes(x, y, z) : 9); if (y < .40) d = Math.min(d, boot(Math.abs(x), y, z)); if (!P && z > .08 && y > .93) d = Math.min(d, pack(x, y, z)); if (y > 1.42) d = Math.min(d, T(x, y, z), P ? 9 : Math.min(collar(x, y, z), y > 1.6 ? hat(x, y, z) : 9)); return d; };
  const Gb = [-.57, -.04, -.25, .57, 1.88, .43], Gh = .024, A = grille(all, Gb, Gh), dist = (x, y, z) => { const u = clamp((x - Gb[0]) / Gh, 0, A.nx - 1.001), v = clamp((y - Gb[1]) / Gh, 0, A.ny - 1.001), w = clamp((z - Gb[2]) / Gh, 0, A.nz - 1.001), i = u | 0, j = v | 0, k = w | 0, a = u - i, b = v - j, c = w - k, o = (k * A.ny + j) * A.nx + i, g = A.g, X = A.nx, Z = A.nx * A.ny; return lerp(lerp(lerp(g[o], g[o + 1], a), lerp(g[o + X], g[o + X + 1], a), b), lerp(lerp(g[o + Z], g[o + Z + 1], a), lerp(g[o + X + Z], g[o + X + Z + 1], a), b), c); };
  let v = 0, o = 0; const HH = [.022, .055, .11, .18], WW = [.20, .28, .28, .24], cel = new Map(), loin = [];
  for (const [m, pa, wf] of out) {
    const b = v, rep = new Int32Array(m.P.length / 6), c = pa === PART.VESTE || pa === PART.PANTALON || pa === PART.COMBI || pa === PART.SAC ? .027 : .018; cel.clear();
    for (let k = 0; k < m.P.length; k += 6, v++) {
      const x = m.P[k], y = m.P[k + 1], z = m.P[k + 2], a = m.P[k + 3], e = m.P[k + 4], g = m.P[k + 5]; pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nor[v * 3] = a; nor[v * 3 + 1] = e; nor[v * 3 + 2] = g;
      let ao = 0; const d0 = Math.max(0, dist(x, y, z)); for (let n = 0; n < 4; n++) { const h = HH[n]; ao += Math.max(0, h - Math.max(0, dist(x + a * h, y + e * h, z + g * h) - d0 * .5)) / h * WW[n]; } part[v * 2] = pa; part[v * 2 + 1] = clamp(1.10 - ao, .16, 1);
      W.fill(0); wf(x, y, z); let s = 0; for (let n = 0; n < 4; n++) { let q = 0; for (let w = 1; w < B.N; w++) if (W[w] > W[q]) q = w; si[v * 4 + n] = q; sw[v * 4 + n] = W[q]; s += W[q]; W[q] = 0; } for (let n = 0; n < 4; n++) sw[v * 4 + n] /= s;
      if (pa === PART.VESTE || pa === PART.PANTALON || pa === PART.COMBI) { const i = x > 0 ? 1 : 0; if (pa !== PART.PANTALON && y > .86) { const br = smooth(.012, -.018, H.dA[i](x, y, z) - H.torso(x, y, z)); const int = y > 1.46 && a * x + g * (z - .012) < 0 ? 5 : 0; H.bras(i, x, y, z); limb.set([lc.s - L.uarm, int || lc.f, br, br > .5 ? gauss(lc.s - L.uarm, .11) : gauss(y - 1.10, .10)], v * 4); } else { H.jambe(i, x, y, z); limb.set([lc.s - L.thigh, -lc.f, 0, pa === PART.VESTE ? 0 : gauss(lc.s - L.thigh, .11)], v * 4); } }
      const key = (Math.floor((x + 1) / c) * 4096 + Math.floor((y + 1) / c)) * 4096 + Math.floor((z + 1) / c); let r = cel.get(key); if (r === undefined) cel.set(key, r = v); rep[v - b] = r;
    }
    for (let k = 0; k < m.I.length; k += 3) { const p = m.I[k], q = m.I[k + 1], r = m.I[k + 2]; idx[o++] = b + p; idx[o++] = b + q; idx[o++] = b + r; const P1 = rep[p], Q1 = rep[q], R1 = rep[r]; if (P1 !== Q1 && Q1 !== R1 && P1 !== R1) loin.push(P1, Q1, R1); }
  }
  idx.set(loin, o); const G = new THREE.BufferGeometry(); G.setIndex(new THREE.BufferAttribute(idx.slice(0, o + loin.length), 1)); G.userData = { fin: [0, o], loin: [o, loin.length] };
  for (const [n, a, s] of [['position', pos, 3], ['normal', nor, 3], ['aPart', part, 2], ['aLimb', limb, 4], ['skinIndex', si, 4], ['skinWeight', sw, 4]]) G.setAttribute(n, new THREE.BufferAttribute(a, s));
  return G;
}

// ---------------------------------------------------------------- skis, bâtons
export const SKI = { len: 1.75, stand: .048 };           // stand : hauteur de la semelle de chaussure au-dessus de la neige
export const SKIS = { joueur: { len: 1.75, av: .95, l: [.0465, .052, .0125], sp: .105, n: 1.0 }, papi: { len: 2.02, av: 1.16, l: [.0345, .0375, .0045], sp: .150, n: 1.5 } }; // longueur, part devant le pied, demi-largeurs talon / spatule et creux des lignes de cotes, relevé et effilé de spatule
// Ski : origine sous le milieu du pied, avant = -z. aSki = (abscisse 0 talon..1 spatule, travers -1..1, pièce, détail). Pièces : 0 dessus, 1 chant, 2 semelle, 3 peau, 4 fixation (détail : 0 noir, 1 métal, 2 couleur)
export function buildSki(tenue = 'joueur') {
  const S = SKIS[tenue], P = [], A = [], I = [], N = 56, len = S.len, tail = len - S.av, [lt, ls, lc] = S.l, quad = (a, b, c, d) => I.push(a, b, c, a, c, d);
  const half = (s) => { const w = lerp(lt, ls, smooth(.45, 1, s)) - lc * (1 - (2 * s - 1) ** 2) ** 1.2; return Math.max(.0006, w * Math.sqrt(clamp(1 - Math.max(0, (s - .945 + .02 * (S.n - 1)) / (.055 + .02 * (S.n - 1))) ** (2.4 / S.n))) * Math.sqrt(clamp(1 - Math.max(0, (.022 - s) / .035) ** 2))); };
  const rise = (s) => S.sp * Math.max(0, (s - .82) / .18) ** 2.1 + .016 * Math.max(0, (.09 - s) / .09) ** 1.6, thick = (s) => lerp(.007, .019, smooth(0, .4, s) * smooth(1, .62, s));
  const strip = (part, pts) => { // bande longitudinale : pts(s) -> liste de [x, y, travers]
    const b = P.length / 3; let m = 0; for (let i = 0; i <= N; i++) { const s = i / N, q = pts(s); m = q.length; for (const [x, y, t] of q) { P.push(x, y, tail - s * len); A.push(s, t, part, 0); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < m - 1; j++) { const a = b + i * m + j; quad(a, a + 1, a + m + 1, a + m); }
  };
  strip(0, (s) => { const w = half(s), y = rise(s) + thick(s); return [[-w, y - .004, -1], [-w * .86, y, -.86], [0, y + .0014, 0], [w * .86, y, .86], [w, y - .004, 1]]; });
  strip(1, (s) => { const w = half(s), y = rise(s); return [[w, y + thick(s) - .004, 1], [w, y + .002, .5], [w, y, 0]]; }); strip(1, (s) => { const w = half(s), y = rise(s); return [[-w, y, 0], [-w, y + .002, .5], [-w, y + thick(s) - .004, 1]]; });
  strip(2, (s) => { const w = half(s), y = rise(s); return [[w, y, 1], [0, y, 0], [-w, y, -1]]; });
  strip(3, (s) => { const w = half(s) * .92, y = rise(s) - .004; return [[w, y + .004, 1], [w, y, 1], [0, y - .001, 0], [-w, y, -1], [-w, y + .004, -1]]; });
  const box = (x, y, z, a, b, c, r = .006, k = 0, rx = 0) => { const g = new THREE.BoxGeometry(2 * a, 2 * b, 2 * c, 3, 3, 3), p = g.attributes.position, o = P.length / 3, C = Math.cos(rx), D = Math.sin(rx); for (let i = 0; i < p.count; i++) { let u = p.getX(i), v = p.getY(i), w = p.getZ(i); const cu = clamp(u, -a + r, a - r), cv = clamp(v, -b + r, b - r), cw = clamp(w, -c + r, c - r), l = hyp(u - cu, v - cv, w - cw) || 1, q = Math.min(1, r / l), Y = cv + (v - cv) * q, Z = cw + (w - cw) * q; P.push(x + cu + (u - cu) * q, y + Y * C - Z * D, z + Y * D + Z * C); A.push(.5, 0, 4, k); } for (const i of g.index.array) I.push(o + i); };
  // Fixation à inserts : embase, deux mâchoires articulées et leurs ergots, levier ; tour arrière, ergots, cale de montée relevée
  box(0, .0225, -.140, .031, .0045, .056, .004, 1); for (const s of [-1, 1]) { box(s * .040, .034, -.136, .0065, .016, .017, .004, 1); box(s * .036, .0475, -.135, .0045, .010, .010, .003, 2); box(s * .049, .024, -.120, .011, .0040, .020, .003, 0); } box(0, .031, -.182, .0085, .0050, .034, .003, 2, .35); box(0, .034, -.160, .020, .0045, .010, .003, 0);
  box(0, .0225, .118, .029, .0045, .064, .004, 1); box(0, .044, .134, .0205, .020, .0215, .008, 0); box(0, .062, .128, .0165, .0065, .019, .004, 2); for (const s of [-1, 1]) box(s * .010, .049, .106, .0028, .0028, .012, .002, 1); box(0, .0745, .112, .0190, .0030, .0270, .002, 1, -.10); box(0, .0285, .072, .024, .006, .014, .004, 0);
  if (tenue !== 'papi') for (const s of [-1, 1]) box(s * .048, .018, .118, .0032, .0032, .056, .002, 0); // freins repliés
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('aSki', new THREE.Float32BufferAttribute(A, 4)); G.setIndex(I); G.computeVertexNormals(); return G;
}
export const POLE = { len: 1.22, grip: 1.15 };
export function buildPole(tenue = 'joueur') { // origine à la pointe, y vers la poignée ; aSki.w = 1 pour la dragonne
  const V = tenue === 'papi', k = V ? 1.45 : 1, prof = [[0, .0008], [.018, .0030], [.045, .0040], [.052, .0058], [.074, .0060], [.077, .012], [.079, .040 * k], [.083, .041 * k], [.087, .013], [.10, .0062], [.62, .0074], ...(V ? [[.66, .0076], [.70, .0078]] : [[.628, .0118], [.668, .0118], [.676, .0090]]), [V ? 1.02 : .845, .0094], [V ? 1.03 : .853, .0142], [1.06, .0158], [1.10, .0146], [1.14, .0162], [1.18, .0155], [1.205, .0205], [1.218, .0175], [1.222, 0]], n = 16, P = [], A = [], I = [];
  prof.forEach(([y, r]) => { for (let j = 0; j <= n; j++) { const a = j / n * Math.PI * 2, q = r > .03 ? r * (V ? 1 : .80 + .20 * Math.cos(a * 4)) : r; P.push(Math.cos(a) * q, y, Math.sin(a) * q); A.push(y, r > .03 ? 1 : 0, 5, 0); } });
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; I.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
  const b = P.length / 3, m = 14; for (let i = 0; i <= m; i++) { const u = i / m, a = u * Math.PI * 2, x = .012 + .041 * (1 - Math.cos(a)), y = 1.192 - .020 * (1 - Math.cos(a)) + .004 * Math.sin(a * 2), z = .037 * Math.sin(a) * (1 - .25 * Math.cos(a)); for (const s of [-1, 1]) { P.push(x + s * .003, y + s * .0068, z); A.push(y, s, 5, 1); } } for (let i = 0; i < m; i++) { const a = b + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('aSki', new THREE.Float32BufferAttribute(A, 4)); G.setIndex(I); G.computeVertexNormals(); return G;
}
