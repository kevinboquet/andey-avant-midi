// Analyse statique du relief, faite une fois à la construction des données.
// Produit une carte RGBA sur la grille de neige : R cailloux, G ruisseau, B vent (0 abri, 128 neutre, 255 pelé), A creux/bosse.
import { SNOW, toAlt, toX, toZ } from '../core/constants.js';
import { clamp, fbm, smooth, vnoise } from '../core/noise.js';

function blur(a, w, h, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), n = 2 * r + 1;
  for (let j = 0; j < h; j++) { let s = 0; for (let i = -r; i <= r; i++) s += a[j * w + clamp(i, 0, w - 1)]; for (let i = 0; i < w; i++) { t[j * w + i] = s / n; s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)]; } }
  for (let i = 0; i < w; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[clamp(j, 0, h - 1) * w + i]; for (let j = 0; j < h; j++) { o[j * w + i] = s / n; s += t[Math.min(h - 1, j + r + 1) * w + i] - t[Math.max(0, j - r) * w + i]; } }
  return o;
}

export function analyze(hf) {
  const { w, h, cell, x0, z0 } = SNOW, n = w * h, y = new Float32Array(n), slope = new Float32Array(n), o = {};
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { hf.sample(x0 + (i + .5) * cell, z0 + (j + .5) * cell, o); y[j * w + i] = o.y; slope[j * w + i] = Math.atan(Math.hypot(o.gx, o.gz)) * 57.29578; }
  const b1 = blur(blur(y, w, h, 4), w, h, 4), b2 = blur(blur(y, w, h, 20), w, h, 20);
  // Abri au vent d'ouest-nord-ouest (indice de Winstral)
  const wind = new Float32Array(n), dx = -.94, dz = -.34;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; let m = -1;
    for (let s = 2; s <= 46; s = s * 1.45 + 1) { const a = i + dx * s, b = j + dz * s; if (a < 0 || b < 0 || a >= w || b >= h) break; m = Math.max(m, (y[(b | 0) * w + (a | 0)] - y[k]) / (s * cell)); }
    wind[k] = clamp(.5 - m * 1.15 + (y[k] - b2[k]) * .045, 0, 1);
  }
  // Ruissellement D8 : priority-flood simplifié (remplissage par balayages), puis accumulation triée
  // Un léger bruit casse les lignes droites à 45° que D8 trace sur les pentes régulières
  const yn = new Float32Array(n); for (let k = 0; k < n; k++) yn[k] = y[k] + (fbm((k % w) / 7, ((k / w) | 0) / 7, 3, 57) - .5) * 1.1;
  const f = new Float32Array(n).fill(1e9);
  for (let i = 0; i < w; i++) { f[i] = yn[i]; f[(h - 1) * w + i] = yn[(h - 1) * w + i]; } for (let j = 0; j < h; j++) { f[j * w] = yn[j * w]; f[j * w + w - 1] = yn[j * w + w - 1]; }
  const nb = [1, -1, w, -w, w + 1, w - 1, -w + 1, -w - 1];
  for (let pass = 0, ch = true; ch && pass < 60; pass++) {
    ch = false; const fw = pass % 2 === 0;
    for (let q = 0; q < n; q++) { const k = fw ? q : n - 1 - q, i = k % w; if (i === 0 || i === w - 1 || k < w || k >= n - w) continue; if (f[k] <= yn[k]) continue; let m = 1e9; for (const d of nb) if (f[k + d] < m) m = f[k + d]; const v = Math.max(yn[k], m + 1e-4); if (v < f[k] - 1e-6) { f[k] = v; ch = true; } }
  }
  const ord = Uint32Array.from({ length: n }, (_, k) => k).sort((a, b) => f[b] - f[a]), acc = new Float32Array(n).fill(1);
  for (const k of ord) { const i = k % w; if (i === 0 || i === w - 1 || k < w || k >= n - w) continue; let m = f[k], t = -1; for (const d of nb) if (f[k + d] < m) { m = f[k + d]; t = k + d; } if (t >= 0) acc[t] += acc[k]; }

  // L'eau ne coule à découvert que dans un vrai creux ; tracé épaissi pour rester continu
  const st = new Float32Array(n), wet = new Float32Array(n);
  for (let k = 0; k < n; k++) st[k] = smooth(1100, 2600, acc[k]) * smooth(1500, 1420, toAlt(y[k])) * smooth(.25, .8, b2[k] - y[k]);
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; wet[k] = Math.max(st[k], .56 * Math.max(st[k - 1], st[k + 1], st[k - w], st[k + w])); }
  const out = new Uint8Array(n * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, alt = toAlt(y[k]), sl = slope[k], x = x0 + i * cell, z = z0 + j * cell;
    const bump = clamp((y[k] - b1[k]) * 1.6 + .5, 0, 1);
    const r = fbm(x / 9, z / 9, 4, 3);
    // Falaises, lapiaz sommitaux, éboulis épars
    let rock = smooth(37, 47, sl + (r - .5) * 14);
    rock = Math.max(rock, smooth(.6, .78, r + (bump - .5) * .25) * smooth(1480, 1840, alt) * .95);
    rock = Math.max(rock, smooth(.66, .8, fbm(x / 6, z / 6, 3, 9) + smooth(18, 34, sl) * .1) * .8);
    out[k * 4] = rock * 255;
    out[k * 4 + 1] = 255 * wet[k];
    out[k * 4 + 2] = wind[k] * 255;
    out[k * 4 + 3] = bump * 255;
  }
  return out;
}
