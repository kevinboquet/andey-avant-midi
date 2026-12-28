// La Vierge d'Andey : statue de fonte peinte en gris argenté, debout sur son socle de pierres. Elle marque le sommet.
// Repère propre : origine au centre du socle, au ras du sol, visage vers +x, sa droite vers +z ; 1 unité = 1 m. Cotes relevées à l'oeil sur les photos du lieu.
// Le corps est fait de surfaces tendues : à chaque hauteur une section (ovale à quatre rayons), et sur ces sections un champ de plis peint trait par trait (Plis).
// props.js et ce module peuvent s'importer l'un l'autre : rien de props.js n'est lu avant l'appel de vierge() ou de matiere().
import * as THREE from 'three';
import { Kit, filet, M4, VS, COMMON_FS, END_FS, WIND, b3, smax, smin } from './props.js';
import { propUniforms } from './trees.js';
import { mulberry, clamp, lerp, smooth } from '../core/noise.js';

const TAU = Math.PI * 2, RAD = Math.PI / 180, bosse = (x) => Math.exp(-x * x);
// l : demi-largeur du socle au sol, haut : au sommet, h : hauteur du socle, H : hauteur totale, bas : partie enterrée ; tour : le socle est tourné de 34° vers sa droite, comme VIERGE.tour dans world.js ; muret : ce qui dépasse derrière, et sa hauteur
export const SOCLE = { l: 1.02, haut: .74, h: 1.55, H: 3.36, bas: .7, tour: 34 * RAD, muret: [.42, 1.0] };
const G = { METAL: 0, PIERRE: 1, MORTIER: 2, NEIGE: 3, PETALE: 4, FEUILLE: 5, FER: 6 };   // genres lus par la matière ; NEIGE = K.SNOW, que les ombres reconnaissent aussi

// ---------------------------------------------------------------- outils
// Table [[y, a, b...]] lue en cubique monotone : aucune bosse que la table ne dise
function courbe(T) {
  const n = T.length, m = T[0].length, M = T.map(() => new Float64Array(m)), p = (i, j) => (T[i + 1][j] - T[i][j]) / (T[i + 1][0] - T[i][0]), sens = Math.sign(T[n - 1][0] - T[0][0]);
  for (let j = 1; j < m; j++) for (let i = 0; i < n; i++) { const a = p(Math.max(0, i - 1), j), b = p(Math.min(n - 2, i), j); M[i][j] = a * b <= 0 ? 0 : 2 * a * b / (a + b); }
  return (x, j = 1) => { let i = 0; while (i < n - 2 && (x - T[i + 1][0]) * sens > 0) i++; const h = T[i + 1][0] - T[i][0], t = clamp((x - T[i][0]) / h), t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * T[i][j] + (t3 - 2 * t2 + t) * h * M[i][j] + (3 * t2 - 2 * t3) * T[i + 1][j] + (t3 - t2) * h * M[i + 1][j]; };
}
// Nappe tendue sur une grille : f(i, j, o) remplit o = [x, y, z, r, g, b, ao, v] ; normales prises entre voisins, donc aussi fines que la maille. tour : la grille se referme en i
function nappe(k, nu, nv, f, genre, { tour = false, envers = false } = {}) {
  const w = nv + 1, n = (nu + 1) * w, P = new Float32Array(n * 3), o = [0, 0, 0, 1, 1, 1, 1, 0], b = k.P.length / 3, v = k.v, s = envers ? -1 : 1;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const c = (i * w + j) * 3; o[6] = 1; o[7] = 0; f(i, j, o); P[c] = o[0]; P[c + 1] = o[1]; P[c + 2] = o[2]; k.C.push(o[3], o[4], o[5], genre / 8); k.U.push(o[6], o[7]); }
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const c = (i * w + j) * 3, a = ((i ? i - 1 : tour ? nu - 1 : 0) * w + j) * 3, d = ((i < nu ? i + 1 : tour ? 1 : nu) * w + j) * 3, e = (i * w + Math.max(0, j - 1)) * 3, g = (i * w + Math.min(nv, j + 1)) * 3, ax = P[d] - P[a], ay = P[d + 1] - P[a + 1], az = P[d + 2] - P[a + 2], bx = P[g] - P[e], by = P[g + 1] - P[e + 1], bz = P[g + 2] - P[e + 2];
    v.set((ay * bz - az * by) * s, (az * bx - ax * bz) * s, (ax * by - ay * bx) * s); if (v.lengthSq() < 1e-16) v.set(0, 1, 0); v.applyMatrix3(k.q).normalize(); k.N.push(v.x, v.y, v.z); v.set(P[c], P[c + 1], P[c + 2]).applyMatrix4(k.m); k.P.push(v.x, v.y, v.z);
  }
  const N = k.N, pr = (p, q) => N[p * 3] * N[q * 3] + N[p * 3 + 1] * N[q * 3 + 1] + N[p * 3 + 2] * N[q * 3 + 2];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * w + j, d = a + w, e = pr(a, d + 1) > pr(a + 1, d); // la diagonale suit l'arête du pli, sinon il se dentelle
    if (e) { if (envers) k.I.push(a, a + 1, d + 1, a, d + 1, d); else k.I.push(a, d + 1, a + 1, a, d, d + 1); } else if (envers) k.I.push(a, a + 1, d, a + 1, d + 1, d); else k.I.push(a, d, a + 1, a + 1, d, d + 1); }
  return k;
}
// Points de contrôle -> courbe lisse (Catmull-Rom), n points par intervalle
function fil(P, n) { const R = []; for (let i = 0; i < P.length - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; for (let q = 0; q < n || (q === n && i === P.length - 2); q++) { const t = q / n, t2 = t * t, t3 = t2 * t; R.push(b.map((_, m) => .5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t2 + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t3))); } } return R; }
// Tube le long d'une courbe de points [x, y, z, rayon] ; plat : épaisseur relative dans la direction z du repère mobile
function tube(k, P, n, m, genre, c = [1, 1, 1], plat = 1, rel = null, u0 = null) {
  const Q = fil(P, n), L = Q.length - 1, T = Q.map((_, i) => { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(L, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l]; });
  let u = u0 || (Math.abs(T[0][1]) > .9 ? [1, 0, 0] : [0, 1, 0]); const R = T.map((t) => { const d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2]; u = u.map((v, i) => v - d * t[i]); const l = Math.hypot(...u); u = u.map((v) => v / l); return [u, [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]]]; });
  return nappe(k, L, m, (i, j, o) => { const a = j / m * TAU, r = Q[i][3] * (rel ? rel(i / L, a) : 1), x = Math.cos(a) * r, y = Math.sin(a) * r * plat, [U, V] = R[i]; for (let q = 0; q < 3; q++) o[q] = Q[i][q] + U[q] * x + V[q] * y; o[3] = c[0]; o[4] = c[1]; o[5] = c[2]; }, genre, { envers: true });
}
// Copie en miroir (z -> -z) de ce que le kit a reçu depuis (sommet v0, indice i0)
function miroir(k, v0, i0) { const v1 = k.P.length / 3, i1 = k.I.length, d = v1 - v0; for (let i = v0; i < v1; i++) { k.P.push(k.P[i * 3], k.P[i * 3 + 1], -k.P[i * 3 + 2]); k.N.push(k.N[i * 3], k.N[i * 3 + 1], -k.N[i * 3 + 2]); k.C.push(k.C[i * 4], k.C[i * 4 + 1], k.C[i * 4 + 2], k.C[i * 4 + 3]); k.U.push(k.U[i * 2], k.U[i * 2 + 1]); } for (let i = i0; i < i1; i += 3) k.I.push(k.I[i] + d, k.I[i + 2] + d, k.I[i + 1] + d); }

// Champ de plis : un relief (m) sur la nappe déroulée, angle en degrés (0 devant, 90 à sa droite) et hauteur. On y peint des traits, comme un sculpteur pose des boudins puis creuse.
class Plis {
  constructor(y0, y1, da = 1.5, dy = .006) { this.na = Math.round(360 / da); this.da = da; this.y0 = y0; this.dy = dy; this.ny = Math.ceil((y1 - y0) / dy) + 1; const n = this.na * this.ny; this.H = new Float32Array(n); this.X = new Float32Array(n).fill(9); this.F = new Float32Array(n); }
  // P : [angle, hauteur, force, largeur] ; h : relief ; wa, wb : largeur du côté des angles croissants, puis de l'autre (pour un trait tracé vers le bas) ; un pli tombe raide du côté étroit
  // mode 'o' boudin (les boudins voisins se touchent en creux vif), '+' volume doux ajouté, '-' sillon vif retiré
  trait(P, h, wa, wb = wa, mode = 'o', k = .004) {
    const { na, ny, da, y0, dy, H, X, F } = this, M = .0041, Q = fil(P.map(([a, y, f = 1, w = 1]) => [a * M, y, f, w]), 7), W = Math.max(wa, wb), D = da * M; let j0 = ny, j1 = -1, i0 = 1e9, i1 = -1e9;
    for (let s = 0; s < Q.length - 1; s++) {
      const [ax, ay, af, aw] = Q[s], [bx, by, bf, bw] = Q[s + 1], ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1e-9, m = W * Math.max(aw, bw), I0 = Math.floor((Math.min(ax, bx) - m) / D), I1 = Math.ceil((Math.max(ax, bx) + m) / D), J0 = Math.max(0, Math.floor((Math.min(ay, by) - m - y0) / dy)), J1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + m - y0) / dy)); i0 = Math.min(i0, I0); i1 = Math.max(i1, I1); j0 = Math.min(j0, J0); j1 = Math.max(j1, J1);
      for (let j = J0; j <= J1; j++) for (let i = I0; i <= I1; i++) { const px = i * D - ax, py = y0 + j * dy - ay, t = clamp((px * ex + py * ey) / l2), qx = px - ex * t, qy = py - ey * t, x = Math.sqrt(qx * qx + qy * qy) / ((ex * qy - ey * qx > 0 ? wa : wb) * (aw + (bw - aw) * t)), c = j * na + ((i % na) + na) % na; if (x < X[c]) { X[c] = x; F[c] = af + (bf - af) * t; } }
    }
    if (i1 - i0 >= na) { i0 = 0; i1 = na - 1; }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = j * na + ((i % na) + na) % na, x = X[c]; if (x < 1) { const e = 1 - x * x, v = h * F[c]; if (mode === 'o') H[c] = smax(H[c], v * Math.pow(e, .85), k); else if (mode === '+') H[c] += v * e * e; else H[c] -= v * Math.pow(1 - x, 1.5); } X[c] = 9; }
    return this;
  }
  lit(T, a, y) { const { na, ny } = this, u = a / this.da, v = clamp((y - this.y0) / this.dy, 0, ny - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, p = ((i % na) + na) % na, q = (p + 1) % na, r = j * na, s = r + na; return (T[r + p] * (1 - f) + T[r + q] * f) * (1 - g) + (T[s + p] * (1 - f) + T[s + q] * f) * g; }
  // Creux : ce qui manque pour atteindre le relief moyen des environs (rayon en cases), puis part de lumière qui reste au fond
  fond(ra = 5, rj = 5) {
    const { na, ny, H } = this, A = new Float32Array(H.length), B = new Float32Array(H.length);
    for (let j = 0; j < ny; j++) { let s = 0; const r = j * na; for (let i = -ra; i <= ra; i++) s += H[r + ((i + na) % na)]; for (let i = 0; i < na; i++) { A[r + i] = s / (2 * ra + 1); s += H[r + (i + ra + 1) % na] - H[r + (i - ra + na) % na]; } }
    for (let i = 0; i < na; i++) { let s = 0; for (let j = -rj; j <= rj; j++) s += A[clamp(j, 0, ny - 1) * na + i]; for (let j = 0; j < ny; j++) { B[j * na + i] = s / (2 * rj + 1); s += A[Math.min(ny - 1, j + rj + 1) * na + i] - A[Math.max(0, j - rj) * na + i]; } }
    for (let c = 0; c < B.length; c++) { const e = B[c] - H[c]; B[c] = e > 0 ? 1 / (1 + e * 95) : Math.min(1.12, 1 - e * 14); } this.AO = B; return this;
  }
  // Ce que la maille est trop lâche pour porter : le relief moins sa moyenne sur deux cases (une fois de chaque côté), gravé dans la lumière par la matière
  fin() {
    const { na, ny, H } = this, A = new Float32Array(H.length), D = new Float32Array(H.length), P = [.12, .24, .28, .24, .12];
    for (let j = 0; j < ny; j++) { const r = j * na; for (let i = 0; i < na; i++) { let s = 0; for (let q = -2; q <= 2; q++) s += P[q + 2] * H[r + (i + q + na) % na]; A[r + i] = s; } }
    for (let j = 0; j < ny; j++) for (let i = 0; i < na; i++) { let s = 0; for (let q = -2; q <= 2; q++) s += P[q + 2] * A[clamp(j + q, 0, ny - 1) * na + i]; D[j * na + i] = H[j * na + i] - s; }
    for (let j = 0; j < ny; j++) for (let i = 0; i < na; i++) { let s = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) s += (q ? .25 : .5) * (p ? .25 : .5) * D[clamp(j + q, 0, ny - 1) * na + (i + p + na) % na]; A[j * na + i] = s; } return A;
  }
}

