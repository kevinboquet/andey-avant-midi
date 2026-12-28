// Tout ce qui est posé dans le monde : forêt (trees.js), piquets, trou et sa corniche, sommet (vierge.js, croix de fer, corniche), voiture, panneau, bois mort, rochers.
import * as THREE from 'three';
import { Forest, Geo, frond, propUniforms, propClock, HEAD, COVER, DISS } from './trees.js';
import { SNOW } from '../core/constants.js';
import { LEGER, TACTILE } from '../core/ecran.js';
import { DESSINS } from '../core/tactile.js';
import { mulberry, clamp, lerp, smooth, fbm, hash2 } from '../core/noise.js';
import { vierge, SOCLE } from './vierge.js';
import { garee } from './terrain.js';

export const TAU = Math.PI * 2, K = { PLAIN: 0, WOOD: 1, ROCK: 2, SNOW: 3, BARK: 4, CUT: 5, LEAF: 6, FLAKE: 7 };
export const WIND = [-.94, -.34];                                   // d'où vient le vent (même direction que l'analyse du relief)
const fbm3 = (x, y, z, o = 4, s = 0) => (fbm(x + z * .37, y - z * .21, o, s) + fbm(y + x * .29, z + 7.3, o, s + 5) + fbm(z - y * .33, x + 3.1, o, s + 9)) / 3;

// ---------------------------------------------------------------- maillage : surfaces paramétriques à normales calculées
export class Kit {
  constructor() { this.P = []; this.N = []; this.C = []; this.U = []; this.I = []; this.m = new THREE.Matrix4(); this.v = new THREE.Vector3(); this.q = new THREE.Matrix3(); }
  at(m) { this.m.copy(m); this.q.getNormalMatrix(m); return this; }
  // f(u, v) -> [x, y, z] sur [0, 1]² (ou [x, y, z, support] pour la neige : son épaisseur fond), c : [r, g, b] ou fonction(u, v, p), k : genre
  surf(nu, nv, f, c, k = 0, uv = null, flip = false, e = 1e-3) {
    const b = this.P.length / 3, v = this.v;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, w = j / nv, p = f(u, w), a = f(Math.min(1, u + e), w), a0 = f(Math.max(0, u - e), w), d = f(u, Math.min(1, w + e)), d0 = f(u, Math.max(0, w - e));
      const ax = a[0] - a0[0], ay = a[1] - a0[1], az = a[2] - a0[2], bx = d[0] - d0[0], by = d[1] - d0[1], bz = d[2] - d0[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      if (Math.hypot(nx, ny, nz) < 1e-12) { nx = p[0]; ny = p[1]; nz = p[2]; if (flip) { nx = -nx; ny = -ny; nz = -nz; } } if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      v.set(nx, ny, nz).applyMatrix3(this.q).normalize(); this.N.push(v.x, v.y, v.z); v.set(p[0], p[1], p[2]).applyMatrix4(this.m); this.P.push(v.x, v.y, v.z);
      const q = p.length > 3 ? [Math.max(0, p[1] - p[3]) + .012, 0, 0] : typeof c === 'function' ? c(u, w, p) : c, t = uv ? uv(u, w) : [u, w]; this.C.push(q[0], q[1], q[2], (q[3] ?? k) / 8); this.U.push(t[0], t[1]);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * (nv + 1) + j, d = a + nv + 1; if (flip) this.I.push(a, a + 1, d, a + 1, d + 1, d); else this.I.push(a, d, a + 1, a + 1, d, d + 1); }
    return this;
  }
  // Tube de révolution le long de y : prof(t) -> [rayon, y]
  lathe(n, m, prof, c, k = 0, vs = 1, wob = 0) { return this.surf(n, m, (u, w) => { const [r, y] = prof(w), a = -u * TAU, q = r * (1 + wob * (fbm(Math.cos(a) * 1.7 + 9, Math.sin(a) * 1.7 + y * .8, 2, 3) - .5)); return [Math.cos(a) * q, y, Math.sin(a) * q]; }, c, k, (u, w) => [u, prof(w)[1] * vs]); }
  disk(n, r, y, c, k) { return this.surf(n, 1, (u, w) => { const a = -u * TAU, q = r * (1 - w * .999); return [Math.cos(a) * q, y, Math.sin(a) * q]; }, c, k, (u, w) => [(1 - w) * Math.cos(u * TAU), (1 - w) * Math.sin(u * TAU)]); }
  // Boîte aux arêtes arrondies (fil du bois le long du plus grand côté)
  box(w, h, d, r, c, k = 0, g = 1) {
    const H = [w / 2, h / 2, d / 2], T = (a) => [0, .04, .1, .9, .96, 1][Math.round(a * 5)], L = w >= h && w >= d ? 0 : h >= d ? 1 : 2;
    for (let f = 0; f < 6; f++) { const A = f >> 1, B = (A + 1) % 3, C = (A + 2) % 3, s = f & 1 ? 1 : -1;
      this.surf(5, 5, (u, v) => { const q = [0, 0, 0], co = (t, i) => { const x = t * 5, j = Math.min(4, Math.floor(x)), z = [0, .3, 1, 0, 0, 0]; const e = [-H[i], -H[i] + r * .3, -H[i] + r, H[i] - r, H[i] - r * .3, H[i]]; return e[j] + (e[j + 1] - e[j]) * (x - j) + 0 * z[0] * T(0); }; q[A] = s * H[A]; q[B] = co(u, B); q[C] = co(v, C); const i = q.map((x, n) => clamp(x, -H[n] + r, H[n] - r)), dx = q[0] - i[0], dy = q[1] - i[1], dz = q[2] - i[2], l = Math.hypot(dx, dy, dz) || 1; return [i[0] + dx / l * r, i[1] + dy / l * r, i[2] + dz / l * r]; }, c, k, (u, v) => { const a = B === L ? v : u, b = B === L ? u : v; return [a * .5 * g + f * .17, b * H[L] * 2]; }, s < 0); }
    return this;
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(this.C, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); g.setIndex(this.I); return g; }
}
export const M4 = (x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));

// ---------------------------------------------------------------- calcaire : un volume décrit par sa distance signée, puis maillé au plus près de sa surface
export const B3 = Float32Array.from({ length: 4096 }, mulberry(4242)), b3 = (x, y, z) => { // bruit de valeur à trois dimensions, périodique (16)
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w);
  const a = i & 15, A = (i + 1) & 15, b = (j & 15) << 4, B = ((j + 1) & 15) << 4, c = (k & 15) << 8, C = ((k + 1) & 15) << 8, p = B3[a + b + c], q = B3[a + B + c], r = B3[a + b + C], s = B3[a + B + C], x0 = p + (B3[A + b + c] - p) * u, x1 = q + (B3[A + B + c] - q) * u, y0 = r + (B3[A + b + C] - r) * u, y1 = s + (B3[A + B + C] - s) * u, z0 = x0 + (x1 - x0) * v; return z0 + (y0 + (y1 - y0) * v - z0) * w; };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * .25; }, smin = (a, b, k) => -smax(-a, -b, k);
// Filet de surface : un sommet par case traversée, ramené sur la surface ; normales prises sur le champ lui-même (arêtes vives, à peine émoussées). mettre(p, n, d) -> [r, g, b, u, v]
export function filet(k, sd, lo, hi, h, genre, mettre, rejet = null, e = h * .3) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1), [nx, ny, nz] = n, sx = 1, sy = nx, sz = nx * ny, V = new Float32Array(nx * ny * nz), id = new Int32Array(V.length).fill(-1), Q = [], X = (i) => lo[0] + i * h, Y = (j) => lo[1] + j * h, Z = (l) => lo[2] + l * h, T = [0, 0, 0], g = [0, 0, 0];
  for (let l = 0; l < nz; l += 4) for (let j = 0; j < ny; j += 4) for (let i = 0; i < nx; i += 4) { const d = sd(X(i + 1.5), Y(j + 1.5), Z(l + 1.5)), f = Math.abs(d) > h * 5.4; for (let c = l; c < Math.min(l + 4, nz); c++) for (let b = j; b < Math.min(j + 4, ny); b++) for (let a = i; a < Math.min(i + 4, nx); a++) V[a + b * sy + c * sz] = f ? d : sd(X(a), Y(b), Z(c)); }   // par blocs de 4 : loin de la surface, une seule prise
  const pente = (x, y, z) => { const a = sd(x + e, y - e, z - e), b = sd(x - e, y - e, z + e), c = sd(x - e, y + e, z - e), d = sd(x + e, y + e, z + e); g[0] = a - b - c + d; g[1] = c + d - a - b; g[2] = b + d - a - c; const l = Math.hypot(g[0], g[1], g[2]) || 1; g[0] /= l; g[1] /= l; g[2] /= l; };
  const b0 = k.P.length / 3, C = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], v = k.v; let nb = 0;
  for (let l = 0; l < nz - 1; l++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const q = i + j * sy + l * sz; let m = 0; for (let c = 0; c < 8; c++) if (V[q + C[c]] < 0) m |= 1 << c; if (!m || m === 255) continue; let w = 0; T[0] = T[1] = T[2] = 0;
    for (const [a, b] of E) { if ((m >> a & 1) === (m >> b & 1)) continue; const p = V[q + C[a]], t = p / (p - V[q + C[b]]); T[0] += (a & 1) + ((b & 1) - (a & 1)) * t; T[1] += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; T[2] += (a >> 2) + ((b >> 2) - (a >> 2)) * t; w++; }
    let x = X(i) + T[0] / w * h, y = Y(j) + T[1] / w * h, z = Z(l) + T[2] / w * h; { let a = 0, b = 0, c = 0; for (let m = 0; m < 8; m++) { const p = V[q + C[m]]; a += m & 1 ? p : -p; b += m & 2 ? p : -p; c += m & 4 ? p : -p; } const s = Math.hypot(a, b, c) || 1, d = clamp(sd(x, y, z) / Math.max(s / (4 * h), .5), -h * .45, h * .45) / s; x -= a * d; y -= b * d; z -= c * d; } pente(x, y, z);
    const p = [x, y, z], c = mettre(p, g); id[q] = nb++; Q.push(rejet ? rejet(p) : 0); v.set(...g).applyMatrix3(k.q).normalize(); k.N.push(v.x, v.y, v.z); v.set(x, y, z).applyMatrix4(k.m); k.P.push(v.x, v.y, v.z); k.C.push(c[0], c[1], c[2], genre / 8); k.U.push(c[3] || 0, c[4] || 0);
  }
  const face = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0 || (Q[a] && Q[b] && Q[c] && Q[d])) return; const o = (p, q) => { let r = 0; for (let i = 0; i < 3; i++) r += (k.P[(b0 + p) * 3 + i] - k.P[(b0 + q) * 3 + i]) ** 2; return r; }; if (f) [b, d] = [d, b]; if (o(a, c) < o(b, d)) k.I.push(b0 + a, b0 + b, b0 + c, b0 + a, b0 + c, b0 + d); else k.I.push(b0 + b, b0 + c, b0 + d, b0 + b, b0 + d, b0 + a); };
  for (let l = 1; l < nz - 1; l++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = i + j * sy + l * sz, a = V[q] < 0;
    if (a !== V[q + sx] < 0) face(id[q - sy - sz], id[q - sz], id[q], id[q - sy], !a); if (a !== V[q + sy] < 0) face(id[q - sx - sz], id[q - sx], id[q], id[q - sz], !a); if (a !== V[q + sz] < 0) face(id[q - sx - sy], id[q - sy], id[q], id[q - sx], !a); }
  return k;
}
// Un affleurement : des bancs empilés, chacun avec son contour en retrait ou en saillie, débité par deux familles de joints dont les blocs ont joué ; quelques-uns manquent.
// F : { L, W demi-longueurs, H sommet au-dessus du sol, bas profondeur enterrée, n bancs, recul, jeu des blocs, pas des joints, use usure des arêtes, neige épaisseur }
function calcaire(seed, F) {
  const { L, W, H, bas = .9, n = 4, recul = .11, jeu = .17, pas = .55, use = .035, neige = .14 } = F, r = mulberry(seed), o = [r() * 16, r() * 16, r() * 16], np = 5 + (r() * 2.6 | 0), a0 = r() * TAU, P = [], B = [];
  for (let i = 0; i < np; i++) { const a = a0 + (i + .75 * (r() - .5)) / np * TAU, c = Math.cos(a), s = Math.sin(a); P.push([c, (r() - .36) * .52, s, (Math.abs(L * c) ** 1.5 + Math.abs(W * s) ** 1.5) ** (1 / 1.5) * (.84 + .24 * r())]); }
  const ep = Array.from({ length: n }, () => .45 + 1.1 * r()), t = ep.reduce((a, b) => a + b, 0); let y = -bas * .45; const cu = P.map(() => 0);
  for (let i = 0; i < n; i++) { const y1 = i === n - 1 ? H : y + (H + bas * .45) * ep[i] / t; B.push({ y0: i ? y - .05 : -bas - .3, y1, off: cu.map((v, q) => (cu[q] = v + (i ? recul * (2.1 * r() - .45) : 0))), a: .15 + (r() - .5) * .2, s: [r() * 9, r() * 9], p: [pas * (.8 + .7 * r()), pas * (.9 + .8 * r())], g: r() * 99 | 0 }); y = y1; }
  const c1 = Math.cos(a0 * .1 + .1), s1 = Math.sin(a0 * .1 + .1), K1 = [0], PC = Array.from({ length: 3 }, () => { const a = r() * TAU, y = .9 + 1.2 * r(), l = Math.hypot(1, y), c = Math.cos(a), s = Math.sin(a); return [c / l, y / l, s / l, (Math.abs(L * c) * .78 + Math.abs(W * s) * .78 + y * H) / l * (.76 + .26 * r())]; });
  // Contour du banc b en (x, z) : positif dehors. K1 : dessus du bloc touché
  const bord = (b, x, y, z) => { let d = -9; for (let i = 0; i < np; i++) { const q = P[i]; d = smax(d, q[0] * x + q[1] * y + q[2] * z - q[3] + b.off[i], .05); } const u = (x * c1 + z * s1 + b.s[0]) / b.p[0], w = (z * c1 - x * s1 + b.s[1]) / b.p[1], i = Math.floor(u), j = Math.floor(w), h = hash2(i, j, seed + b.g), e = Math.min(u - i, i + 1 - u) * b.p[0], f = Math.min(w - j, j + 1 - w) * b.p[1];
    const h2 = hash2(i, j, seed + b.g + 7), h3 = hash2(i, j, seed + b.g + 13), U = u - i - .5, V = w - j - .5; K1[0] = (h2 - .65) * .24 + (h3 - .5) * .30 * U * b.p[0] + (h - .5) * .30 * V * b.p[1];
    return d + (h < .19 ? .33 : (h - .35) * jeu) + (h2 - .42) * .55 * (y - b.y0 - .1) + (h3 - .5) * .42 * (U * b.p[0] + V * b.p[1]) + .06 * Math.max(0, 1 - Math.min(e, f) / .04); };
  const roc = (x, y, z) => { const m = (b3(x * 1.3 + o[0], y * 1.3 + o[1], z * 1.3 + o[2]) - .5) * .15, X = x + m, Z = z - m; let d = 9; for (let i = n - 1; i >= 0; i--) { const b = B[i]; if (Math.max(y - b.y1 - .1, b.y0 - y) > d) continue; let q = bord(b, X, y, Z); const t = b.y1 + (i === n - 1 ? K1[0] : 0) - y; q += .045 * Math.max(0, 1 - Math.min(Math.abs(t), Math.abs(y - b.y0 - .05)) / .05); q = smax(smax(q, -t, use), b.y0 - y, .01); if (q < d) d = q; }
    for (const p of PC) d = Math.max(d, p[0] * x + p[1] * y + p[2] * z - p[3]); return d + (b3(x * 2.9 + o[1], y * 4.3, z * 2.9) - .5) * .085 + (b3(x * 8.3, y * 8.3 + o[2], z * 8.3) - .5) * .026; };
  // Neige : un coussin par banc, bombé, au bord arrondi qui déborde un peu ; ils se fondent dans les angles rentrants
  let sup = 0; const coussin = (x, y, z) => { let d = 9, bd = 9; const f = neige * clamp(2.7 * b3(x * 1.3 + o[2], 3.3, z * 1.3 + o[0]) - .55, .10, 1.45); for (let i = 0; i < n; i++) { const b = B[i]; if (Math.max(y - b.y1 - .3, b.y1 - y - .1) > d + .1) continue; const q = bord(b, x, b.y1, z) - .015 + .05 * (b3(x * 2.3 + i * 5, o[0], z * 2.3) - .5), t = f * (i === n - 1 ? 1.15 : .8), R = t * .85, u = q + R + .02 + .30 * smooth(.55, .20, f / neige), v = Math.abs(y - b.y1 - t * .5 + .06) - t * .5 - .06 + R, e = Math.sqrt(Math.max(u, 0) ** 2 + Math.max(v, 0) ** 2) + Math.min(Math.max(u, v), 0) - R; if (e < bd) { bd = e; sup = b.y1; } d = smin(d, e, .10); } return d + (b3(x * 2.1 + 5, y * 2.1, z * 2.1) - .5) * .035; };
  return { F, roc, coussin, sup: () => sup, o, n };
}
// Les formes des affleurements : trois barres, trois blocs
const AFFL = [{ L: 1.55, W: .72, H: .60, n: 4 }, { L: 1.75, W: .62, H: .44, n: 3, pas: .7 }, { L: 1.25, W: .85, H: .80, n: 5, recul: .13 }, { L: .95, W: .78, H: .72, n: 3, jeu: .16 }, { L: .82, W: .70, H: .50, n: 2, use: .05 }, { L: 1.00, W: .72, H: .95, n: 4, recul: .07 }].map((F) => ({ bas: .9, ...F }));
// Le maille : h taille de case ; c couleur ; ao tiré du volume lui-même ; collet : la neige du sol qui remonte contre lui
function poser(k, R, h, { c = [.180, .176, .168], neige = true, collet = 0, bas = R.F.bas ?? .9 } = {}) {
  const { L, W, H, neige: hn = .14 } = R.F, m = .30, { roc, o } = R;
  filet(k, roc, [-L - m, -bas, -W - m], [L + m, H + .16, W + m], h, K.ROCK, (p, g) => { let a = 1; for (const [t, w] of [[.07, .30], [.18, .34], [.40, .36]]) a -= w * (1 - clamp(roc(p[0] + g[0] * t, p[1] + g[1] * t, p[2] + g[2] * t) / t)); const f = .80 + .45 * b3(p[0] * 1.7 + o[0], p[1] * 4.3 + o[1], p[2] * 1.7 + o[2]); return [c[0] * f, c[1] * f, c[2] * f, a]; });
  if (neige && hn) filet(k, R.coussin, [-L - m, -.35, -W - m], [L + m, H + .16 + hn * 2, W + m], h * 1.25, K.SNOW, (p) => { R.coussin(...p); return [clamp(p[1] - R.sup(), .015, 1), 0, 0]; }, (p) => roc(...p) < -.03);
  if (collet) { const bord = (a) => { const x = Math.cos(a), z = Math.sin(a); let q = L + m; while (q > .1 && roc(x * q, .03, z * q) > 0) q -= .04; return q; }, N = h < .09 ? 34 : 14, T = Array.from({ length: N }, (_, i) => bord(-i / N * TAU)), G = T.map((v, i) => (T[(i + N - 1) % N] + 2 * v + T[(i + 1) % N]) / 4);
    k.surf(N, h < .09 ? 6 : 3, (u, v) => { const a = -u * TAU, i = u * N * .99999, j = Math.floor(i), b = lerp(G[j % N], G[(j + 1) % N], i - j), ca = Math.cos(a), sa = Math.sin(a), q = v < .3 ? b * lerp(.7, 1, v / .3) : b + (v - .3) / .7 * (.34 + .30 * fbm(ca + o[0], sa, 2, 6)); return [ca * q, collet * (1 - v) ** 1.6 * (.4 + 1.2 * fbm(ca * 1.5 + o[1], sa * 1.5, 2, 8)), sa * q]; }, (u, v) => [0, 1, v, K.SNOW], K.SNOW, null, true, 8e-3); }
  return k;
}

