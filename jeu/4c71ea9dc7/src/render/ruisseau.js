// Tracé du ruisseau à l'écran. La simulation connaît des cellules mouillées de 1,2 u, en escalier ; on en tire un fil d'eau
// continu, lissé, qui serpente dans le même couloir, contourne les troncs et les maisons, et maigrit vers l'amont.
import { SNOW } from '../core/constants.js';
import { fbm } from '../core/noise.js';

export const RIVE = 3.2;   // portée (u) de la distance au fil de l'eau : 255 au milieu du lit, 0 à RIVE
export function ruisseau(world) {
  const { w: W, h: H, cell: C, x0: X, z0: Z } = SNOW, s = world.stat, out = new Uint8Array(W * H), id = new Int32Array(W * H).fill(-1), pts = [], v = (k) => s[k * 4 + 1], N8 = [1, -1, W, -W, W + 1, W - 1, 1 - W, -W - 1];
  // Fil de l'eau : les cellules qui dominent l'épaississement de l'analyse (0,56 du voisin le plus fort)
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const k = j * W + i, a = v(k); if (a < 60) continue; let m = 0; for (const d of N8) m = Math.max(m, v(k + d)); if (a > .56 * m + 6) { id[k] = pts.length; pts.push({ k, x: X + (i + .5) * C, z: Z + (j + .5) * C, f: a / 255, n: [] }); } }
  for (const p of pts) for (let q = 0; q < 8; q++) { const a = id[p.k + N8[q]]; if (a < 0) continue; if (q > 3) { const dx = q === 4 || q === 6 ? 1 : -1, dz = q < 6 ? W : -W; if (id[p.k + dx] >= 0 || id[p.k + dz] >= 0) continue; } p.n.push(pts[a]); }   // en diagonale seulement sans passage droit
  for (let t = 0; t < 14; t++) { for (const p of pts) { let x = p.x, z = p.z; for (const q of p.n) { x += q.x; z += q.z; } const c = 1 / (p.n.length + 1), e = p.n.length > 1 ? 1 : 0; p.u = p.x + (x * c - p.x) * e; p.w = p.z + (z * c - p.z) * e; } for (const p of pts) { p.x = p.u; p.z = p.w; } }
  for (const p of pts) { p.x += (fbm(p.u / 6.5, p.w / 6.5, 2, 171) - .5) * 3.4; p.z += (fbm(p.u / 6.5 + 31, p.w / 6.5, 2, 173) - .5) * 3.4; const t = world.treeNear(p.x, p.z, 1.5); if (t) { const dx = p.x - t.x, dz = p.z - t.z, l = Math.hypot(dx, dz) || 1, m = 1.5 / l; p.x = t.x + dx * m; p.z = t.z + dz * m; } if (world.chaletNear(p.x, p.z, 1.2)) { const b = world.butee(p.x, p.z, 1.2); p.x = b.x; p.z = b.z; } }
  for (const p of pts) for (const q of p.n) { if (q.k < p.k) continue; const ux = q.x - p.x, uz = q.z - p.z, l = ux * ux + uz * uz + 1e-6, i0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - RIVE - X) / C)), i1 = Math.min(W - 1, Math.ceil((Math.max(p.x, q.x) + RIVE - X) / C)), j0 = Math.max(0, Math.floor((Math.min(p.z, q.z) - RIVE - Z) / C)), j1 = Math.min(H - 1, Math.ceil((Math.max(p.z, q.z) + RIVE - Z) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = X + (i + .5) * C - p.x, z = Z + (j + .5) * C - p.z, t = Math.min(1, Math.max(0, (x * ux + z * uz) / l)), d = Math.hypot(x - ux * t, z - uz * t) + .5 * (1 - (p.f + (q.f - p.f) * t)), a = (1 - d / RIVE) * 255, k = j * W + i; if (a > out[k]) out[k] = a; } }
  return out;
}
