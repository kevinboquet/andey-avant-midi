// Pose des chalets sur le relief réduit. Les places, les tailles et les caps sont ceux de la BD TOPO (batiments.js) ; aucun rendu ici.
// Le relief est réduit à 0,3 mais le skieur est en vraie grandeur : un chalet proche garde presque sa taille (K.pres), sinon sa porte serait trop petite,
// un hameau lointain se réduit davantage (K.loin) pour garder son dessin. Deux chalets qui se toucheraient : on garde le plus gros.
import { toX, toZ } from '../core/constants.js';
import { clamp, lerp, smooth } from '../core/noise.js';
import { BATIMENTS } from './batiments.js';

export const K = { pres: .74, loin: .42, d0: 55, d1: 130, couloir: 4.6, pousse: 7, vide: 1.6, haut: [2.6, 8.5] };
const HAUT = { C: 5.6, A: 2.8, L: 2.5, M: 7, G: 5.5, E: 9 };                 // hauteur à l'égout quand l'IGN ne la donne pas (m)

// demi-étendue d'un rectangle (a le long du cap, b en travers) dans la direction (nx, nz)
const etendue = (o, nx, nz) => { const s = Math.sin(o.cap), c = -Math.cos(o.cap); return o.a * Math.abs(nx * s + nz * c) + o.b * Math.abs(nz * s - nx * c); };
const chevauche = (p, q, g) => { // axes séparateurs, à g près
  const dx = q.x - p.x, dz = q.z - p.z; for (const o of [p, q]) for (const [nx, nz] of [[Math.sin(o.cap), -Math.cos(o.cap)], [Math.cos(o.cap), Math.sin(o.cap)]]) if (Math.abs(dx * nx + dz * nz) > etendue(p, nx, nz) + etendue(q, nx, nz) + g) return false; return true;
};

export function placer(w) {
  const L = [], out = [];
  BATIMENTS.forEach(([E, N, l, b, cap, h, type], id) => {
    let x = toX(E), z = toZ(N); const nr = w.nearRoute(x, z), k = lerp(K.pres, K.loin, smooth(K.d0, K.d1, nr.d));
    const o = { id, x, z, cap: cap * Math.PI / 180, a: l * k / 2, b: b * k / 2, k, type, d: nr.d, s: nr.s, h: clamp((h || HAUT[type]) * k, type === 'C' || type === 'M' ? K.haut[0] * (k / K.pres) : 1.7 * (k / K.pres), type === 'E' ? 9 : K.haut[1]) };
    // Jamais sur la trace : on l'écarte, ou on y renonce
    const p = w.onRoute(nr.s), dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1, m = K.couloir + etendue(o, dx / d, dz / d) - d; if (m > K.pousse) return; if (m > 0) { o.x += dx / d * m; o.z += dz / d * m; o.d = d + m; }
    L.push(o);
  });
  L.sort((p, q) => (q.type === 'E') - (p.type === 'E') || q.a * q.b * q.h - p.a * p.b * p.h);
  const g = new Map(), key = (i, j) => i * 4096 + j, CASE = 16;
  for (const o of L) {
    const i = Math.floor(o.x / CASE), j = Math.floor(o.z / CASE); let ok = true;
    for (let u = -2; u <= 2 && ok; u++) for (let v = -2; v <= 2 && ok; v++) for (const q of g.get(key(i + u, j + v)) || []) if (chevauche(o, q, K.vide * o.k / K.pres)) { ok = false; break; } if (!ok) continue;
    const s = Math.sin(o.cap), c = -Math.cos(o.cap); let hi = -1e9, lo = 1e9; for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const y = w.hf.height(o.x + s * o.a * u - c * o.b * v, o.z + c * o.a * u + s * o.b * v); hi = Math.max(hi, y); lo = Math.min(lo, y); }
    o.y = lerp(lo, hi, .72); o.bas = lo; o.seed = (o.id * .61803) % 1;    // y : plancher du rez-de-chaussée ; bas : pied du soubassement côté aval
    const kk = key(i, j); (g.get(kk) || g.set(kk, []).get(kk)).push(o); out.push(o);
  }
  for (const o of out) sec(w, o); return out.sort((p, q) => p.s - q.s);
}
// L'eau est déduite du relief (LiDAR sol nu), qui ignore les maisons : elle ne coule pas dessous
function sec(w, o) {
  if (!w.stat) return; const r = Math.hypot(o.a, o.b) + 1; for (let x = o.x - r; x <= o.x + r; x += .6) for (let z = o.z - r; z <= o.z + r; z += .6) { const k = w.statAt(x, z); if (k >= 0 && w.stat[k * 4 + 1] && dedans(o, x, z, .9)) w.stat[k * 4 + 1] = 0; }
}
// dans l'emprise du chalet, à r près (repère du chalet)
export const dedans = (o, x, z, r) => { const s = Math.sin(o.cap), c = -Math.cos(o.cap), dx = x - o.x, dz = z - o.z; return Math.abs(dx * s + dz * c) < o.a + r && Math.abs(dz * s - dx * c) < o.b + r; };
