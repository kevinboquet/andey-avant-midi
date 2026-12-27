// Monde statique : relief, arbres, itinéraire, piquets, trou, plaque. Aucune dépendance au rendu.
import { S, SNOW, toX, toZ, toAlt, ALT0 } from '../core/constants.js';
import { Heightfield } from './heightfield.js';
import { mulberry, fbm, clamp, smooth } from '../core/noise.js';
import { dedans, placer } from './chalets.js';
import { BATIMENTS } from './batiments.js';
import { Chaussee } from './route.js';

// Itinéraire (Lambert-93) : la trace de randonnée à ski publiée par l'IGN (couche TRACES.RANDO.HIVERNALE, relevée le 27/12/2026), la voie normale du versant est
// décrite par le topo Skitour 421. Parking des Chavannes, prairie du premier ancien téléski, les Nants, les Maisonnettes, la Pêche, plein ouest juste avant le plateau de Solaison, puis la croupe est jusqu'à la Vierge.
// Trois points seulement s'en écartent, de 9 à 10 m vers le nord, au petit ressaut de 1720 m : la trace y frôle un puits de lapiaz de 13 m de large dont la paroi dépasse 60 degrés
export const ROUTE_L93 = [
  [966280, 6555259], [966238, 6555231], [966106, 6555116], [965797, 6554902], [965781, 6554883], [965774, 6554859], [965777, 6554834],
  [965774, 6554810], [965625, 6554815], [965577, 6554803], [965535, 6554775], [965517, 6554758], [965308, 6554541], [965264, 6554518],
  [965215, 6554509], [965165, 6554512], [965091, 6554527], [964997, 6554560], [964931, 6554596], [964872, 6554642], [964763, 6554746],
  [964731, 6554785], [964690, 6554848], [964678, 6554876], [964652, 6554888], [964627, 6554889], [964502, 6554876], [964429, 6554894],
  [964382, 6554912], [964339, 6554938], [964300.3, 6554971.2],
];

// La Vierge est sur l'épaule est, à 1872 m, au bord de l'entaille (IGN, OpenStreetMap et photo aérienne d'accord) : la trace officielle y finit. Le point haut, 1877 m, est 50 m à l'ouest.
const VIERGE_L93 = [964291.9, 6554974.4];
// Écarts à cette place (u), cap (rad) : elle regarde l'est sud-est, vers le plateau de Solaison. a, tour, muret : demi-côté du socle, de combien il est tourné sous elle, ce qui dépasse derrière ; les mêmes que SOCLE (render/vierge.js)
const VIERGE = { dx: .5, dz: .7, cap: 1.96, a: 1.02, h: 3.35, tour: 34 * Math.PI / 180, muret: .42 }, CROIX = { dx: 1.6, dz: 3.7, cap: 1.75, a: .04, h: 2.4, tour: 0, muret: 0 };

// Les deux seuls ruisseaux que l'IGN connaît à moins de 75 u de la trace (BD TOPO, relevé du 27/12/2026) : Pierre Lente, au parking, et celui du talweg au nord de la prairie. La trace n'en traverse aucun
const EAUX_L93 = [[[966297, 6554950], [966272, 6555040], [966302, 6555203], [966320, 6555276], [966338, 6555409], [966361, 6555430], [966375, 6555447], [966368, 6555501]], [[965780, 6554948], [965894, 6555031], [966015, 6555153], [966121, 6555231], [966168, 6555282], [966204, 6555323], [966226, 6555401], [966264, 6555408], [966306, 6555428], [966361, 6555430]]];