// ---------------------------------------------------------------- gabarits : y, centre x, rayons avant, arrière, côtés
const MANTEAU = [[1.80, .139, .11, .108, .092], [1.71, .128, .110, .106, .094], [1.606, .116, .130, .137, .120], [1.553, .105, .137, .158, .150], [1.50, .100, .147, .162, .185], [1.42, .100, .146, .156, .216], [1.36, .102, .152, .153, .230], [1.28, .105, .172, .157, .240], [1.198, .110, .200, .181, .243], [1.07, .115, .216, .212, .241], [.926, .115, .226, .217, .236], [.82, .110, .216, .228, .233], [.758, .105, .205, .235, .236], [.612, .095, .195, .258, .244], [.507, .085, .194, .268, .254], [.40, .075, .196, .289, .267], [.298, .065, .200, .333, .287], [.214, .055, .200, .372, .306], [.10, .048, .20, .412, .325]];
const ROBE = [[1.53, .098, .046, .05, .052], [1.49, .098, .070, .08, .105], [1.42, .102, .096, .10, .150], [1.30, .110, .108, .10, .165], [1.15, .112, .112, .11, .160], [1.0, .112, .146, .15, .178], [.85, .108, .168, .17, .192], [.70, .100, .178, .19, .202], [.50, .084, .188, .21, .220], [.35, .072, .198, .268, .246], [.25, .064, .210, .318, .268], [.17, .058, .222, .355, .284], [.10, .055, .228, .385, .295]];
// Bords du manteau (degrés depuis l'avant) : il s'ouvre au visage, se referme aux poignets, retombe en zigzag, puis l'ourlet fuit en biais jusqu'à la traîne
const BORD_D = [[1.80, 0], [1.796, 28], [1.785, 46], [1.766, 58], [1.732, 66], [1.68, 66], [1.62, 62], [1.57, 56], [1.52, 50], [1.47, 44], [1.42, 36], [1.375, 27], [1.33, 23], [1.28, 24], [1.23, 26], [1.17, 25], [1.09, 21], [1.05, 26], [1.01, 33], [.96, 31], [.89, 22.5], [.845, 21.5], [.79, 33], [.74, 43], [.687, 53], [.61, 70], [.57, 79], [.52, 88], [.47, 96], [.42, 102], [.38, 107], [.314, 115], [.25, 120], [.19, 123], [.10, 126]];
const BORD_G = [[1.80, 0], [1.796, 28], [1.785, 46], [1.766, 58], [1.732, 66], [1.68, 66], [1.62, 62], [1.57, 56], [1.52, 50], [1.47, 44], [1.42, 36], [1.375, 27], [1.33, 23], [1.28, 23], [1.22, 23], [1.15, 20.5], [1.05, 17], [.98, 15], [.92, 17], [.86, 21], [.80, 25], [.74, 30], [.68, 39], [.62, 51], [.55, 67], [.47, 82], [.40, 93], [.32, 103], [.25, 110], [.19, 115], [.10, 120]];

// Le grand pli en biais, du poignet à la traîne : les colonnes du maillage le suivent, son arête reste donc vive
const GUIDE = [[1.80, 60], [1.79, 76], [1.766, 88], [1.70, 93], [1.62, 84], [1.52, 76], [1.42, 66], [1.30, 53], [1.22, 47], [1.16, 48], [1.105, 54.5], [1.055, 60.5], [1.005, 63.5], [.915, 70], [.832, 80], [.758, 90], [.687, 99], [.62, 107], [.545, 116], [.465, 123], [.37, 129.5], [.27, 133.5], [.10, 136]];
const LIGNES = [[0, 1.6953], [.30, 1.31], [.56, 1.00], [.81, .60], [1, .10]];

// Plis relevés sur la photo de profil (sa droite), en [angle, hauteur, force, largeur]
function plisManteau() {
  const F = new Plis(.09, 1.81), D = (P, h, a, b, m, k) => F.trait(P, h, a, b, m, k), g = (P, da = 0, dy = 0) => P.map(([a, y, f, w]) => [360 - a + da, y + dy, f, w]), GA = (P, h, a, b, m, k, da, dy) => F.trait(g(P, da, dy), h, b, a, m, k);
  for (const [T, q, da, dy] of [[D, 1, 0, 0], [GA, .92, 4, -.012]]) { const t = (P, h, a, b, m = 'o', k = .004) => T(P, h * q, a, b, m, k, da, dy);
    // volumes : le bras replié, le coude, l'avant-bras qui porte l'étoffe, la hanche
    t([[84, 1.51, .3], [87, 1.43, .8], [85, 1.35, 1], [81, 1.275, 1], [77, 1.215, .3]], .034, .072, .070, '+');
    t([[78, 1.262, .7], [62, 1.283, 1], [46, 1.322, .9], [30, 1.372, .5]], .020, .046, .055, '+');
    t([[70, 1.0, .4], [62, .85, 1], [66, .72, .5]], .012, .10, .10, '+'); t([[96, 1.215, .3], [95, 1.13, 1], [93, 1.02, .8], [92, .90, .2]], .018, .075, .075, '+');
    // du voile au poignet : le bord, puis trois plis qui descendent en biais vers la main
    t([[70, 1.77, .3], [70, 1.70, .8], [67, 1.62, 1], [60, 1.55, 1], [52, 1.48, .9], [43, 1.40, .7], [35, 1.345, .3]], .012, .016, .013);
    t([[112, 1.735, .2], [100, 1.665, .7], [88, 1.596, .9], [77, 1.52, 1], [70, 1.45, 1], [63, 1.37, .9], [58, 1.305, .3]], .021, .030, .011);
    t([[66, 1.47, .3], [61, 1.42, .9], [53, 1.355, 1], [47, 1.30, .4]], .015, .016, .009);
    t([[55, 1.44, .3], [50, 1.40, .9], [44, 1.345, 1], [40, 1.30, .4]], .013, .013, .008);
    t([[90, 1.70, .3], [80, 1.635, .9], [68, 1.55, 1], [59, 1.465, 1], [52, 1.39, .7], [47, 1.345, .2]], .017, .019, .013, '-');
    t([[128, 1.735, .3], [118, 1.665, 1], [112, 1.60, .7], [108, 1.55, .2]], .009, .013, .012);
    // le grand sillon derrière le bras, qui tourne sous le coude
    t([[115, 1.50, .4], [108, 1.42, 1], [103.5, 1.344, 1.1], [98.5, 1.285, 1.1], [93, 1.230, .9], [86, 1.205, .3]], .019, .024, .016, '-');
    t([[122, 1.46, .3], [115, 1.38, .9], [110, 1.30, 1], [103, 1.222, 1], [93, 1.178, .9], [80, 1.163, .8], [68, 1.180, .6], [56, 1.220, .3]], .021, .017, .019);
    // creux sous l'avant-bras, puis deux plis en U qui pendent du poignet au dos
    t([[88, 1.212, .3], [77, 1.216, 1], [65, 1.234, 1], [52, 1.262, .9], [40, 1.300, .3]], .036, .024, .028, '-');
    t([[99, 1.128, .2], [89, 1.128, 1], [79, 1.140, 1], [67, 1.163, .6], [58, 1.190, .2]], .022, .016, .022, '-');
    // les grandes obliques, de l'avant-bras vers la traîne : dos doux, flanc avant raide
    t([[46, 1.262, .2], [52, 1.215, .8], [61, 1.170, 1], [69, 1.122, 1], [79, 1.070, 1], [88, 1.015, 1], [97, .955, .8], [108, .885, .4], [116, .82, .1]], .031, .036, .010);
    // sous le coude, trois plis menus qui se perdent dans la hanche
    t([[100, 1.196, .2], [92, 1.166, .9], [82, 1.152, 1], [72, 1.158, .3]], .010, .008, .007); t([[104, 1.150, .2], [96, 1.108, 1], [87, 1.086, .9], [79, 1.090, .2]], .011, .009, .008); t([[108, 1.085, .2], [101, 1.040, 1], [94, 1.012, .8], [87, 1.010, .2]], .009, .009, .008);
    t([[75, 1.140, .2], [82, 1.09, .8], [90, 1.02, 1], [98, .94, .8], [106, .85, .2]], .014, .024, .018);
    t([[43, 1.215, .2], [48, 1.16, .8], [55, 1.105, 1], [61, 1.055, 1], [64, 1.005, 1], [71, .915, 1], [81, .832, 1.05], [91, .758, 1.1], [100, .687, 1.1], [108, .620, 1], [117, .545, .9], [124, .465, .7], [130, .37, .4], [134, .27, .2]], .041, .080, .0085);
    t([[43, 1.14, .2], [50, 1.09, .8], [56, 1.05, 1], [60, 1.0, 1], [66, .915, 1], [76, .832, 1], [86, .758, 1], [95.5, .687, 1], [103.5, .620, 1], [112, .545, .9], [119, .465, .7], [125.5, .37, .3]], .020, .012, .022, '-');
    t([[40, 1.10, .2], [46, 1.02, .6], [53, .94, .8], [61, .868, 1], [73, .796, 1], [83, .735, 1], [93, .667, 1], [103, .585, 1], [111, .508, .9], [117, .44, .7], [122, .36, .5], [127, .26, .4]], .033, .036, .022);
    t([[84, 1.075, .2], [91, 1.01, 1], [98, .935, .8], [105, .85, .1]], .014, .024, .022, '-');
    // le pan qui tombe droit du poignet, sa corne en bas
    t([[30, 1.30, .3], [31, 1.24, .9], [33, 1.17, 1], [33, 1.10, 1], [36, 1.03, .9], [35, .96, .8], [29, .90, .8], [27, .85, .4]], .028, .020, .022);
    t([[38, 1.27, .3], [40, 1.17, 1], [40.5, 1.09, 1], [43, 1.02, .8], [45, .94, .3]], .024, .014, .014, '-');
    // bas de la traîne : trois petits plis entre l'ourlet et le grand biais
    t([[122, .40, .3], [127, .31, 1], [130, .22, 1], [131, .12, .8]], .016, .020, .016);
    t([[136, .44, .3], [140, .33, 1], [143, .22, 1], [145, .12, .9]], .020, .024, .020);
  }
  // Dos : du haut, l'étoffe balaie en biais vers la hanche droite, où elle rencontre les plis venus de l'avant ; à gauche elle tombe presque droit
  D([[214, 1.40, .2], [203, 1.24, .8], [187, 1.06, 1], [167, .88, 1], [151, .72, 1], [142, .56, 1], [139, .38, .9], [139, .20, .8], [139, .10, .6]], .028, .034, .050);
  D([[207, 1.27, .2], [194, 1.10, .9], [175, .92, 1], [157, .76, 1], [146, .60, .9], [142, .44, .5]], -.020, .034, .034, '+');
  D([[218, 1.06, .2], [208, .90, .9], [193, .72, 1], [177, .54, 1.1], [165, .37, 1.2], [159, .22, 1.3], [157, .10, 1.2]], .028, .034, .046);
  D([[212, .90, .2], [198, .73, .9], [182, .55, 1], [169, .39, 1], [163, .24, 1], [161, .12, .9]], -.018, .032, .032, '+');
  D([[219, .74, .2], [209, .58, .9], [196, .42, 1.1], [186, .27, 1.3], [182, .10, 1.3]], .024, .034, .040);
  D([[182, 1.68, .2], [186, 1.52, .8], [184, 1.36, 1], [178, 1.20, .7], [170, 1.06, .2]], .014, .030, .034); D([[160, 1.60, .2], [152, 1.46, .8], [150, 1.30, 1], [152, 1.14, .8], [150, .98, .2]], .016, .026, .030);
  D([[206, 1.62, .2], [213, 1.44, .8], [222, 1.22, 1], [226, 1.00, 1], [225, .78, 1], [221, .55, 1.1], [215, .34, 1.3], [210, .20, 1.3], [208, .10, 1.2]], .024, .034, .036);
  D([[236, 1.02, .2], [240, .80, .8], [238, .58, 1], [234, .38, 1.1], [231, .22, 1.2], [230, .10, 1.1]], .018, .030, .026); D([[232, 1.05, .2], [232, .80, 1], [229, .55, 1], [223, .32, 1], [220, .12, 1]], -.014, .026, .026, '+');
  return F.fond();
}
const eventail = (y) => lerp(.42, 1, smooth(1.05, .18, y));   // les plis de la jupe s'ouvrent vers le bas, les colonnes du maillage avec eux
function plisRobe() {
  const F = new Plis(.09, 1.54), t = (P, h, a, b, m = 'o') => F.trait(P, h, a, b, m);
  // corsage froncé
  for (const a of [-38, -14, 11, 34]) t([[a * .8, 1.50, .4], [a, 1.40, 1], [a * 1.1, 1.28, .9], [a * .9, 1.17, .4]], .010, .020, .018);
  // jupe : longs plis en éventail, le grand à droite relevé sur la photo ; [angle au sol, relief, largeurs, naissance]
  for (const [a, h, wa, wb, y0, d] of [[122, .022, .024, .022, .42, 1], [108, .024, .028, .020, .52, -1], [87, .036, .062, .017, .76, 0], [58, .032, .020, .026, .95, 1.5], [39, .022, .026, .022, .86, -2], [20, .030, .034, .024, 1.10, 2], [1, .022, .026, .028, .92, -1], [-17, .030, .024, .036, 1.06, 1], [-37, .026, .026, .030, .98, 2], [-57, .032, .022, .044, .90, -1], [-80, .026, .026, .036, .72, 1], [-101, .026, .030, .026, .54, -1], [-118, .022, .024, .024, .44, 1]])
    t([0, .12, .30, .52, .76, 1].map((q, n) => { const y = lerp(y0, .10, q); return [(a + d * 1.6 * Math.sin(n * 1.7 + a)) * eventail(y), y, [.15, .7, .95, 1.05, 1.15, 1.1][n]]; }), h, wa, wb);
  for (const [a, y0] of [[48, .66], [10, .72], [-27, .74], [-68, .52], [71, .34]]) t([0, .3, .65, 1].map((q, n) => { const y = lerp(y0, .10, q); return [a * eventail(y), y, [.2, 1, 1, .8][n]]; }), .014, .012, .014, '-');
  return F.fond();
}

