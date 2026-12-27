// Champ de hauteur : grille proche LiDAR (B-spline cubique, C2), puis grilles intermédiaire et lointaine.
import { S, E0, N0, ALT0, NEAR } from '../core/constants.js';

export class Heightfield {
  constructor(meta, raw) {
    this.meta = meta;
    const conv = (m, q) => {
      const a = new Float32Array(q.length);
      for (let i = 0; i < q.length; i++) a[i] = (m.min + q[i] * m.scale - ALT0) * S;
      const cell = m.stepReal * S;
      return { a, w: m.w, h: m.h, cell, x0: (m.centerE - E0) * S - m.w * cell / 2, z0: -(m.centerN - N0) * S - m.h * cell / 2 };
    };
    this.near = conv(meta.near, raw.near); this.mid = conv(meta.mid, raw.mid); this.far = conv(meta.far, raw.far);
    this.canopyRaw = raw.canopy;
  }
  inNear(x, z, m = 0) {
    return x > NEAR.x0 + m && z > NEAR.z0 + m && x < -NEAR.x0 - m && z < -NEAR.z0 - m;
  }
  bilinear(g, x, z) {
    let u = (x - g.x0) / g.cell - .5, v = (z - g.z0) / g.cell - .5;
    u = Math.min(Math.max(u, 0), g.w - 1.001); v = Math.min(Math.max(v, 0), g.h - 1.001);
    const i = u | 0, j = v | 0, k = j * g.w + i; u -= i; v -= j;
    const a = g.a; return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + g.w] * (1 - u) + a[k + g.w + 1] * u) * v;
  }
  // Hauteur et gradient. out = { y, gx, gz }
  sample(x, z, out = {}) {
    const g = this.near;
    if (!this.inNear(x, z, 2)) {
      const f = this.mid, e = f.cell, q = (X, Z) => (Math.abs(X - f.x0 - f.w * e / 2) < f.w * e / 2 - e && Math.abs(Z - f.z0 - f.h * e / 2) < f.h * e / 2 - e) ? this.bilinear(f, X, Z) : this.bilinear(this.far, X, Z);
      out.y = q(x, z); out.gx = (q(x + e, z) - q(x - e, z)) / (2 * e); out.gz = (q(x, z + e) - q(x, z - e)) / (2 * e); return out;
    }
    const u = (x - g.x0) / g.cell - .5, v = (z - g.z0) / g.cell - .5, i = Math.floor(u), j = Math.floor(v), t = u - i, s = v - j;
    const t2 = t * t, t3 = t2 * t, s2 = s * s, s3 = s2 * s;
    const w0 = (1 - 3 * t + 3 * t2 - t3) / 6, w1 = (4 - 6 * t2 + 3 * t3) / 6, w2 = (1 + 3 * t + 3 * t2 - 3 * t3) / 6, w3 = t3 / 6;
    const d0 = (-1 + 2 * t - t2) / 2, d1 = (-4 * t + 3 * t2) / 2, d2 = (1 + 2 * t - 3 * t2) / 2, d3 = t2 / 2;
    const p0 = (1 - 3 * s + 3 * s2 - s3) / 6, p1 = (4 - 6 * s2 + 3 * s3) / 6, p2 = (1 + 3 * s + 3 * s2 - 3 * s3) / 6, p3 = s3 / 6;
    const q0 = (-1 + 2 * s - s2) / 2, q1 = (-4 * s + 3 * s2) / 2, q2 = (1 + 2 * s - 3 * s2) / 2, q3 = s2 / 2;
    let y = 0, gx = 0, gz = 0; const a = g.a;
    for (let n = 0; n < 4; n++) {
      const k = Math.min(Math.max(j - 1 + n, 0), g.h - 1) * g.w + Math.min(Math.max(i - 1, 0), g.w - 4);
      const A = a[k], B = a[k + 1], C = a[k + 2], D = a[k + 3], r = A * w0 + B * w1 + C * w2 + D * w3;
      const p = n === 0 ? p0 : n === 1 ? p1 : n === 2 ? p2 : p3, q = n === 0 ? q0 : n === 1 ? q1 : n === 2 ? q2 : q3;
      y += r * p; gz += r * q; gx += (A * d0 + B * d1 + C * d2 + D * d3) * p;
    }
    out.y = y; out.gx = gx / g.cell; out.gz = gz / g.cell; return out;
  }
  height(x, z) { return this.sample(x, z, this._t || (this._t = {})).y; }
  slopeDeg(x, z) { const o = this.sample(x, z, this._t || (this._t = {})); return Math.atan(Math.hypot(o.gx, o.gz)) * 180 / Math.PI; }
}

