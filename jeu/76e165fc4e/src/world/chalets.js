// Pose des chalets sur le relief réduit. Les places, les tailles et les caps sont ceux de la BD TOPO (batiments.js) ; aucun rendu ici.
// Le relief est réduit à 0,3 mais le skieur est en vraie grandeur : un chalet proche garde presque sa taille (K.pres), sinon sa porte serait trop petite,
// un hameau lointain se réduit davantage (K.loin) pour garder son dessin. Une maison qui en toucherait une autre, la trace ou une route s'écarte un peu et réduit son emprise ; s'il n'y a pas de place, elle n'y est pas.
import { toX, toZ } from '../core/constants.js';
import { clamp, lerp, smooth } from '../core/noise.js';
import { BATIMENTS } from './batiments.js';

export const K = { pres: .74, loin: .42, d0: 55, d1: 130, couloir: 4.6, pousse: 9, bord: .35, vide: 1.6, haut: [2.6, 8.5] };
const TOURNE = { 545: -19 };                                                     // la maison des Nants, serrée entre la route et la trace, leur est rendue parallèle (degrés)
const HAUT = { C: 5.6, A: 2.8, L: 2.5, M: 7, G: 5.5, E: 9 };                 // hauteur à l'égout quand l'IGN ne la donne pas (m)

// demi-étendue d'un rectangle (a le long du cap, b en travers) dans la direction (nx, nz)
const etendue = (o, nx, nz) => { const s = Math.sin(o.cap), c = -Math.cos(o.cap); return o.a * Math.abs(nx * s + nz * c) + o.b * Math.abs(nz * s - nx * c); };
const chevauche = (p, q, g) => { // axes séparateurs, à g près
  const dx = q.x - p.x, dz = q.z - p.z; for (const o of [p, q]) for (const [nx, nz] of [[Math.sin(o.cap), -Math.cos(o.cap)], [Math.cos(o.cap), Math.sin(o.cap)]]) if (Math.abs(dx * nx + dz * nz) > etendue(p, nx, nz) + etendue(q, nx, nz) + g) return false; return true;
};