// ---------------------------------------------------------------- corps
function section(C, y, o) { o[0] = C(y, 1); o[1] = C(y, 2); o[2] = C(y, 3); o[3] = C(y, 4); return o; }
const rayon = (S, c, s) => 1 / Math.hypot(c / (c > 0 ? S[1] : S[2]), s / S[3]);
function manteau(k, nu, nv, F) {
  const C = courbe(MANTEAU), bd = courbe(BORD_D), bg = courbe(BORD_G), gu = courbe(GUIDE), li = courbe(LIGNES), nc = Math.round(nv * .11), S = [0, 0, 0, 0], Y = Array.from({ length: nv + 1 }, (_, j) => j < nc ? 1.70 + .10 * Math.cos(j / nc * Math.PI / 2 * .97 + .012) : li((j - nc) / (nv - nc)));
  const L = Y.map((y) => { section(C, y, S); const t = y > 1.70 ? Math.sqrt(Math.max(1e-6, 1 - ((y - 1.70) / .10) ** 2)) : 1, a = bd(y), b = bg(y), g = gu(y); return [S[0], S[1] * t, S[2] * t, S[3] * t, a, 360 - b, t, Math.max(g, a + 8), 360 - Math.max(g + 4, b + 8)]; });
  const RD = [[15, .026, 1], [6, .017, .45], [1.5, .012, 0], [-.35, .0045, 0]], n = nu - 8, CR = courbe(ROBE), Z = [0, 0, 0, 0];   // retour du bord : l'étoffe a une épaisseur, se replie sous elle-même et rejoint la robe
  nappe(k, nu, nv, (i, j, o) => {
    const y = Y[j], l = L[j], a0 = l[4], a1 = l[5]; let a, e = 0, r = 0, w = 0; if (i < 4) { const q = RD[i]; a = a0 + q[0] * (i < 2 ? lerp(.42, 1, smooth(.65, 1.05, y)) : 1); e = q[1]; w = q[2]; if (i < 2) { const c = smooth(1.55, 1.62, y); a = lerp(a, a0 + [6, 3.5][i], c); e = lerp(e, [.050, .026][i], c); } } else if (i > nu - 4) { const q = RD[nu - i]; a = a1 - q[0] * (i > nu - 2 ? lerp(.42, 1, smooth(.65, 1.05, y)) : 1); e = q[1]; w = q[2]; if (i > nu - 2) { const c = smooth(1.55, 1.62, y); a = lerp(a, a1 - [6, 3.5][nu - i], c); e = lerp(e, [.050, .026][nu - i], c); } } else { const u = (i - 4) / n * 2 - 1, v = 1 - Math.abs(u), e = u < 0 ? a0 : a1, g = u < 0 ? l[7] : l[8]; a = v < .36 ? lerp(e, g, v / .36) : lerp(g, 180, ((v - .36) / .64) ** 1.22); }
    const c = Math.cos(a * RAD), s = Math.sin(a * RAD); let R = rayon(l, c, s); const h = F.lit(F.H, a, y), dm = Math.min(a - a0, a1 - a) * RAD * R; r = R + h * l[6] - e * Math.min(1, l[6] * 1.6); if (e === 0) r += .0035 * bosse((dm - .011) / .008);   // ourlet
    const m = b3(c * 3 + 8, y * 5, s * 3 + 8) - .5; r += m * .003; o[0] = l[0] + c * r; o[1] = y; o[2] = s * r; o[3] = a / 360; o[5] = 0; o[6] = e > .01 ? .45 : F.lit(F.AO, a, y);
    if (y > 1.64) coiffer(o, y, e > 0 ? 0 : dm, e);
    if (w && y < 1.34) { section(CR, y, Z); const q = rayon(Z, c, s) + .004; w *= smooth(1.34, 1.24, y); o[0] = lerp(o[0], Z[0] + c * q, w); o[2] = lerp(o[2], s * q, w); }
  }, G.METAL);
}
function robe(k, nu, nv, F) {
  const C = courbe(ROBE), bd = courbe(BORD_D), bg = courbe(BORD_G), S = [0, 0, 0, 0], a0 = -132, a1 = 134;
  nappe(k, nu, nv, (i, j, o) => { const y = lerp(1.53, .10, (j / nv) ** .94), a = lerp(a0, a1, i / nu) * eventail(y); section(C, y, S); const c = Math.cos(a * RAD), s = Math.sin(a * RAD), r = rayon(S, c, s) + F.lit(F.H, a, y) * smooth(1.53, 1.47, y) + .016 * smooth(.25, .15, y); o[0] = S[0] + c * r; o[1] = y; o[2] = s * r; const d = (a > 0 ? bd(y) - a : bg(y) + a) * RAD * r; o[3] = a / 360; o[5] = .5; o[6] = F.lit(F.AO, a, y) * lerp(.25, 1, smooth(-.05, .10, d)); }, G.METAL);   // l'ombre s'amasse sous le bord du manteau
}

