// Trois styles de jeu. Un pilote regarde l'état visible (neige devant, pente, souffle) et n'agit que par les touches.
import { T, toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, mulberry } from '../core/noise.js';
import { GRIP, KICK } from './climb.js';
import { safeSpeed } from './descent.js';

const DEG = 180 / Math.PI;
export const STYLES = {
  prudent: { climb: 13, width: 17, hi: 9, lo: .55, full: .9, kickErr: .1, easeKick: true, walk: .5, look: true, slab: 1, vmax: 9.8, safe: .72, tuck: false, jump: false },
  optimal: { climb: 16.4, width: 17, hi: .5, lo: .16, full: .36, kickErr: .05, easeKick: false, walk: .62, look: true, slab: 1, vmax: 30, safe: .93, tuck: true, jump: true },
  bourrin: { climb: 90, width: 99, hi: 0, lo: -1, full: 0, kickErr: .6, easeKick: false, walk: 9, look: false, slab: 0, vmax: 99, safe: 9, tuck: true, jump: false },
};
export class Pilot {
  constructor(game, style, seed = 42) { this.seed = seed; this.g = game; this.st = STYLES[style]; this.name = style; this.reset(); }
  reset() { this.k = { left: false, right: false, up: false, down: false, space: false, e: false }; this.tack = 1; this.easing = false; this.rnd = mulberry(this.seed); this.t = 0; this.stuck = 0; this.sMax = -9; this.sT = 0; this.force = -1; this.lx = 0; this.lz = 0; this.kick = null; this.eCool = 0; this.sl0 = 0; this.slT = -99; this.o = {}; this.q = {}; this.s = {}; this.mode = ''; this.want = 0; this.tv = 0; this.tc = 0; this.dodge = 0; }
  keys(dt) {
    const g = this.g, p = g.player, k = this.k; this.t += dt; this.eCool -= dt; k.left = k.right = k.up = k.down = k.e = false; if (p.action !== 'kick') k.space = false;
    if (g.phase === 'summit' || g.phase === 'end') return k;
    if (p.action === 'kick') { this.doKick(); return k; } this.kick = null; if (p.action) return k;
    // Coincé ? on déchausse ou on se décale
    if (this.t > (this.tc || 0)) { this.tc = this.t + 1; const d = Math.hypot(p.x - this.lx, p.z - this.lz); this.stuck = d < .8 ? this.stuck + 1 : Math.max(0, this.stuck - 1); this.lx = p.x; this.lz = p.z; }
    return g.phase === 'climb' ? this.climb() : this.descend();
  }
  steer(h, dead = .06) { const d = angDiff(h, this.g.player.heading); if (d > dead) this.k.right = true; else if (d < -dead) this.k.left = true; return d; }
  doKick() { const p = this.g.player, k = this.k; if (this.kick === null) this.kick = KICK.land + (this.rnd() - .5) * 2 * this.st.kickErr; if (this.name === 'bourrin') { k.space = Math.floor(p.at * 5) % 2 === 0; return; } k.space = p.at < this.kick; }
  snowCost(x, z, ski) {
    const g = this.g, s = g.snow.sample(x, z, this.s); if (s.slab > .3 && this.st.slab) return 9;
    let c = ski ? [1.6, 4, 0, .15, .75, .1, .25, 0, 3][s.type] : [0, .1, .5, .2, .5, .2, .4, 0, 1][s.type]; if (ski > 1) { if (s.type === T.ROCK) c += 2; if (g.world.treeNear(x, z, 1.4)) c += 4; }   // en descente, un caillou ou un tronc fait tomber
    if (g.world.treeNear(x, z, 1)) c += 1.6; if (g.world.chaletNear(x, z, 2)) c += 8;
    const o = g.world.hf.sample(x, z, this.q), t = Math.hypot(o.gx, o.gz), h = g.world.hole; if (t > .84) c += Math.min(6, (t - .84) * 9);   // au-delà de 40 degrés : un mur, un puits de lapiaz
    if (Math.hypot(x - h.x, z - h.z) < h.r + 2) c += 8; return c;
  }
  best(h, dists, spread, wDev, ski, extra) { // meilleur cap autour de h
    const p = this.g.player; let bc = 1e9, bh = h; for (let i = -6; i <= 6; i++) { const a = h + i / 6 * spread, sx = Math.sin(a), sz = -Math.cos(a); let c = Math.abs(i / 6) * wDev + Math.abs(angDiff(a, p.heading)) * .12; for (const d of dists) c += this.snowCost(p.x + sx * d, p.z + sz * d, ski) / dists.length * (d < 6 ? 1.3 : 1); if (extra) c += extra(a, sx, sz); if (c < bc) { bc = c; bh = a; } } this.bc = bc; return bh;
  }
  frac(h, d0, d1) { let n = 0, b = 0; const p = this.g.player; for (let d = d0; d <= d1; d += 1) { n++; const s = this.g.snow.sample(p.x + Math.sin(h) * d, p.z - Math.cos(h) * d, this.s); if (s.type < T.POWDER || s.type === T.WATER) b++; } return b / n; }
  // Un mur dans les 11 m sous ce cap : chalet, paroi, trou ou plaque (2,4 m de dénivelé en 3 m ; un talus de route passe). On prend l'autre lacet
  mur(h) {
    const p = this.g.player, w = this.g.world, sx = Math.sin(h), sz = -Math.cos(h), T = w.hole; let a = w.hf.height(p.x, p.z), b = w.hf.height(p.x + sx * 1.5, p.z + sz * 1.5);
    for (let d = 3; d <= 12; d += 1.5) { const x = p.x + sx * d, z = p.z + sz * d, c = w.hf.height(x, z); if (Math.abs(c - a) > 2.4 || (d < 11 && (w.chaletNear(x, z, 1) || Math.hypot(x - T.x, z - T.z) < T.r + 1.5 || this.g.snow.sample(x, z, this.s).slab > .3))) return true; a = b; b = c; } return false;
  }
  // Descente : un ressaut ou un talus de plus de 31 degrés devant se passe à vitesse réduite
  ressaut(h, v) { if (!this.st.look) return 1; const p = this.g.player; for (let d = 1; d < 3 + v * 1.1; d += 1.5) { const o = this.g.world.hf.sample(p.x + Math.sin(h) * d, p.z - Math.cos(h) * d, this.q); if (Math.hypot(o.gx, o.gz) > .6) return .62; } return 1; }
  climb() {
    const g = this.g, p = g.player, st = this.st, k = this.k, w = g.world, o = w.hf.sample(p.x, p.z, this.o), up = Math.atan2(o.gx, -o.gz), tan = Math.hypot(o.gx, o.gz), slope = Math.atan(tan) * DEG;
    const nr = w.nearRoute(p.x, p.z), foot = p.mode === 'foot'; let tgt = w.onRoute(Math.min(w.routeLen, nr.s + (st.look ? 13 : 30))); if (w.routeLen - nr.s < 14) tgt = w.summit;
    if (!st.look && nr.s > w.routeLen * .57 && nr.s < w.routeLen * .8) tgt = w.summit;   // le bourrin coupe la grande pente droit au sommet, donc dans la plaque ; le lapiaz le ramène à la trace
    let h = Math.atan2(tgt.x - p.x, -(tgt.z - p.z));
    // Lacets : serrés sur la neige de la prairie, entre les chalets des Nants et dans la grande pente (la plaque est au nord), plus encore dans le lapiaz (un puits au sud) et sous la Vierge. Le talus de la route aux Nants et les derniers mètres se prennent de face
    const g0 = tan * Math.cos(angDiff(h, up)), max = Math.tan((foot ? 40 : st.look ? Math.min(Math.hypot(w.summit.x - p.x, w.summit.z - p.z) < 9 || nr.s > 198 && nr.s < 214 ? 30 : st.climb, GRIP[p.type] - 1.8 - (p.wetSkins > 0 ? 1.5 : 0)) : 90) / DEG);
    if (!foot && g.stats.slips - (this.sl0 ?? 0) >= 5) { this.sl0 = g.stats.slips; this.slT = this.slT ?? -99; if (this.t - this.slT < 26 && this.eCool < 0) { k.e = true; this.eCool = st.look ? 7 : 24; return k; } this.slT = this.t; }
    // Plus de progrès depuis 11 s (25 pour le bourrin, têtu) devant un obstacle étroit : on déchausse et on passe tout droit
    if (nr.s > this.sMax + 2) { this.sMax = nr.s; this.sT = this.t; } if (this.t - this.sT > (st.look ? 11 : 25) && !p.action) { this.sT = this.t + 6; this.force = this.t + (st.look ? 9 : 16); if (!foot) { k.e = true; this.eCool = st.look ? 9 : 24; return k; } }
    if (this.t < this.force && foot) { this.steer(h); k.up = p.breath > .3; return k; }
    if (this.stuck > 4) { this.stuck = 0; if (this.eCool < 0 && !foot && p.breath > .1) { k.e = true; this.eCool = st.look ? 7 : 24; return k; } this.dodge = this.t + 1.4; this.dodgeH = up + (this.rnd() < .5 ? 1.5 : -1.5); }
    if (this.t < (this.dodge || 0)) { this.steer(this.dodgeH); return k; }
    if (g0 > max) { // lacets
      const d = Math.acos(clamp(max / tan, 0, 1)), wd = nr.s > w.routeLen - 45 ? clamp((w.routeLen - nr.s) * .4, 2, 6) : nr.s > 606 && nr.s < 644 || nr.s > 90 && nr.s < 118 ? 4 : nr.s > 440 && nr.s < 516 || nr.s > 185 && nr.s < 260 ? 7 : st.width, r0 = w.onRoute(Math.max(0, nr.s - 5)), r1 = w.onRoute(Math.min(w.routeLen, nr.s + 5)), rh = Math.atan2(r1.x - r0.x, -(r1.z - r0.z)), rp = w.onRoute(nr.s);
      const off = (p.x - rp.x) * Math.cos(rh) + (p.z - rp.z) * Math.sin(rh), dev = (q) => Math.abs(angDiff(up + q * d, h)), near = dev(1) < dev(-1) ? 1 : -1;
      const vire = (q) => { if (q === this.want || (this.want && this.t < this.tv)) return; this.want = q; this.tv = this.t + (wd < 5 ? 2.3 : 3); };   // un lacet dure au moins deux ou trois secondes, conversion comprise
      if (!this.want || dev(near) < .4) vire(near); else if (Math.abs(off) > wd && off * Math.sin(angDiff(up + this.want * d, rh)) > 0) vire(-this.want);
      if (st.look && this.mur(up + this.want * d) && !this.mur(up - this.want * d)) vire(-this.want);
      const cur = angDiff(p.heading, up) > 0 ? 1 : -1; if (cur !== this.want && slope > 21 && Math.abs(angDiff(p.heading, up)) > .5) { if (st.easeKick && p.pace > .3) { k.down = true; return k; } k.space = true; this.kick = null; return k; }
      h = up + this.want * d;
    } else if (g0 < max * .75) this.want = 0;
    if (st.look) { const mxs = max * 1.12; h = this.best(h, [2.5, 5, 9, 13], foot ? .5 : .95, .55, !foot, (a) => { const c = tan * Math.cos(angDiff(a, up)); return Math.max(0, c / mxs - 1) * 3 + (tan > .2 ? Math.max(0, -c / tan) * 2.5 : 0); }); }
    else if (this.rnd() < .004) k.space = true;                    // le bourrin écrase la barre d'espace au hasard
    this.steer(h);
    if (st.look && this.eCool < 0) { const f = this.frac(h, 1, 11), u = p.type < T.POWDER; if (!foot && f > st.walk && u) { k.e = true; this.eCool = 5; } else if (foot && f < .25 && !u && slope < 40) { k.e = true; this.eCool = 5; } }
    else if (!st.look && foot && this.eCool < 12 && p.type >= T.POWDER && slope < 20 && nr.s < w.routeLen * .59) { k.e = true; this.eCool = 6; }
    // Allure
    if (this.easing) { k.down = p.breath < st.full; if (p.breath >= st.full) this.easing = false; } else if (p.breath < st.lo) this.easing = true;
    if (!this.easing) k.up = p.breath > st.hi; return k;
  }
  descend() {
    const g = this.g, p = g.player, st = this.st, k = this.k, w = g.world, o = w.hf.sample(p.x, p.z, this.o), nr = w.nearRoute(p.x, p.z), foot = p.mode === 'foot', v = p.speed;
    const L = foot ? 9 : clamp(8 + v * 1.25, 10, 28); let tgt = w.onRoute(Math.max(0, nr.s - L)); if (nr.s < L) tgt = w.start;
    let h = Math.atan2(tgt.x - p.x, -(tgt.z - p.z));
    if (this.stuck > 4) { this.stuck = 0; if (this.eCool < 0) { k.e = true; this.eCool = 12; return k; } this.dodge = this.t + 1; this.dodgeH = h + (this.rnd() < .5 ? 1.2 : -1.2); } if (this.t < (this.dodge || 0)) { this.steer(this.dodgeH); return k; }
    if (st.look) h = this.best(h, foot ? [2, 5] : [3, 4.5 + v * .15, 6 + v * .3, 8 + v * .5, 10 + v * .8, 13 + v], foot ? .4 : .8, .75, foot ? 0 : 2);
    this.steer(h, foot ? .1 : .05); const s = Math.atan(-(o.gx * Math.sin(h) - o.gz * Math.cos(h))) * DEG;
    if (foot) { k.up = p.breath > .3; if (this.eCool < 0) { const f = this.frac(h, 0, 14); if ((f < .3 && p.type >= T.POWDER) || (!st.look && p.type >= T.POWDER)) { k.e = true; this.eCool = 4; } } return k; }
    const near = g.snow.sample(p.x + Math.sin(h) * (2 + v * .5), p.z - Math.cos(h) * (2 + v * .5), this.s), lim = Math.min(st.vmax, st.safe * Math.min(safeSpeed(near.type, p.damage), safeSpeed(p.type, p.damage))) * this.ressaut(h, v);
    if (v > lim || (st.look && p.stability < .45 && v > 6)) k.down = true; else if (st.tuck && v < lim * .92) k.up = true; else if (v < 2.5) k.up = true;
    if (st.jump && v > 5 && p.type >= T.POWDER && !p.airborne) { const a = g.snow.sample(p.x + Math.sin(h) * 2.2, p.z - Math.cos(h) * 2.2, this.s).type, b = g.snow.sample(p.x + Math.sin(h) * (v * .8 + 1), p.z - Math.cos(h) * (v * .8 + 1), this.s).type; if (a < T.POWDER && b >= T.POWDER) k.space = true; }
    if (this.eCool < 0 && v < 1.5 && p.type < T.POWDER) { const f = this.frac(h, 0, 18); if (f > .7 && (st.look || this.stuck > 2)) { k.e = true; this.eCool = 5; } } void s;
    return k;
  }
}