// Relief serré : n'existe qu'en ligne, écrit par tools/publier.mjs et décrit par meta.serre. Chaque valeur est remplacée par son écart à celle qu'annoncent ses voisines, les octets sont rangés par plans, puis gzip.
// prevu : valeur attendue à l'indice i (colonne x, w colonnes, k valeurs par cellule) ; plan incliné pour les hauteurs, même chose bornée par les voisines (med) pour les cartes d'octets
export function prevu(a, i, x, w, k, med) {
  const W = w * k; if (!x) return i >= W ? a[i - W] : 0; if (i < W) return a[i - k];
  const g = a[i - k], h = a[i - W], c = a[i - W - k]; return !med ? g + h - c : c >= Math.max(g, h) ? Math.min(g, h) : c <= Math.min(g, h) ? Math.max(g, h) : g + h - c;
}
export function controle(a) { let s = 0; for (let i = 0; i < a.length; i++) s = Math.imul(s, 31) + a[i] | 0; return s; }
// b : fichier serré. w, h : cellules. k : octets par cellule. mots : hauteurs sur 16 bits, sinon k cartes d'octets. p : 1 si le plan est prédit. s : contrôle. -> ArrayBuffer identique au fichier brut
// Le flux se range à mesure dans le tableau final, où les écarts se défont sur place : aucune grille n’est recopiée en entier
export async function deplier(b, { w, h, k, mots, p, s }) {
  const n = w * h, o = new Uint8Array(n * k), a = mots ? new Uint16Array(o.buffer) : o, z = new DecompressionStream('gzip'), e = z.writable.getWriter(), r = z.readable.getReader(); let q = 0;
  (async () => { for (let i = 0; i < b.length; i += 65536) await e.write(b.subarray(i, i + 65536)); await e.close(); })().catch(() => {});   // une erreur ressort à la lecture
  for (;;) {
    const { done, value: v } = await r.read(); if (done) break; if (q + v.length > o.length) throw new Error('trop d’octets');
    for (let i = 0; i < v.length;) { const j = q / n | 0, f = i + Math.min(v.length - i, (j + 1) * n - q); let d = (q - j * n) * k + (mots ? 1 - j : j); q += f - i; for (; i < f; i++, d += k) o[d] = v[i]; }
  }
  if (q !== o.length) throw new Error('fichier incomplet');
  if (mots) for (let i = 0; i < n; i++) { const v = a[i]; a[i] = prevu(a, i, i % w, w, 1, false) + (v >>> 1 ^ -(v & 1)); } else for (let j = 0; j < k; j++) if (p[j]) for (let i = 0; i < n; i++) o[i * k + j] += prevu(o, i * k + j, i % w, w, k, true);
  if (controle(a) !== s) throw new Error('contenu inattendu'); return o.buffer;
}

// read(nom, poids) -> Promise<ArrayBuffer>. Navigateur : fetch. Node : fs. poids : octets à lire pour l'ensemble des grilles, pour la barre de chargement (absent pour meta.json)
export async function loadRaw(read) {
  const meta = JSON.parse(new TextDecoder().decode(await read('meta.json'))), Z = typeof DecompressionStream === 'function' && meta.serre || {}, N = ['near.u16', 'mid.u16', 'far.u16', 'canopy.u8', 'static.u8'];
  const brut = (f) => (f === 'static.u8' ? 4 * meta.canopy.w * meta.canopy.h : f === 'canopy.u8' ? meta.canopy.w * meta.canopy.h : 2 * meta[f.slice(0, -4)].w * meta[f.slice(0, -4)].h), poids = N.reduce((t, f) => t + (Z[f] ? Z[f].poids : brut(f)), 0);
  const lire = async (f) => { if (Z[f]) try { return await deplier(new Uint8Array(await read(Z[f].fichier, poids)), Z[f]); } catch (e) { console.warn(`relief ${f} : ${e.message}, lecture du fichier brut`); } return read(f, poids); };
  const [near, mid, far, canopy, stat] = await Promise.all(N.map((f) => lire(f).catch((e) => { if (f === 'static.u8') return null; throw e; })));
  return { meta, near: new Uint16Array(near), mid: new Uint16Array(mid), far: new Uint16Array(far), canopy: new Uint8Array(canopy), stat: stat && new Uint8Array(stat) };
}