// ---------------------------------------------------------------- tête : le visage est un relief X(Y, z) sur un ovale, dans le repère de la tête (origine au menton, Y vers le haut du visage, X vers l'avant)
const TETE = (() => { const p = 27 * RAD, r = -3 * RAD, F = new THREE.Vector3(Math.cos(p), -Math.sin(p), 0), U = new THREE.Vector3(Math.sin(p), Math.cos(p), 0), Z = new THREE.Vector3(0, 0, 1); U.applyAxisAngle(F, r); Z.applyAxisAngle(F, r); return new THREE.Matrix4().makeBasis(F, U, Z).setPosition(.164, 1.573, .002); })();
const VIS = { mi: courbe([[-.034, -.062], [-.022, -.043], [-.013, -.0275], [-.009, -.0200], [-.0055, -.0135], [-.002, -.0078], [.003, -.0024], [.009, .0006], [.018, -.0012], [.03, 0], [.05, .0008], [.07, .0005], [.086, 0], [.10, .0022], [.115, .0028], [.13, .0005], [.148, -.008], [.17, -.026]]), lw: courbe([[-.034, .042], [-.01, .039], [0, .038], [.012, .043], [.025, .050], [.045, .0575], [.07, .0630], [.09, .0640], [.11, .0625], [.13, .060], [.17, .050]]), lp: courbe([[-.034, .03], [0, .054], [.05, .069], [.10, .071], [.17, .060]]), nz: courbe([[.0435, 0], [.0465, .0030], [.0492, .0085], [.0520, .0136], [.0552, .0163], [.0585, .0168], [.063, .0154], [.072, .0117], [.080, .0082], [.087, .0060], [.094, .0036], [.106, 0]]), nl: courbe([[.044, .0112], [.052, .0092], [.058, .0074], [.066, .0063], [.078, .0062], [.088, .0076], [.106, .013]]) };
function visage(Y, z) {
  const a = Math.abs(z), w = VIS.lw(Y), q = Math.min(1, a / w), g = (u, v) => Math.exp(-u * u - v * v); let X = VIS.mi(Y) - VIS.lp(Y) * (1 - Math.pow(Math.max(0, 1 - Math.pow(q, 2.2)), 1 / 2.2)); if (Y < -.003) return X;
  if (Y < .106 && Y > .0435) X += VIS.nz(Y) * Math.exp(-Math.pow(a / VIS.nl(Y), 2.05)); X += .0046 * g((a - .0098) / .0042, (Y - .0518) / .0050) - .0030 * g((a - .0060) / .0026, (Y - .0474) / .0018) + .0010 * g(z / .006, (Y - .0560) / .0055);   // nez, ailes, narines
  const dz = a - .0300, dy = Y - .0835, e2 = dz / .0158, bx = 1 - Math.min(1, Math.abs(e2)); X -= .0088 * g(dz / .0168, (dy - .0025) / .0120) + .0020 * g((a - .0140) / .0070, (dy + .001) / .0085);
  { const s = 1 - e2 * e2 - ((dy + .0012) / .0108) ** 2; if (s > 0) X += .0098 * Math.pow(s, .66); const yl = -.0058 + .0030 * e2 * e2, m = smooth(0, .35, bx); X -= .0022 * smooth(yl + .0005, yl - .0006, dy) * smooth(-.0135, -.0070, dy) * m; X -= .0013 * bosse((dy - (.0070 - .0034 * e2 * e2)) / .0014) * m; }   // globe sous la paupière baissée, bord des cils, pli
  X += .0030 * bosse((Y - (.0985 + .0040 * (1 - ((a - .030) / .022) ** 2))) / .0048) * smooth(-.004, .020, a) * smooth(.054, .040, a);   // arcade
  X += .0030 * g((a - .040) / .017, (Y - .058) / .017) + .0030 * g(z / .0145, (Y - .0090) / .0085) - .0016 * g(z / .015, (Y - .0195) / .0038);
  const m = a / .0178, v = Math.sqrt(Math.max(0, 1 - m * m)), l = a / .0146, vl = Math.sqrt(Math.max(0, 1 - l * l)); X += .0044 * v * bosse((Y - .0360 - .0010 * g((a - .0048) / .0036, 0) + .0012 * m * m) / .0034) + .0056 * vl * bosse((Y - .0268) / .0042) - .0030 * bosse((Y - .0317 + .0013 * m * m) / .0011) * smooth(1.10, .80, m) - .0011 * g((a - .0186) / .0036, (Y - .0300) / .0044) - .0010 * g(z / .0028, (Y - .0425) / .0040);   // lèvres closes, pleines et graves, les coins à peine tombants
  return X;
}
// Le voile repose sur les cheveux : tiré vers le crâne près de son bord, où il fait une petite crête ; dm : distance au bord, e : retour de l'étoffe, sous lui
const TI = TETE.clone().invert(), PT = new THREE.Vector3();
function coiffer(o, y, dm, e) {
  const g = smooth(.095, .020, dm) * smooth(1.64, 1.71, y); if (!g) return; PT.set(o[0], o[1], o[2]).applyMatrix4(TI); const [cx, cy] = CH.c, [rx, ry, rz] = CH.r, x = PT.x - cx, b = PT.y - cy, z = PT.z, l = Math.hypot(x, b, z), R = 1 / Math.hypot(x / l / rx, b / l / ry, z / l / rz) + .0155 + .0035 * bosse((dm - .010) / .010) * smooth(1.73, 1.79, y) - e;
  const q = lerp(1, R / l, g); PT.set(cx + x * q, cy + b * q, z * q).applyMatrix4(TETE); o[0] = PT.x; o[1] = PT.y; o[2] = PT.z;
}
const YV = [-.034, -.022, -.013, -.009, -.0055, -.002, .001, .004, .0075, .011, .015, .019, .0222, .025, .0275, .0300, .0311, .0320, .0330, .0348, .0368, .0392, .0422, .0452, .0474, .0494, .0514, .0540, .0568, .0605, .0645, .0680, .0708, .0732, .0752, .0766, .0777, .0787, .0798, .0812, .0832, .0856, .0880, .0903, .0925, .0948, .0972, .0996, .1020, .1050, .1090, .1140, .1200, .1280, .1380, .1500, .1640];
const CH = { c: [-.076, .094], r: [.092, .104, .078] }, HL = [[.1385, 0], [.1360, .018], [.1285, .034], [.114, .047], [.097, .0560], [.078, .0605], [.057, .0625], [.034, .061]], HV = [[-.142, .184, 0], [-.140, .178, .032], [-.134, .160, .057], [-.120, .136, .072], [-.104, .108, .078], [-.088, .081, .079], [-.076, .055, .077], [-.070, .028, .073]];
function tete(k, fin) {
  const ys = fin ? YV : [-.03, -.008, .004, .018, .030, .042, .054, .066, .082, .098, .115, .14, .164], nz = fin ? 44 : 12; k.at(TETE);
  nappe(k, nz, ys.length - 1, (i, j, o) => { const t = i / nz * 2 - 1, q = t * (.66 + .34 * t * t), Y = ys[j], z = q * VIS.lw(Y), low = Math.max(0, .075 - Y) / .075, X = visage(Y, z); o[0] = X; o[1] = Y + low * low * .040 * q * q; o[2] = z; o[4] = .22; o[6] = 1 - .4 * bosse((Y - .0315) / .0016) * smooth(.018, .013, Math.abs(z)) - .35 * bosse((Y - .0772) / .0014) * smooth(.015, .008, Math.abs(Math.abs(z) - .030)); }, G.METAL, { envers: true });
  // Cheveux : raie au milieu, deux bandeaux ondulés qui fuient sous le voile
  const nt = fin ? 54 : 14, nw = fin ? 28 : 4, hl = courbe(HL.map((v, i) => [i, ...v])), hv = courbe(HV.map((v, i) => [i, ...v])), [cx, cy] = CH.c, [rx, ry, rz] = CH.r;
  nappe(k, nt, nw, (i, j, o) => {
    const t = i / nt * 2 - 1, s = Math.sign(t) || 1, T = Math.abs(t) ** .9 * 7, w = (j / nw) ** 1.35, Y0 = hl(T, 1), z0 = hl(T, 2), X0 = visage(Y0, z0), a = [X0 - cx, Y0 - cy, z0], l0 = Math.hypot(...a), b = [hv(T, 1) - cx, hv(T, 2) - cy, hv(T, 3)], l1 = Math.hypot(...b); let d = a.map((v, q) => lerp(v / l0, b[q] / l1, w)); const l = Math.hypot(...d); d = d.map((v) => v / l);
    const ph = w * 5 + .48 * Math.sin(T * 2.3 + w * 3.4) + .14 * Math.sin(T * 4.6 + 1 + w * 4), rg = Math.sin(Math.PI * ph) ** 2, pr = bosse(z0 / .0040) * (1 - w * w), E = 1 / Math.hypot(d[0] / rx, d[1] / ry, d[2] / rz) + (.0046 + .0040 * Math.sin(Math.PI * Math.min(1, w * 1.1)) + .0060 * w * w + .0056 * (rg - .5)) * (1 - .75 * pr), r = lerp(l0 - .004, E, smooth(0, .11, w)); o[0] = cx + d[0] * r; o[1] = cy + d[1] * r; o[2] = d[2] * r * s; o[3] = ph; o[4] = .5; o[5] = 2; o[6] = (.70 + .30 * rg) * (1 - .35 * pr) * (.65 + .35 * smooth(0, .10, w));   // ph : la phase des mèches, la matière en ombre les sillons
  }, G.METAL, { envers: true });
  if (fin) nappe(k, 12, 9, (i, j, o) => { const b = Math.PI * (j / 9) ** 1.35, L = 68 * smooth(.42, .85, b), a = lerp(L, 360 - L, i / 12) * RAD, s = Math.sin(b); o[0] = cx + Math.cos(a) * s * rx * .99; o[1] = cy + Math.cos(b) * ry * (1.02 + .08 * smooth(.6, 1, Math.cos(b))); o[2] = Math.sin(a) * s * rz * .99; o[3] = .5; o[6] = .55; }, G.METAL);   // la chevelure sous le voile
  k.at(M4());
  // cou, et l'encolure ourlée de la robe
  { const n = fin ? 22 : 8, m = fin ? 5 : 3; nappe(k, n, m, (i, j, o) => { const a = i / n * TAU, b = j / m * TAU, r = .0535 + .0068 * Math.cos(b); o[0] = .103 + Math.cos(a) * r; o[1] = 1.506 - .013 * Math.cos(a) + .0068 * Math.sin(b); o[2] = Math.sin(a) * r * .97; o[4] = .5; }, G.METAL, { tour: true }); }
  nappe(k, fin ? 18 : 8, fin ? 6 : 2, (i, j, o) => { const n = fin ? 18 : 8, m = fin ? 6 : 2, a = i / n * TAU, t = j / m, r = lerp(.042, .054, t * t); o[0] = lerp(.130, .100, t) + Math.cos(a) * r; o[1] = lerp(1.600, 1.485, t) + .012 * Math.cos(a) * (1 - t); o[2] = Math.sin(a) * r * .95; o[4] = .3; o[6] = .8; }, G.METAL, { tour: true });
}

// ---------------------------------------------------------------- mains jointes, doigts tendus vers l'avant et vers le haut ; un seul volume, l'autre main est son reflet
const seg = (x, y, z, a, b) => { const px = x - a[0], py = y - a[1], pz = z - a[2], ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], t = clamp((px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez)); return Math.hypot(px - ex * t, py - ey * t, pz - ez * t) - (a[3] + (b[3] - a[3]) * t); };
function mains(k, h) {
  // x le long de la main, y vers le pouce, z vers le dos de la main
  const doigt = (x, y, z, L, r, ev, pli) => { const P = [[x, y, z, r * 1.06]]; let a = pli[0], X = x, Yy = y, Zz = z; [.46, .30, .24].forEach((f, i) => { X += L * f * Math.cos(a) * Math.cos(ev); Yy += L * f * Math.sin(ev); Zz -= L * f * Math.sin(a); P.push([X, Yy, Zz, r * [.96, .88, .72][i]]); a += pli[1 + i] ?? 0; }); return P; };
  const D = [doigt(.080, .0262, .001, .074, .0085, .018, [.03, .14, .13]), doigt(.084, .0090, .003, .083, .0087, .002, [.04, .14, .13]), doigt(.081, -.0081, .002, .078, .0083, -.014, [.06, .16, .15]), doigt(.073, -.0243, -.001, .063, .0075, -.034, [.09, .18, .17])], po = [[.012, .028, -.006, .0125], [.044, .047, -.013, .0105], [.070, .050, -.018, .0088], [.090, .049, -.021, .0066]];
  const sd = (x, y, z) => {
    let d = seg(x, y, z * 1.25, [-.085, -.012, .010, .0245], [.006, -.001, .002, .0225]); { const qx = Math.abs(x - .044) - .030, qy = Math.abs(y - .001 + (x - .044) * .05) - (.0225 - .10 * Math.max(0, .03 - x)), qz = Math.abs(z - .0005 + 6 * y * y) - .0015, r = .0165; const e = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r + .003; d = smin(d, e, .020); }
    d = smin(d, Math.min(seg(x, y, z, po[0], po[1]), seg(x, y, z, po[1], po[2]), seg(x, y, z, po[2], po[3])), .010); let f = 9; for (const P of D) { if (x < .045) break; const e = Math.min(seg(x, y, z, P[0], P[1]), seg(x, y, z, P[1], P[2]), seg(x, y, z, P[2], P[3])); f = smin(f, e, .0025); } if (f < 8) d = smin(d, f, .0085); for (const P of D) d -= .0016 * Math.exp(-((x - P[0][0]) ** 2 + (y - P[0][1]) ** 2) / 7e-5) * (z > 0 ? 1 : 0); return d; };
  const v0 = k.P.length / 3, i0 = k.I.length, F = new THREE.Vector3(Math.cos(34 * RAD), Math.sin(34 * RAD), -.13).normalize(), Z = new THREE.Vector3(.13, .10, 1), U = new THREE.Vector3().crossVectors(Z, F).normalize(); Z.crossVectors(F, U); k.at(new THREE.Matrix4().makeBasis(F, U, Z).scale(new THREE.Vector3(.93, .93, .93)).setPosition(.236, 1.377, .0325));
  filet(k, sd, [-.030, -.055, -.050], [.180, .070, .044], h, G.METAL, (p, g) => { const a = clamp(sd(p[0] + g[0] * .010, p[1] + g[1] * .010, p[2] + g[2] * .010) / .010); return [.5, 1, 1, .45 + .55 * a, 0]; }); k.at(M4()); miroir(k, v0, i0);
  // le voile s'enroule autour du poignet en une manchette plissée
  const n = h < .01 ? 3 : 1, q = h < .01 ? 18 : 6; for (const s of [1, -1]) tube(k, [[.05, 1.262, .158 * s, .058], [.125, 1.302, .103 * s, .056], [.175, 1.333, .070 * s, .050], [.206, 1.352, .051 * s, .0455], [.2255, 1.3655, .0415 * s, .0425], [.2345, 1.3715, .0380 * s, .0385], [.2385, 1.3745, .0365 * s, .0325], [.2375, 1.374, .0365 * s, .0245], [.228, 1.3675, .040 * s, .015]], n, q, G.METAL, [.5, 1, 1], .84, (t, a) => 1 + .075 * Math.sin(a * 4 + t * 5 * s) * smooth(.1, .5, t) + .03 * Math.sin(a * 9 + t * 7 * s + 1) * smooth(.4, .8, t));
}