// ---------------------------------------------------------------- matière commune
function noiseTex() { // tuile périodique 256² : r fbm large, g fbm fin, b veines étirées, a grain
  const n = 256, d = new Uint8Array(n * n * 4), per = (fx, fy, s) => (u, v) => { const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y); let p = x - i, q = y - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const h = (a, b) => hash2(((a % fx) + fx) % fx, ((b % fy) + fy) % fy, s); return lerp(lerp(h(i, j), h(i + 1, j), p), lerp(h(i, j + 1), h(i + 1, j + 1), p), q); };
  const sum = (L) => (u, v) => { let r = 0, t = 0; for (const [f, w] of L) { r += f(u, v) * w; t += w; } return r / t; }, ch = [sum([[per(5, 5, 1), 1], [per(11, 11, 2), .6], [per(23, 23, 3), .35], [per(51, 51, 4), .2]]), sum([[per(19, 19, 5), 1], [per(43, 43, 6), .7], [per(97, 97, 7), .5]]), sum([[per(23, 2, 8), 1], [per(61, 3, 9), .8], [per(127, 7, 10), .6]]), per(128, 128, 11)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) d[(j * n + i) * 4 + c] = 255 * clamp((ch[c]((i + .5) / n, (j + .5) / n) - .5) * 1.5 + .5);
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export const VS = /* glsl */`${HEAD}
attribute vec4 aC; varying vec3 vP, vN, vL, vM; varying vec4 vC; varying vec2 vUv; varying float vS, vG, vSun, vFa, vH;
#ifdef USE_INSTANCING
attribute vec4 aI;                                                   // altitude de la neige au centre, date de fondu, pente du sol
#endif
void main(){
  mat4 M=modelMatrix; vS=0.; vFa=1.; vH=9.; float sc=1.;
#ifdef USE_INSTANCING
  vFa=fadeT(aI.y); if(vFa<=0.){ gl_Position=vec4(0.,0.,-2.,1.); return; }
  M=M*instanceMatrix; vS=fract(sin(dot(instanceMatrix[3].xz,vec2(12.9898,78.233)))*4375.5453); sc=length(M[1].xyz);
#endif
  vC=aC; vUv=uv; vec3 p=position; float y0=M[3].y+(M*vec4(p,0.)).y; vG=clamp(snowLeft(y0),0.,1.);
  bool neige=abs(aC.a-.375)<.03; if(neige) p.y-=aC.r*(1.-sqrt(vG));   // neige posée : aC.r = épaisseur, elle s'affaisse en fondant
  vL=p*sc; vM=normal; vP=(M*vec4(p,1.)).xyz; vN=normalize(mat3(M)*(normal/vec3(dot(M[0],M[0]),dot(M[1],M[1]),dot(M[2],M[2])))); vSun=atmosSun(vP)*mix(.07,1.,landShade(vP.xz));
#ifdef USE_INSTANCING
  vec2 pl=vP.xz-M[3].xz; float sol=aI.x+dot(aI.zw,pl);
  if(neige&&aC.g>.5){ float ra=length(aI.zw); if(aI.x<M[3].y-90.||ra>.62){ gl_Position=vec4(0.,0.,-2.,1.); return; } vP.y=sol+p.y*sc*(.55+.9*clamp(dot(normalize(pl),-WIND),0.,1.))*smoothstep(.62,.30,ra)-.02*aC.b; vC.b=max(vC.b,smoothstep(.34,.62,ra)); vN=normalize(vN*vec3(1.,1.4,1.)-vec3(aI.z,0.,aI.w)); vH=9.; } // collet : posé sur la pente, plus haut sous le vent
  else vH=vP.y-sol;                                                  // hauteur au-dessus de la neige
#endif
  gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
}`;
// Vu du soleil : la neige posée s'affaisse de même, sinon elle se croit à l'ombre de sa pleine épaisseur
const CAST_VS = /* glsl */`${HEAD} attribute vec4 aC; void main(){ mat4 M=modelMatrix;
#ifdef USE_INSTANCING
  M=M*instanceMatrix;
#endif
  if(aC.g>.5&&abs(aC.a-.375)<.03){ gl_Position=vec4(0.,0.,-2.,1.); return; }
  vec3 p=position; if(abs(aC.a-.375)<.03) p.y-=aC.r*(1.-sqrt(clamp(snowLeft(M[3].y+(M*vec4(p,0.)).y),0.,1.))); gl_Position=projectionMatrix*viewMatrix*M*vec4(p,1.); }`;
