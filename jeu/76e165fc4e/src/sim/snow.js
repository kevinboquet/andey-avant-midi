// La neige vivante : épaisseur et état par cellule de 1,2 m, fonte continue, traces, plaque à vent.
import { SNOW, T, toAlt, CLOUD, CLOCK0 } from '../core/constants.js';
import { clamp, fbm, lerp, smooth, table, mulberry } from '../core/noise.js';
import { nu } from '../world/route.js';

const { w: W, h: H, cell: C, x0: X0, z0: Z0 } = SNOW, N = W * H;
export const DETAIL_N = 256, DETAIL_CELL = .15;      // tuile de bruit fin partagée avec le shader (38,4 m)
export const DETAIL_AMP = .22;                       // amplitude (m) appliquée à l'épaisseur
const BASE = [[950, .1], [1040, .05], [1100, .16], [1200, .46], [1350, .62], [1500, .72], [1700, .95], [1880, 1.15]];

// Position du soleil (46,04° N, 6,42° E, 12 mars). Heure légale d'hiver. -> vecteur vers le soleil
export function sunDir(clock, out = {}) {
  const d = -.062, la = .8036, H0 = (clock / 3600 - 12.74) * Math.PI / 12;
  const sa = Math.sin(la) * Math.sin(d) + Math.cos(la) * Math.cos(d) * Math.cos(H0);
  const e = -Math.cos(d) * Math.sin(H0), n = Math.cos(la) * Math.sin(d) - Math.sin(la) * Math.cos(d) * Math.cos(H0);
  out.x = e; out.y = sa; out.z = -n; return out;
}
export const freezingLevel = (clock) => 1120 + 1050 * (clock - CLOCK0) / 12000;

// La prairie du départ : la langue blanche serpente autour de la trace de l'IGN, à 3 u d'elle au plus (10 m) ; écart à droite, en u, à l'abscisse s. La trace d'hier la suit
export const langue = (s) => 3 * Math.sin(s * .125 + .4) * smooth(18, 60, s) * smooth(134, 118, s);
const evase = (s) => 9 + 13 * smooth(20, 28, s) * smooth(48, 40, s) + 24 * smooth(88, 97, s) * smooth(118, 109, s);   // elle s'évase dans les deux coups de cul (27 degrés), le temps d'y tirer un bord