// ---------------------------------------------------------------- base : demi-boule semée d'étoiles, croissant, serpent, pieds
const DR = .43, DH = .220, DQ = 2.2, dome = (r) => DH * Math.pow(Math.max(0, 1 - Math.pow(r / DR, DQ)), 1 / DQ);
function base(k, fin) {
  const nu = fin ? 44 : 18, nv = fin ? 9 : 4; k.at(M4());
  nappe(k, nu, nv, (i, j, o) => { const a = i / nu * TAU, t = j / nv, e = t < 1 ? (t * 1.02) * Math.PI / 2 : 0; if (j === nv) { o[0] = Math.cos(a) * (DR + .006); o[1] = -.02; o[2] = Math.sin(a) * (DR + .006); } else { const r = DR * Math.min(1, Math.sin(Math.PI / 2 * (.38 + .62 * j / (nv - 1)))); o[0] = Math.cos(a) * (r + (j === nv - 1 ? .005 : 0)); o[2] = Math.sin(a) * (r + (j === nv - 1 ? .005 : 0)); o[1] = j === nv - 1 ? .012 : dome(r); } o[3] = .5; }, G.METAL, { tour: true });
  // croissant : une lame couchée contre la demi-boule, dont les cornes se dressent et se penchent vers la robe ; [cap, rayon, hauteur, demi-largeur]
  { const C = [[5, .294, .312, .0006], [2, .318, .262, .013], [-5, .347, .205, .025], [-15, .374, .150, .035], [-30, .390, .112, .042], [-50, .395, .100, .045], [-70, .390, .112, .042], [-87, .374, .150, .035], [-97, .347, .205, .025], [-104, .318, .262, .013], [-107, .294, .306, .0006]].map(([a, R, y, e]) => [Math.cos(a * RAD) * R, y, Math.sin(a * RAD) * R, e]), Q = fil(C, fin ? 3 : 1), n = Q.length - 1, m = fin ? 8 : 4, A = new THREE.Vector3(), B = new THREE.Vector3(), T = new THREE.Vector3();
    nappe(k, n, m, (i, j, o) => { const p = Q[i], a = Q[Math.max(0, i - 1)], b = Q[Math.min(n, i + 1)], l = Math.hypot(p[0], p[2]), g = j / m * TAU, r = Math.max(.0005, p[3]), x = Math.cos(g) * r, y = Math.sin(g) * r * .46 * (1 - .35 * Math.abs(Math.cos(g))); T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); A.crossVectors(T, B.set(p[0] / l * .7, .75, p[2] / l * .7)).normalize(); B.crossVectors(A, T); o[0] = p[0] + A.x * x + B.x * y; o[1] = p[1] + A.y * x + B.y * y; o[2] = p[2] + A.z * x + B.z * y; o[4] = .6; }, G.METAL); }
  // serpent : la queue s'enroule sur sa droite, le corps repasse devant et plonge sous le croissant ; la tête, gueule ouverte, est écrasée au bas de la robe
  const pos = (a, y, d = 0) => { const r = DR * Math.pow(1 - Math.pow(y / DH, DQ), 1 / DQ); return [Math.cos(a * RAD) * r, y + d, Math.sin(a * RAD) * r]; }, S = (L) => L.map(([a, r, d, w]) => [Math.cos(a * RAD) * r, dome(r) + d, Math.sin(a * RAD) * r, w]), n = fin ? 6 : 2, m = fin ? 8 : 4, ec = (t, a) => 1 + .035 * Math.sin(t * 150) * Math.max(0, Math.cos(a));
  tube(k, S([[160, .30, -.012, .004], [149, .338, .004, .009], [136, .367, .011, .0155], [120, .384, .015, .0215], [104, .386, .017, .0255], [90, .375, .017, .0245], [77, .357, .020, .0205], [66, .345, .032, .0175], [57, .352, .040, .0170], [52, .362, .044, .0060]]), n, m, G.METAL, [.5, 1, 1], .92, ec);
  tube(k, S([[106, .228, .02, .012], [95, .262, .070, .0175], [82, .298, .098, .0225], [70, .322, .078, .0235], [58, .326, .026, .0205], [46, .328, .015, .0225], [35, .342, .017, .0240], [24, .362, .015, .0200], [13, .380, .011, .0145], [2, .392, .006, .0090], [-9, .398, -.004, .003]]), n, m, G.METAL, [.5, 1, 1], .92, ec);
  if (fin) { const p = pos(55, .152, .026); k.at(new THREE.Matrix4().makeRotationY(-52 * RAD).scale(new THREE.Vector3(1.4, 1.4, 1.4)).setPosition(p[0], p[1], p[2])); // gueule grande ouverte, yeux, langue
    tube(k, [[-.022, 0, 0, .014], [-.010, .003, 0, .022], [.008, .008, 0, .029], [.028, .013, 0, .028], [.046, .016, 0, .021], [.058, .015, 0, .012], [.063, .013, 0, .002]], 2, 9, G.METAL, [.5, 1, 1], .62, null, [0, 0, 1]); tube(k, [[-.016, -.004, 0, .014], [.004, -.013, 0, .024], [.020, -.026, 0, .023], [.032, -.040, 0, .015], [.039, -.050, 0, .002]], 2, 8, G.METAL, [.5, 1, 1], .42, null, [0, 0, 1]);
    for (const z of [-.017, .017]) tube(k, [[.018, .021, z, .001], [.026, .0245, z, .0046], [.034, .022, z, .001]], 1, 5, G.METAL, [.5, 1, 1]);
    tube(k, [[.0, -.002, 0, .005], [.045, -.010, .002, .004], [.070, -.030, .004, .003], [.078, -.055, -.004, .001]], 3, 5, G.METAL, [.5, 1, 1], .6); k.at(M4()); }
  // étoiles à cinq branches, à peine en relief
  const E = [[6, .066, .9], [27, .060, 1], [52, .056, 1.12], [88, .058, 1.05], [104, .070, .7], [126, .062, .95], [158, .058, 1], [190, .062, 1], [222, .056, 1.1], [255, .060, .95], [284, .056, 1.1], [312, .062, 1], [340, .058, 1], [44, .124, 1.15], [208, .122, 1], [240, .128, .85], [176, .128, .9]];
  E.forEach(([a, y, s], q) => { const p = pos(a, y), rr = Math.hypot(p[0], p[2]), n = new THREE.Vector3(p[0] / rr, .012 / (dome(rr - .006) - dome(rr + .006)), p[2] / rr).normalize(), t = new THREE.Vector3(-Math.sin(a * RAD), 0, Math.cos(a * RAD)), b = new THREE.Vector3().crossVectors(n, t), b0 = k.P.length / 3, R = .0285 * s, w = q * 1.7; const pt = (r, g, h) => { const x = Math.cos(g) * r, z = Math.sin(g) * r; return new THREE.Vector3(...p).addScaledVector(t, x).addScaledVector(b, z).addScaledVector(n, h); };
    if (!fin) return; const c = pt(0, 0, .0130 * s), N = new THREE.Vector3(), dehors = new THREE.Vector3(), face = (A, B, C) => { N.crossVectors(B.clone().sub(A), C.clone().sub(A)).normalize(); const L = N.dot(dehors) < 0 ? (N.negate(), [A, C, B]) : [A, B, C], b = k.P.length / 3; for (const v of L) { k.P.push(v.x, v.y, v.z); k.N.push(N.x, N.y, N.z); k.C.push(.5, .3, 1, 0); k.U.push(1, 0); } k.I.push(b, b + 1, b + 2); };
    for (let i = 0; i < 10; i++) { const g = w + i / 10 * TAU, g1 = w + (i + 1) / 10 * TAU, r0 = i % 2 ? R * .43 : R, r1 = i % 2 ? R : R * .43, A = pt(r0, g, .0045), B = pt(r1, g1, .0045), a = pt(r0, g, -.008), b = pt(r1, g1, -.008); dehors.copy(n); face(c, A, B); dehors.addVectors(A, B).multiplyScalar(.5).sub(new THREE.Vector3(...p)).addScaledVector(n, -.0045); face(A, a, B); face(B, a, b); } });   // une pointe à facettes sur une tranche droite : lisible de partout
  // pied droit nu, posé sur le serpent ; le bout du gauche sous l'ourlet
  const pied = (x, y, z, cap, inc, s, doigts) => { k.at(M4(x, y, z, -cap * RAD, 0, -inc, s)); const N = fin ? 12 : 6, M = fin ? 8 : 4; nappe(k, N, M, (i, j, o) => { const a = i / N * TAU, t = j / M, L = lerp(-.075, .070, t), w = lerp(.026, .037, smooth(0, .8, t)) * Math.sqrt(Math.max(0, 1 - t ** 5)), h = lerp(.044, .017, smooth(.1, 1, t)) * Math.sqrt(Math.max(.02, 1 - t ** 6)); o[0] = L; o[1] = Math.max(-.012, Math.sin(a) * h); o[2] = Math.cos(a) * w; o[3] = .5; }, G.METAL, { tour: true, envers: true });
    if (doigts) for (let q = 0; q < 5; q++) { const z = (.027 - q * .0135) * s / Math.abs(s), r = [.0105, .0082, .0078, .0074, .0068][q], l = [.030, .031, .027, .022, .016][q]; tube(k, [[.050 - q * .003, .004, z * .92, r * .9], [.050 + l * .55, .004, z, r], [.050 + l, .000, z * 1.02, r * .9], [.050 + l + r * .55, -.002, z * 1.02, r * .25]], 2, 6, G.METAL, [.5, 1, 1]); } k.at(M4()); };
  pied(.262, .192, -.052, -8, .20, .88, false); if (!fin) return pied(.050, .206, .276, 80, .22, 1, false);
  // pied droit nu : cheville, dessus du pied et cinq orteils sous l'ourlet
  const dp = (x0, y0, z0) => { const x = (x0 - .024) / 1.22 - .055, y = (y0 - .171) / 1.22 + .200, z = (z0 - .288) / 1.12 + .285, e = (a, b, c, p, q, r) => { const u = a / p, v = b / q, w = c / r, k0 = Math.hypot(u, v, w); return k0 * (k0 - 1) / (Math.hypot(u / p, v / q, w / r) || 1); }; let d = smin(e(x + .052, (y - .247) * .94 + (z - .245) * .34, (z - .245) * .94 - (y - .247) * .34, .031, .026, .062), e(x + .055, y - .216, z - .300, .040, .015, .024), .02); for (let i = 0; i < 5; i++) d = smin(d, seg(x, y, z, [-.022 - i * .0165, .215 - i * .001, .312 - i * .004, .0105 - i * .0009], [-.021 - i * .0175, .207 - i * .0012, .336 - i * .0065, .0090 - i * .0009]), .0035); return d; };
  filet(k, dp, [-.056, .138, .195], [.102, .276, .372], .0082, G.METAL, (p, g) => [.5, .4, 1, (.45 + .25 * clamp(dp(p[0] + g[0] * .006, p[1] + g[1] * .006, p[2] + g[2] * .006) / .006) + .30 * clamp(dp(p[0] + g[0] * .02, p[1] + g[1] * .02, p[2] + g[2] * .02) / .02)) * lerp(.55, 1, smooth(.22, .29, p[2])), 0], (p) => p[1] < dome(Math.hypot(p[0], p[2])) - .012);
}