export function placer(w) {
  const L = [], out = [], H = w.chaussee;
  BATIMENTS.forEach(([E, N, l, b, cap, h, type], id) => {
    if (!type) return; const x = toX(E), z = toZ(N), nr = w.nearRoute(x, z), k = lerp(K.pres, K.loin, smooth(K.d0, K.d1, nr.d));
    L.push({ id, x, z, X: x, Z: z, cap: (cap + (TOURNE[id] || 0)) * Math.PI / 180, a: l * k / 2, b: b * k / 2, k, type, d: nr.d, s: nr.s, h: clamp((h || HAUT[type]) * k, type === 'C' || type === 'M' ? K.haut[0] * (k / K.pres) : 1.7 * (k / K.pres), type === 'E' ? 9 : K.haut[1]) });
  });
  // L'église, puis les maisons les plus proches de la trace, puis les plus grosses ; les annexes après les maisons
  const rang = (o) => (o.type === 'E' ? -99 : (o.d < K.d1 / 2 ? o.d : K.d1) + ('AL'.includes(o.type) ? 40 : 0)); L.sort((p, q) => rang(p) - rang(q) || q.a * q.b * q.h - p.a * p.b * p.h);
  const g = new Map(), key = (i, j) => i * 4096 + j, CASE = 16;
  // Libre : hors du couloir de la trace, hors des chaussées, à K.vide du voisin
  const libre = (o) => {
    const t = w.nearRoute(o.x, o.z), p = w.onRoute(t.s), dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz) || 1; o.d = d; o.s = t.s; if (d < K.couloir + etendue(o, dx / d, dz / d) - .02) return false;
    const i = Math.floor(o.x / CASE), j = Math.floor(o.z / CASE); for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const q of g.get(key(i + u, j + v)) || []) if (chevauche(o, q, K.vide * o.k / K.pres)) return false;
    const s = Math.sin(o.cap), c = -Math.cos(o.cap), n = Math.ceil(o.a / .6), m = Math.ceil(o.b / .6); if (Math.hypot(o.a, o.b) > 7 || H.sur(o.x, o.z, 8)) for (let u = -n; u <= n; u++) for (let v = -m; v <= m; v++) if (H.sur(o.x + s * o.a * u / n - c * o.b * v / m, o.z + c * o.a * u / n + s * o.b * v / m, K.bord)) return false; return true;
  };
  // Du même côté de la trace et des routes que dans la réalité
  const cote = (o, x, z) => { const n = Math.ceil(Math.hypot(x - o.X, z - o.Z) / .5); for (let i = 1; i <= n; i++) { const u = o.X + (x - o.X) * i / n, v = o.Z + (z - o.Z) * i / n, q = H.proche(u, v); if (q && q.e < -q.p.demi + .5 || w.nearRoute(u, v).d < .5) return false; } return true; };
  for (const o of L) {
    // D'abord sa vraie place ; sinon écartée de la trace ; sinon, près d'elle, la plus proche place libre, quitte à réduire son emprise (pas sa hauteur)
    const essais = [[o.X, o.Z, 1]], p = w.onRoute(o.s), dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz) || 1, m = K.couloir + etendue(o, dx / d, dz / d) - d; if (m > 0 && m <= K.pousse) essais.push([o.x + dx / d * m, o.z + dz / d * m, 1]);
    if (o.d < K.d1) { const T = [], F = o.d < K.d0 ? [1, .88, .78, .7, .62] : [1, .85]; for (const f of F) for (let r = f < 1 ? 0 : .8; r <= K.pousse; r += .8) for (let i = 0, n = Math.max(1, Math.round(r * 5)); i < n; i++) { const t = i / n * 2 * Math.PI; T.push([o.X + Math.cos(t) * r, o.Z + Math.sin(t) * r, f, r + 14 * (1 - f)]); } T.sort((p, q) => p[3] - q[3]); essais.push(...T); }
    const A = o.a, B = o.b; let ok = false; for (const [x, z, f] of essais) { o.x = x; o.z = z; o.a = A * f; o.b = B * f; if (libre(o) && cote(o, x, z)) { ok = true; break; } } if (!ok) continue;
    const s = Math.sin(o.cap), c = -Math.cos(o.cap); let hi = -1e9, lo = 1e9; for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const y = w.hf.height(o.x + s * o.a * u - c * o.b * v, o.z + c * o.a * u + s * o.b * v); hi = Math.max(hi, y); lo = Math.min(lo, y); }
    o.y = lerp(lo, hi, .72); o.bas = lo; o.seed = (o.id * .61803) % 1;    // y : plancher du rez-de-chaussée ; bas : pied du soubassement côté aval
    const kk = key(Math.floor(o.x / CASE), Math.floor(o.z / CASE)); (g.get(kk) || g.set(kk, []).get(kk)).push(o); out.push(o);
  }
  for (const o of out) sec(w, o); return out.sort((p, q) => p.s - q.s);
}
// L'eau est déduite du relief (LiDAR sol nu), qui ignore les maisons : elle ne coule pas dessous
function sec(w, o) {
  if (!w.stat) return; const r = Math.hypot(o.a, o.b) + 1; for (let x = o.x - r; x <= o.x + r; x += .6) for (let z = o.z - r; z <= o.z + r; z += .6) { const k = w.statAt(x, z); if (k >= 0 && w.stat[k * 4 + 1] && dedans(o, x, z, .9)) w.stat[k * 4 + 1] = 0; }
}
// dans l'emprise du chalet, à r près (repère du chalet)
export const dedans = (o, x, z, r) => { const s = Math.sin(o.cap), c = -Math.cos(o.cap), dx = x - o.x, dz = z - o.z; return Math.abs(dx * s + dz * c) < o.a + r && Math.abs(dz * s - dx * c) < o.b + r; };