export class World {
  constructor(raw) {
    this.meta = raw.meta; this.hf = new Heightfield(raw.meta, raw); this.stat = raw.stat; this.canopyMap = raw.canopy; this._sansToits();
    const P = ([E, N]) => { const x = toX(E), z = toZ(N); return { x, z, y: this.hf.height(x, z) }; };
    this.route = ROUTE_L93.map(P); let s = 0;
    this.route.forEach((p, i) => { if (i) s += Math.hypot(p.x - this.route[i - 1].x, p.z - this.route[i - 1].z); p.s = s; p.alt = toAlt(p.y); });
    this.routeLen = s; this.start = this.route[0];
    const bois = this._trees(); this.chaussee = new Chaussee(this, ROUTE_L93); for (const p of [...this.route, ...bois]) { p.y = this.hf.height(p.x, p.z); if (p.alt) p.alt = toAlt(p.y); }   // les routes taillent le relief : avant toute autre lecture de hauteur, mais après le tirage des arbres, qui ne bouge pas
    const m = raw.meta, V = P(VIERGE_L93); this.cime = P([m.summit.E, m.summit.N]);   // cime : le point haut, 1877 m
    this.summit = P([VIERGE_L93[0] + 8.4, VIERGE_L93[1] - 3.2]); this._v = V;         // summit : la fin de la montée, aux pieds de la Vierge, côté visage
    // Au sommet, la Vierge d'Andey, h du sol au sommet du voile ; « pied » : là où l'on s'arrête, à deux mètres d'elle. Un peu plus bas, la croix de fer
    this.vierge = this._pose(VIERGE); this.croix = this._pose(CROIX); this.pied = { x: V.x + 2.95, z: V.z - .5 };   // où il s'arrête : devant elle, deux mètres à sa gauche, pour que le socle ne le cache pas quand la vue passe derrière
    this.hole = { ...P([m.hole.E, m.hole.N]), r: m.hole.r * S, rimY: (m.hole.alt - ALT0) * S };
    this.puits = [this.hole, { ...P([964637.4, 6554863.3]), r: 4.1 }];   // le trou du sommet, et le puits de lapiaz que la trace contourne au ressaut de 1720 m
    this.holePole = { x: this.hole.x + this.hole.r * .95, z: this.hole.z + this.hole.r * .75 }; this.holePole.y = this.hf.height(this.holePole.x, this.holePole.z);
    // Plaque à vent dans la grande pente, 28 à 32 degrés, au nord de la trace : en travers de la ligne directe de la Pêche au sommet, hors de portée de lacets de 6 u
    this.slab = { ...P([965021, 6554643]), rx: 47 * S, rz: 43 * S }; this._eaux();
    this.chalets = placer(this); this.trees = this._space(bois, 1.35).filter((t) => !this.chaletNear(t.x, t.z, Math.min(3, 1.3 + .13 * t.h)) && !this.chaussee.sur(t.x, t.z, .9)); this._hash(); this.poles = this._poles(); this._gouffre();
  }
  _eaux() { // l'analyse du relief met de l'eau dans chaque creux : près de la trace, seuls restent les vrais ruisseaux
    const { w, h, cell, x0, z0 } = SNOW, st = this.stat, L = EAUX_L93.map((l) => l.map(([E, N]) => [toX(E), toZ(N)])); if (!st) return;
    for (let k = 0; k < w * h; k++) { if (!st[k * 4 + 1]) continue; const x = x0 + (k % w + .5) * cell, z = z0 + ((k / w | 0) + .5) * cell; if (this.nearRoute(x, z).d > 65) continue; let d = 99; for (const l of L) for (let i = 1; i < l.length; i++) { const [ax, az] = l[i - 1], ux = l[i][0] - ax, uz = l[i][1] - az, t = clamp(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)); d = Math.min(d, Math.hypot(x - ax - ux * t, z - az - uz * t)); } if (d > 9) st[k * 4 + 1] = 0; }
  }
  _sansToits() { // la canopée LiDAR prend les toits pour des arbres : on les efface
    const { w, h, cell, x0, z0 } = SNOW, c = this.canopyMap; for (const o of BATIMENTS) { const [E, N, l, b] = o[7] || o, r = Math.hypot(l, b) / 2 * S + cell, x = toX(E), z = toZ(N), i0 = Math.max(0, Math.floor((x - r - x0) / cell)), i1 = Math.min(w - 1, Math.floor((x + r - x0) / cell)), j0 = Math.max(0, Math.floor((z - r - z0) / cell)), j1 = Math.min(h - 1, Math.floor((z + r - z0) / cell)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) c[j * w + i] = 0; }
  }
  chaletNear(x, z, r) { // chalet dont le mur est à moins de r
    if (!this._ch) { this._ch = new Map(); for (const o of this.chalets) { const R = Math.hypot(o.a, o.b) + 3; for (let i = Math.floor((o.x - R) / 8); i <= Math.floor((o.x + R) / 8); i++) for (let j = Math.floor((o.z - R) / 8); j <= Math.floor((o.z + R) / 8); j++) { const k = i * 4096 + j; (this._ch.get(k) || this._ch.set(k, []).get(k)).push(o); } } }
    for (const o of this._ch.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) || []) if (dedans(o, x, z, Math.min(r, 3))) return o; return null;
  }
  occupe(x, z, r) { return this.chaletNear(x, z, r) || this.chaussee.sur(x, z, r); }   // un mur ou une route : ni pierre, ni souche, ni branche
  _pose({ dx, dz, ...o }) { const x = this._v.x + dx, z = this._v.z + dz; return { x, z, y: this.hf.height(x, z) + .1, ...o }; }
  // Socle de la Vierge, fût de la croix ou mur d'un chalet à moins de r : le point ramené au bord, la normale et le haut de l'obstacle, sinon null
  butee(x, z, r) {
    for (const o of [this.vierge, this.croix]) {
      const dx = x - o.x, dz = z - o.z, b = o.a + o.muret / 2, m = b + r; if (dx * dx + dz * dz > 2.6 * m * m) continue; const s = Math.sin(o.cap + o.tour), c = -Math.cos(o.cap + o.tour), u = dx * s + dz * c + o.muret / 2, v = dz * s - dx * c, qu = Math.max(Math.abs(u) - b, 0), qv = Math.max(Math.abs(v) - o.a, 0), d = Math.hypot(qu, qv); if (d >= r) continue;   // u : devant, v : à droite
      let nu = 0, nv = 0, e = r - d; if (d > 1e-6) { nu = Math.sign(u) * qu / d; nv = Math.sign(v) * qv / d; } else if (b - Math.abs(u) < o.a - Math.abs(v)) { nu = Math.sign(u); e = m - Math.abs(u); } else { nv = Math.sign(v) || 1; e = o.a + r - Math.abs(v); }
      const nx = nu * s - nv * c, nz = nu * c + nv * s; return { x: x + nx * e, z: z + nz * e, nx, nz, haut: o.y + o.h };
    }
    const o = this.chaletNear(x, z, r); if (o) { // mur : on ressort par le côté le plus proche
      const s = Math.sin(o.cap), c = -Math.cos(o.cap), dx = x - o.x, dz = z - o.z, u = dx * s + dz * c, v = dz * s - dx * c, qu = o.a + r - Math.abs(u), qv = o.b + r - Math.abs(v), nu = qu < qv ? Math.sign(u) || 1 : 0, nv = nu ? 0 : Math.sign(v) || 1, e = nu ? qu : qv, nx = nu * s - nv * c, nz = nu * c + nv * s; return { x: x + nx * e, z: z + nz * e, nx, nz, haut: o.y + o.h + .5 * Math.min(o.a, o.b) };
    } return null;
  }
  // Le vide : les grandes parois (plus de 52 degrés d'un seul tenant sur 20 u de haut : l'échancrure et tout le bord nord et ouest, la barre au nord de la croupe), avec leurs vires et ce qui dépasse 44 degrés à moins de 5 u ; et les deux puits. Le skieur s'arrête au bord, il n'y tombe jamais
  _gouffre() {
    const { a, w, h, cell, x0, z0 } = this.hf.near, m = this._vide = new Uint8Array(w * h), N = [], V4 = [1, -1, w, -w], R1 = (2 * cell * 1.28) ** 2, R2 = (2 * cell * .966) ** 2, raide = (k, r) => { const u = a[k + 1] - a[k - 1], v = a[k + w] - a[k - w]; return u * u + v * v > r; }; let L = [];
    for (let j = 8; j < h - 8; j += 4) for (let i = 8; i < w - 8; i += 4) { // 1 : gardé, 3 : vu, trop petit
      const k0 = j * w + i; if (m[k0] || !raide(k0, R1)) continue; const Q = [k0]; m[k0] = 3; let hi = -1e9, lo = 1e9; for (let q = 0; q < Q.length; q++) { const k = Q[q]; hi = Math.max(hi, a[k]); lo = Math.min(lo, a[k]); for (const d of V4) { const c = k + d, x = c % w; if (!m[c] && x > 7 && x < w - 8 && c > 8 * w && c < (h - 8) * w && raide(c, R1)) { m[c] = 3; Q.push(c); } } } if (hi - lo > 20) for (const k of Q) { m[k] = 1; N.push(k); } }
    for (const T of this.puits) for (let j = Math.floor((T.z - T.r - z0) / cell); j <= (T.z + T.r - z0) / cell; j++) for (let i = Math.floor((T.x - T.r - x0) / cell); i <= (T.x + T.r - x0) / cell; i++) if (Math.hypot(x0 + (i + .5) * cell - T.x, z0 + (j + .5) * cell - T.z) < T.r * .85) { m[j * w + i] = 1; N.push(j * w + i); }
    for (let t = 0, q = 0; t < 9; t++) for (const n = N.length; q < n; q++) for (const d of V4) { const c = N[q] + d; if (m[c] !== 1 && raide(c, R2)) { m[c] = 1; N.push(c); } }
    const D = []; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (i * i + j * j < 10) D.push(i + j * w); for (const k of N) for (const d of D) if (m[k + d] !== 1 && m[k + d] !== 2) { m[k + d] = 2; L.push(k + d); }
    L = L.filter((k) => { for (const d of D) if (m[k + d] !== 1 && m[k + d] !== 2) return false; return true; }); for (const k of L) m[k] = 1;   // les vires de moins de 3 u se referment
  }
  vide(x, z) { const g = this.hf.near, i = Math.floor((x - g.x0) / g.cell), j = Math.floor((z - g.z0) / g.cell); return i >= 0 && j >= 0 && i < g.w && j < g.h && this._vide[j * g.w + i] === 1; }
  bord(x, z) { // direction qui s'éloigne du vide, vue de son bord
    const c = this.hf.near.cell; let nx = 0, nz = 0; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (!this.vide(x + i * c, z + j * c)) { const d = Math.hypot(i, j) || 1; nx += i / d; nz += j / d; } const l = Math.hypot(nx, nz) || 1; return { nx: nx / l, nz: nz / l };
  }
  statAt(x, z) { // -> indice de cellule, ou -1
    const i = Math.floor((x - SNOW.x0) / SNOW.cell), j = Math.floor((z - SNOW.z0) / SNOW.cell);
    return i < 0 || j < 0 || i >= SNOW.w || j >= SNOW.h ? -1 : j * SNOW.w + i;
  }
  canopy(x, z) { const k = this.statAt(x, z); return k < 0 ? 0 : this.canopyMap[k] / 4; }
  onRoute(s) { // point à l'abscisse s
    const r = this.route; let i = 1; while (i < r.length - 1 && r[i].s < s) i++;
    const a = r[i - 1], b = r[i], t = clamp((s - a.s) / (b.s - a.s)); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / (b.s - a.s), dz: (b.z - a.z) / (b.s - a.s) };
  }
  nearRoute(x, z) { // -> { s, d } projection sur l'itinéraire
    let best = 1e9, bs = 0; const r = this.route;
    for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i], ux = b.x - a.x, uz = b.z - a.z, t = clamp(((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz)), d = Math.hypot(x - a.x - ux * t, z - a.z - uz * t); if (d < best) { best = d; bs = a.s + (b.s - a.s) * t; } }
    return { s: bs, d: best };
  }
  _poles() { // de la Pêche au pied de la grande pente, des piquets de déneigement serrés ; puis des piquets de clôture jusqu'à la sortie des nuages. Du côté sud, loin de la plaque, et toujours à moins de 8 u du précédent
    const out = [], poser = (s) => { const p = this.onRoute(s); for (const e of [2.1, 2.5, 1.8, 2.9, 3.3]) { const w = e + Math.sin(s * 1.7) * .25, x = p.x + p.dz * w, z = p.z - p.dx * w; if (this.treeNear(x, z, 1.2) || this.nearRoute(x, z).d < 1.5) continue; return { x, z, y: this.hf.height(x, z), s }; } return null; };
    const cap = (s) => { const a = this.onRoute(s), b = this.onRoute(s + 7); return Math.abs(Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz)); };
    let q = poser(384); out.push(q); for (let s = 384, alt = 0; alt < 1606 && s < this.routeLen;) { const ecart = cap(s) > .12 ? 4.6 : s < 442 ? 5.8 : 7.6; let bon = null; for (let t = s + 1; t < s + 12; t += .2) { const c = poser(t); if (c && Math.hypot(c.x - q.x, c.z - q.z) <= ecart) bon = c; } if (!bon) break; q = bon; s = q.s; alt = toAlt(q.y); out.push(q); } return out;
  }
  _space(all, gap) { // jamais deux troncs trop serrés pour laisser passer un skieur
    const m = new Map(), out = [], key = (x, z) => Math.floor(x / 2) * 4096 + Math.floor(z / 2);
    all.sort((a, b) => b.h - a.h);   // on garde les plus grands
    for (const t of all) { let ok = true; for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) for (const u of m.get(key(t.x + i * 2, t.z + j * 2)) || []) if ((u.x - t.x) ** 2 + (u.z - t.z) ** 2 < gap * gap) { ok = false; break; } if (!ok) continue; const k = key(t.x, t.z); (m.get(k) || m.set(k, []).get(k)).push(t); out.push(t); }
    return out;
  }
  _trees() { // arbres placés aux maxima de la canopée LiDAR
    const { w, h, cell, x0, z0 } = SNOW, c = this.canopyMap, rnd = mulberry(1877), out = [];
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const k = j * w + i, v = c[k]; if (v < 10) continue;
      const mx = v >= c[k - 1] && v >= c[k + 1] && v >= c[k - w] && v >= c[k + w] && v >= c[k - w - 1] && v >= c[k + w + 1] && v >= c[k - w + 1] && v >= c[k + w - 1];
      if (!mx && rnd() > .06) continue; if (mx && rnd() > .85) continue;
      const x = x0 + (i + rnd()) * cell, z = z0 + (j + rnd()) * cell, hr = v / 4; if (hr > 45) continue;
      const nr = this.nearRoute(x, z); if (nr.d < 3.2 + rnd() * 1.5) continue;
      if (Math.hypot(x - this.start.x, z - this.start.z) < 9) continue;
      const o = this.hf.sample(x, z, {}); if (Math.hypot(o.gx, o.gz) > 1.5) continue;
      out.push({ x, y: o.y, z, h: clamp(hr * .4, 1.2, 12), conifer: hr > 6 ? fbm(x / 60, z / 60, 2, 5) + (toAlt(o.y) - 1150) / 700 > .42 : false, seed: rnd() });
    }
    return out;
  }
  _hash() { // grille de recherche des troncs
    const m = this._th = new Map(); this.trees.forEach((t, i) => { const k = Math.floor(t.x / 4) * 4096 + Math.floor(t.z / 4); (m.get(k) || m.set(k, []).get(k)).push(i); });
  }
  treeNear(x, z, r) { // arbre dont le tronc est à moins de r
    const a = Math.floor(x / 4), b = Math.floor(z / 4);
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) { const l = this._th.get(i * 4096 + j); if (l) for (const k of l) { const t = this.trees[k]; if ((t.x - x) ** 2 + (t.z - z) ** 2 < r * r) return t; } }
    return null;
  }
}