// ---------------------------------------------------------------- bouquet : petites roses inégales d'un rouge sombre, un peu passées par le froid, feuillage entre elles et posé sur les doigts, fougères, quelques brins dorés entre le voile et les fleurs
const BQ = { c: [.398, 1.480, -.006], lien: [.330, 1.408, 0] };   // assez bas pour laisser voir le visage de face, depuis la neige
function bouquet(k, fin, r = mulberry(77)) {
  const ax = new THREE.Vector3(BQ.c[0] - BQ.lien[0], BQ.c[1] - BQ.lien[1], BQ.c[2]).normalize(), U = new THREE.Vector3(ax.y, -ax.x, 0).normalize(), Z = new THREE.Vector3().crossVectors(ax, U), P = (a, q, h) => new THREE.Vector3(...BQ.c).addScaledVector(U, Math.cos(a) * q * .90).addScaledVector(Z, Math.sin(a) * q * .96).addScaledVector(ax, h), Y = new THREE.Vector3(0, 1, 0), or = (d, t) => new THREE.Quaternion().setFromUnitVectors(Y, d).multiply(new THREE.Quaternion().setFromAxisAngle(Y, t)), un = new THREE.Vector3(1, 1, 1), L0 = new THREE.Vector3(...BQ.lien);
  // roses : angle, écart à l'axe, hauteur, taille, teinte (0 presque noire, 1 fanée)
  const R = [[.2, .014, .032, 1.12, .35], [1.35, .046, .020, .84, .10], [2.55, .057, .002, 1.02, .55], [3.75, .041, .024, .76, .80], [4.85, .056, .010, 1.06, .20], [5.75, .062, -.012, .74, .65], [.85, .086, -.022, .92, .75], [2.05, .099, -.036, .70, .30], [3.25, .087, -.030, .96, .05], [4.35, .101, -.014, .68, .90], [5.30, .093, -.044, .88, .45]], rouge = (t) => [lerp(.085, .180, t), lerp(.016, .066, t * t), lerp(.021, .062, t * t)];
  if (!fin) { // de loin : du feuillage bosselé, piqué des mêmes fleurs, une à une
    const boule = (h, R, H, n, m, c, genre, f, p = P(0, 0, h)) => { k.at(new THREE.Matrix4().compose(p, or(ax, 0), un)); nappe(k, n, m, (i, j, o) => { const a = i / n * TAU, b = j / m * Math.PI, w = R * Math.sin(b) * (1 + .16 * Math.sin(a * f + j * 1.9)), e = .62 + .55 * (j / m) + .22 * Math.sin(a * f + j * 2.6); o[0] = Math.cos(a) * w; o[1] = -Math.cos(b) * H; o[2] = Math.sin(a) * w; o[3] = c[0] * e; o[4] = c[1] * e; o[5] = c[2] * e; o[6] = lerp(.45, 1, j / m); }, genre, { tour: true }); k.at(M4()); };
    boule(-.040, .104, .058, 8, 3, [.046, .086, .042], G.FEUILLE, 4); for (const [a, q, h, s, t] of R) boule(0, .031 * s, .030 * s, s > .95 ? 4 : 3, 2, rouge(t).map((v) => v * 1.35), G.PETALE, 2, P(a, q, h)); return;
  }
  for (const [a, q, h, s, fane] of R) { // une rose : coupe haute à peine ouverte, bord des pétales retourné, coeur enroulé
    const p = P(a, q, h), d = p.clone().sub(L0).addScaledVector(ax, .10).addScaledVector(U, .07 * (r() - .5)).addScaledVector(Z, .07 * (r() - .5)).normalize(), Rr = .0285 * s, t0 = r() * 6, ton = .85 + .30 * r(), C = rouge(fane); k.at(new THREE.Matrix4().compose(p, or(d, t0), un));
    for (const [n, c, H, ev, ser, nu, nv, dec] of [[5, .98, .92, .24, .02, 4, 5, 0], [3, .74, 1.04, .05, .16, 4, 3, .5]]) for (let i = 0; i < n; i++) { const b = (i + dec) / n * TAU + .3 * (r() - .5), hw = n === 5 ? .84 : 1.15, f = .92 + .16 * r(); nappe(k, nu, nv, (u, v, o) => { const x = u / nu * 2 - 1, t = v / nv, g = b + x * hw, lev = smooth(.62, 1, t), w = Rr * c * (.20 + .84 * Math.sin(Math.min(1, t * 1.35) * Math.PI / 2)) * (1 - .08 * x * x - ser * lev) + Rr * ev * lev * lev * (1 - .7 * x * x), y = Rr * (-.85 + 1.72 * H * t * f - (.03 * x * x + .34 * x ** 4) * t - (n === 5 ? .16 * lev * lev : 0)); o[0] = Math.cos(g) * w; o[2] = Math.sin(g) * w; o[1] = y; const e = (.44 + .60 * t + .14 * lev) * ton; o[3] = C[0] * e; o[4] = C[1] * e; o[5] = C[2] * e; o[6] = .40 + .60 * t; }, G.PETALE); }
    nappe(k, 9, 3, (i, j, o) => { const b = i / 9 * TAU, w = Rr * [.44, .50, .34, .10][j] * (1 + .20 * Math.sin(b + j * 1.3) + .10 * Math.sin(b * 3 + j)); o[0] = Math.cos(b) * w; o[2] = Math.sin(b) * w; o[1] = Rr * [-.2, .48, .80, .74][j]; const e = [.5, .8, .92, .34][j] * ton; o[3] = C[0] * e; o[4] = C[1] * .8 * e; o[5] = C[2] * .85 * e; o[6] = [.5, .8, 1, .55][j]; }, G.PETALE, { tour: true }); k.at(M4());
  }
  const feuille = (p, d, L, w, c, creux, genre = G.FEUILLE, nv = 3) => { k.at(new THREE.Matrix4().compose(p, or(d, r() * TAU), un)); nappe(k, 2, nv, (i, j, o) => { const x = i - 1, t = j / nv, q = [.12, 1, .78, .02][nv === 3 ? j : [0, 1, 3][j]] * w; o[0] = x * q; o[1] = t * L; o[2] = Math.abs(x) * q * .45 + creux * t * t * L; const e = .7 + .5 * t; o[3] = c[0] * e; o[4] = c[1] * e; o[5] = c[2] * e; o[6] = .5 + .5 * t; }, genre); k.at(M4()); };
  const V = [[.030, .062, .025], [.040, .074, .032], [.023, .049, .025]];
  for (let i = 0; i < 32; i++) { const bas = i % 3 === 0, a = bas ? Math.PI + 1.5 * Math.sin(i * 2.4) : i * 2.4 + r() * .5, q = bas ? .020 + .035 * r() : .040 + .045 * r(), h = bas ? -.082 + .024 * r() : -.052 + .024 * r(), p = P(a, q, h), d = P(a, q * 2 + .05, h + (bas ? .006 : .028) + .020 * r()).sub(p).normalize(); feuille(p, d, .054 + .028 * r(), .017 + .008 * r(), V[i % 3], .30 * (r() - .35)); }   // du côté du voile il retombe sur les poignets ; devant, les doigts restent libres
  for (let i = 0; i < 13; i++) { const a = i * 2.4 + .8 * r(), q = .022 + .078 * Math.sqrt((i + .5) / 13), p = P(a, q, -.030 - 2.4 * q * q), d = P(a, q * 1.35 + .012 * r(), .006 - 2.4 * q * q + .022 * r()).sub(p).normalize(); feuille(p, d, .034 + .018 * r(), .009 + .005 * r(), V[(i + 1) % 3], .30 * (r() - .3)); }   // entre les fleurs
  for (let i = 0; i < 8; i++) { const a = [2.75, 3.35, 1.25, 4.3, .15, 5.4, 2.2, 4.9][i], haut = i < 2, p0 = P(a, .03, -.075), p1 = P(a, haut ? .125 : .150, haut ? .030 + .02 * r() : -.030 + .03 * r()), s = new THREE.Vector3().subVectors(p1, p0), l = s.length(), n = 13; k.at(new THREE.Matrix4().compose(p0, or(s.normalize(), a), un)); // fougères : folioles en dents de peigne
    for (let q = 0; q < n; q++) for (const e of [-1, 1]) { const t = (q + .4) / n, w = .023 * Math.sin(Math.PI * Math.min(1, t * .80 + .18)) + .002, y = t * l, z = .25 * t * t * l, v0 = k.P.length / 3; for (const [x, yy] of [[0, y], [0, y + l / n * .95], [e * w, y + .60 * w + .004]]) { k.v.set(x, yy, z - Math.abs(x) * .3).applyMatrix4(k.m); k.P.push(k.v.x, k.v.y, k.v.z); k.v.set(-.2 * e, 0, 1).applyMatrix3(k.q).normalize(); k.N.push(k.v.x, k.v.y, k.v.z); const c = .8 + .5 * t; k.C.push(.024 * c, .070 * c, .027 * c, G.FEUILLE / 8); k.U.push(.6 + .4 * t, 0); } k.I.push(v0, v0 + 1, v0 + 2); } k.at(M4()); }
  for (let i = 0; i < 30; i++) { const g = i / 6 | 0, b = [2.6, 4.4, .9, 3.6, 5.8][g], p = P(b, [.074, .076, .078, .070, .068][g], [.026, .024, .016, -.020, -.022][g]), d = .017; k.at(M4(p.x + d * (r() - .5), p.y + d * (r() - .5), p.z + d * (r() - .5), r() * 6, r() * 2 - 1, r() * 2 - 1, .0030 + .0014 * r())); nappe(k, 4, 1, (u, v, o) => { const a = u / 4 * TAU; o[0] = Math.cos(a) * v; o[1] = .8 * (1 - v); o[2] = Math.sin(a) * v; o[3] = .66; o[4] = .65; o[5] = .60; }, G.PETALE, { tour: true }); } k.at(M4());   // gypsophile
  for (let i = 0; i < 6; i++) { const e = [-.9, -.35, .15, .55, .95, .4][i], b = new THREE.Vector3(.262 + .02 * r(), 1.425, .022 * e), t = new THREE.Vector3(.290 + .028 * r(), 1.520 + .035 * r(), .075 * e + .01), m = b.clone().lerp(t, .55); m.x -= .014; tube(k, [[b.x, b.y, b.z, .0016], [m.x, m.y, m.z, .0014], [t.x, t.y, t.z, .0007]], 2, 3, G.FEUILLE, [.20, .145, .065]); // brins secs et dorés
    for (let q = 0; q < 9; q++) { const f = .30 + .72 * q / 9, p = b.clone().lerp(m, Math.min(1, f * 1.8)).lerp(t, Math.max(0, f - .35) / .65), a = q * 2.4 + i, d = new THREE.Vector3(Math.cos(a), .75, Math.sin(a)).normalize(), g = .8 + .4 * r(); feuille(p, d, .017 + .009 * r(), .0034 + .0014 * r(), [.25 * g, .190 * g, .085 * g], .2, G.FEUILLE, 2); } }
  for (const e of [-1, 1]) tube(k, [[BQ.c[0] - .020, BQ.c[1] - .055, .012 * e, .0030], [L0.x, L0.y + .012, .006 * e, .0028], [L0.x - .016, L0.y - .030 - .010 * e, .009 * e, .0022]], 2, 4, G.FEUILLE, [.050, .085, .032]);
}

