// Monde statique : relief, arbres, itinéraire, piquets, trou, plaque. Aucune dépendance au rendu.
import { S, SNOW, toX, toZ, toAlt, ALT0 } from '../core/constants.js';
import { Heightfield } from './heightfield.js';
import { mulberry, fbm, clamp, smooth } from '../core/noise.js';

// Itinéraire conseillé (Lambert-93) : champs de Brizon, ravin boisé, plateau de Solaison, face sud, sommet
export const ROUTE_L93 = [
  [966172, 6555530], [966128, 6555462], [966084, 6555402], [966064, 6555335], [966010, 6555292], [965945, 6555262], [965885, 6555220],
  [965835, 6555150], [965785, 6555080], [965725, 6554990], [965675, 6554925], [965600, 6554850], [965500, 6554735], [965400, 6554600],
  [965290, 6554470], [965170, 6554360], [965050, 6554280], [964930, 6554265], [964810, 6554330], [964720, 6554430], [964690, 6554515],
  [964655, 6554560], [964628, 6554600], [964636, 6554655], [964616, 6554700], [964584, 6554735], [964525, 6554768], [964460, 6554810],
  [964398, 6554872], [964345, 6554894], [964302, 6554908], [964286, 6554924], [964266, 6554943], [964247, 6554955],
];

// Écarts au point culminant (u), cap (rad) : elle regarde l'est sud-est, vers le plateau de Solaison. a, tour, muret : demi-côté du socle, de combien il est tourné sous elle, ce qui dépasse derrière ; les mêmes que SOCLE (render/vierge.js)
const VIERGE = { dx: -2.6, dz: .9, cap: 1.96, a: 1.02, h: 3.35, tour: 34 * Math.PI / 180, muret: .42 }, CROIX = { dx: .1, dz: 5.7, cap: 1.75, a: .04, h: 2.4, tour: 0, muret: 0 };

export class World {
  constructor(raw) {
    this.meta = raw.meta; this.hf = new Heightfield(raw.meta, raw); this.stat = raw.stat; this.canopyMap = raw.canopy;
    const P = ([E, N]) => { const x = toX(E), z = toZ(N); return { x, z, y: this.hf.height(x, z) }; };
    this.route = ROUTE_L93.map(P); let s = 0;
    this.route.forEach((p, i) => { if (i) s += Math.hypot(p.x - this.route[i - 1].x, p.z - this.route[i - 1].z); p.s = s; p.alt = toAlt(p.y); });
    this.routeLen = s; this.start = this.route[0];
    const m = raw.meta; this.summit = P([m.summit.E, m.summit.N]);
    // Au sommet, la Vierge d'Andey, h du sol au sommet du voile ; « pied » : là où l'on s'arrête, à deux mètres d'elle. Un peu plus bas, la croix de fer
    this.vierge = this._pose(VIERGE); this.croix = this._pose(CROIX); this.pied = { x: this.summit.x + .3, z: this.summit.z - .2 };
    this.hole = { ...P([m.hole.E, m.hole.N]), r: m.hole.r * S, rimY: (m.hole.alt - ALT0) * S };
    this.holePole = { x: this.hole.x + this.hole.r * .95, z: this.hole.z + this.hole.r * .75 }; this.holePole.y = this.hf.height(this.holePole.x, this.holePole.z);
    // Plaque à vent sur la face sud, posée en travers de la ligne directe. L'itinéraire longe l'éperon, à l'est.
    this.slab = { ...P([964508, 6554630]), rx: 74 * S, rz: 46 * S };
    this.poles = this._poles(); this.trees = this._space(this._trees(), 1.35); this._hash();
  }
  _pose({ dx, dz, ...o }) { const x = this.summit.x + dx, z = this.summit.z + dz; return { x, z, y: this.hf.height(x, z) + .1, ...o }; }
  // Socle de la Vierge ou fût de la croix à moins de r : le point ramené au bord et la normale, sinon null
  butee(x, z, r) {
    for (const o of [this.vierge, this.croix]) {
      const dx = x - o.x, dz = z - o.z, b = o.a + o.muret / 2, m = b + r; if (dx * dx + dz * dz > 2.6 * m * m) continue; const s = Math.sin(o.cap + o.tour), c = -Math.cos(o.cap + o.tour), u = dx * s + dz * c + o.muret / 2, v = dz * s - dx * c, qu = Math.max(Math.abs(u) - b, 0), qv = Math.max(Math.abs(v) - o.a, 0), d = Math.hypot(qu, qv); if (d >= r) continue;   // u : devant, v : à droite
      let nu = 0, nv = 0, e = r - d; if (d > 1e-6) { nu = Math.sign(u) * qu / d; nv = Math.sign(v) * qv / d; } else if (b - Math.abs(u) < o.a - Math.abs(v)) { nu = Math.sign(u); e = m - Math.abs(u); } else { nv = Math.sign(v) || 1; e = o.a + r - Math.abs(v); }
      const nx = nu * s - nv * c, nz = nu * c + nv * s; return { x: x + nx * e, z: z + nz * e, nx, nz };
    } return null;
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
  _poles() { // piquets de déneigement du plateau, un tous les 8 m, plus serrés dans les virages
    const out = []; for (let s = 0; s < this.routeLen; s += s > 505 && s < 605 ? 5.5 : 8) { const p = this.onRoute(s), alt = toAlt(this.hf.height(p.x, p.z)); if (alt < 1462 || alt > 1600) continue; const w = Math.sin(s * .13) * 1.2 + 1.6, x = p.x - p.dz * w, z = p.z + p.dx * w; out.push({ x, z, y: this.hf.height(x, z), s }); } return out;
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