export class Snow {
  constructor(world) {
    this.world = world; this.w = W; this.h = H;
    for (const k of ['depth', 'wet', 'crust', 'wind', 'slab', 'track', 'debris']) this[k] = new Float32Array(N);
    this.alt = new Float32Array(N); this.nx = new Float32Array(N); this.ny = new Float32Array(N); this.nz = new Float32Array(N); this.shade = new Float32Array(N);
    this.rock = new Float32Array(N); this.water = new Float32Array(N); this.scour = new Float32Array(N);
    this.texA = new Uint8Array(N * 4); // R racine(épaisseur/2,5) G humidité B croûte/glace A vent
    this.texB = new Uint8Array(N * 4); // R plaque G tassement B débris A libre
    this.detail = this._detail(); this.clock = CLOCK0; this._row = 0; this._acc = new Float32Array(H); this.dirty = []; this.release = null;
    this._static(); this._initial(); this.snap = {}; for (const k of ['depth', 'wet', 'crust', 'wind', 'slab', 'track', 'debris']) this.snap[k] = this[k].slice();
    this._encode(0, H); this.snapA = this.texA.slice(); this.snapB = this.texB.slice();
  }
  reset() {
    for (const k in this.snap) this[k].set(this.snap[k]); this.texA.set(this.snapA); this.texB.set(this.snapB);
    this._acc.fill(0); this._row = 0; this.clock = CLOCK0; this.release = null; this.dirty = [[0, H]];
  }
  _detail() { // bruit périodique, égalisé pour être uniforme sur [0, 1]
    const n = DETAIL_N, a = new Float32Array(n * n), r = mulberry(74130), per = (f, s) => { const g = Float32Array.from({ length: f * f }, r); return (x, y) => { const u = x * f, v = y * f, i = Math.floor(u), j = Math.floor(v); let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const G = (a, b) => g[((b + f) % f) * f + (a + f) % f]; return lerp(lerp(G(i, j), G(i + 1, j), p), lerp(G(i, j + 1), G(i + 1, j + 1), p), q) * s; }; };
    const L = [per(9, 1), per(19, .62), per(41, .4), per(87, .24)];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = 0; for (const f of L) v += f(i / n, j / n); a[j * n + i] = v; }
    const o = Uint32Array.from(a, (_, k) => k).sort((p, q) => a[p] - a[q]); o.forEach((k, i) => { a[k] = i / (n * n - 1); }); return a;
  }
  // Même formule dans le shader : bord des plaques de neige identique à l'écran et dans la physique
  detailAt(x, z) {
    const n = DETAIL_N, f = (u, v) => { u -= .5; v -= .5; const i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, a = this.detail, g = (a_, b_) => a[((b_ % n + n) % n) * n + ((a_ % n + n) % n)]; return (g(i, j) * (1 - p) + g(i + 1, j) * p) * (1 - q) + (g(i, j + 1) * (1 - p) + g(i + 1, j + 1) * p) * q; };
    const k = 1 / DETAIL_CELL; return .6 * f(x * k, z * k) + .4 * f((x * .8 - z * .6) * k * .37, (x * .6 + z * .8) * k * .37);
  }
  _static() {
    const o = {}, st = this.world.stat;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i; this.world.hf.sample(X0 + (i + .5) * C, Z0 + (j + .5) * C, o); this.alt[k] = toAlt(o.y);
      const l = 1 / Math.hypot(o.gx, 1, o.gz); this.nx[k] = -o.gx * l; this.ny[k] = l; this.nz[k] = -o.gz * l;
      this.rock[k] = st[k * 4] / 255; this.water[k] = st[k * 4 + 1] / 255; this.scour[k] = st[k * 4 + 2] / 255; this.shade[k] = clamp(this.world.canopyMap[k] / 40);
    }
  }
  _initial() {
    // Ce que la neige doit à chaque passage de la trace. zone : 1 entre les abscisses a et b, à moins de l u d'elle, fondu sur f u
    const st = this.world.stat, sl = this.world.slab, R = this.world, L = 52, pres = new Uint8Array(N), zone = (q, a, b, l, f = 8) => (q ? smooth(a - f, a + f, q.u) * smooth(b + f, b - f, q.u) * smooth(l + 9, l - 5, q.v) : 0);
    for (let s = 0; s < R.routeLen; s += 4) { const p = R.onRoute(s), i0 = Math.max(0, Math.floor((p.x - L - X0) / C)), i1 = Math.min(W - 1, Math.floor((p.x + L - X0) / C)), j0 = Math.max(0, Math.floor((p.z - L - Z0) / C)), j1 = Math.min(H - 1, Math.floor((p.z + L - Z0) / C)); for (let j = j0; j <= j1; j++) pres.fill(1, j * W + i0, j * W + i1 + 1); }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, x = X0 + (i + .5) * C, z = Z0 + (j + .5) * C, a = this.alt[k], slope = Math.acos(this.ny[k]) * 57.29578, wx = this.scour[k], bump = st[k * 4 + 3] / 255;
      const n1 = fbm(x / 26, z / 26, 4, 21), n2 = fbm(x / 9 + 40, z / 9, 3, 33), sunny = clamp(this.nz[k] * 1.6 + .25 + this.nx[k] * .4), q = pres[k] ? R.nearRoute(x, z) : null; if (q) { q.u = q.s + (n2 - .5) * 34 + (n1 - .5) * 22; q.v = q.d + (n1 - .5) * 16 + (n2 - .5) * 12; }   // bords irréguliers
      let d = table(BASE, a), lg = 0;
      const patch = smooth(1330, 1060, a);                       // plaques en bas
      d += patch > 0 ? lerp((n1 - .5) * .35, (smooth(.40, .60, fbm(x / 15 + 71, z / 15 + 23, 4, 61)) - .5) * .8, patch) : (n1 - .5) * .35;
      if (q && a < 1240) { // la prairie du départ : des langues blanches à relier, l'herbe entre elles
        const p = R.onRoute(q.s), e = (z - p.z) * p.dx - (x - p.x) * p.dz - langue(q.s), l = Math.exp(-e * e / evase(q.s)); lg = l * smooth(136, 122, q.s); d += .5 * l * smooth(1240, 1150, a) - .55 * (1 - l) * zone(q, -30, 124, 11, 6) * smooth(.60, .46, n2); }
      d += (.5 - bump) * lerp(.35, .22, patch);                  // creux remplis, bosses pelées
      d *= 1 - .35 * sunny * smooth(1500, 1100, a);
      const hi = smooth(1440, 1520, a), flat = smooth(16, 7, slope) * smooth(1475, 1500, a) * smooth(1600, 1570, a);
      const streak = fbm((x * .94 + z * .34) / 46, (z * .94 - x * .34) / 7, 3, 51), blow = Math.max(smooth(.46, .74, wx + (n2 - .5) * .5), flat * smooth(.4, .62, streak));
      d *= lerp(1, .16, hi * blow); d += hi * smooth(.3, .05, wx) * .45;
      // Bord du plateau : rien n'arrête plus le vent, la neige est partie en lanières et l'herbe reparaît
      const bord = zone(q, 408, 441, 13, 5), lan = bord > 0 ? smooth(.40, .60, fbm((x * .94 + z * .34) / 17 + 5, (z * .94 - x * .34) / 4.2, 3, 53)) : 0; d *= lerp(1, lerp(.42, .03, lan), bord);
      // Lapiaz : la dalle perce entre les congères, sauf là où la trace passe
      const lap = zone(q, 603, 642, 12, 6) * (q ? smooth(2, 4.4, q.d + (n2 - .5) * 3) : 0); d *= 1 - .95 * lap * smooth(.50, .58, fbm(x / 5.5 + 11, z / 5.5, 3, 37) + (this.rock[k] - .3) * .07 + (bump - .5) * .08);
      d *= smooth(56, 39, slope); d *= 1 - .3 * this.shade[k]; d *= 1 - .85 * this.water[k];
      d *= 1 - .97 * smooth(.4, .75, this.rock[k]) * smooth(.46, .66, n2);   // les vrais rochers affleurent
      this.depth[k] = clamp(lg > .4 ? Math.max(d, .30 * smooth(.4, .8, lg)) : d, 0, 2.4);   // la langue ne se coupe pas : on relie les plaques sans déchausser
      this.wet[k] = clamp(.62 - (a - 1040) / 620 + (n2 - .5) * .3, 0, .8);
      // Croupe est, sous le vent : ni soleil d'après-midi ni vent, la poudre y tient. Le versant sud, lui, regèle
      const face = smooth(1575, 1640, a) * smooth(20, 29, slope) * sunny, est = smooth(1598, 1618, a) * smooth(.02, .20, this.nx[k] - Math.max(0, this.nz[k] - .22) * 1.4) * smooth(.55, .25, wx);
      this.crust[k] = clamp((smooth(1300, 1420, a) * (.2 + sunny * .35) + face * (.18 + 1.1 * (n1 - .38))) * (1 - .8 * est) + (n2 - .5) * .35, 0, 1);
      // Grande pente : croûte de regel, et des miroirs de glace là où le vent a poli
      const raide = zone(q, 446, 510, 40, 5) * smooth(20, 25, slope); if (raide > 0) { const g = fbm(x / 13 + 3, z / 8 + 8, 3, 97); this.crust[k] = lerp(this.crust[k], clamp(.50 + (n2 - .5) * .2 + .45 * smooth(.55, .62, g) - .34 * smooth(.42, .34, g)), raide); }
      // Combe boisée des Maisonnettes : croûte de regel dans les clairières, neige lourde sous les versants tièdes et les branches
      const rav = smooth(1165, 1215, a) * smooth(1470, 1410, a); if (rav > 0) { const mou = .09 * zone(q, 262, 372, 20); const n3 = fbm(x / 15 + 9, z / 15, 3, 71), n4 = fbm(x / 13, z / 13 + 17, 3, 83); this.crust[k] = Math.max(this.crust[k], rav * smooth(.53, .63, n3) * .66 * (1 - .5 * this.shade[k])); this.wet[k] = Math.max(this.wet[k], rav * smooth(.55 - mou, .64 - mou, n4) * .62); if (this.wet[k] > .5) this.crust[k] *= .4; }
      this.wind[k] = clamp(Math.max(hi * (blow * .95 + (n2 - .5) * .4), bord * (.75 + (n2 - .5) * .4)), 0, 1); this.crust[k] *= 1 - .6 * bord;
      const ex = (x - sl.x) / sl.rx, ez = (z - sl.z) / sl.rz, e = Math.hypot(ex, ez) + (n2 - .5) * .55;
      if (e < 1) { this.slab[k] = 1; this.depth[k] = Math.max(this.depth[k], .8 + .3 * (1 - e)); this.crust[k] = 0; this.wind[k] = 1; this.wet[k] = 0; }
    }
    for (let s = R.routeLen - 34; s < R.routeLen + 4; s += .5) { const p = R.onRoute(s); this._puff(p.x, p.z, 3.4, .42); } // l'arête finale garde un ruban de neige
    // Départ : la voiture est garée sur une plaque de neige, la première langue blanche part vers l'itinéraire
    for (let s = 0; s < 26; s += .5) { const p = R.onRoute(s); this._puff(p.x + Math.sin(s * .35) * 1.6, p.z, 2.6, .2); }
    for (let t = -3; t < 24; t++) this._puff(R.start.x + 5.6 - .2 * t, R.start.z + .4 - t, 3.9 - .07 * t, .2);   // le parking et le chemin par où elle est venue
    R.chaussee.enneiger(this);
  }
  _puff(x, z, r, d) { const n = Math.ceil(r / C), a = Math.floor((x - X0) / C), b = Math.floor((z - Z0) / C); for (let j = b - n; j <= b + n; j++) for (let i = a - n; i <= a + n; i++) { const q = Math.hypot(X0 + (i + .5) * C - x, Z0 + (j + .5) * C - z) / r; if (q < 1) { const k = j * W + i; this.depth[k] = Math.max(this.depth[k], d * (1 - q * q) + .06); } } }
  _encode(r0, r1) {
    const A = this.texA, B = this.texB;
    for (let k = r0 * W, q = k * 4; k < r1 * W; k++, q += 4) {
      A[q] = Math.sqrt(this.depth[k] * .4) * 255; A[q + 1] = this.wet[k] * 255; A[q + 2] = this.crust[k] * 255; A[q + 3] = this.wind[k] * 255;
      B[q] = this.slab[k] * 255; B[q + 1] = this.track[k] * 255; B[q + 2] = this.debris[k] * 255;
    }
  }
  // Avance la fonte. Une tranche de lignes par appel ; tour complet en ~1,6 s.
  step(dt, clock) {
    this.clock = clock; for (let j = 0; j < H; j++) this._acc[j] += dt;
    const rows = Math.max(1, Math.ceil(H * dt / 1.6)), a = this._row, b = Math.min(H, a + rows);
    this._melt(a, b); this._encode(a, b); this.dirty.push([a, b]); this._row = b >= H ? 0 : b;
    if (this.release) this._slide(dt);
  }
  _melt(r0, r1) {
    const F = freezingLevel(this.clock), s = sunDir(this.clock, this._s || (this._s = {})), up = clamp(s.y * 3);
    for (let j = r0; j < r1; j++) {
      const dt = this._acc[j]; this._acc[j] = 0;
      for (let k = j * W, e = k + W; k < e; k++) {
        const d = this.depth[k]; if (d <= 0) continue;
        const a = this.alt[k], warm = clamp((F - a) / 380, -1, 1.6), vis = a > CLOUD.top ? 1 : a > CLOUD.dense1 ? .4 : .14;
        const ins = Math.max(0, this.nx[k] * s.x + this.ny[k] * s.y + this.nz[k] * s.z) * vis * up * (1 - .75 * this.shade[k]);
        const alti = lerp(1, .4, clamp((a - 1350) / 350)), heat = .62 * Math.max(0, warm) * (.8 + .5 * this.scour[k]) + ins * (.42 + .38 * clamp(warm, -.6, 1)), cold = Math.max(0, -warm) * .5 * (1 - ins);
        const c0 = this.crust[k]; this.crust[k] = clamp(c0 + dt * (cold * .0022 * this.wet[k] - heat * .0040));
        const soft = 1 - this.crust[k]; if (this.crust[k] < c0) this.wet[k] += (c0 - this.crust[k]) * .55 * alti; // la croûte fond en neige lourde
        this.wet[k] = clamp(this.wet[k] + dt * (heat * .0037 * soft * alti - cold * .0030));
        if (this.wind[k] > 0) this.wind[k] = clamp(this.wind[k] - dt * heat * .0028);
        const thin = d < .22 ? 1 + 1.5 * (1 - d / .22) : 1;
        this.depth[k] = Math.max(0, d - dt * .00092 * heat * (.45 + .75 * this.wet[k]) * thin);
      }
    }
  }
  _bil(a, u, v) { const i = clamp(Math.floor(u), 0, W - 2), j = clamp(Math.floor(v), 0, H - 2), p = clamp(u - i), q = clamp(v - j), k = j * W + i; return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + W] * (1 - p) + a[k + W + 1] * p) * q; }
  // État de la neige sous un point. out.eff : épaisseur visible (avec bruit fin) ; out.type : ce que l'oeil voit
  sample(x, z, out = {}) {
    const u = (x - X0) / C - .5, v = (z - Z0) / C - .5, d = this._bil(this.depth, u, v);
    out.depth = d; out.wet = this._bil(this.wet, u, v); out.crust = this._bil(this.crust, u, v); out.wind = this._bil(this.wind, u, v); out.slab = this._bil(this.slab, u, v);
    out.track = this._bil(this.track, u, v); out.rock = this._bil(this.rock, u, v); out.water = this._bil(this.water, u, v); out.debris = this._bil(this.debris, u, v);
    out.eff = d + (this.detailAt(x, z) - .5) * DETAIL_AMP * clamp(1.6 - d * 2.2, .15, 1);
    const q = this._bil(this.route, u, v); out.route = nu(q, d); if (q > .3) out.eff = Math.max(out.eff, .05);   // sur la route il reste toujours un film de neige tassée : on ne déchausse pas
    out.type = Snow.classify(out); return out;
  }
  static classify(o) {
    if (o.eff < .04) return o.water > .5 ? T.WATER : o.rock > .45 ? T.ROCK : T.GRASS;
    if (o.slab > .5) return T.SLAB;
    if (o.crust > .7 && o.wet < .5) return T.ICE;
    if (o.wet > .46) return T.HEAVY;
    if (o.wind > .5 && o.wind > o.crust) return T.WIND;
    if (o.crust > .36) return T.CRUST;
    return T.POWDER;
  }
  surface(x, z) { return clamp(this._bil(this.depth, (x - X0) / C - .5, (z - Z0) / C - .5) * .45, 0, 1.1); } // relèvement visuel et physique (m de jeu)
  press(x, z, v = .25) { const i = Math.floor((x - X0) / C), j = Math.floor((z - Z0) / C); if (i < 1 || j < 1 || i >= W - 1 || j >= H - 1) return; const k = j * W + i; this.track[k] = Math.min(1, this.track[k] + v); this.texB[k * 4 + 1] = this.track[k] * 255; this.dirty.push([j, j + 1]); }
  // Départ de la plaque : fissure qui court depuis (x, z), puis la neige glisse et se dépose plus bas
  releaseSlab(x, z) {
    if (this.release) return false; const i0 = Math.floor((x - X0) / C), j0 = Math.floor((z - Z0) / C), seen = new Set(), q = [j0 * W + i0], cells = [];
    while (q.length) { const k = q.pop(); if (seen.has(k) || this.slab[k] < .4) continue; seen.add(k); const i = k % W, j = (k / W) | 0; cells.push({ k, t: Math.hypot(i - i0, j - j0) * C / 26 + .25 }); q.push(k + 1, k - 1, k + W, k - W); }
    if (cells.length < 6) return false; cells.sort((a, b) => a.t - b.t);
    this.release = { t: 0, cells, i: 0, x, z, move: [] }; return true;
  }
  _slide(dt) {
    const r = this.release; r.t += dt; let lo = H, hi = 0; const touch = (k) => { const j = (k / W) | 0; lo = Math.min(lo, j); hi = Math.max(hi, j + 1); };
    while (r.i < r.cells.length && r.cells[r.i].t <= r.t) { const k = r.cells[r.i++].k, d = this.depth[k]; this.slab[k] = 0; this.wind[k] = .2; this.crust[k] = .82; this.wet[k] = .05; this.depth[k] = .14; this.track[k] = 0; r.move.push({ x: (k % W + .5) * C + X0, z: (((k / W) | 0) + .5) * C + Z0, d: (d - .14) * .9, v: 0, run: 26 + (k * 7919 % 100) * .22 }); touch(k); }
    const o = this._o || (this._o = {});
    for (let m = r.move.length - 1; m >= 0; m--) {
      const p = r.move[m]; this.world.hf.sample(p.x, p.z, o); const g = Math.hypot(o.gx, o.gz) || 1e-3; p.v = clamp(p.v + dt * (9.8 * g - 2.6), 0, 13);
      p.x -= o.gx / g * p.v * dt; p.z -= o.gz / g * p.v * dt; p.run -= p.v * dt;
      if (p.run <= 0 || (p.v < .3 && r.t > 2)) { const i = Math.floor((p.x - X0) / C), j = Math.floor((p.z - Z0) / C), k = j * W + i; if (i > 0 && j > 0 && i < W - 1 && j < H - 1) for (const [q, f] of [[k, .5], [k + 1, .14], [k - 1, .14], [k + W, .14], [k - W, .08]]) { this.depth[q] = Math.min(2.4, this.depth[q] + p.d * f); this.debris[q] = Math.min(1, this.debris[q] + f * 1.6); this.wet[q] = Math.max(this.wet[q], .5); this.track[q] *= Math.max(0, 1 - p.d * f / .15); this.crust[q] *= .5; touch(q); } r.move.splice(m, 1); }
    }
    if (hi > lo) { this._encode(lo, hi); this.dirty.push([lo, hi]); }
    if (r.i >= r.cells.length && !r.move.length) r.done = true;
  }
}