// ---------------------------------------------------------------- socle : tronc de pyramide en moellons, dalle, muret accolé derrière, câble de terre
const demi = (y) => lerp(SOCLE.l, SOCLE.haut, y / SOCLE.h);
// Un mur à quatre pans : p parcourt le tour (0..4, un pan par unité ; pan 0 = devant, pan 1 = à droite), les pierres d'angle sont pliées sur l'arête. Les assises ondulent (onde), les joints penchent (travers), jamais sur l'arête
function mur(k, cx, ax, az, y0, H, r, fin, pans, teinte, cache = 0) {
  const rc = .035, at = (p, y, e, o) => { p = ((p % 4) + 4) % 4; const f = Math.floor(p), t = (p - f) * 2 - 1, X = ax(y), Z = az(y), x = f === 0 ? X : f === 1 ? -t * X : f === 2 ? -X : t * X, z = f === 0 ? t * Z : f === 1 ? Z : f === 2 ? -t * Z : -Z, qx = clamp(x, rc - X, X - rc), qz = clamp(z, rc - Z, Z - rc), dx = x - qx, dz = z - qz, l = Math.hypot(dx, dz) || 1; o[0] = cx(y) + qx + dx / l * (rc + e); o[1] = y; o[2] = qz + dz / l * (rc + e); };
  const onde = (p, y) => y + (.075 * (b3(Math.cos(p * TAU / 4) * 1.9 + 5, y * 1.7, Math.sin(p * TAU / 4) * 1.9 + 5) - .5) + .075 * (b3(Math.cos(p * TAU / 4) * 4.7 + 5, y * 3.1 + 7, Math.sin(p * TAU / 4) * 4.7 + 5) - .5)) * smooth(H, H - .15, y), travers = (p, y) => p + .075 * (b3(Math.cos(p * TAU / 4) * 4.1 + 9, y * 4.3 + 3, Math.sin(p * TAU / 4) * 4.1 + 9) - .5) * Math.min(1, 1.6 * Math.sin(Math.PI * p) ** 2), L = [], lg = (f, y) => 2 * (f & 1 ? ax(y) : az(y));
  const hs = []; let y = y0; while (y < H - .12) { const h = .27 + .22 * r(); hs.push(h); y += h; } const ech = (H - y0) / hs.reduce((a, b) => a + b, 0); y = y0;
  hs.forEach((h0, c) => { const h = h0 * ech, y1 = y + h, ym = y + h / 2, A = [0, 1, 2, 3].map((i) => [((c + i) & 1 ? .42 : .19) + .13 * r(), ((c + i) & 1 ? .19 : .40) + .13 * r()]);
    for (let f = 0; f < 4; f++) { if (!pans[f]) continue; const l = lg(f, ym), lp = lg((f + 3) % 4, ym), p0 = f + A[f][1] / l, p1 = f + 1 - A[(f + 1) % 4][0] / l; L.push([f - (pans[(f + 3) % 4] ? A[f][0] / lp : .02), p0, y, y1, l]); if (!pans[(f + 1) % 4]) L.push([p1, f + 1.02, y, y1, l]);
      const taille = (a, b, u, v, n) => { const w = (b - a) * l, g = v - u; if (n < 4 && (w > .62 || (w > .38 && r() < .40))) { const q = a + (b - a) * (.34 + .32 * r()); taille(a, q, u, v, n + 1); taille(q, b, u, v, n + 1); } else if (g > .30 && w > .20 && r() < .38) { const q = u + g * (.38 + .24 * r()); taille(a, b, u, q, 9); taille(a, b, q, v, 9); } else if (w > .05) L.push([a, b, u, v, l]); }; if (p1 > p0) taille(p0, p1, y, y1, 0); } y = y1; });
  // mortier : affleure presque, un peu mangé
  const nm = fin ? 40 : 4, mm = fin ? 9 : 2; nappe(k, nm, mm, (i, j, o) => { const p = i / nm * 4, yy = lerp(H, -SOCLE.bas, (j / mm) ** 1.2), n = b3(p * 4, yy * 5, 2); at(p, yy, fin ? -.004 + .010 * n : .006, o); const e = .8 + .35 * n; o[3] = .300 * e; o[4] = .288 * e; o[5] = .258 * e; o[6] = .62; }, G.MORTIER, { tour: true });
  const pal = [[.425, .404, .362], [.425, .404, .362], [.448, .430, .392], [.398, .385, .355], [.380, .368, .342], [.352, .346, .332], [.418, .378, .305], [.305, .308, .314]], C1 = [-1, -.90, -.32, .36, .91, 1];
  for (const [a, b, u, v, l] of L) {
    if (cache && a > 2.03 && b < 2.97 && v < cache) continue;
    const j = .001 + .004 * r(), jp = j / l, coin = Math.floor(a + 1e-6) !== Math.floor(b - 1e-6) && b - a > .03 ? Math.round((a + b) / 2) : null, w = (b - a) * l, h = v - u; let pc = coin !== null && Math.abs(coin - a) < b - a && coin > a && coin < b ? coin : null;
    const c0 = teinte(a, b, u, v) || pal[Math.floor(r() * pal.length)], to = .80 + .34 * r(), e0 = .016 + .022 * r(), tx = (r() - .5) * .026, ty = (r() - .5) * .024, g = r() * 50, cut = [r(), r(), r(), r()].map((x) => .02 + .36 * x * x * x), PX = !fin ? (pc === null ? [a, b] : [a, pc, b]) : pc === null ? C1.map((x) => lerp(a, b, x * .5 + .5)) : [a, lerp(a, pc, .13), lerp(a, pc, .6), pc, lerp(pc, b, .4), lerp(pc, b, .87), b], nx = PX.length - 1, ny = fin ? 4 : 1, C2 = [-1, -.88, .05, .88, 1];
    nappe(k, nx, ny, (i, q, o) => {
      const X = (PX[i] - a) / (b - a) * 2 - 1, Y = fin ? C2[q] : q * 2 - 1, cu = cut[(X > 0 ? 1 : 0) + (Y > 0 ? 2 : 0)], ex = Math.max(0, Math.abs(X) + Math.abs(Y) - 1.15) / .85, s = 1 - cu * ex * ex, sx = pc === null ? s : 1 - (1 - s) * .4, bord = i === 0 || i === nx || q === 0 || q === ny, pres = i === 1 || i === nx - 1 || q === 1 || q === ny - 1;
      const n1 = b3(PX[i] * l * 6 + g, Y * h * 6, 3.3) - .5, n2 = b3(Y * h * 7 + g, PX[i] * l * 6, 9.1) - .5, p = lerp((a + b) / 2, a + (b - a) * (X * .5 + .5), sx) + (bord ? .030 * n1 / l : 0) - Math.sign(X) * (bord ? jp : 0), yy = lerp((u + v) / 2, v - (v - u) * (Y * .5 + .5), s) + (bord ? .028 * n2 : 0) + Math.sign(Y) * (bord ? j : 0);
      const n = b3(PX[i] * l * 9 + g, yy * 9, 5.5) - .5, e = !fin ? .022 : bord ? -.010 : (pres ? .62 : 1) * e0 + tx * X + ty * Y + .020 * n; at(travers(p, yy), onde(p, yy), e, o); const z = to * (.90 + .30 * (n + .5)); o[3] = c0[0] * z; o[4] = c0[1] * z; o[5] = c0[2] * z; o[6] = !fin ? 1 : bord ? .30 : pres ? .84 : 1; o[7] = g; }, G.PIERRE);
  }
  return at;
}
function socle(k, fin) {
  const R = new THREE.Matrix4().makeRotationY(-SOCLE.tour), H = SOCLE.h, r = mulberry(1910), [mp, mh] = SOCLE.muret; k.at(R);
  const at = mur(k, () => 0, demi, demi, -.30, H - .022, r, fin, [1, 1, 1, 1], (a, b, u, v) => (a < 1.13 && b > 1.13 && u < .72 && v > .72 ? [.43, .300, .165] : a < 1.42 && b > 1.42 && u < .42 && v > .42 ? [.42, .315, .175] : null), mh);   // la pierre orange, à l'angle de droite
  mur(k, (y) => -(demi(y) + mp - .26), () => .26, (y) => demi(y) - .035, -.30, mh, r, fin, [0, 1, 1, 1], (a, b, u, v) => (a < 1.6 && b > 1.6 && v > .8 ? [.40, .31, .18] : null));
  // dalle : plate, à peine débordante, l'arête mangée ; puis le dessus du muret
  const T = fin ? [-1, -1, -.96, -.78, -.56, -.30, -.06, .20, .42, .66, .84, .96, 1, 1] : [-1, -1, 1, 1], dalle = (x0, x1, zz, y0, y1) => nappe(k, T.length - 1, T.length - 1, (i, j, o) => { const u = T[i], v = T[j], bas = i === 0 || j === 0 || i === T.length - 1 || j === T.length - 1, bd = Math.abs(u) === 1 || Math.abs(v) === 1, n = b3(u * 5 + 3, y1 * 3, v * 5 + 3) - .5; o[0] = lerp(x0, x1, u * .5 + .5) + (bd ? .042 * (b3(v * 6 + 2, 1, u * 2 + 5) - .62) : 0); o[2] = v * zz + (bd ? .042 * (b3(u * 6 + 7, 2, v * 2 + 5) - .62) : 0); o[1] = bas ? y0 : y1 - (bd ? .010 + .012 * b3(u * 9, 4, v * 9) : 0) + .010 * n; const e = .86 + .3 * n; o[3] = .325 * e; o[4] = .305 * e; o[5] = .265 * e; o[6] = bas ? .5 : 1; o[7] = 9; }, G.MORTIER, { envers: true });
  const q = SOCLE.haut + .010; dalle(-q, q, q, H - .032, H); dalle(-(demi(mh) + mp + .005), -demi(mh) + .05, demi(mh) - .03, mh - .05, mh);
  // câble de terre : un ruban plat qui part de la base, passe l'arête et descend à droite, vers l'arrière
  { const p = 1.86, P = [H - .02, H - .10, 1.2, .8, .4, 0, -.35].map((y, i) => { const o = []; at(p + .010 * Math.sin(i * 2.1), y, .044 + .004 * Math.sin(i * 1.7), o); return [...o, .0155]; }); P[0][2] += .010; const x = P[0][0], z = P[0][2]; P[0][1] = H - .035; tube(k, P, fin ? 3 : 1, fin ? 6 : 3, G.FER, [.30, .295, .28], .22, null, [1, 0, 0]); tube(k, [[x + .10, H + .012, .34, .0150], [x + .03, H + .010, .55, .0155], [x, H + .010, z - .016, .0155], [x, H - .012, z + .004, .0155], [x, H - .050, z + .002, .0155]], fin ? 3 : 1, fin ? 6 : 3, G.FER, [.30, .295, .28], .22, null, [1, 0, 0]); }
  return R;
}

// ---------------------------------------------------------------- neige posée sur la dalle et le muret (celle du voile, des plis et des roses est peinte par la matière). aC.r = épaisseur : elle s'affaisse en fondant comme celle des autres objets
function neige(k, fin, R) {
  const H = SOCLE.h, n = fin ? 19 : 8, q = SOCLE.haut + .035, [mp, mh] = SOCLE.muret; k.at(R);
  nappe(k, n, n, (i, j, o) => { const c = (t) => Math.sign(t) * (1 - (1 - Math.abs(t)) ** 1.35), u = c(i / n * 2 - 1), v = c(j / n * 2 - 1), x = u * q, z = v * q, d = (1 - Math.max(Math.abs(u), Math.abs(v))) * q, rr = Math.hypot(x, z), f = b3(x * 3.1 + 4, .7, z * 3.1 + 4), g = b3(x * 9 + 4, 2.7, z * 9 + 4), dv = smooth(DR, DR + .24, rr), t = Math.max(0, (.014 + .030 * f + .008 * g) * Math.sqrt(smooth(-.004, .10, d)) * lerp(.10, 1, dv) * (1 + .35 * x / q)) - (d < .004 ? .012 : 0); o[0] = x + .010 * (g - .5) * (d < .03 ? 1 : 0); o[1] = H + t + (rr < DR ? Math.max(-.03, dome(rr) * -.2) : 0); o[2] = z; o[3] = Math.max(0, t); o[4] = 0; o[5] = 0; }, G.NEIGE, { envers: true });
  { const m = fin ? 8 : 3, l = fin ? 18 : 5, w = demi(mh) - .02, x0 = -(demi(mh) + mp + .015), x1 = -demi(mh) + .06; nappe(k, m, l, (i, j, o) => { const u = i / m, v = j / l * 2 - 1, d = Math.min(u * (mp + .07), (1 - Math.abs(v)) * w), f = b3(u * 2 + 1, 4.4, v * 3 + 4), t = (.045 + .050 * f + .05 * smooth(.5, 1, u)) * Math.sqrt(smooth(-.004, .09, d)) - (d < .004 ? .012 : 0); o[0] = lerp(x0, x1, u); o[1] = mh + t; o[2] = v * w; o[3] = Math.max(0, t); o[4] = 0; o[5] = 0; }, G.NEIGE, { envers: true }); }
}