export const castMat = new THREE.ShaderMaterial({ uniforms: propUniforms, vertexShader: CAST_VS, fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }', side: THREE.DoubleSide, colorWrite: false });
export const COMMON_FS = /* glsl */`${HEAD}
#ifndef FOGK
#define FOGK 1.
#endif
varying vec3 vP, vN, vL, vM; varying vec4 vC; varying vec2 vUv; varying float vS, vG, vSun, vFa, vH; uniform sampler2D uNoise;
vec4 tri(vec3 p, vec3 w){ return texture2D(uNoise,p.zy)*w.x+texture2D(uNoise,p.xz)*w.y+texture2D(uNoise,p.xy)*w.z; }
vec3 bump(vec3 n, float h, float k){ vec3 sx=dFdx(vP), sy=dFdy(vP), a=cross(sy,n), b=cross(n,sx); float d=dot(sx,a); vec3 g=sign(d)*(dFdx(h)*a+dFdy(h)*b); return normalize(abs(d)*n-k*g); }
float sunHere(){ vec3 g=normalize(vN); return vSun<.01?0.:vSun*castShadow(vP,g)*smoothstep(-.16,.04,dot(g,uSunDir)); }   // une lame mince ne prend pas le soleil par derrière
void done(vec3 alb, vec3 n, float ao, float spec, float gloss, float a){ vec3 V=normalize(uCam-vP), H=normalize(V+uSunDir); float su=sunHere(); vec3 c=propLit(alb,n,su,ao);
  c+=atmosDirect(su*spec)*pow(max(dot(n,H),0.),gloss)*step(0.,dot(n,uSunDir)); gl_FragColor=vec4(atmosApply(c,mix(uCam,vP,FOGK)),a);
`;
export const END_FS = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export const FS = COMMON_FS + END_FS + /* glsl */`
#ifdef CUTOUT
uniform sampler2D uMap;
#endif
void main(){
  int k=int(vC.a*8.+.5); float sd=vS, fa=fadeA(1.,vFa,gl_FragCoord.xy); if(fa<.03) discard;
  vec3 n=normalize(vN), alb=vC.rgb, w=pow(abs(normalize(vM)),vec3(4.)); w/=w.x+w.y+w.z; float ao=1., spec=0., gl=20., a=1., nz=.5, rec=1.;
#ifdef CUTOUT
  if(k>=6){ vec4 t=texture2D(uMap,vUv); if(k==7&&gl_FrontFacing) discard; float th=k==7?mix(1.05,.24,vG):.4; a=clamp((t.a-th)/max(fwidth(t.a),.04)+.5,0.,1.)*fa; if(a<.03) discard; alb=k==7?SNOW_ALB:mix(t.rgb*1.1,dot(t.rgb,vec3(.4,.4,.2))*vec3(2.5,1.5,.8),vC.g); ao=vC.r; done(alb,n,ao,0.,1.,a); return; }
#endif
  if(k==3){ vec4 t=texture2D(uNoise,vP.xz*.55)*.6+texture2D(uNoise,vP.zx*2.3)*.4; n=bump(n,t.r*.022,1.); alb=SNOW_ALB*(.83+.18*t.r)*mix(.90,1.,smoothstep(1150.,1350.,vP.y)); bool sol=vC.g>.5&&vC.g<.9; if(sol){ n=normalize(mix(normalize(vN),n,.5)); alb=SNOW_ALB*(.94+.06*t.r); } if(vC.g>.5) fa*=clamp(1.15-1.3*smoothstep(.45,1.,vC.b+.4*(t.r-.5))+(ign(gl_FragCoord.xy)-.5)*.22,0.,1.); if(fa<.03) discard; float ds=smoothstep(.1,-.5,n.y); n=normalize(vec3(n.x,max(n.y,.3),n.z)); alb*=1.-.14*ds; done(alb,n,sol?mix(.70,1.,smoothstep(0.,.45,vC.b)):vC.g>.5?mix(.55,1.,smoothstep(0.,.8,vC.b)):mix(.72,1.,smoothstep(-.02,.2,vH)),0.,1.,fa); return; } // clarté de la neige ventée du terrain ; sol (aC.g = .8) : une grande langue, qui doit se confondre avec lui
  vec3 q=vL+sd*13.7; vec4 A=tri(q*.42,w), B=tri(q*2.1+.37,w); nz=A.r;
  if(k==1){ vec4 g=texture2D(uNoise,vec2(vUv.x*1.1+sd,vUv.y*.35)), h=texture2D(uNoise,vec2(vUv.x*3.7,vUv.y*.9+sd)); float v=.55*g.b+.45*h.b; alb*=(.55+.9*v)*(.82+.36*A.r); float cr=smoothstep(.30,.22,h.b); alb*=1.-.6*cr; n=bump(n,v*.006,1.); alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.04,1.,.95),.35*A.g); }
  else if(k==2){ // calcaire : lits fins, patine ocre, coulures sombres, lichen ; vUv.x = part du ciel vue depuis ce creux
    vec4 D=tri(q*vec3(1.1,.11,1.1),w), E=texture2D(uNoise,vec2((q.x+q.z)*.09+sd,q.y*1.15)), G=tri(q*5.3+.7,w); float st=1.-w.y, li=.6*E.r+.4*E.g, e=.5*B.r+.5*G.g;
    alb*=.42+1.16*(.26*A.r+.34*e+.40*mix(.5,li,st)); alb=mix(alb,alb*vec3(1.28,1.05,.74),smoothstep(.44,.74,A.g*.6+E.r*.4)*.8); alb=mix(alb,alb*vec3(.36,.38,.42),smoothstep(.54,.74,D.r)*st*.6); alb=mix(alb,vec3(.27,.27,.24),smoothstep(.60,.80,B.r)*.30);
    alb=mix(alb,(.35*alb+.65*dot(alb,vec3(.3,.5,.2)))*vec3(1.66,1.70,1.76),smoothstep(150.,200.,vP.y)); // au-dessus des nuages, le même calcaire gris clair que la falaise
    n=bump(n,A.r*.030+B.r*.030+G.g*.012+li*.030*st,1.); ao=vUv.x*(.62+.42*smoothstep(.2,.6,e)); alb*=mix(1.,.70,smoothstep(.55,.2,vG)*.6); }
  else if(k==4){ vec4 g=texture2D(uNoise,vec2(vUv.x*4.+.05*A.r,vUv.y*.55+sd)); float v=.55*smoothstep(.30,.62,g.r)+.25*g.g+.3*B.g; alb*=(.36+1.05*v)*(.85+.3*A.g); n=bump(n,v*.030,1.); ao=.5+.55*v; } // écorce : crevasses dans le fil
  else if(k==5){ float r=length(vUv)+.05*(A.r-.5); alb*=.78+.3*sin(r*62.+B.r*2.)*(1.-.4*r)+.25*(B.r-.5); alb*=1.-.45*smoothstep(.86,.98,r); }
  else { alb*=.86+.28*A.r; spec=.25; rec=.6; }
  // Neige accrochée aux faces tournées vers le ciel ; le seuil monte avec la fonte
  float s=smoothstep(0.,.12,normalize(vN).y*rec+(A.r-.5)*.55+(B.r-.5)*.25-mix(1.25,.52,vG)); alb=mix(alb,SNOW_ALB,s); n=normalize(mix(n,vec3(0.,1.,0.),s*.35)); ao=mix(ao,1.,s*.8);
  float gv=smoothstep(1500.,1670.,vP.y)*smoothstep(.15,.7,dot(normalize(vN).xz,WIND)*.95+(B.r-.5)*1.3+(A.r-.5)*.6)*step(s,.99); alb=mix(alb,SNOW_ALB*.93,gv*.92); n=normalize(mix(n,normalize(vN),gv*.4)); ao=mix(ao,1.,gv*.6); // givre des crêtes, face au vent
  // Pied : la neige remonte contre l'objet, l'ombre s'y accumule
  float ap=smoothstep(.05,-.03,vH-(A.r-.45)*.22-(B.r-.5)*.06); ao*=mix(.5,1.,smoothstep(-.02,.26,vH)); alb=mix(alb,SNOW_ALB,ap); ao=mix(ao,.86,ap); n=normalize(mix(n,vec3(0.,1.,0.),ap*.7));
  done(alb,n,ao,spec*(1.-s),gl,fa);
}`;

// ---------------------------------------------------------------- voiture : un vieux break ; tôles en boîtes arrondies puis galbées, détails dessinés par distance signée
const CAR = { a: 1.32, b: -1.25, voie: .690, R: .295 };         // essieux, demi-voie, rayon des roues
// Boîte aux arêtes arrondies, assez subdivisée pour être galbée ensuite par W(x, y, z)
function coque(k, lo, hi, n, r, W, c, g) {
  const T = [0, 1, 2].map((i) => { const a = lo[i], b = hi[i], L = [a, a + r * .12, a + r * .42, a + r]; for (let j = 1; j < n[i]; j++) L.push(lerp(a + r, b - r, j / n[i])); L.push(b - r, b - r * .42, b - r * .12, b); return L; }), at = (L, t) => { const x = t * (L.length - 1), j = clamp(Math.floor(x), 0, L.length - 2); return L[j] + (L[j + 1] - L[j]) * (x - j); };
  for (let f = 0; f < 6; f++) { const A = f >> 1, B = (A + 1) % 3, C = (A + 2) % 3, s = f & 1; k.surf(T[B].length - 1, T[C].length - 1, (u, v) => { const q = [0, 0, 0]; q[A] = s ? hi[A] : lo[A]; q[B] = at(T[B], u); q[C] = at(T[C], v); const i = q.map((x, m) => clamp(x, lo[m] + r, hi[m] - r)), d = q.map((x, m) => x - i[m]), l = Math.hypot(...d) || 1; return W(i[0] + d[0] / l * r, i[1] + d[1] / l * r, i[2] + d[2] / l * r); }, c, g, null, !s, 1e-3); }
}
function carBody(k, col) { // x = avant, y = haut, z = droite ; 4,25 u de long, 1,45 de haut
  const capot = (x, z) => .955 - .135 * smooth(.7, 2.25, x) - .035 * (z / .8) ** 2 - .05 * smooth(1.7, 2.2, x) ** 2, toit = (x, z) => 1.432 - .028 * (z / .6) ** 2 - .013 * (x + .75) ** 2;
  coque(k, [-2.13, .235, -.835], [2.13, .955, .835], [32, 7, 10], .055, (x, y, z) => { const av = smooth(1.0, 2.13, x), ar = smooth(-1.3, -2.13, x), h = smooth(.50, .955, y); y += (capot(x, z) - .955) * h * (x > 0 ? 1 : 0); const w = (1 - .115 * av ** 1.6 - .055 * ar) * (1 - .055 * smooth(.70, .97, y) - .085 * smooth(.48, .22, y)); x += -(av ** 3) * (.15 * (z / .8) ** 2 + .13 * (y - .45)) + ar ** 3 * (.07 * (z / .8) ** 2 - .02 * (y - .5)); return [x, y, z * w]; }, col, 0);
  coque(k, [-2.0, .88, -.765], [1, 1.43, .765], [24, 6, 10], .075, (x, y, z) => { const t = (y - .88) / .55, e = (x + 2) / 3, Z = z * (1 - .195 * t ** 1.15), av = smooth(.55, 1, e); return [lerp(lerp(-2.055, -1.83, t), lerp(1.02, .13, t), e) - .12 * av * (z / .72) ** 2 + .04 * smooth(.15, 0, e) * (z / .72) ** 2, y + (toit(x, z) - 1.43) * smooth(.5, 1, t), Z]; }, col, 1);
  return { toit, capot };
}
const CAR_FS = COMMON_FS + END_FS + /* glsl */`
uniform mat3 uCar;                                                   // du monde vers la voiture
float bx(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float ln(float d, float w){ float f=fwidth(d); return (1.-smoothstep(w-f*.5,w+f,abs(d)))*min(1.,1.6*w/f); }   // plus fin que le pixel : il pâlit au lieu de grossir
float on(float d){ float f=fwidth(d); return 1.-smoothstep(-f*.7,f*.7,d); }
float vit(vec2 s){ return max(max(max(bx(s-vec2(-.50,1.155),vec2(1.45,.175),.03),dot(s-vec2(.71,.985),vec2(.489,.872))),dot(s-vec2(-1.885,.985),vec2(-.935,.354))),max(.032-abs(s.x+.17),.036-abs(s.x+1.04))); }   // glaces latérales, entre les montants
void main(){
  int k=int(vC.a*8.+.5); vec3 n=normalize(vN), m=normalize(vM), p=vL, alb=vC.rgb, w=pow(abs(m),vec3(4.)); w/=w.x+w.y+w.z; vec4 A=tri(p*.6+.13,w), B=tri(p*2.6,w), G=tri(p*7.,w);
  if(k==3){ vec4 t=texture2D(uNoise,p.xz*.45), u=texture2D(uNoise,p.zx*1.7); n=bump(n,t.r*.05+u.r*.012,1.); done(SNOW_ALB*(.88+.12*t.r),n,mix(.62,1.,smoothstep(.0,.05,vC.r)),0.,1.,1.); return; }
  float glass=0., dark=0., ao=1., spec=.35, gl=50., mir=.07, lv=0.; vec2 s=p.xy; float arch=min(length(s-vec2(${CAR.a.toFixed(3)},.285)),length(s-vec2(${CAR.b.toFixed(3)},.285)))-.352, givre=0.;
  if(k==0&&arch<0.&&abs(p.z)>.45&&p.y<.70) discard;                    // passages de roue ouverts dans la tôle
  if(k<=1&&!gl_FrontFacing){ gl_FragColor=vec4(atmosApply(vec3(0.),vP),1.); return; }
  if(k<=1){
    float side=smoothstep(.42,.6,abs(m.z)), fr=smoothstep(.22,.4,m.x)*step(.0,p.x), re=smoothstep(.45,.65,-m.x)*step(p.x,-1.5), t=1.-.195*clamp((p.y-.88)/.55,0.,1.);
    // Vitres, joints de caoutchouc
    float dv=vit(s), dp=bx(vec2(p.z/t,p.y-1.165),vec2(.675,.185),.05), dl=bx(vec2(p.z/t,p.y-1.175),vec2(.615,.150),.05), cab=step(.93,p.y);
    glass=max(on(dv)*side,max(on(dp)*fr,on(dl)*re))*cab*float(k); float trim=max(on(dv-.016)*side,max(on(dp-.018)*fr,on(dl-.018)*re))*cab*float(k);
    float bord=side>.5?-dv:fr>.5?-dp:-dl; bord=max(bord,0.);
    // Givre : épais sur les bords, en fougères vers le milieu ; les essuie-glaces ont ouvert deux éventails
    vec2 e=vec2(p.z,(p.y-.965)*1.85); float net=min(length(e-vec2(-.52,0.)),length(e-vec2(.06,0.)))-.53; net=max(net,.10-min(length(e-vec2(-.52,0.)),length(e-vec2(.06,0.))));
    givre=(.30+.70*smoothstep(.25,.75,G.g*.6+B.b*.4))*smoothstep(.12,1.05,.55*A.r+.45*B.r-bord*3.4+.30+.35*fr+.22*re)*(1.-.88*fr*smoothstep(.03,-.03,net+.04*(B.r-.5)));
    // Bas de caisse et baguettes en plastique, joints des portes, poignées
    float bas=on(p.y-.335+.02*A.r), bag=on(abs(p.y-.60)-.026)*side*step(.02,arch)*step(abs(p.x),1.98); dark=max(trim,max(bas,bag));
    float dj=max(ln(p.x-.79+.06*smoothstep(.55,.3,p.y),.004)*step(p.y,.955),max(ln(p.x+.17,.004)*(1.-cab),ln(p.x+1.02-.32*smoothstep(.75,.30,p.y),.004)*step(p.y,.955)))*side*step(.335,p.y)*step(.0,arch);
    dj=max(dj,ln(p.y-.335,.004)*side); dj=max(dj,ln(bx(vec2(p.z,p.y-.90),vec2(.70,.46),.08),.005)*re*step(.47,p.y)); dj=max(dj,ln(abs(p.z)-.715+.045*p.x,.005)*step(.95,p.x)*step(.6,m.y)*float(1-k)); dj=max(dj,ln(p.x-1.98,.005)*step(.6,m.y)*float(1-k));
    float hd=on(min(bx(s-vec2(-.06,.845),vec2(.075,.013),.012),bx(s-vec2(-.92,.845),vec2(.075,.013),.012)))*side;
    // Face avant : phares rectangulaires, clignotants d'angle, calandre, plaque ; arrière : feux d'angle, plaque
    vec2 f=vec2(abs(p.z),p.y); float face=smoothstep(.18,.34,m.x)*step(1.55,p.x), ta=max(smoothstep(.3,.5,-m.x),side*step(p.x,-1.985))*step(p.x,-1.9); face*=float(1-k);
    float cal=on(bx(vec2(p.z,p.y-.665),vec2(.355,.048),.02))*face, ph=bx(f-vec2(.545,.665),vec2(.165,.060),.022), lamp=on(ph)*face, cli=on(bx(vec2(p.x-1.885,p.y-.665),vec2(.075,.052),.02))*step(.60,abs(p.z))*step(1.6,p.x)*float(1-k)*(1.-lamp);
    dark=max(dark,max(cal,on(ph-.012)*face)); alb=mix(alb,vec3(.024,.025,.027)*(.8+.5*B.g),dark); alb=mix(alb,vec3(.10),cal*smoothstep(.62,.75,abs(fract(p.y*62.)-.5)*2.));
    vec2 op=(f-vec2(.52,.665))*vec2(1.,1.5); alb=mix(alb,mix(vec3(.30,.32,.34),vec3(.62,.65,.68),smoothstep(.02,.0,abs(length(op)-.055)))*(.72+.4*fract(p.z*46.)),lamp); alb=mix(alb,vec3(.36,.13,.016),cli);
    float fe=on(bx(vec2(abs(p.z)-.70,p.y-.80),vec2(.085,.135),.02))*ta; alb=mix(alb,p.y>.875?vec3(.24,.075,.01):p.y<.735?vec3(.30,.29,.28):vec3(.17,.006,.007),fe); lv=max(lamp,max(cli,fe)); alb=mix(alb,vec3(.40,.40,.37),on(bx(vec2(p.z,p.y-.60),vec2(.255,.052),.008))*re*float(1-k)); alb=mix(alb,vec3(.02),hd);
    alb*=1.-.88*dj; alb*=1.-.55*smoothstep(.022,.0,abs(arch-.012))*side*step(p.y,.66); ao=mix(1.,.35,smoothstep(.50,.22,p.y)*side); mir=mix(mix(.07,.03,dark),.085,lv);
  } else if(k==2){ vec2 r=vec2(length(vUv),atan(vUv.y,vUv.x)); float rim=on(r.x-.69), q=(fract(r.y/6.2831853*9.)-.5)*r.x*.70; alb=mix(vec3(.020),vec3(.155,.158,.16),rim); alb=mix(alb,vec3(.006),on(bx(vec2(q,r.x-.45),vec2(.062,.115),.05))*rim); alb*=mix(1.,.45+.55*smoothstep(.0,.06,abs(r.x-.66)),rim); alb=mix(alb,vec3(.07),on(r.x-.15)); mir=.03*rim; ao=.62; spec=.10;
    alb=mix(alb,SNOW_ALB*.80,smoothstep(.46,.80,A.r*.35+B.r*.4+G.r*.25+.24*smoothstep(.45,.70,r.x)*rim-.10)*.80); }   // neige tassée dans la jante
  else { mir=.035; spec=.2; alb*=.8+.5*B.g; }
  vec3 V=normalize(uCam-vP); float Fv=pow(1.-max(dot(V,n),0.),5.), vu=0.;
  if(glass>0.){ // à travers : l'habitacle sombre, et le jour par les glaces d'en face
    vec3 d=-(uCar*V); float dz=abs(m.z)>.5?(-sign(p.z)*.66-p.z)/d.z:(sign(d.z)*.66-p.z)/d.z; vec3 q=p+d*max(dz,0.); vu=step(0.,dz)*smoothstep(.02,-.02,vit(q.xy))*step(q.y,1.36);
    float si=0.; for(int i=0;i<2;i++){ float zc=i==0?.34:-.34, tt=(zc-p.z)/d.z; vec2 h=(p+d*tt).xy; if(tt>0.) si=max(si,smoothstep(.02,-.02,min(min(bx(h-vec2(.06,.84),vec2(.07,.27),.06),bx(h-vec2(.05,1.18),vec2(.045,.075),.04)),bx(h-vec2(-.80,.82),vec2(.07,.25),.06)))); }
    alb=mix(alb,mix(vec3(.012,.013,.014),vec3(.045,.044,.042),si),glass); vu*=(1.-si)*glass; mir=mix(mir,.075,glass); spec=mix(spec,.6,glass); }
  // Boue et sel projetés derrière les roues et sur les bas de caisse
  float wd=min(length(s-vec2(${(CAR.a - .42).toFixed(2)},.34)),length(s-vec2(${(CAR.b - .42).toFixed(2)},.34))), sa=smoothstep(.22,1.02,B.r*.22+A.r*.18+G.g*.20+.72*smoothstep(.92,.22,p.y)+.26*smoothstep(.55,.10,wd)+.22*smoothstep(-1.8,-2.1,p.x)-.18)*(k==2?.60:1.)*(1.-glass);
  alb=mix(alb,mix(vec3(.105,.088,.070),vec3(.33,.325,.315),smoothstep(.40,1.0,p.y*.75+A.g*.45))*(.75+.5*G.g),sa*.92); alb=mix(alb,vec3(.40),(1.-glass)*(.05+.10*smoothstep(.4,.8,A.g))*(1.-lv*.6)); mir*=1.-.9*sa; spec*=1.-sa;
  givre*=glass*mix(.25,1.,vG); alb=mix(alb,SNOW_ALB*.62,givre*.80); mir*=1.-.8*givre; vu*=1.-.8*givre; spec*=1.-givre;
  // Neige sur ce qui regarde le ciel, et en congère au pied des glaces
  float sn=smoothstep(0.,.10,n.y*.95+(A.r-.5)*.5+(B.r-.5)*.25-mix(1.3,k>3?.60:.74,sqrt(vG))); sn=max(sn,max(glass,dark)*float(k==1)*smoothstep(.03,-.01,p.y-.955-(A.r-.30)*.16-.05*step(.3,m.x))*vG); alb=mix(alb,SNOW_ALB*.95,sn); mir*=1.-sn; Fv*=1.-sn; vu*=1.-sn; n=normalize(mix(n,vec3(0.,1.,0.),sn*.3)); ao=mix(ao,1.,sn*.7);
  vec3 R=reflect(-V,n); float az=atan(R.z,R.x)*1.6, li=.12+.20*texture2D(uNoise,vec2(az*.35,.3)).r+.14*texture2D(uNoise,vec2(az*1.9,.7)).g; vec3 ciel=atmosSky(normalize(vec3(R.x,max(R.y,.03),R.z))), sk=ciel*mix(.30,1.,smoothstep(li-.05,li+.05,R.y)); // le ciel gris au-dessus de la lisière
  float Fr=mir+(1.-mir)*Fv*step(.03,mir)*.65, su=sunHere(); vec3 c=propLit(alb,n,su,ao);  if(vu>.01) c+=atmosSky(normalize(vec3(-V.x,.12,-V.z)))*vu*.30; c=mix(c,sk,clamp(Fr,0.,1.)); vec3 H=normalize(V+uSunDir); c+=atmosDirect(su*spec*(1.-sn))*pow(max(dot(n,H),0.),gl); gl_FragColor=vec4(atmosApply(c,vP),1.);
${END_FS}`;

// ---------------------------------------------------------------- panneau : pictogrammes gravés, aucun mot. Au doigt, chaque case porte le dessin du bouton à l'écran au lieu de la touche
function pictoTexture(aniso) {
  const W = 1536, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  const L = (pts, w = 24) => { g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }, C = (x, y, r, fill = true, w = 16) => { g.beginPath(); g.arc(x, y, r, 0, TAU); if (fill) g.fill(); else { g.lineWidth = w; g.stroke(); } };
  const head = (x, y, a, s = 40) => { g.beginPath(); g.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.lineTo(x + Math.cos(a + 2.4) * s, y + Math.sin(a + 2.4) * s); g.lineTo(x + Math.cos(a - 2.4) * s, y + Math.sin(a - 2.4) * s); g.closePath(); g.fill(); };
  const key = (x, y, w, h, f, d) => { g.lineWidth = 14; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 22); g.stroke(); if (!TACTILE) return f(x, y); g.fill(); g.save(); g.translate(x - 66, y - 66); g.scale(5.5, 5.5); g.lineWidth = 3.6; g.strokeStyle = '#000'; g.stroke(new Path2D(DESSINS[d])); g.restore(); }, arrow = (a) => (x, y) => { const c = Math.cos(a), s = Math.sin(a); L([[x - c * 46, y - s * 46], [x + c * 8, y + s * 8]], 27); head(x + c * 14, y + s * 14, a, 44); };
  // Gauche / droite : trace en lacets qui monte
  g.save(); g.translate(14, 16); key(160, 92, 156, 148, arrow(Math.PI), 'gauche'); key(338, 92, 156, 148, arrow(0), 'droite'); L([[56, 456], [420, 400], [96, 330], [400, 268], [236, 214]], 30); head(216, 206, -2.75, 48); C(56, 456, 25); g.restore();
  // Skieur : pieds en (0, 0)
  const skier = (x, y, k, hd, sh, hip, kn, kn2, f2, hand, hand2, tip, tip2) => { g.save(); g.translate(x, y); g.scale(k, k); C(hd[0], hd[1], 33); L([sh, hip], 50); L([hip, kn, [0, 0]], 31); L([hip, kn2, f2], 31); L([sh, hand[0], hand[1]], 24); if (hand2) L([sh, hand2[0], hand2[1]], 24); L([hand[1], tip], 12); if (tip2) L([hand2[1], tip2], 12); g.restore(); };
  // Haut : grand pas penché vers l'avant, traits de vitesse
  g.save(); g.translate(520, 16); key(98, 92, 156, 148, arrow(-Math.PI / 2), 'haut'); skier(338, 446, 1.2, [70, -290], [30, -238], [-28, -140], [34, -84], [-92, -78], [-150, -14], [[84, -190], [130, -216]], [[-40, -190], [-92, -150]], [70, -4], [-190, -10]); L([[300, 464], [470, 464]], 20); L([[120, 464], [226, 464]], 20); for (const [a, b, y] of [[24, 150, 226], [4, 116, 288], [30, 122, 350]]) L([[a, y], [b, y]], 17); g.restore();
  // Bas : arrêt, penché sur les bâtons, souffle
  g.save(); g.translate(1026, 16); key(98, 92, 156, 148, arrow(Math.PI / 2), 'souffle'); skier(236, 446, 1.2, [104, -226], [62, -204], [-40, -168], [-10, -84], [-50, -80], [-34, 0], [[84, -150], [120, -186]], null, [128, 2]); L([[110, 464], [400, 464]], 20); for (const r of [46, 84, 122]) { g.lineWidth = 14; g.beginPath(); g.arc(374, 172, r, -.95, .15); g.stroke(); } g.restore();
  // Barre d'espace : conversion, les skis font demi-tour
  g.save(); g.translate(14, 524); if (TACTILE) key(456, 82, 156, 148, null, 'conversion'); else key(370, 78, 560, 124, (x, y) => L([[x - 120, y - 18], [x - 120, y + 20], [x + 120, y + 20], [x + 120, y - 18]], 20));
  const ski = (x, y, l, d) => { L([[x - d * l / 2, y], [x + d * l * .4, y]], 28); g.lineWidth = 28; g.beginPath(); g.moveTo(x + d * l * .4, y); g.quadraticCurveTo(x + d * l * .5, y, x + d * l * .55, y - 18); g.stroke(); C(x - d * l * .04, y, 27); };
  ski(290, 398, 450, 1); ski(258, 456, 450, 1); ski(300, 196, 450, -1); ski(332, 254, 450, -1); g.lineWidth = 27; g.beginPath(); g.arc(590, 326, 86, 1.35, -1.2, true); g.stroke(); head(598, 238, Math.PI + .1, 54); g.restore();
  // E : chaussure et ski séparés
  g.save(); g.translate(786, 524); key(104, 92, 156, 148, (x, y) => { L([[x + 28, y - 42], [x - 26, y - 42], [x - 26, y + 42], [x + 28, y + 42]], 21); L([[x - 26, y], [x + 16, y]], 21); }, 'ote');
  g.beginPath(); g.moveTo(312, 20); g.lineTo(438, 20); g.lineTo(448, 126); g.quadraticCurveTo(462, 162, 526, 176); g.quadraticCurveTo(592, 192, 592, 250); g.lineTo(312, 250); g.quadraticCurveTo(296, 250, 298, 226); g.closePath(); g.fill(); g.fillStyle = '#000'; for (const y of [70, 122]) g.fillRect(334, y, 116, 15); g.fillRect(312, 214, 280, 13); g.fillStyle = '#fff';
  L([[450, 316], [450, 362]], 24); head(450, 306, -Math.PI / 2, 40); head(450, 372, Math.PI / 2, 40); ski(420, 462, 590, 1); g.fillRect(350, 424, 150, 28); g.restore();
  // Filets entre les cases
  g.globalAlpha = .5; L([[508, 40], [508, 480]], 6); L([[1016, 40], [1016, 480]], 6); L([[40, 512], [1496, 512]], 6); L([[762, 544], [762, 984]], 6);
  const t = new THREE.CanvasTexture(cv); if (LEGER) t.format = THREE.RedFormat; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
const SIGN_FS = COMMON_FS + END_FS + /* glsl */`
uniform sampler2D uMap;
void main(){ vec3 n=normalize(vN); vec2 uv=vUv; vec4 g=texture2D(uNoise,vec2(uv.y*2.3,uv.x*.33)), h=texture2D(uNoise,vec2(uv.y*7.7+.3,uv.x*.9)), A=texture2D(uNoise,uv*1.3);
  float bd=uv.y*5., id=floor(bd), jt=abs(fract(bd)-.5), v=.5*g.b+.5*h.b; vec3 alb=mix(vec3(.30,.215,.13),vec3(.43,.33,.215),v)*(.88+.24*fract(sin(id*7.7)*43.7))*(.86+.28*A.r); float gap=smoothstep(.485,.497,jt); alb*=1.-.8*gap;
  float m=smoothstep(.35,.62,texture2D(uMap,uv).r), up=smoothstep(.35,.62,texture2D(uMap,uv+vec2(0.,.0042)).r); // gravure : fond brûlé, lèvre basse éclairée
  alb=mix(alb,vec3(.018,.012,.008),m*.95); alb*=1.+.45*max(up-m,0.); n=bump(n,v*.004,1.);
  float s=smoothstep(.0,.08,(A.r-.5)*.3+.05*vG-uv.y*3.2); alb=mix(alb,SNOW_ALB,s); done(alb,n,mix(.72,1.,smoothstep(1.,.86,uv.y)),0.,1.,1.); }`;

// ---------------------------------------------------------------- semis instancié : tri par distance, un à trois niveaux de détail
const HORS = 8;                                              // « niveau » d'un objet qui ne se dessine pas
class Scatter { // items : { v variante, m Matrix4, s taille, x, y, z, fs portée relative } ; o : { far, near [distances de changement de niveau, pour s = 1], cap, r rayon pour s = 1, cast, fonte : posé sur la neige, descend avec elle }
  constructor(ctx, group, geos, mat, items, o) {
    this.it = items; const n = items.length; this.d = new Float32Array(n * 16); items.forEach((e, i) => e.m.toArray(this.d, i * 16)); Object.assign(this, { near: [], cap: 700, r: 1 }, o); if (LEGER) { this.far *= .7; this.near = this.near.map((v) => v * .6); } this.snow = ctx.snow; this.hf = ctx.world.hf;
    this.lv = new Uint8Array(n); this.pv = new Uint8Array(n); this.t0 = new Float32Array(n); this.tk = new Uint32Array(n); this.g = new Float32Array(n * 3); this.s0 = new Float32Array(n); this.gt = new Float32Array(n).fill(-1e9); this.tick = 9; const q = {};
    items.forEach((e, i) => { this.hf.sample(e.x, e.z, q); this.g.set([q.y, q.gx, q.gz], i * 3); this.s0[i] = this.snow.surface(e.x, e.z); });
    this.sets = geos.map((l) => l.map((g) => { const c = Math.min(this.cap, n) || 1, me = new THREE.InstancedMesh(g, mat, c), ai = new THREE.InstancedBufferAttribute(new Float32Array(c * 4), 4); me.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ai.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aI', ai); me.count = 0; me.visible = false; me.frustumCulled = false; group.add(me); const e = { me, ai, c, n: 0 };
      if (this.cast && ctx.shadows) { let far = false; ctx.shadows.add(me, castMat, (cam, i) => { far = i > 1; }); me.onBeforeRender = (r, s, cam) => { me.count = far && cam.isOrthographicCamera ? 0 : e.n; }; } return e; })); // trop petits pour l'ombre lointaine
  }
  _emit(l, i, s) {
    const S = this.sets[l][this.it[i].v]; if (S.n >= S.c) return; const a = S.me.instanceMatrix.array, o = S.n * 16, b = S.ai.array, p = S.n++ * 4, e = this.it[i]; for (let k = 0; k < 16; k++) a[o + k] = this.d[i * 16 + k];
    const sf = this.snow.surface(e.x, e.z); if (this.fonte) a[o + 13] += Math.min(0, sf - this.s0[i]); b[p] = sf < .03 || e.nu ? this.g[i * 3] - 99 : this.g[i * 3] + sf; b[p + 1] = s; b[p + 2] = this.g[i * 3 + 1]; b[p + 3] = this.g[i * 3 + 2];
  }
  update(P, c, f, now, cut) { // c : caméra, f : ce qui doit rester visible. Un objet entre les deux, ou contre l'objectif, s'efface
    for (const l of this.sets) for (const e of l) e.n = 0; const { it, lv, pv, t0, tk, near } = this, tick = this.tick += cut ? 3 : 1, vx = f.x - c.x, vy = f.y - c.y, vz = f.z - c.z, L2 = vx * vx + vy * vy + vz * vz || 1;
    for (let i = 0; i < it.length; i++) {
      const e = it[i], dx = e.x - c.x, dz = e.z - c.z, F = this.far * (e.fs || 1), h2 = dx * dx + dz * dz; if (h2 > F * F * 1.1) continue;
      const dy = e.y - c.y, d2 = h2 + dy * dy, d = Math.sqrt(d2); let ok = true; const r = e.s * 1.5 + 2 + d * .07; for (let q = 0; q < 5 && ok; q++) { const n = P[q].normal; ok = n.x * e.x + n.y * e.y + n.z * e.z + P[q].constant > -r; } if (!ok) continue;
      const seen = tk[i] === tick - 1, was = seen ? lv[i] : 9, R = e.s * this.r, m = was === HORS ? .3 : 0; let l = 0; if (d > F * (m ? .94 : 1)) l = HORS; else while (l < near.length && d > near[l] * e.s * (was > l && was < HORS ? .94 : 1)) l++;
      if (d < R + 1.2 + m) l = HORS; else if (d2 < L2 * 1.3) { const t = (dx * vx + dy * vy + dz * vz) / L2; if (t > 0 && t < .97 && R > .22 && Math.hypot(dx - vx * t, dy - vy * t, dz - vz * t) < R * .8 + .3 * t + m) l = HORS; }
      if (!seen) { lv[i] = l; t0[i] = 0; } else if (l !== was) { pv[i] = was; lv[i] = l; t0[i] = now; } tk[i] = tick;
      const run = t0[i] > 0 && now - t0[i] < DISS; if (l < HORS) this._emit(l, i, run ? t0[i] : 0); if (run && pv[i] < HORS) this._emit(pv[i], i, -t0[i]);
    }
    for (const l of this.sets) for (const e of l) { const m = e.me.instanceMatrix; e.me.count = e.n; e.me.visible = e.n > 0; if (!e.n) continue; m.clearUpdateRanges(); m.addUpdateRange(0, e.n * 16); m.needsUpdate = true; e.ai.clearUpdateRanges(); e.ai.addUpdateRange(0, e.n * 4); e.ai.needsUpdate = true; }
  }
}

export class PropsView {
  constructor(ctx) {
    const t0 = performance.now(); this.ctx = ctx; this.w = ctx.world; this.hf = ctx.world.hf; this.snow = ctx.snow; this.forest = new Forest(ctx); const t1 = performance.now();
    this.group = new THREE.Group(); this.group.name = 'objets'; ctx.scene.add(this.forest.group, this.group); this.U = { ...propUniforms, uNoise: { value: noiseTex() } };
    this.mat = this._mat(FS, COVER); this.scatters = []; const mp = this._mat(FS, { defines: { FOGK: '.74' }, ...COVER }); this._poles((k) => this._cast(this._add(k.geo(), mp, 'piquets'))); for (const [f, nom] of [['_hole', 'trou'], ['_summit', 'sommet'], ['_sign', 'cadre']]) { const k = new Kit(); this[f](k); this._cast(this._add(k.geo(), this.mat, nom)); } this._car(); // un maillage par lieu : hors du champ, il ne coûte rien
    this._contacts(); this._deadwood(); this._rocks();
    this.M = new THREE.Matrix4(); this.F = new THREE.Frustum(); this.lp = new THREE.Vector3(1e9, 0, 0); this.lq = new THREE.Quaternion(); this.lf = this.la = 0; this.focus = new THREE.Vector3();
    console.info(`forêt ${(t1 - t0).toFixed(0)} ms, objets ${(performance.now() - t1).toFixed(0)} ms`);
  }
  _mat(fs, o = {}, u = {}) { return new THREE.ShaderMaterial({ uniforms: { ...this.U, ...u }, vertexShader: VS, fragmentShader: fs, ...o }); }
  _add(g, m, name) { const me = new THREE.Mesh(g, m); me.name = name; me.renderOrder = 1; this.group.add(me); return me; }
  _cast(me) { this.ctx.shadows?.add(me, castMat); return me; }
  y(x, z) { return this.hf.height(x, z); }
  top(x, z) { return this.hf.height(x, z) + this.snow.surface(x, z); }
  // Ombres de contact : nappes qui épousent le relief et multiplient la neige, fusionnées en un seul maillage
  _contact(x, z, rx, rz, yaw, k, n = 14) {
    const G = this.ct || (this.ct = { P: [], U: [], I: [] }), b = G.P.length / 3, c = Math.cos(yaw), s = Math.sin(yaw);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = i / n * 2 - 1, v = j / n * 2 - 1, X = x + c * u * rx + s * v * rz, Z = z - s * u * rx + c * v * rz; G.P.push(X, this.top(X, Z) + .035, Z); G.U.push(u, v, rx === rz ? -k : k); // k négatif : ombre ronde, serrée contre l'objet
      if (i < n && j < n) { const a = b + j * (n + 1) + i; G.I.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); } }
  }
  _contacts() {
    const g = new THREE.BufferGeometry(), G = this.ct; g.setAttribute('position', new THREE.Float32BufferAttribute(G.P, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(G.U, 3)); g.setIndex(G.I); this.ct = null;
    const m = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: 'attribute vec3 aU; varying vec3 vU, vP; void main(){ vU=aU; vP=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+normalize(cameraPosition-position)*.15,1.); }', fragmentShader: `${HEAD} varying vec3 vU, vP; void main(){ vec2 q=max(abs(vU.xy)-.45,0.)/.55; float a=vU.z<0.?pow(max(1.-length(vU.xy),0.),1.8):1.-smoothstep(0.,1.,length(q)); vec3 T=atmosApply(vec3(1.),vP)-atmosApply(vec3(0.),vP); gl_FragColor=vec4(vec3(1.-abs(vU.z)*a*T.g),1.); }`, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, side: THREE.DoubleSide });
    this._add(g, m, 'contact').renderOrder = .5; // après le terrain, avant les objets
  }

  _poles(pose) { // par paquets de six, pour n'envoyer que ceux du champ ; chaque piquet est unique : perche écorcée et fendue, tête trempée dans la peinture rouge, givre en plumes face au vent
    const wa = Math.atan2(WIND[1], WIND[0]); let k = new Kit();
    this.w.poles.forEach((p, i, L) => {
      const r = mulberry(900 + i * 13), y = this.top(p.x, p.z), m = M4(p.x, y, p.z, 0, (r() - .5) * .17, (r() - .5) * .17), R = .040 + .008 * r(), H = 1.72 + (r() - .5) * .16, o = r() * 30, cut = .36 + .06 * r();
      const rad = (a, h) => R * (1.10 - .22 * h / H) * (1 + .20 * (fbm(Math.cos(a) * 1.3 + o, Math.sin(a) * 1.3 + h * 1.6, 2, 3) - .5)), bord = (a) => H - cut + .010 * Math.sin(a * 3 + o) + .022 * (fbm(Math.cos(a) * 2 + o, Math.sin(a) * 2, 2, 4) - .5);
      const fut = (y0, y1, nv, c, e) => k.at(m).surf(14, nv, (u, v) => { const a = -u * TAU, h = lerp(y0(a), y1(a), v), q = rad(a, h) + e; return [Math.cos(a) * q, h, Math.sin(a) * q]; }, c, K.WOOD, (u, v) => [u, v * 2.2]);
      fut(() => -.45, bord, 14, (u, v) => { const f = .75 + .5 * fbm(u * 7 + o, v * 9, 3, 6); return [.150 * f, .118 * f, .088 * f]; }, 0);
      fut(bord, () => H, 8, (u, v) => { const f = .72 + .45 * fbm(u * 6 + o, v * 4, 3, 6); return [.44 * f, .040 * f, .026 * f]; }, .0025);
      k.surf(14, 2, (u, v) => { const a = -u * TAU, q = rad(a, H) * (1 - v * .998) + .0025; return [Math.cos(a) * q, H + .006 * v + .02 * (1 - v) * Math.cos(a - o), Math.sin(a) * q]; }, [.30, .15, .10], K.CUT, (u, v) => [(1 - v) * Math.cos(u * TAU), (1 - v) * Math.sin(u * TAU)]);
      // Givre : des plumes qui poussent contre le vent, plus longues vers le haut
      k.surf(9, 46, (u, v) => { const d = (u - .5) * 2, a = wa + d * 1.05, t = v ** .85, h = lerp(.22, H + .015, t), pl = .5 + .5 * Math.sin(h * 46 + 5 * fbm(h * 5 + o, d, 2, 8) + d * 1.4), e = smooth(1, .15, Math.abs(d) + .5 * (fbm(d * 2 + o, h * 9, 2, 8) - .5)) * smooth(0, .35, v + .25 * (fbm(d * 3, o, 2, 2) - .5)) * smooth(1, .985, v), q = rad(a, h) * .93 + e * (.010 + (.012 + .055 * t) * (.35 + .65 * pl) * (.4 + 1.2 * fbm(h * 4 + o, d, 2, 5))); return [Math.cos(a) * q, h - .02 * e * pl, Math.sin(a) * q]; }, [.0, 0, 0], K.SNOW, null, false, 3e-3);
      this._mound(k, p.x, p.z, .44 + .15 * r(), .09, o); this._contact(p.x, p.z, .22, .22, 0, .42, 5); if (i % 6 === 5 || i === L.length - 1) { pose(k); k = new Kit(); }
    });
  }
  _mound(k, x, z, R, h, o, sx = 1) { // la neige du sol au pied d'un objet : un creux contre lui, un bourrelet, puis elle se perd
    k.at(M4()).surf(22, 8, (u, v) => { const a = -u * TAU, c = Math.cos(a), s = Math.sin(a), q = R * v * (1 + .5 * (fbm(c + o, s, 2, 2) - .5)), X = x + c * q * sx, Z = z + s * q, f = .4 + .6 * smooth(-1, 1, c * -WIND[0] + s * -WIND[1]); return [X, this.top(X, Z) + .008 + h * (.15 + smooth(.12, .4, v)) * (1 - v) ** 1.3 * 1.7 * f * (.6 + .8 * fbm(X * 3, Z * 3, 2, 4)) - .02 * v ** 4, Z]; }, (u, v) => [0, 1, v, K.SNOW], K.SNOW, null, true, 8e-3);
  }

  _hole(k) {
    const h = this.w.hole, p = this.w.holePole, y = this.top(p.x, p.z), g = [.15, .158, .168], r = mulberry(77);
    this._contact(p.x, p.z, .3, .3, 0, .3, 5); k.at(M4(p.x, y, p.z, .4, .035, -.05)).lathe(18, 16, (t) => t < .94 ? [.056, -.5 + t / .94 * 2.69] : [.056 * Math.sqrt(Math.max(0, 1 - ((t - .94) / .06) ** 2)) + .0005, 2.19 + .025 * (t - .94) / .06], g, 0);
    for (const q of [.55, 1.95]) k.lathe(18, 4, (t) => [.060 + .005 * Math.sin(t * Math.PI), q + t * .05], [.10, .104, .11], 0);
    k.surf(14, 40, (u, v) => { const d = (u - .5) * 2, a = Math.atan2(WIND[1], WIND[0]) + d * 1.25, t = .16 + v * .84, e = smooth(1, .4, Math.abs(d) + .55 * (fbm(d * 2, t * 14, 3, 8) - .5)) * smooth(0, .3, v + .2 * (fbm(d * 4, 3, 2, 2) - .5)) * smooth(1, .985, v), q = .05 + e * (.02 + .10 * fbm(t * 13, d * 1.6, 3, 5) * t); return [Math.cos(a) * q, -.02 + t * 2.22, Math.sin(a) * q]; }, [0, 0, 0], K.SNOW, null, false, 4e-3);
    // Lèvre du trou : rayon où la paroi cesse d'être raide, par azimut
    const rim = (a) => { const c = Math.cos(a), s = Math.sin(a); let st = 0, sr = 3; for (let q = 1.8; q < 5.6; q += .15) { const d = this.y(h.x + c * (q + .2), h.z + s * (q + .2)) - this.y(h.x + c * (q - .2), h.z + s * (q - .2)); if (d > st) { st = d; sr = q; } } let q = sr; while (q < sr + 1.4 && this.y(h.x + c * (q + .2), h.z + s * (q + .2)) - this.y(h.x + c * (q - .2), h.z + s * (q - .2)) > .36) q += .1; return q; };
    const N = 72, tab = Array.from({ length: N }, (_, i) => rim(i / N * TAU)), sm = tab.map((_, i) => (tab[(i + N - 2) % N] + 2 * tab[(i + N - 1) % N] + 3 * tab[i] + 2 * tab[(i + 1) % N] + tab[(i + 2) % N]) / 9), R = (a) => { const u = ((a / TAU) % 1 + 1) % 1 * N, i = Math.floor(u), f = u - i; return lerp(sm[i % N], sm[(i + 1) % N], f); };
    // Corniche : le vent pose la neige au bord qui lui fait face ; une lame mince avance au-dessus du vide, cassée net par endroits
    const A0 = Math.atan2(WIND[1], WIND[0]), prof = [[1.25, -.07], [.85, .0], [.45, .030], [.08, .050], [-.30, .060], [-.62, .045], [-.80, .008], [-.79, -.028], [-.60, -.075], [-.30, -.14], [.05, -.21], [.55, -.28]];
    const cr = (t) => { const u = t * (prof.length - 1), i = Math.min(prof.length - 2, Math.floor(u)), f = u - i, P = (j) => prof[clamp(j, 0, prof.length - 1)], c = (q) => { const a = P(i - 1)[q], b = P(i)[q], d = P(i + 1)[q], e = P(i + 2)[q]; return .5 * (2 * b + (d - a) * f + (2 * a - 5 * b + 4 * d - e) * f * f + (3 * b - a - 3 * d + e) * f * f * f); }; return [c(0), c(1)]; };
    k.at(M4()).surf(110, 34, (u, v) => { const a = A0 + (u - .5) * 3.5, e = smooth(0, .34, u) * smooth(1, .66, u), n = fbm(Math.cos(a) * 3 + 4, Math.sin(a) * 3, 3, 6), br = fbm(a * 2.6 + 2, 1.7, 3, 9), amp = e * (.40 + .95 * n) * (1 - .8 * smooth(.42, .66, br)) + e * (.34 * (fbm(a * 9, 4.1, 3, 5) - .5) + .10 * (fbm(a * 37, 2.3, 2, 7) - .5)), [dr, dy] = cr(v), rr = R(a), q = rr + (dr > 0 ? dr * (.5 + .5 * e) : dr * amp) + .8 * (1 - e), c = Math.cos(a), s = Math.sin(a), X = h.x + c * q, Z = h.z + s * q, o = Math.max(q, rr + .12), yo = this.top(h.x + c * o, h.z + s * o); return [X, yo + (dy > 0 ? dy * amp : dy * (dr > 1 ? 1 : lerp(.45, 1, e))) - .30 * (1 - e) ** 1.5, Z]; }, [.05, 0, 0], K.SNOW, null, true, 3e-3);
    // Cailloux sur la lèvre exposée et au pied du poteau
    for (let i = 0; i < 17; i++) { const a = A0 + Math.PI + (r() - .5) * 3.4, q = R(a) + .10 + r() ** 1.5 * 1.1, X = h.x + Math.cos(a) * q, Z = h.z + Math.sin(a) * q, s = .11 + .24 * r() ** 2; const o = this.hf.sample(X, Z, {}); if (Math.hypot(o.gx, o.gz) > .5) continue; k.at(M4(X, o.y + this.snow.surface(X, Z) * .6, Z, 0, Math.atan(o.gz) * .8, -Math.atan(o.gx) * .8, s).multiply(M4(0, 0, 0, r() * 6))); poser(k, calcaire(300 + i, { L: 1.1, W: .8, H: .55, bas: .5, n: 2, jeu: .08, use: .07, neige: .12 }), s > .22 ? .14 : .22); }
    for (let i = 0; i < 4; i++) { const a = i * 1.7 + r(), X = p.x + Math.cos(a) * .24, Z = p.z + Math.sin(a) * .24, s = .13 + .07 * r(); k.at(M4(X, this.top(X, Z) - s * .04, Z, r() * 6, 0, .2, s)); poser(k, calcaire(340 + i, { L: 1.1, W: .8, H: .6, bas: .5, n: 1, jeu: .05, use: .08, neige: .10 }), .15); }
  }

  // Le sommet : la Vierge d'Andey sur son socle, la croix de fer un peu plus bas (places : world.vierge, world.croix), et la corniche
  _summit(k) {
    const V = this.w.vierge, { x, y, z } = V, ry = Math.PI / 2 - V.cap, rs = ry - V.tour, { l, bas, H } = SOCLE, mu = V.muret / 2, wa = Math.atan2(-WIND[1], -WIND[0]); this.summitAt = { x, y, z, yaw: ry };
    const S = vierge(), q = typeof S.matiere === 'function' ? S.matiere(this.U) : S.matiere, mat = q?.rendu || q || this._mat(FS), pose = (g, nom) => { const o = g.isObject3D ? g : new THREE.Mesh(g, mat); o.name = nom; o.position.set(x, y, z); o.rotation.y = ry; o.updateMatrixWorld(true); this.group.add(o); this._cast(o); return o; };
    this.statue = { proche: pose(S.proche, 'vierge'), loin: pose(S.loin, 'vierge de loin'), x, y: y + H * .6, z }; this.statue.loin.visible = false;
    const ca = Math.cos(rs), sa = Math.sin(rs), cx = x - ca * mu, cz = z + sa * mu; this._contact(cx, cz, l + mu + .75, l + .75, rs, .42, 18); this._contact(cx, cz, l + mu + .22, l + .22, rs, .5, 14);
    // La neige du sol remonte contre les pierres : une langue haute sous le vent, un creux face à lui ; en aval elle rattrape une part de la pente, les pierres du pied font le reste
    k.at(M4()).surf(120, 20, (u, v) => { const a = -u * TAU, c = Math.cos(a), q = Math.sin(a), bord = .03 + 1 / ((Math.abs(c) / (l + mu)) ** 7 + (Math.abs(q) / l) ** 7) ** (1 / 7), X = (d) => cx + ca * c * d + sa * q * d, Z = (d) => cz - sa * c * d + ca * q * d, dx = X(1) - cx, dz = Z(1) - cz, abri = .5 + .5 * Math.cos(Math.atan2(dz, dx) - wa), sol = this.top(X(bord), Z(bord)), trou = clamp(y - .10 - sol, 0, bas), n = fbm(c * 2.2 + 7, q * 2.2, 3, 19);
      const large = .4 + .7 * abri + 2.7 * trou + .8 * n, d = v < .1 ? bord * lerp(.80, 1, v / .1) : bord + (v - .1) / .9 * large, t = clamp((d - bord) / large), h = trou * .52 + .03 + .24 * abri * (.35 + 1.3 * n) + .06 * (fbm(c * 6, q * 6, 2, 3) - .5);
      return [X(d), this.top(X(d), Z(d)) + h * (1 - t) ** 1.9 * (1 - .25 * smooth(.10, 0, t)) + .22 * t * (1 - t) * (fbm(X(d) * 1.7, Z(d) * 1.7, 3, 8) - .5) - .03 * t ** 3, Z(d)]; }, (u, v) => [0, .8, v < .45 ? v * .93 : .42 + .58 * (v - .45) / .55, K.SNOW], K.SNOW, null, true, 6e-3);
    this._croix(k);
    // Corniche au bord de l'entaille, derrière la statue : une lame qui déborde du vide, du sud-ouest au nord
    const A = (u) => -4.25 + u * 2.45, NR = 40, raw = Array.from({ length: NR + 1 }, (_, i) => { const a = A(i / NR), ca = Math.cos(a), sa = Math.sin(a); let q = 1.9; while (q < 6.2 && this.y(x + ca * q, z + sa * q) - this.y(x + ca * (q + .4), z + sa * (q + .4)) < .40) q += .12; return q; });
    const ed = raw.map((_, i) => { let w = 0, t = 0; for (let j = -4; j <= 4; j++) { const p = 5 - Math.abs(j); w += p; t += p * raw[clamp(i + j, 0, NR)]; } return t / w; }), E = (u) => { const x = clamp(u, 0, 1) * NR, i = Math.min(NR - 1, Math.floor(x)); return lerp(ed[i], ed[i + 1], x - i); };
    const pc = [[-1.7, -.08], [-1.1, .02], [-.55, .10], [-.10, .18], [.25, .22], [.52, .19], [.66, .11], [.62, .04], [.42, -.05], [.15, -.20], [-.10, -.42], [-.25, -.75]];
    k.at(M4()).surf(220, 44, (u, v) => { const a = A(u), e = .75 * smooth(0, .42, u) * smooth(1, .74, u), t = v * (pc.length - 1), i = Math.min(pc.length - 2, Math.floor(t)), f = smooth(0, 1, t - i) * .4 + (t - i) * .6, dr = lerp(pc[i][0], pc[i + 1][0], f), dy = lerp(pc[i][1], pc[i + 1][1], f), n = fbm(a * 2.1 + 5, .7, 3, 12), b = fbm(a * 7.3, 2.9, 3, 4) - .5, m = e * (.35 + 1.25 * n + .5 * b), R0 = E(u), q = R0 + (dr > 0 ? dr * m * 1.35 : dr * clamp((R0 - .9) / 1.7, .55, 1)), ca = Math.cos(a), sa = Math.sin(a), o = Math.min(q, R0 + .06), X = x + ca * q, Z = z + sa * q, rd = .16 * e * smooth(0, .12, v) * smooth(.62, .45, v) * (fbm((X * WIND[0] + Z * WIND[1]) * 1.1, (Z * WIND[0] - X * WIND[1]) * 4.2, 4, 21) - .5); return [X, this.top(x + ca * o, z + sa * o) + rd + (dy > 0 ? dy * m * 1.5 : dy * (v < .3 ? 1 : lerp(.5, 1, e))) - .12 * (1 - e), Z]; }, [.05, 0, 0], K.SNOW, null, false, 3e-3);
  }
  // Croix de fer : un fût mince, deux bras finissant en boule, un fleuron en tête, quatre volutes forgées à la croisée
  _croix(k) {
    const C = this.w.croix, y = this.top(C.x, C.z), m = M4(C.x, y, C.z, Math.PI / 2 - C.cap, .018, -.012), g = [.27, .28, .292], H = C.h, h = H * .655, b = .56;   // bras : axe z ; elle regarde vers +x
    const tube = (n, p, r, e = 1) => k.at(m).surf(n, 7, (u, v) => { const o = p(u), w = p(Math.min(1, u + .01)), d = p(Math.max(0, u - .01)), tz = w[1] - d[1], ty = w[0] - d[0], l = Math.hypot(tz, ty) || 1, a = v * TAU; return [Math.cos(a) * r * e, o[0] - Math.sin(a) * r * tz / l, o[1] + Math.sin(a) * r * ty / l]; }, g, K.PLAIN, null, true);   // dans le plan de la croix : p(u) = [hauteur, travers] ; e l'aplatit
    const boule = (Y, Z, r, e = 1) => k.at(m).surf(12, 8, (u, v) => { const a = -u * TAU, t = v * Math.PI, q = Math.sin(t) * r; return [Math.cos(a) * q, Y - Math.cos(t) * r * e, Z + Math.sin(a) * q]; }, g, K.PLAIN);
    k.at(m.clone().multiply(M4(0, (H - .6) / 2, 0))).box(.042, H + .5, .042, .006, g, K.PLAIN); tube(12, (u) => [h, (u * 2 - 1) * b], .019); for (const e of [-1, 1]) { boule(h, e * (b + .012), .033); tube(3, (u) => [h, e * (b - .06 + .025 * u)], .026); }
    boule(H - .07, 0, .034, .8); boule(H + .005, 0, .026, 1.5); boule(H - .125, 0, .030, .45);
    // Volutes : quatre barres plates cintrées dans les angles, qui touchent le fût et le bras puis s'enroulent en crosse
    const L = .200, R = .182, vol = (u) => { const w = Math.abs(u); let a, b; if (w < .6) { const g = Math.PI * (1.25 + .25 * w / .6); a = L + R * Math.cos(g); b = L + R * Math.sin(g); } else { const t = (w - .6) / .4, g = Math.PI * (1.5 + 1.45 * t), q = .036 - .014 * t; a = L + q * Math.cos(g); b = L - R + .036 + q * Math.sin(g); } return u < 0 ? [a, b] : [b, a]; };
    for (const e of [-1, 1]) for (const f of [-1, 1]) tube(44, (u) => { const [p, q] = vol(u * 2 - 1); return [h + f * p, e * q]; }, .0085, 1.8);
    this._mound(k, C.x, C.z, .5, .08, 5); this._contact(C.x, C.z, .2, .2, 0, .3, 5);
  }

  _sign(k) {
    const s = this.w.start, d = this.w.onRoute(.1), fx = d.dx, fz = d.dz, x = s.x + fx * 2.2 - fz * 4.6, z = s.z + fz * 2.2 + fx * 4.6, cx = s.x - fx * 17, cz = s.z - fz * 17, yaw = Math.atan2(cx - x, cz - z) - .06, W = 3.5, H = 2.36, y = this.top(x, z) + .72 + H / 2;
    this.signAt = { x, y, z, yaw }; const at = (lx, ly, lz, rx = 0, rz = 0) => { const m = M4(x, y, z, yaw); return m.multiply(M4(lx, ly, lz, 0, rx, rz)); }, wood = [.17, .118, .075], c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const e of [-1, 1]) { const px = x + c * e * (W / 2 + .02), pz = z - sn * e * (W / 2 + .02), g = this.y(px, pz) - .3, h = y + H / 2 + .16 - g; k.at(M4(px, g + h / 2, pz, yaw)).box(.16, h, .16, .025, wood, K.WOOD); this._mound(k, px, pz, .62, .13, e * 3); this._contact(px, pz, .34, .34, 0, .42, 6); }
    k.at(at(0, 0, -.035)).box(W - .1, H, .05, .012, wood, K.WOOD); k.at(at(0, H / 2 + .05, .01)).box(W + .1, .10, .12, .02, wood, K.WOOD); k.at(at(0, -H / 2 - .04, .01)).box(W + .1, .10, .12, .02, wood, K.WOOD);
    // Petit toit à deux pans, neige dessus
    for (const e of [-1, 1]) { k.at(at(0, H / 2 + .31, e * .20, e * .62)).box(W + .56, .045, .56, .012, [.12, .085, .058], K.WOOD); }
    k.at(at(0, H / 2 + .31, 0)).surf(46, 18, (u, v) => { const d = v * 2 - 1, X = (u - .5) * (W + .52), e = Math.sqrt(smooth(0, .07, u) * smooth(1, .92, u)) * Math.sqrt(Math.max(0, 1 - Math.abs(d) ** 5)), zz = d * (.40 + .13 * (fbm(X * 1.3 + 2, d > 0 ? 3 : 8, 3, 7) - .3)), slope = .165 - Math.abs(zz) * .70 + .05 * Math.exp(-zz * zz * 90); return [X, slope + e * (.05 + .20 * fbm(X * 1.1 + 5, zz * 2, 3, 4) * (1 - .5 * d)) - .02, -zz, slope - .03]; }, [.17, 0, 0], K.SNOW, null, false, 4e-3);
    const pg = new Kit(); pg.at(at(0, 0, .002)).surf(1, 1, (u, v) => [(u - .5) * (W - .14), (v - .5) * H, 0], [1, 1, 1], 0); this._cast(this._add(pg.geo(), this._mat(SIGN_FS, { side: THREE.DoubleSide }, { uMap: { value: pictoTexture(this.ctx.renderer.capabilities.getMaxAnisotropy()) } }), 'panneau')); this._contact(x, z, W * .66, .85, yaw, .10);
  }

  _car() {
    const { x, z, yaw } = garee(this.w), fx = Math.cos(yaw), fz = -Math.sin(yaw), { a, b, voie: e0, R } = CAR, T = (a, b) => this.top(x + fx * a - fz * b, z + fz * a + fx * b), W = [T(a, -e0), T(a, e0), T(b, -e0), T(b, e0)];
    const pitch = Math.atan2((W[0] + W[1] - W[2] - W[3]) / 2, a - b), roll = Math.atan2((W[1] + W[3] - W[0] - W[2]) / 2, e0 * 2) * .8, y = (W[0] + W[1] + W[2] + W[3]) / 4 - .09, m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw)).multiply(new THREE.Matrix4().makeRotationZ(pitch)).multiply(new THREE.Matrix4().makeRotationX(-roll)); this.carAt = { x, y, z, yaw };
    const k = new Kit(), { toit, capot } = carBody(k, [.052, .080, .098]), blk = [.028, .029, .031], noir = [.004, .004, .004];
    for (const wx of [a, b]) for (const e of [-1, 1]) { // roues en retrait dans leur passage, garde-boue noir derrière
      k.at(M4(wx, .285, e * e0, wx > 0 ? .07 : 0, e > 0 ? Math.PI / 2 : -Math.PI / 2, 0)).surf(28, 14, (u, v) => { const g = -u * TAU, t = v * 2, q = v < .5 ? R * Math.min(1, .01 + 1.06 * t) : R, d = v < .5 ? .082 - .022 * smooth(.70, .52, t) * smooth(.0, .30, t) - .018 * smooth(.88, 1, t) - .010 * Math.exp(-(((t - .69) / .03) ** 2)) : .064 - (v - .5) * 2 * .15; return [Math.cos(g) * q, d, Math.sin(g) * q]; }, blk, 2, (u, v) => { const q = v < .5 ? Math.min(1, v * 2) : 1; return [Math.cos(u * TAU) * q, Math.sin(u * TAU) * q]; }, false, 4e-3);
      k.at(M4()).surf(16, 2, (u, v) => { const g = u * Math.PI; return [wx + Math.cos(g) * .354, .275 + Math.sin(g) * .354, e * lerp(.40, .72, v)]; }, noir, 4); k.surf(16, 2, (u, v) => { const g = u * TAU; return [wx + Math.cos(g) * .37 * v, Math.max(.24, .285 + Math.sin(g) * .37 * v), e * .50]; }, noir, 4); }
    const gal = (av) => (x, y, z) => [x - (av ? .19 : -.09) * (z / .8) ** 2 * smooth(.2, 1, Math.abs(z) / .8) * (av ? 1 : 1), y, z];
    k.at(M4()); coque(k, [2.00, .315, -.775], [2.185, .545, .775], [3, 4, 16], .05, gal(true), blk, 4); coque(k, [-2.215, .315, -.80], [-2.03, .545, .80], [3, 4, 16], .05, gal(false), blk, 4); coque(k, [2.175, .385, -.255], [2.195, .485, .255], [1, 2, 4], .006, (x, y, z) => [x - .02 * (z / .3) ** 2, y, z], [.36, .36, .33], 4); // pare-chocs, plaque vierge
    for (const e of [-1, 1]) { k.at(M4(.74, 1.02, e * .885, e * -.16)); coque(k, [-.05, -.062, -.085], [.045, .062, .085], [3, 3, 3], .035, (x, y, z) => [x * (1 - .25 * Math.abs(z) / .085), y, z], blk, 4); k.at(M4(.74, .985, e * .79)).box(.05, .03, .12, .012, blk, 4);
      k.at(M4()).surf(18, 4, (u, v) => { const t = u * TAU * .5, X = lerp(-1.70, -.02, u), g = v * TAU, Z = .555 - .02 * Math.cos((u - .5) * 2.2); return [X, toit(X, Z) + .012 + .034 * Math.min(1, Math.sin(t) * 6) + Math.sin(g) * .011, e * (Z + Math.cos(g) * .011)]; }, blk, 4); // galerie
      k.at(M4(.98, .966, e > 0 ? .06 : -.52, 0, 0, 0)).surf(8, 5, (u, v) => { const g = v * TAU, q = .008 * (1 - .5 * u); return [-u * .10 + Math.sin(g) * q, .012 + u * .055 + Math.sin(g) * q, u * .46 + Math.cos(g) * q]; }, noir, 4); } // essuie-glaces au repos
    k.at(M4(.02, 1.42, .50, 0, 0, .9)).lathe(5, 2, (t) => [.0035, t * .42], blk, 4);
    // Neige : un matelas épais et rond sur le toit, qui coule un peu sur le pare-brise ; un autre, plus mince, sur le capot et contre la vitre
    const matelas = (nu, nv, x0, x1, zw, base, ep, s) => k.at(M4()).surf(nu, nv, (u, v) => { let U = u * 2 - 1, V = v * 2 - 1; U = Math.sign(U) * (1 - (1 - Math.abs(U)) ** 1.7); V = Math.sign(V) * (1 - (1 - Math.abs(V)) ** 1.7); const b = .035 * (fbm(U * 3 + s, V * 3, 2, 33) - .5) * 2, X = lerp(x0, x1, U * .5 + .5) + b * V * V, Z = V * zw(X) * (1 + b * .6), d = Math.max(Math.abs(U), Math.abs(V), (Math.abs(U) ** 7 + Math.abs(V) ** 7) ** (1 / 7) * .985), t = clamp((1 - d) / .14), e = Math.sqrt(1 - (1 - t) ** 2), h = ep * (.50 + .95 * fbm(X * 1.1 + s, Z * 1.3, 2, 5)) * (.86 + .22 * fbm(X * 3.7, Z * 3.9 + s, 2, 6)); const B = base(X, Z); return [X, B - .03 * (1 - e) + e * h, Z, B - .03]; }, (u, v) => { const d = Math.min(u, 1 - u, v, 1 - v); return [.004 + .13 * smooth(0, .22, d), 0, 0, 3]; }, 3, null, true, 3e-3);
    matelas(34, 22, -1.87, .27, (X) => .605 - .02 * ((X + .8) / 1.1) ** 2, (X, Z) => toit(X, Z) - .012 - .62 * Math.max(0, X - .10), .165, 3); matelas(22, 22, .90, 1.90, (X) => .735 - .085 * smooth(1.1, 2.0, X), (X, Z) => capot(X, Z) - .014 + .50 * Math.max(0, 1.02 - X), .105, 11);
    const me = this._add(k.geo(), this._mat(CAR_FS, { side: THREE.DoubleSide }, { uCar: { value: new THREE.Matrix3().setFromMatrix4(m).transpose() } }), 'voiture'); me.applyMatrix4(m); this._cast(me); this._contact(x, z, 2.65, 1.30, yaw, .60); this._contact(x, z, 2.35, .98, yaw, .92, 10);   // ses ornières : TerrainView._vierge
  }

  _deadwood() {
    const w = this.w, r = mulberry(5150), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), S = new THREE.Vector3(), o = {}, clear = (x, z, d) => !w.treeNear(x, z, d) && !w.occupe(x, z, d);
    const spot = (smin, smax, dmin, dmax) => { const p = w.onRoute(lerp(smin, smax, r())), d = (r() < .5 ? -1 : 1) * lerp(dmin, dmax, r()); return [p.x - p.dz * d, p.z + p.dx * d]; };
    const place = (x, z, y, s, tilt, yaw, v, fs) => { this.hf.sample(x, z, o); nrm.set(-o.gx * tilt, 1, -o.gz * tilt).normalize(); q.setFromUnitVectors(up, nrm).multiply(q2.setFromAxisAngle(up, yaw)); return { v, x, y, z, s, fs, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, S.set(s, s, s)) }; };
    // Souches : pied évasé en racines, coupe claire, chapeau de neige
    const stump = (seed, hi) => { const k = new Kit(), R = mulberry(seed), h = .42 + .9 * R() ** 1.4, o = R() * 20, pt = .10 + .16 * R(), rad = (a, t) => { const c = Math.cos(a), s = Math.sin(a); return .44 * (1 + .55 * (fbm(c * 1.3 + o, s * 1.3, 3, 2) - .5)) * (1.12 - .22 * t) + .30 * smooth(.85, 0, t) ** 2.2 * (.30 + 1.5 * Math.abs(Math.sin(a * 2.5 + o)) ** 2) + .02 * Math.sin(a * 11 + o * 3); }, top = (a, q) => { const x = q * Math.cos(a - o); return h * (1 + .16 * x) + pt * smooth(-.05, .05, x - .12) * (.7 + .6 * fbm(q * Math.sin(a - o) * 5 + o, x * 2, 2, 6)) + .02 * q * Math.sin(a * 5 + o); };
      k.surf(hi ? 34 : 14, hi ? 10 : 4, (u, v) => { const a = -u * TAU, q = rad(a, v); return [Math.cos(a) * q, lerp(-.6, top(a, 1), v), Math.sin(a) * q]; }, [.115, .092, .072], K.BARK, (u, v) => [u * 2, v]);
      k.surf(hi ? 34 : 14, hi ? 7 : 3, (u, v) => { const a = -u * TAU, q = rad(a, 1) * (1 - v * .998); return [Math.cos(a) * q, top(a, 1 - v), Math.sin(a) * q]; }, [.30, .215, .13], K.CUT, (u, v) => [(1 - v) * Math.cos(u * TAU), (1 - v) * Math.sin(u * TAU)]);
      // Chapeau : un champignon de neige bosselé, plus large que la coupe, roulé dessous
      const hc = .15 + .15 * R(), dx = (R() - .5) * .16, dz = (R() - .5) * .16; k.surf(hi ? 30 : 14, hi ? 12 : 6, (u, v) => { const a = -u * TAU, w = v * 1.9, c = Math.cos(a), s = Math.sin(a), n = fbm(c * .9 + o, s * .9 + w * .5, 2, 14), q = .44 * (1 + .55 * (fbm(c * 1.3 + o, s * 1.3, 1, 2) - .5)) * (.98 + .22 * n) * Math.sin(w), X = c * q + dx * Math.cos(w), Z = s * q + dz * Math.cos(w), b = top(a, Math.min(1, v * 1.4)); return [X, b + .015 + (Math.sqrt(Math.max(0, 1 - v ** 3.2)) * 1.25 - .25 * v ** 5) * hc * (.72 + .55 * fbm(X * 1.5 + o, Z * 1.5, 2, 4)), Z, b]; }, [.4, 0, 0], K.SNOW, null, true, 6e-3);
      k.surf(hi ? 26 : 12, 4, (u, v) => { const a = -u * TAU, q = rad(a, .45) * lerp(.7, 1.9 + .6 * fbm(Math.cos(a) + o, Math.sin(a), 2, 6), v); return [Math.cos(a) * q, .30 * (1 - v) ** 1.5 * (.3 + 1.3 * fbm(Math.cos(a) * 1.4 + o, Math.sin(a) * 1.4, 2, 8)), Math.sin(a) * q]; }, (u, v) => [0, 1, v, K.SNOW], K.SNOW, null, true, 8e-3); return k.geo(); };
    const its = []; for (let i = 0; i < 1600 && its.length < 70; i++) { const [x, z] = spot(20, 700, 2.4, 34); if (w.canopy(x, z) < 6 || !clear(x, z, .9)) continue; const s = .24 + .42 * r() ** 1.6; its.push(place(x, z, this.y(x, z) + this.snow.surface(x, z) * .5 - .10 * s, s, .4, r() * 6.28, i % 4, 1)); }
    const mat = this.scatMat = this._mat(FS, COVER); this.scatters.push(new Scatter(this.ctx, this.group, [[1, 2, 3, 4].map((s) => stump(s, true)), [1, 2, 3, 4].map((s) => stump(s, false))], mat, its, { far: 88, near: [60], cap: 90, cast: true }));
    // Troncs couchés en travers de la pente, à demi pris : la neige se moule dessus d'un seul tenant et remonte contre leurs flancs (longueur 1 = 1 u, couché selon x)
    const log = (seed, n) => { const k = new Kit(), R = mulberry(seed), o = R() * 20, ax = (t) => .014 * Math.sin(t * 2.6 + o), ra = (t) => .036 * (1.15 - .5 * t), hi = n > 20, casse = (t, a) => t < .5 ? -.02 * fbm(Math.cos(a) * 2 + o, Math.sin(a) * 2, 2, 6) : .045 * fbm(Math.cos(a) * 3 + o, Math.sin(a) * 3, 2, 7);
      k.surf(n, hi ? 14 : 8, (u, v) => { const a = v * TAU, q = ra(u) * (1 + .34 * (fbm(u * 9 + o, Math.cos(a) * 1.2, 3, 3) - .5) + .30 * smooth(.10, 0, u) * Math.abs(Math.sin(a * 2.5 + o))); return [u - .5 + casse(u, a) * smooth(.12, 0, Math.min(u, 1 - u)), Math.sin(a) * q + ax(u) * .2, Math.cos(a) * q + ax(u)]; }, [.098, .082, .069], K.BARK, (u, v) => [v, u * 3], true);
      for (const t of [0, 1]) k.surf(hi ? 14 : 8, 2, (u, v) => { const a = u * TAU, q = ra(t) * (1 - v * .998); return [t - .5 + casse(t, a) * (1 - .6 * v), Math.sin(a) * q + ax(t) * .2, Math.cos(a) * q + ax(t)]; }, [.150, .118, .086], K.CUT, (u, v) => [(1 - v) * Math.cos(u * TAU), (1 - v) * Math.sin(u * TAU)], !t);
      k.surf(n, hi ? 10 : 5, (u, v) => { const d = v * 2 - 1, q = ra(u), e = smooth(0, .035, u) * smooth(1, .96, u) * (.30 + .70 * smooth(.30, .50, fbm(u * 5 + o, 7, 3, 16))), a = d * (1.05 + .35 * e), z = Math.sin(a) * q * 1.02, b = ax(u) * .2 + Math.cos(a) * q; return [u - .5, b - .002 + e * .034 * Math.sqrt(Math.max(0, 1 - d * d)) * (.55 + .7 * fbm(u * 7 + o, 3, 3, 6)), ax(u) + z, b - .003]; }, [.06, 0, 0], K.SNOW, null, true);
      for (const e of [-1, 1]) k.surf(n, hi ? 6 : 3, (u, v) => { const f = smooth(0, .08, u) * smooth(1, .92, u), h = .020 + .028 * fbm(u * 4 + o, e * 3, 3, 26); return [(u - .5) * 1.04, f * h * (1 - v) ** 1.7, ax(u) + e * (ra(u) * .55 + v * (.045 + .05 * fbm(u * 6 + o, e, 2, 27)))]; }, (u, v) => [0, 1, Math.max(v, smooth(.10, 0, Math.min(u, 1 - u))), K.SNOW], K.SNOW, null, e > 0, 4e-3);
      if (hi) for (let i = 0; i < 6; i++) { const t = .12 + .76 * R(), a = .2 + R() * 2.7, l = .015 + .055 * R() ** 2; k.surf(5, 2, (u, v) => { const b = u * TAU, q = .006 * (1 - .6 * v); return [t - .5 + Math.cos(b) * q + v * l * .4, ax(t) * .2 + Math.sin(a) * (ra(t) + v * l) + Math.sin(b) * q * Math.cos(a), ax(t) + Math.cos(a) * (ra(t) + v * l) - Math.sin(b) * q * Math.sin(a)]; }, [.075, .06, .05], K.BARK); } return k.geo(); };
    const lg = []; for (let i = 0; i < 1500 && lg.length < 60; i++) {
      const [x, z] = spot(30, 460, 4.5, 36); if (w.canopy(x, z) < 5) continue; this.hf.sample(x, z, o); const l = 3 + 3.4 * r(), a = Math.atan2(-o.gx, o.gz) + (r() - .5) * .7, dx = Math.cos(a) * l / 2, dz = Math.sin(a) * l / 2; let ok = true; for (let t = -1; t <= 1.01; t += .25) ok = ok && clear(x + dx * t, z + dz * t, .35) && w.nearRoute(x + dx * t, z + dz * t).d > 3.4; if (!ok) continue;
      const y0 = this.y(x - dx, z - dz), y1 = this.y(x + dx, z + dz), sf = this.snow.surface(x, z); if (Math.abs((y0 + y1) / 2 - this.y(x, z)) > .16) continue; const X = new THREE.Vector3(2 * dx, y1 - y0 - l * .035 * r(), 2 * dz).normalize(), Z = new THREE.Vector3().crossVectors(X, up).normalize(), Y = new THREE.Vector3().crossVectors(Z, X), y = (y0 + y1 + 2 * this.y(x, z)) / 4 + sf * .95 + l * (.004 + .010 * r());
      lg.push({ v: i % 2, x, y, z, s: l * .6, m: new THREE.Matrix4().makeBasis(X.multiplyScalar(l), Y.multiplyScalar(l * .85), Z.multiplyScalar(l)).setPosition(x, y, z) });
    }
    this.scatters.push(new Scatter(this.ctx, this.group, [[log(7, 44), log(8, 44)], [log(7, 14), log(8, 14)]], mat, lg, { far: 112, near: [9], cap: 60, r: .7, cast: true, fonte: true }));
    // Branches cassées : rameaux d'épicéa et bois mort, à moitié pris dans la neige
    const bough = (seed) => { const G = new Geo(), R = mulberry(seed); frond(G, -.5, .10, 0, 0, 1, .5, .10, .30, .15, 0, .75, R, 0); if (R() < .6) frond(G, -.35, .09, .05, .8, .55, .34, .1, .25, .1, 0, .75, R, 0); const g = new THREE.BufferGeometry(), C = [], sec = .25 + .75 * R(); for (let i = 0; i < G.X.length; i += 4) C.push(G.X[i], sec, 0, (G.X[i + 1] > .75 ? K.FLAKE : K.LEAF) / 8); g.setAttribute('position', new THREE.Float32BufferAttribute(G.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.U, 2)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 4)); g.setIndex(G.I); return g; };
    const stick = (seed) => { const k = new Kit(), R = mulberry(seed), tw = (x, y, z, a, l, q, lv) => { const o = R() * 9, f = (u) => [x + Math.cos(a) * l * u + .05 * l * Math.sin(u * 5 + o) * Math.sin(a), y + .04 * l * Math.sin(u * 4 + o), z + Math.sin(a) * l * u - .05 * l * Math.sin(u * 5 + o) * Math.cos(a)]; k.surf(7, 5, (u, v) => { const c = f(u), b = v * TAU, e = q * (1 - .75 * u); return [c[0] - Math.sin(a) * Math.cos(b) * e, c[1] + Math.sin(b) * e, c[2] + Math.cos(a) * Math.cos(b) * e]; }, [.125, .10, .082], K.BARK, (u, v) => [v, u * 2], true); if (lv < 2) for (let i = 1; i < 4; i++) { const c = f(i / 4 + .1 * R()); tw(c[0], c[1], c[2], a + (i % 2 ? .8 : -.7) * (.7 + .6 * R()), l * (.5 - .08 * i), q * .5, lv + 1); } }; tw(-.5, .05, 0, 0, 1, .022, 0); return k.geo(); };
    const br = []; for (let i = 0; i < 5000 && br.length < 230; i++) { const [x, z] = spot(20, 760, 1.3, 26), t = w.treeNear(x, z, 2.6); if (!t || t.h < 4.5 || w.occupe(x, z, .8) || lg.some((g) => Math.hypot(g.x - x, g.z - z) < g.s * .9 + .8)) continue; const v = t?.conifer && r() < .75 ? (r() * 3 | 0) : 3 + (r() * 2 | 0), s = v < 3 ? .5 + .7 * r() : .6 + 1.1 * r(); br.push(place(x, z, this.top(x, z) - .055 * s - .01, s, 1, r() * 6.28, v, 1)); }
    this.scatters.push(new Scatter(this.ctx, this.group, [[bough(1), bough(2), bough(3), stick(4), stick(5)]], this._mat(FS, { defines: { CUTOUT: 1 }, side: THREE.DoubleSide, ...COVER }, { uMap: { value: this.forest.maps[0] } }), br, { far: 48, cap: 90, r: .6, fonte: true }));
  }

  // Rochers : ils sortent là où la neige du jeu est trop mince pour les couvrir (mêmes cartes que la physique). Les plus grandes trouées reçoivent d'abord les plus gros
  // affleurements, couchés dans la courbe de niveau et tous dans le même pendage ; les cailloux garnissent ensuite chaque endroit où les semelles s'abîment
  _rocks() {
    const w = this.w, sn = this.snow, r = mulberry(8080), o = {}, e = {}, C = SNOW.cell, W = SNOW.w, N = W * SNOW.h, up = new THREE.Vector3(0, 1, 0), bn = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), V = new THREE.Vector3(), M = (x, y, z, s, e = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s * e, s, s));
    const loin = (x, z) => Math.hypot(x - w.start.x, z - w.start.z) < 9 || Math.hypot(x - w.summit.x, z - w.summit.z) < 4.6 || Math.hypot(x - w.vierge.x, z - w.vierge.z) < 4 || Math.hypot(x - w.hole.x, z - w.hole.z) < w.hole.r + 2.9 || !!w.occupe(x, z, 1.4), X = (k) => SNOW.x0 + (k % W + .5) * C, Z = (k) => SNOW.z0 + ((k / W | 0) + .5) * C;
    // Distance à la trace, en gros : elle écarte d'emblée ce qui est loin
    const WG = W + 7 >> 3, dg = new Float32Array(WG * (SNOW.h + 7 >> 3)).fill(-1), gd = (k) => { const g = ((k / W | 0) >> 3) * WG + (k % W >> 3); if (dg[g] < 0) dg[g] = w.nearRoute(SNOW.x0 + ((k % W >> 3) * 8 + 4) * C, SNOW.z0 + (((k / W | 0) >> 3) * 8 + 4) * C).d; return dg[g] - 6 * C; };
    // Part de roche nue par case, puis son étendue autour
    const nu = new Float32Array(N), L = []; for (let k = 0; k < N; k++) { const R = sn.rock[k]; if (R > .42) nu[k] = Math.max(smooth(.30, .03, sn.depth[k]), smooth(.85, 1.1, Math.sqrt(1 / sn.ny[k] ** 2 - 1))) * smooth(.42, .56, R); }
    for (let k = W * 2; k < N - W * 2; k++) { if (nu[k] < .4) continue; let m = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) m += nu[k + j * W + i]; L.push([k, m / 25, m / 25 + .16 * hash2(k, 3)]); } L.sort((a, b) => b[2] - a[2]);
    const gros = [], grille = new Map(), cle = (x, z) => (x / 6 | 0) * 4096 + (z / 6 | 0);
    for (const [k, m] of L) {
      if (hash2(k, 7) > .10 && gd(k) > 46) continue; const x = X(k) + (r() - .5) * C, z = Z(k) + (r() - .5) * C; if (loin(x, z)) continue; const d = w.nearRoute(x, z).d; if (d > 46 && hash2(k, 7) > (d > 260 ? .03 : .10)) continue; if (fbm(x / 11, z / 11, 2, 63) < .52 - .25 * m) continue; w.hf.sample(x, z, o); const sl = Math.hypot(o.gx, o.gz); if (sl > 1.5) continue;
      const et = 1 + .75 * smooth(.35, .8, sl) * r(), s = Math.min((.34 + 1.25 * m) * (.75 + .55 * r()) * (1 + .35 * smooth(.5, .9, sl)), d < 2.6 ? .20 : d < 5 ? .42 : d < 9 ? .75 : 1.7); if (s < .24) continue;
      const v = sl > .5 ? (r() * 3.4 | 0) : m > .45 ? (r() * 5 | 0) : 2 + (r() * 4 | 0), F = AFFL[v], a = Math.atan2(-o.gx, o.gz) + (r() - .5) * .7, ca = Math.cos(a), sa = Math.sin(a), l = F.L * s * et, l2 = F.W * s; let ok = true; const c = cle(x + 4096, z + 4096); // a : la courbe de niveau
      for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) for (const p of grille.get(c + i * 4096 + j) || []) { const dx = x - p.x, dz = z - p.z, u = (dx * ca + dz * sa) / (.72 * (l + p.l)), t = (dz * ca - dx * sa) / (1.45 * (l2 + p.l2)); if (u * u + t * t < 1) { ok = false; break; } } if (!ok) continue;
      bn.set(.10 + .16 * (fbm(x / 170, z / 170, 2, 61) - .5), 1, -.13 + .16 * (fbm(x / 170, z / 170, 2, 62) - .5)).normalize(); q.setFromUnitVectors(up, bn).multiply(q2.setFromAxisAngle(up, -a + (r() < .5 ? Math.PI : 0)));
      const y0 = w.hf.height(x, z) + sn.surface(x, z) * .5; let y = y0 - (.02 + .20 * r() + .30 * smooth(.35, .9, sl)) * s, vide = 0; for (let i = 0; i < 8; i++) { V.set(Math.cos(i * .785) * F.L * .9 * et, -.8 * F.bas, Math.sin(i * .785) * F.W * .9).multiplyScalar(s).applyQuaternion(q); vide = Math.max(vide, y + V.y - w.hf.height(x + V.x, z + V.z)); }
      y -= vide; if (vide > .7 * s || y + F.H * s < y0 + .12 * s) continue; const p = { v, x, y, z, s, l, l2, fs: clamp(s * 1.6, .3, 1), m: M(x, y, z, s, et), nu: false }; for (let i = 0; i < 4; i++) { const dx = [1.3, -1.3, 0, 0][i] * l, dz = [0, 0, 1.3, -1.3][i] * l; if (Math.abs(w.hf.height(x + dx, z + dz) - w.hf.height(x, z) - o.gx * dx - o.gz * dz) > .10 + .20 * s) p.nu = true; } // terrain cassé : pas de collet, il serait à plat dans le vide
      gros.push(p); (grille.get(c) || grille.set(c, []).get(c)).push(p);
    }
    // Cailloux et pierres à demi pris : trois essais par case mince, posés seulement là où la physique dit « cailloux »
    const menus = []; for (let k = 0; k < N; k++) { if (sn.rock[k] < .40 || sn.depth[k] > .16 || gd(k) > 44) continue; if (w.nearRoute(X(k), Z(k)).d > 44) continue; for (let i = 0; i < 3; i++) {
      const x = X(k) + (r() - .5) * C, z = Z(k) + (r() - .5) * C; sn.sample(x, z, e); if (e.eff > .055 || e.rock < .45 || loin(x, z)) continue; w.hf.sample(x, z, o); const s = .08 + .30 * r() ** 2; bn.set(-o.gx * .8 + (r() - .5) * .5, 1, -o.gz * .8 + (r() - .5) * .5).normalize(); q.setFromUnitVectors(up, bn).multiply(q2.setFromAxisAngle(up, r() * TAU)); menus.push({ v: r() * 4 | 0, x, y: o.y + e.eff * .3 - .10 * s, z, s, fs: clamp(s * 5, .35, 1), m: M(x, o.y - .10 * s, z, s) }); } }
    this.rockCount = [gros.length, menus.length]; const R = AFFL.map((F, i) => calcaire(60 + i * 7, F)), mk = (h) => R.map((q) => poser(new Kit(), q, h, { collet: .13 }).geo());
    this.scatters.push(new Scatter(this.ctx, this.group, [mk(.068), mk(.14), mk(.27), mk(.46)], this.scatMat, gros, { far: 240, near: [10, 24, 50], cap: 500, r: 1.2, cast: true }));
    const P = [0, 1, 2, 3].map((i) => calcaire(90 + i, { L: 1 + .3 * (i & 1), W: .8, H: .55 + .1 * i, bas: .5, n: 1 + (i & 1), jeu: .06, use: .10, neige: .10 })), pk = (h) => P.map((q) => poser(new Kit(), q, h, { neige: h < .2 }).geo());
    this.scatters.push(new Scatter(this.ctx, this.group, [pk(.17), pk(.36)], this.scatMat, menus, { far: 75, near: [28], cap: 500, cast: true }));
  }

  update(dt, game, camera, time) {
    propClock(game.clock); const p = game.player, c = camera.position, now = time + 1, d = c.distanceToSquared(this.lp); this.focus.set(p.x, p.y + 1, p.z); this.forest.update(camera, time, this.focus);
    if (d > .16 || Math.abs(this.lq.dot(camera.quaternion)) < .9996 || Math.abs(camera.fov - this.lf) > 2 || camera.aspect !== this.la) { this.lp.copy(c); this.lq.copy(camera.quaternion); this.lf = camera.fov; this.la = camera.aspect; const P = this.F.setFromProjectionMatrix(this.M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).planes; for (const s of this.scatters) s.update(P, c, this.focus, now, d > 64); }
    // La Vierge : détail plein à moins de 25 m, comptés à champ normal (au téléobjectif elle est plus près qu'il n'y paraît)
    const V = this.statue; if (V) { const l = Math.hypot(V.x - c.x, V.y - c.y, V.z - c.z) * Math.tan(camera.fov * Math.PI / 360) / .43, pres = l < (V.proche.visible ? 26 : 24); V.proche.visible = pres; V.loin.visible = !pres; }
  }
  reset() { this.forest.reset(); this.lp.x = 1e9; }
}