// Ciel vu de chaque point : la statue remplit une grille grossière, chaque sommet y regarde dans treize directions. Assombrit l'intérieur du voile, le cou, le dessous des bras, l'entre-deux des mains
function occlure(k, c = .030, n0 = 1e9) {   // les sommets à partir de n0 font de l'ombre sans en recevoir (le bouquet a la sienne)
  const P = k.P, N = k.N, n = P.length / 3, nr = Math.min(n, n0), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) { lo[q] = Math.min(lo[q], P[i * 3 + q]); hi[q] = Math.max(hi[q], P[i * 3 + q]); }
  const [nx, ny, nz] = [0, 1, 2].map((q) => Math.ceil((hi[q] - lo[q]) / c) + 13), sy = nx, sz = nx * ny, B = new Float32Array(nx * ny * nz), X = (v, q) => (v - lo[q]) / c + 6; for (let i = 0; i < n; i++) B[(X(P[i * 3], 0) | 0) + (X(P[i * 3 + 1], 1) | 0) * sy + (X(P[i * 3 + 2], 2) | 0) * sz] = 1;
  let A = B; for (const s of [1, sy, sz]) { const T = new Float32Array(A.length); for (let i = s; i < A.length - s; i++) T[i] = .5 * A[i] + .25 * (A[i - s] + A[i + s]); A = T; } for (let i = 0; i < A.length; i++) A[i] = Math.min(1, A[i] * 1.5);
  const D = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) { const l = Math.hypot(x, y, z); D.push([x / l, y / l, z / l, y >= 0 ? 1 : .55]); }
  for (let i = 0; i < nr; i++) { const a = i * 3, u = N[a], v = N[a + 1], w = N[a + 2], x = X(P[a] + u * .040, 0), y = X(P[a + 1] + v * .040, 1), z = X(P[a + 2] + w * .040, 2); let s = 0, t = 0;
    for (const d of D) { const e = d[0] * u + d[1] * v + d[2] * w; if (e < .15) continue; let l = 1; for (const q of [.6, 2, 3.8, 6]) { const m = ((x + d[0] * q) | 0) + ((y + d[1] * q) | 0) * sy + ((z + d[2] * q) | 0) * sz; l *= 1 - (A[m] || 0); } s += e * d[3] * l; t += e * d[3]; } k.U[i * 2] *= .16 + .90 * Math.min(1, s / t * 1.12); }
}
const verser = (k, s, dy) => { const b = k.P.length / 3; for (let i = 0; i < s.P.length; i += 3) k.P.push(s.P[i], s.P[i + 1] + dy, s.P[i + 2]); for (const v of s.N) k.N.push(v); for (const v of s.C) k.C.push(v); for (const v of s.U) k.U.push(v); for (const v of s.I) k.I.push(v + b); };

function monter(fin, FM, FR) {
  const s = new Kit(), k = new Kit(); manteau(s, fin ? 102 : 40, fin ? 106 : 22, FM); robe(s, fin ? 54 : 32, fin ? 44 : 6, FR); tete(s, fin); mains(s, fin ? .0069 : .019); base(s, fin); const nb = s.P.length / 3; bouquet(s, fin); occlure(s, fin ? .030 : .045, nb);
  const R = socle(k, fin); neige(k, fin, R); verser(k, s, SOCLE.h); const g = k.geo(); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
// options.loin = false : ne fait que la version proche
export function vierge(options = {}) { const FM = plisManteau(), FR = plisRobe(); return { proche: monter(true, FM, FR), loin: options.loin === false ? null : monter(false, FM, FR), matiere: (q) => matiere(q, gravure(FM, FR)) }; }
// Les plis les plus fins en une petite image : r manteau, g robe (m) ; en travers l'angle, en hauteur y depuis .09 par pas de 6 mm
function gravure(FM, FR) { const { na, ny } = FM, a = FM.fin(), b = FR.fin(), T = new Uint16Array(na * ny * 2), h = THREE.DataUtils.toHalfFloat; for (let i = 0; i < na * ny; i++) { T[i * 2] = h(a[i]); T[i * 2 + 1] = h(b[i] || 0); } const t = new THREE.DataTexture(T, na, ny, THREE.RGFormat, THREE.HalfFloatType); t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }

// ---------------------------------------------------------------- matière
// Une seule pour tout, un genre par sommet (G). aC.rgb : teinte ; uv.x : part du ciel vue ; uv.y : tirage propre à chaque pierre
const FS = () => COMMON_FS + END_FS + /* glsl */`
uniform sampler2D tPlis; uniform vec2 uPlis;                          // taille de l'image des plis
// Ciel et neige renvoyés par une peinture satinée : flous comme elle, plus vifs du côté du soleil, coupés par la bande sombre des versants. Rien que les couleurs communes d'Atmosphere
vec3 reflet(vec3 R, float w, float sb){ float so=.5+.5*dot(normalize(R.xz+1e-4),normalize(uSunDir.xz)); so*=so; vec3 up=mix(uHorizon,uZenith,1.-exp(-max(R.y+.10,0.)*2.6)), dn=uAmbDn+atmosDirect(.34*sb*max(uSunDir.y,0.));
  vec3 e=mix(mix(dn,up,smoothstep(-w,w,R.y)),atmosAmbient(R),.30); return e*mix(mix(.46,1.,so),1.10,smoothstep(.0,.60,abs(R.y+.04))); }
float neigeSur(float ny, float seuil, vec4 A, vec4 B){ return smoothstep(0.,.14,ny+(A.r-.5)*.50+(B.r-.5)*.30-mix(1.35,seuil,vG)); }
void main(){
  int k=int(vC.a*8.+.5); vec3 g0=normalize(vN), m=normalize(vM), n, alb=vC.rgb, w=pow(abs(m),vec3(4.)); w/=w.x+w.y+w.z; bool dos=!gl_FrontFacing; if(dos) g0=-g0; n=g0;
  float ao=clamp(vUv.x,0.,1.), sb=vSun, s=vSun<.01?0.:vSun*castShadow(vP,g0)*smoothstep(-.06,.08,dot(g0,uSunDir)); vec3 V=normalize(uCam-vP), H=normalize(V+uSunDir), c;
  if(k==${G.NEIGE}){ vec4 t=tri(vP*.55,w)*.6+tri(vP*2.3+.4,w)*.4; n=bump(n,t.r*.012,1.); n=normalize(vec3(n.x,max(n.y,.3),n.z)); c=propLit(SNOW_ALB*(.86+.16*t.r),n,s,mix(.62,1.,smoothstep(-.004,.035,vC.r))); gl_FragColor=vec4(atmosApply(c,vP),1.); return; }
  if(k==${G.METAL}||k==${G.FER}){
    ao=max(ao,.13); vec4 A=tri(vL*.83+.13,w), B=tri(vL*4.1+.31,w), D=tri(vL*17.,w); float an=atan(vL.z,vL.x-.05), co=texture2D(uNoise,vec2(an*.62,vL.y*.17)).b, fin=1.-smoothstep(.0015,.006,length(fwidth(vP)));
    if(dos) ao=.16+.55*ao; bool fer=k==${G.FER}; float cr=smoothstep(.10,.78,ao), sa=smoothstep(.92,1.10,vUv.x), gr=fer?1.:vC.g;                 // gr : grain de la fonte, presque nul sur le visage
    float pf=0.; if(!fer&&vC.b<.9){ vec2 q=texture2D(tPlis,vec2(vC.r+.5/uPlis.x,((vL.y-1.64)/.006+.5)/uPlis.y)).rg; pf=clamp((vC.b<.25?q.x:q.y)*150.,-.55,.12); ao*=1.+pf; }   // un trait d'ombre au creux des plis, plus fin que la maille
    if(!fer&&vC.b>1.5){ float x=vC.r*3.14159+(B.r-.5)*.5, f=1.-smoothstep(.12,.40,fwidth(vC.r)); ao*=1.-f*(.42*(1.-smoothstep(0.,.42,abs(sin(x))))+.17*(1.-smoothstep(0.,.40,abs(sin(x*2.+.5*sin(x*.7)))))); }   // chevelure : l'ombre des sillons entre les mèches
    n=bump(n,(B.r*.0008+D.g*.00022*fin)*gr,1.);
    vec3 P=fer?alb:vec3(.520,.530,.535); float te=smoothstep(.50,.72,A.g*.55+B.r*.45), us=smoothstep(.70,.84,B.g*.42+A.r*.24+D.r*.34)*gr;
    P*=(.96+.08*A.r)*(1.-.07*te)*(.97+.05*co); P=mix(P,fer?P*.5:vec3(.150,.148,.143),(1.-cr)*.72); P=mix(P,vec3(.23,.205,.18),us*(fer?.6:.34)); // creux encrassés, coulures, rares écailles
    float ru=mix(.27,.42,te*.6)+.10*(1.-cr)-.04*sa, nl=dot(n,uSunDir), nh=max(dot(n,H),0.), fr=pow(1.-max(dot(n,V),0.),4.), so=clamp(ao*1.35-.20,0.,1.);
    // neige accrochée aux replats, givre du côté du vent : ils se posent sur le métal sans le noyer
    float ne=neigeSur(g0.y,.66,A,B)*(dos?0.:1.), pl=texture2D(uNoise,vec2(an*1.9+.3*A.r,vL.y*1.3)).g, gi=rime(vP.y)*smoothstep(.30,.95,dot(g0.xz,WIND)*.72+(B.r-.5)*.9+(pl-.5)*.7+.16*sa)*(dos?0.:.62);
    c=P*.36*atmosLumiere(n,clamp(nl*.94+.06,0.,1.),s,ao)+P*(.58+.34*fr)*reflet(reflect(-V,n),ru,sb)*so;
    c+=atmosDirect(s*so)*P*smoothstep(0.,.12,nl)*(.34*pow(nh,6.)+.80*pow(nh,26.)*(1.-.5*te)+1.35*pow(nh,110.)*(1.-.7*te));
    float bl=max(ne,gi); if(bl>.003){ vec3 nn=normalize(mix(n,vec3(0.,1.,0.),ne*.35)); c=mix(c,propLit(SNOW_ALB*(.90+.12*B.r),nn,s,mix(ao,1.,ne*.6)),bl); }
  } else if(k==${G.PIERRE}||k==${G.MORTIER}){
    float sd=vUv.y*.37; bool mo=k==${G.MORTIER}; vec3 q=vL+sd*3.1; vec4 A=tri(q*.62,w), B=tri(q*2.7+.37,w), D=tri(q*9.3+.7,w), L=tri(q*vec3(.75,3.1,.75),w); float e=.5*B.r+.5*D.g;
    if(mo){ alb*=.62+.70*(.35*A.r+.35*B.r+.30*D.g); n=bump(n,B.r*.016+D.g*.0032,1.); }
    else { // calcaire : lits, patine ocre, coulures sombres, lichen
      alb*=.40+1.18*(.24*A.r+.36*e+.40*L.r); alb=mix(alb,alb*vec3(1.30,1.04,.70),smoothstep(.58,.82,A.g*.6+B.r*.4)*.30); alb=mix(alb,alb*vec3(.50,.51,.53),smoothstep(.60,.80,tri(q*vec3(2.1,.23,2.1),w).r)*(1.-w.y)*.34); alb=mix(alb,vec3(.30,.30,.265),smoothstep(.60,.76,B.g)*.35); alb*=1.-.45*smoothstep(.28,.20,L.g)*smoothstep(.45,.25,B.r);
      n=bump(n,A.r*.030+B.r*.013+D.g*.0020+L.r*.014,1.); }
    ao*=.60+.44*smoothstep(.2,.6,e); float ne=neigeSur(g0.y,.50,A,B); alb=mix(alb,SNOW_ALB,ne); ao=mix(ao,1.,ne*.7);
    float gi=rime(vP.y)*smoothstep(.55,1.15,dot(g0.xz,WIND)*.62+(B.r-.5)*1.1+(D.r-.5)*.5)*.45; alb=mix(alb,SNOW_ALB*.95,gi); c=propLit(alb,n,s,ao);
  } else { // pétales, feuilles, tiges : minces, le soleil les traverse
    vec4 A=tri(vL*3.+.2,w), B=tri(vL*21.,w); alb*=.80+.42*A.r; float t=vSun*castShadow(vP+uSunDir*.05,uSunDir)*max(-dot(g0,uSunDir),0.); float ne=smoothstep(0.,.20,abs(normalize(vN).y)*.8+(A.r-.5)*.7+(B.r-.5)*.5-mix(1.5,1.02,vG))*smoothstep(.35,.7,ao)*.7;
    vec3 bl=mix(alb,SNOW_ALB,ne); c=propLit(bl,n,s,ao)+alb*atmosDirect(t)*.45*(1.-ne)+atmosDirect(s*.05*(1.-ne))*pow(max(dot(n,H),0.),22.); }
  gl_FragColor=vec4(atmosApply(c,vP),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// q : la vue des objets (PropsView, pendant sa construction), ctx une fois ctx.props posé, ou directement ses uniformes (il y faut uNoise)
export function matiere(q, plis) { const U = q.U || q.props?.U || q; return new THREE.ShaderMaterial({ uniforms: { ...propUniforms, ...U, tPlis: { value: plis }, uPlis: { value: new THREE.Vector2(plis.image.width, plis.image.height) } }, vertexShader: VS, fragmentShader: FS(), side: THREE.DoubleSide }); }
