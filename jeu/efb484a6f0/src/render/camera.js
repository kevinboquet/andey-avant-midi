// Caméra de poursuite avec inertie. Montée : large et haute, plus basse et de trois quarts dans une traversée raide, où la pente se lit en diagonale ;
// brouillard : serrée ; descente : basse et nerveuse, l'horizon toujours dans l'image. Elle quitte deux fois son rail, sans jamais perdre le skieur :
// la percée (mer de nuages et chaîne) et les dix secondes au sommet. À l'approche du trou, le rail se tourne vers lui et monte ; dans les derniers mètres, il descend et vise la Vierge, debout sur le ciel. Un geste vif du joueur la ramène aussitôt derrière lui.
import * as THREE from 'three';
import { toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, smooth } from '../core/noise.js';
import { atmosUniforms } from './atmosphere.js';
import { tanguer } from './ivresse.js';
import { tempsVue } from '../sim/genepi.js';

const NC = 17, PAS = .25, CASE = 6, NH = 72, TAU = Math.PI * 2;                  // angles essayés autour du skieur (± 2 rad) ; grille des arbres (u) ; ligne d'horizon tous les 5 degrés
const FACE = 117.9 * Math.PI / 180;                                               // au sommet, cap de la caméra vers le skieur : lui à gauche, la Vierge à sa droite, le mont Blanc (121,6 degrés) au milieu, au-dessus d'eux
// Cadres : distance, hauteur, champ, part du ciel au-dessus de l'horizon, écart permis au cap du skieur (rad)
// Percée : tient = durée visée (s), prise = durée à partir de laquelle elle a eu lieu ; beau = ampleur du panorama exigée d'emblée (1 : la nappe et la chaîne traversent l'image), mieux = passé patience (s) ou pendant une pause ; pres : la même vue de plus près, quand des sapins gênent le recul ; large : champ le plus ouvert, quand la pente plonge ; bas : place du skieur sous le milieu de l'image, au-dessus des touches ; pas : écart entre deux angles essayés ; face = angle au-delà duquel il marcherait droit sur l'objectif
const PERCEE = { d: 24, h: 13.5, pres: .72, fov: 46, large: 56, ciel: .2, bas: .42, pas: .3, min: .5, max: 2.4, tient: 3.4, prise: 1.3, beau: .85, mieux: .5, patience: 9, face: 2.75 };
const TROU = { loin: 42, pres: 32, d: 22, h: 9, fov: 48, max: 1 }, CIME = { voir: 75, loin: 26, pres: 12, d: 12, h: 2.2, fov: 40, vise: 2.3, max: 1.1 }, COTE = { d: 17, h: 3, max: .8 }, FILE = { d: 9, h: 2.6, max: .45 };      // trou : distances où le rail commence et finit de se tourner vers lui ; CIME, de même vers la Vierge (voir : distance d'où elle reste dans l'image, vise : hauteur visée au-dessus des pieds)
const HAMEAU = { max: 1.25, loin: 34 };                                           // entre les maisons : écart permis au rail ; distance d'où un chalet compte
const VIF = { slip: 1, fall: 1, avalanche: 1 };                                    // ce qui rappelle la caméra derrière le skieur
const TOUR = { monte: 1.8, vue: 1.5, file: 1.1 }, LACETS = { large: 8.5, serre: 5.5, calme: .62 };                                 // rotation la plus rapide (rad/s) : en montée, pendant la percée, en descente ; lacets : secondes entre deux conversions d'où la caméra cesse peu à peu de suivre chacun d'eux pour regarder la pente, et de combien

// Volume d'un chalet : ses murs, puis son toit à deux pans et la neige dessus, qui débordent. Le grand côté porte le faîte. Mêmes cotes que render/chalets.js, au plus large
const PAN = .46, DEBORD = [1.2, .95], AVANT = .6, NEIGE = .75; export const faite = (o) => o.y + o.h + PAN * o.b + NEIGE;
// Part du trajet (x, y, z) -> (X, Y, Z) où l'on entre dans un chalet grossi de m (0 : on y est déjà), 2 s'il passe à côté ou au-dessus. Rend la sortie dans T1
let T1 = 0, t0 = 0, t1 = 0; const coupe = (f, g) => { if (f > 0) { if (g > 0) t0 = 2; else t0 = Math.max(t0, f / (f - g)); } else if (g > 0) t1 = Math.min(t1, f / (f - g)); };
export function mur(o, x, y, z, X, Y, Z, m) {
  const ex = X - x, ez = Z - z, ax = x - o.x, az = z - o.z, q = clamp(-(ax * ex + az * ez) / (ex * ex + ez * ez || 1)), R = o.a + o.b + 1.6 + m; if ((ax + ex * q) ** 2 + (az + ez * q) ** 2 > R * R) return 2;
  const s = Math.sin(o.cap), c = -Math.cos(o.cap), u = ax * s + az * c, v = az * s - ax * c, U = u + ex * s + ez * c, V = v + ez * s - ex * c, h = y - o.y - o.h, H = Y - o.y - o.h; let r = 2; T1 = 0;
  for (let k = 0; k < 2; k++) {
    const A = o.a + m + k * DEBORD[0], B = o.b + m + k * DEBORD[1]; t0 = 0; t1 = 1; coupe(u - A, U - A); coupe(-u - A, -U - A); coupe(v - B, V - B); coupe(-v - B, -V - B);
    if (k) { const l = PAN * o.b + NEIGE + m; coupe(-h - AVANT - m, -H - AVANT - m); coupe(h + PAN * v - l, H + PAN * V - l); coupe(h - PAN * v - l, H - PAN * V - l); } else coupe(h - m, H - m); if (t0 > t1) continue; r = Math.min(r, t0); T1 = Math.max(T1, t1);
  } return r;
}
// Ramène un point entré dans un chalet grossi de m à la face la plus proche : mur, bord ou pan du toit
function sortir(o, P, m) {
  const s = Math.sin(o.cap), c = -Math.cos(o.cap), dx = P.x - o.x, dz = P.z - o.z, u = dx * s + dz * c, v = dz * s - dx * c, h = P.y - o.y - o.h, k = h > -AVANT - m ? 1 : 0, x = o.a + m + k * DEBORD[0] - Math.abs(u), y = o.b + m + k * DEBORD[1] - Math.abs(v), t = PAN * (o.b - Math.abs(v)) + NEIGE + m - h;
  if (k && t < x && t < y) { P.y += t; return; } const U = x < y ? u + (Math.sign(u) || 1) * x : u, V = x < y ? v : v + (Math.sign(v) || 1) * y; P.x = o.x + U * s - V * c; P.z = o.z + U * c + V * s;
}
const MARGES = [.7, .25, .02], marge = (o, x, y, z) => MARGES.find((m) => mur(o, x, y, z, x, y, z, m)) ?? -1;                              // la plus large qui laisse le skieur dehors : il peut longer un mur, sous l'avant-toit. -1 : l'épaule au mur, on part d'un pas vers l'oeil

export class ChaseCamera {
  constructor(cam, world, snow) {
    this.cam = cam; this.world = world; this.snow = snow; this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.yaw = 0; this.shake = 0; this.fov = 48; this.dist = 13; this.up = 5; this.T = 0; this.roll = 0;
    this.off = 0; this.vo = 0; this.but = 0; this.tb = 9; this.an = new THREE.Vector3(); this.a = 0; this.lev = 0; this.vl = 0; this.note = new Float32Array(NC); this.pano = new Float32Array(NC); this.recul = new Float32Array(NC); this.i = 0;                              // écart latéral, sa vitesse, sa consigne ; notes des angles essayés, ampleur de leur panorama
    this.v = 0; this.vv = 0; this.rv = 0; this.va = 0; this.tr = 0; this.vt = 0; this.ci = 0; this.vc = 0; this.vois = 0; this.vue = null; this.cap = 0; this.dep = 0; this.mx = 0; this.mz = 0; this.ch = []; this.chx = 1e9; this.chz = 0; this.br = 1; this.vb = 0; this._semer(); this._horizon();
  }
  // Arbres et piquets rangés par cases : la caméra cherche seule où passer
  _semer() {
    const t = this.sem = this.world.trees.concat(this.world.poles.map((p) => ({ x: p.x, y: p.y, z: p.z, h: 1.75 })), [this.world.vierge]), g = this.world.hf.near, W = this.W = Math.ceil(g.w * g.cell / CASE), H = this.H = Math.ceil(g.h * g.cell / CASE), c = this.c = new Uint32Array(W * H + 1), id = this.id = new Uint32Array(t.length), k = (e) => clamp((e.z - g.z0) / CASE | 0, 0, H - 1) * W + clamp((e.x - g.x0) / CASE | 0, 0, W - 1);
    for (const e of t) c[k(e) + 1]++; for (let i = 1; i < c.length; i++) c[i] += c[i - 1]; const p = c.slice(); t.forEach((e, i) => { id[p[k(e)]++] = i; });
  }
  // Pente (tangente) sous laquelle se découpe la chaîne, par cap : dit où regarder
  _horizon() {
    this.hor = new Float32Array(NH); const { hf } = this.world, x = -230, z = 60, y = 200;
    for (let i = 0; i < NH; i++) { const a = i / NH * TAU, s = Math.sin(a), c = -Math.cos(a); let e = -.004; for (let t = 900; t < 27000; t *= 1.09) e = Math.max(e, (hf.height(x + s * t, z + c * t) - y) / t); this.hor[i] = e; }
  }
  // Chalets à portée du skieur, relevés tous les quatre pas
  _maisons(p) { if (Math.hypot(p.x - this.chx, p.z - this.chz) < 4) return; this.chx = p.x; this.chz = p.z; this.ch = (this.world.chalets || []).filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < HAMEAU.loin + 6 + o.a); }
  _longer(x, z) { const b = this.ch.length && this.world.butee(x, z, .5), l = this.l || (this.l = { x: 0, y: 0, z: 0 }); l.x = b ? b.x : x; l.z = b ? b.z : z; return l; }   // devant un mur, il ne passera pas au travers : il le longera
  ground(x, z) { return this.world.hf.height(x, z) + this.snow.surface(x, z); }

  // Gêne de la végétation pour un oeil en (x, y, z) tourné vers le skieur (cap sx, sz à la distance D) : sapin contre l'objectif ou devant lui
  _gene(x, y, z, sx, sz, D, p) {
    const g = this.world.hf.near, T = this.sem; let o = 0;
    for (const c of this.ch) { // une maison entre eux le cache pour de bon ; contre l'objectif, elle mange l'image
      const X = x + sx * D, Z = z + sz * D, m = marge(c, X, p.y + 1.2, Z); if (mur(c, x, y, z, X - (m < 0 ? sx * .8 : 0), p.y + 1.2, Z - (m < 0 ? sz * .8 : 0), Math.max(m, .02)) < 2) { o += 2; continue; } const s = Math.sin(c.cap), k = -Math.cos(c.cap), dx = c.x - x, dz = c.z - z, f = dx * sx + dz * sz; if (y > faite(c) || f < -c.a) continue;
      const d = Math.hypot(Math.max(Math.abs(dx * s + dz * k) - c.a, 0), Math.max(Math.abs(dz * s - dx * k) - c.b, 0)), w = 1 - (d - .8) / 6; if (w > 0) o += Math.min(w * w, 1) * 1.6;
    }
    for (let q = 0; q < D; q += CASE) {
      const X = x + sx * q, Z = z + sz * q, a = (X - g.x0) / CASE | 0, b = (Z - g.z0) / CASE | 0;
      for (let j = Math.max(0, b - 1); j <= b + 1 && j < this.H; j++) for (let i = Math.max(0, a - 1); i <= a + 1 && i < this.W; i++) for (let n = this.c[j * this.W + i], e = this.c[j * this.W + i + 1]; n < e; n++) {
        const t = T[this.id[n]], dx = t.x - x, dz = t.z - z, f = dx * sx + dz * sz; if (f < q - CASE * .5 || f >= q + CASE * .5 && q + CASE < D || f > D - 1) continue;   // chaque arbre compte une fois
        const l = Math.abs(dx * sz - dz * sx), haut = t.y + t.h - lerp(y, p.y + 1, f / D); if (haut < 0) continue;
        const R = t.h * .19 * clamp(haut / t.h * 1.1, .15, 1); if (l < R + .5) o += t.h === 1.75 ? .1 : .55; if (f < 11) { const w = 1 - Math.max(0, Math.hypot(f, l) - R) / 11; if (w > 0 && l < f * 1.15 + R) o += w * w * 2.2 * clamp(haut / 2); }
      }
    }
    return o;
  }
  // Sapins juste derrière lui dans l'axe du regard : sa petite silhouette s'y perdrait
  _fond(p, mx, mz, sx, sz, V) { const q = this._q || (this._q = { y: 0 }), x = p.x + mx, z = p.z + mz, y = this.world.hf.height(x, z) + 1; q.y = y - 1 - 26 * (V.h - 1) / V.d; return this._gene(x + sx, y, z + sz, sx, sz, 26, q); }
  // Note d'un angle : dégagé, ouvert sur le vide et sur la chaîne, pas trop loin du dos du skieur
  _noter(i, g, V) {
    const p = g.player, off = (i - (NC >> 1)) * (V.pas || PAS); if (Math.abs(off) > V.max + .01 || Math.abs(off) < (V.min || 0)) { this.note[i] = -9; return; }
    const fast = V === FILE, pas = fast ? 1.2 : 0, l = this._longer(p.x + (p.vx || 0) * pas, p.z + (p.vz || 0) * pas), X = l.x, Z = l.z, a = (this.vue ? this.dep : V === HAMEAU ? this.vers : this.yaw) + off;
    const sx = Math.sin(a), sz = -Math.cos(a), x = X - sx * V.d, z = Z - sz * V.d, { hf } = this.world, y = Math.max(p.y + V.h, hf.height(x, z) + 1.6);
    if (V === PERCEE) { // le temps de s'ouvrir, il sera plus loin : ce qui compte est là où il passe dans les cinq secondes, à l'une ou l'autre distance ; il se détache mieux sur la nappe que sur des sapins
      const v = p.action === 'rest' ? 0 : 4, q = this._pano(i, V, x, y, z, a, off), face = .5 * smooth(1.9, V.face, Math.abs(angDiff(a, this.dep))) + .5 * smooth(1.9, V.face, Math.abs(angDiff(a, this.apres))) + .1 * Math.abs(angDiff(a, this.a)); let b = -9;
      for (const c of [1, V.pres]) { let n = 0; for (let q = .5; q < 5; q++) { const e = v * q, mx = Math.sin(this.dep) * e, mz = -Math.cos(this.dep) * e, x = X + mx - sx * V.d * c, z = Z + mz - sz * V.d * c, y1 = hf.height(X + mx, Z + mz); l.x = X + mx; l.z = Z + mz; l.y = y1; n -= .3 * Math.min(1.2, this._gene(x, Math.max(y1 + V.h * c, hf.height(x, z) + 1.9), z, sx, sz, V.d * c, l)) + .1 * Math.min(1.5, this._fond(p, mx, mz, sx, sz, V)); } if (n - (c < 1 ? .15 : 0) > b) { b = n; this.recul[i] = c; } }
      this.note[i] = b + Math.min(q, 1.35) - face; return;
    }
    let s = -this._gene(x, y, z, sx, sz, V.d, p);
    if (V === HAMEAU) { const e = Math.max(p.speed, 1.5); for (let q = 1.3; q < 3; q += 1.3) { const l = this._longer(p.x + Math.sin(p.travel) * e * q, p.z - Math.cos(p.travel) * e * q), x1 = l.x - sx * V.d, z1 = l.z - sz * V.d; l.y = hf.height(l.x, l.z); s -= (1.1 - q * .25) * this._gene(x1, Math.max(l.y + V.h, hf.height(x1, z1) + 1.6), z1, sx, sz, V.d, l); } this.note[i] = s - Math.abs(off) * .35 - Math.abs(off - this.but) * .25; return; }
    if (fast) { this.note[i] = s - Math.abs(off) * .25 - Math.abs(off - this.but) * .5; return; }
    const o = this._pano(i, V, x, y, z, a, off);
    const L = atmosUniforms.uSunDir.value, c = (L.x * sx + L.z * sz) / (Math.hypot(L.x, L.z) || 1);
    this.note[i] = s + o * .22 - Math.abs(off) * .1 - .35 * smooth(.9, 1, c) - Math.abs(off - this.but) * .22 - (Math.abs(off) > .3 ? 0 : .12);
  }
  // Cinq regards à travers l'image : la nappe qui se découvre sous l'horizon (m), la chaîne qui dépasse de la pente (h)
  _pano(i, V, x, y, z, a, off) {
    const { hf } = this.world; let m = 0, h = 0, o = 0; const c0 = V === PERCEE ? a - Math.sign(off) * .19 : a; for (let k = -2; k < 3; k++) { const b = c0 + k * .24, bx = Math.sin(b), bz = -Math.cos(b); let e = -1; for (let t = 14; t < 400; t *= 1.7) e = Math.max(e, (hf.height(x + bx * t, z + bz * t) - y) / t); const c = this.hor[(Math.round(b / TAU * NH) % NH + NH) % NH]; m += clamp(-e * 4); h += clamp((c - Math.max(e, 0)) * 9); o += clamp((c - e) * 14 + .5) * (.55 + Math.min(.6, c * 6)); }
    return V === PERCEE ? this.pano[i] = (m + h * 1.2) / 5 : o;
  }
  // Sapin bas droit devant l'objectif : de combien monter pour le voir de haut. Trop grand, on n'essaie pas
  _survol(x, y, z, sx, sz) {
    const g = this.world.hf.near, T = this.sem, a = (x - g.x0) / CASE | 0, b = (z - g.z0) / CASE | 0; let o = 0;
    for (const c of this.ch) if (mur(c, x, c.y, z, x + sx * 17, c.y, z + sz * 17, .9) < 2 && T1 < .72) { const m = faite(c) + 1 - y + T1 * 17 * .22; if (m > 0 && m < 8) o = Math.max(o, Math.min(m, 6) * smooth(8, 6.5, m)); }   // par-dessus un toit bas, sauf s'il longe la maison : l'avant-toit le cacherait
    for (let j = Math.max(0, b - 3); j <= b + 3 && j < this.H; j++) for (let i = Math.max(0, a - 3); i <= a + 3 && i < this.W; i++) for (let n = this.c[j * this.W + i], e = this.c[j * this.W + i + 1]; n < e; n++) {
      const t = T[this.id[n]], dx = t.x - x, dz = t.z - z, f = dx * sx + dz * sz, l = Math.abs(dx * sz - dz * sx), R = t.h * .19; if (f < -R - 1 || f > 15 || l > R + .8 + Math.max(0, f) * .5) continue; const m = t.y + t.h + .6 - y + f * .3; if (m > 0 && m < 7) o = Math.max(o, Math.min(m, 4.5) * smooth(15, 9, f) * smooth(7, 5.5, m));
    }
    return o;
  }
  // Idem là où l'oeil sera dans un et deux temps : les sapins arrivent le plus souvent de côté
  _passer(x, y, z, sx, sz, p, dt) {
    let o = this._survol(x, y, z, sx, sz); const e = p.speed * dt, mx = Math.sin(p.travel) * e, mz = -Math.cos(p.travel) * e; if (p.speed > .5) for (let i = 1; i < 4; i++) { const X = x + mx * i, Z = z + mz * i; o = Math.max(o, this._survol(X, Math.max(y, this.world.hf.height(X, Z) + 1.8), Z, sx, sz) * (1.05 - i * .1)); } return o;
  }
  _ample(m) { let b = -1; for (let i = 0; i < NC; i++) if (this.note[i] > -9 && this.pano[i] >= m && this.note[i] > this.pano[i] - 1.1 && (b < 0 || this.note[i] > this.note[b])) b = i; return b; }   // le mieux noté de ceux dont le panorama suffit et que rien n'encombre ; -1 : aucun
  _meilleur() { let b = NC >> 1; for (let i = 0; i < NC; i++) if (this.note[i] > this.note[b]) b = i; return b; }

  // Rail : cap, recul, hauteur, visée (devant le skieur, au-dessus de lui), champ
  target(g) {
    const p = g.player, alt = toAlt(p.y), fog = smooth(1455, 1500, alt) * (1 - smooth(1560, 1610, alt)), sp = clamp(p.speed / 16), t = this.t || (this.t = {}); let yaw, dist, up, ahead, lift, fov; t.cote = 0;
    if (g.phase === 'descent' || g.phase === 'end') { yaw = p.speed > 1.5 ? Math.atan2(p.vx, -p.vz) : p.heading; dist = lerp(8, 10.5, sp); up = lerp(2.7, 1.9, sp); ahead = 7; lift = 1; fov = lerp(56, 74, sp); }
    else {
      yaw = p.action === 'kick' && p.kickSet !== null ? p.kickTo : p.travel ?? p.heading; const f = 26, h = this.ground(p.x + Math.sin(yaw) * f, p.z - Math.cos(yaw) * f) - p.y, k = Math.hypot(p.nx, p.nz), tr = k > .01 ? Math.abs(p.nx * Math.cos(yaw) + p.nz * Math.sin(yaw)) / k : 0;
      t.cote = smooth(.34, .56, k) * smooth(.45, .8, tr) * smooth(1612, 1640, alt); dist = lerp(20, COTE.d, t.cote); up = lerp(5, COTE.h, t.cote); ahead = 14; fov = 47; lift = 1.4 + clamp(h * .34, -2, 5.5);
    }
    if (g.phase === 'summit') { yaw = this.yaw; dist = 8.5; up = 2.1; ahead = 12; lift = 1.9; fov = 42; }
    t.vers = p.action === 'kick' && !p.kickEasy ? p.kickTo : yaw; if (this.sr > .01 && g.phase === 'climb' && this.mx * this.mx + this.mz * this.mz > .04) { const m = Math.atan2(-this.mx, this.mz), q = 1 - LACETS.calme * this.sr; yaw = m + angDiff(yaw, m) * q; t.vers = m + angDiff(t.vers, m) * q; }
    t.yaw = yaw; t.dist = lerp(dist, 8.2, fog); t.up = lerp(up, 2.5, fog); t.ahead = ahead; t.lift = lerp(lift, 1.5, fog); t.fov = lerp(fov, 53, fog); return t;
  }
  snap(g) {
    this.off = this.vo = this.but = this.v = this.vv = this.rv = this.va = this.tr = this.vt = this.ci = this.vc = this.vois = this.lev = this.vl = this.roll = this.shake = 0; this.vue = null; this.vite = 0; this.tb = 9; this.te = -1; this.ici = undefined; this.tele = 0; this.note.fill(0); this.i0 = this.i;
    this.br = 1; this.vb = 0; this.chx = 1e9; this.sortie = -1; this.tient = this.trav = this.repit = 0; this.essais = this.apres = this.tours = this.serre = this.sr = this.vsr = 0; this.tk = -99; this.k0 = false; this.neuf = this.sous = false;                                                          // percée : temps depuis la sortie des nuages (-1 : pas sorti, -2 : c'est fait), durée tenue, âge de la traversée, commencée par une conversion ou non
    const t = this.target(g); this.yaw = t.yaw; this.dist = t.dist; this.up = t.up; this.fov = t.fov; this.pos.set(1e9, 0, 0); this.update(0, g);
  }

  // Quand ouvrir la percée, quand la refermer. Une fois par montée ; si elle a tenu trop peu, elle se représente à la traversée suivante
  _moments(dt, g, first) {
    const p = g.player, u = atmosUniforms, monte = g.phase === 'climb', act = p.action; if (first) { this.cl = p.travel; return; }
    if (act === 'kick' && !this.k0) { this.serre = smooth(LACETS.large, LACETS.serre, this.T - this.tk); this.tk = this.T; } this.k0 = act === 'kick'; this._ressort('sr', 'vsr', monte && this.T - this.tk < LACETS.large ? this.serre : 0, 1.4, dt);
    // Changement franc : le cap du moment s'écarte de sa moyenne sur une seconde. Les petites corrections ne comptent pas
    this.cl = act === 'kick' ? p.travel : this.cl + angDiff(p.travel, this.cl) * (1 - Math.exp(-dt * 1.1)); const e = Math.abs(angDiff(p.travel, this.cl)); let vif = !!VIF[act] || e > .55; for (const x of g.events) if (x.type === 'slab' || x.type === 'slip' || x.type === 'fall') vif = true;
    if (act === 'kick') { this.trav = 0; this.neuf = true; } else if (vif || act === 'swap') { this.trav = 0; this.neuf = false; } else this.trav += dt;
    if (monte && u.uTrou.value.y < .02) { this.sous = true; if (this.sortie > 0) this.sortie = -1; } if (this.sortie >= 0) this.sortie += dt; else if (this.sortie === -1 && this.sous && u.uTrou.value.y > .3) this.sortie = 0;
    // Le bon instant : dès que l'oeil perce, quand un ski de conversion vient d'être posé (la vue se choisit pendant qu'il pivote, puis s'ouvre sur toute la longueur du lacet), sur une longue ligne droite ou à une pause. Jamais entre l'appui et la pose : la jauge ne bouge pas
    this.repit -= dt; const pause = act === 'rest', tourne = act === 'kick' && !p.kickEasy, pose = tourne && p.kickSet !== null, cap = tourne ? p.kickTo : p.travel, bon = pause ? p.actionT < .3 : tourne || !act && p.speed > .6 && e < .3 && (this.neuf && this.trav < .7 || this.trav > 3.5);
    if (!this.vue && monte && bon && this.sortie >= 0 && this.repit <= 0 && this.rv <= 0 && toAlt(p.y) < 1720) { const m = Math.atan2(-p.nx, p.nz); this.vue = this.V = PERCEE; this.i0 = this.i; this.pret = this.demi = false; this.choix = -1; this.fl = PERCEE.fov; this.dep = cap; this.apres = 2 * m - cap; this.tient = this.vite = 0; }   // apres : cap du lacet suivant
    if (this.vue) {
      if (!this.pret && this.choix < 0 && this.i - this.i0 >= NC) { const b = this.choix = this._ample(pause || this.sortie > PERCEE.patience ? PERCEE.mieux : PERCEE.beau); if (b < 0) { this.vue = null; this.i0 = this.i; this.repit = pause ? 5 : 1; return; } }   // toutes les notes ont été refaites pour ce cadre
      if (!this.pret && this.choix >= 0 && (!tourne || pose)) { this.pret = true; this.ec = (this.choix - (NC >> 1)) * PERCEE.pas; this.pr = this.recul[this.choix]; this.cap = this.a + angDiff(this.dep + this.ec, this.a); this.tours = angDiff(this.yaw + this.off, this.cap); }
      if (this.v > .92 && Math.abs(this.a - this.cap) < .2) this.tient += dt;
      // Sa route doit rester à l'image : on rend la main s'il s'écarte du cap de départ, ou s'il marche vers l'objectif. Une conversion se fait sur place : la vue la traverse sans bouger et attend qu'elle soit posée pour se refermer
      if (this.pret && act === 'kick' && p.kickSet === null) this.demi = true; const ou = this.pret ? Math.abs(angDiff(p.travel, this.cap)) : 0, loin = act !== 'kick' && (this.demi ? ou > PERCEE.face : Math.abs(angDiff(p.travel, this.dep)) > .8 || ou > Math.max(1.6, Math.abs(this.ec) + .8)), fini = this.tient > PERCEE.tient && (!tourne || pose);
      if (vif || loin || !monte || fini) { this.vue = null; this.i0 = this.i; this.vite = fini ? 0 : 1; this.repit = 4; if (this.v > .999) this.tours = angDiff(this.tours, 0); if (this.tient >= PERCEE.prise || this.pret && ++this.essais > 1) this.sortie = -2; }
    }
  }
  // Approche du trou : de 0 à 1 quand il est devant et à portée. Suit la distance et non l'instant : les conversions ne l'interrompent pas
  _trou(dt, g) {
    const p = g.player, h = this.world.hole, dx = h.x - p.x, dz = h.z - p.z; this.hc = Math.atan2(dx, -dz); this.hd = Math.hypot(dx, dz);
    this._ressort('tr', 'vt', g.phase === 'climb' ? smooth(TROU.loin, TROU.pres, this.hd) * smooth(-.45, .1, Math.cos(angDiff(this.hc, p.travel))) * smooth(3, 0, p.y - h.rimY) : 0, 1.4, dt);
    const V = this.world.vierge, vx = V.x - p.x, vz = V.z - p.z; this.hv = Math.atan2(vx, -vz); this.dv = Math.hypot(vx, vz); const f = g.phase === 'climb' ? smooth(-.45, .1, Math.cos(angDiff(this.hv, p.travel))) : 0; this._ressort('ci', 'vc', smooth(CIME.loin, CIME.pres, this.dv) * f, 1.6, dt); this.vois = smooth(CIME.voir, CIME.voir * .6, this.dv) * f;
  }

  update(dt, g) {
    const p = g.player, first = this.pos.x > 1e8, t = this.target(g), fast = g.phase === 'descent' || g.phase === 'end', haut = g.phase === 'summit', k = (r) => 1 - Math.exp(-r * dt); this.T += dt; this._moments(dt, g, first); this._trou(dt, g);
    const tr = this.tr < 1e-3 ? 0 : this.tr; if (tr) { t.yaw += clamp(angDiff(this.hc, t.yaw) * .8, -TROU.max, TROU.max) * tr; t.vers = t.yaw; t.dist = lerp(t.dist, TROU.d, tr); t.up = lerp(t.up, TROU.h, tr); t.fov = lerp(t.fov, TROU.fov, tr); }
    const ci = this.ci < 1e-3 ? 0 : this.ci; if (ci) { t.yaw += clamp(angDiff(this.hv, t.yaw) * .85, -CIME.max, CIME.max) * ci; t.vers = t.yaw; t.dist = lerp(t.dist, CIME.d, ci); t.up = lerp(t.up, CIME.h, ci); t.fov = lerp(t.fov, CIME.fov, ci); t.lift = lerp(t.lift, CIME.vise, ci); }
    this.vers = t.vers; this._maisons(p); const ville = !fast && !haut && t.cote < .05 && this.ch.length > 0; if (ville !== this.ville) { this.ville = ville; this.i0 = this.i; } HAMEAU.d = t.dist; HAMEAU.h = t.up + this.lev;
    if (dt > 0 && !haut && (this.vue ? !this.pret : fast || ville || t.cote > .05)) for (let n = 0; n < 2; n++) { this._noter(this.i++ % NC, g, this.vue || (fast ? FILE : ville ? HAMEAU : COTE)); }
    // Trois quarts : l'angle le mieux noté, tenu tant qu'un autre n'est pas franchement meilleur. En descente, noté là où il sera dans une seconde : la caméra contourne le sapin avant lui
    this.tb += dt; if (haut || !fast && !ville && t.cote < .05) this.but = 0; else if (!this.vue && this.v < .2 && !VIF[p.action] && (ville || p.action !== 'kick') && this.i - this.i0 >= NC) { const b = this._meilleur(), o = (b - (NC >> 1)) * PAS, m = this.note[b] - this.note[clamp(Math.round(this.but / PAS) + (NC >> 1), 0, NC - 1)]; if (m > (ville ? .45 : o * this.but < 0 ? .5 : .12) && (this.tb > (fast ? .7 : ville ? 2 : 1.6) || m > (ville ? 1.2 : .5))) { this.but = o; this.tb = 0; } }
    this._ressort('off', 'vo', this.but * (fast || ville ? 1 : t.cote * (1 - tr)), fast ? 2.6 : ville ? 1.8 : 1.3, dt);
    // Ouverture de la percée : une rampe adoucie à ses deux bouts, qui se retourne en route si le joueur reprend la main
    this.rv = clamp(this.rv + (this.vue && this.pret ? dt / 1.35 : -dt / (this.vite ? .3 : 1.5))); this._ressort('v', 'vv', this.rv, !this.vue && this.vite ? 6 : 3.4, dt);
    { const r = first ? 1 : k(1.5), z = g.phase === 'climb' ? 1 : 0; this.mx += (p.nx * z - this.mx) * r; this.mz += (p.nz * z - this.mz) * r; }
    const v = this.v < 1e-3 ? 0 : Math.min(this.v, 1), V = this.V; let a, dist, up, fov, s, q = 0, loin = 0;
    if (haut) { this._sommet(p); a = this.yaw; dist = this.dist; up = this.up; fov = this.fov; }
    else {
      this.yaw += this._tour(t.yaw, this.yaw) * k(fast ? 9 : .75 + 1.9 * smooth(.45, 1.5, Math.abs(angDiff(t.yaw, this.yaw)))); this.dist += (t.dist - this.dist) * k(1.2); this.up += (t.up - this.up) * k(1.2); this.fov += (t.fov - this.fov) * k(1.6);
      a = this.yaw + this.off; if (v) { this.tours += angDiff(a - this.cap, this.tours); a = this.cap + this.tours * (1 - v); } dist = v ? lerp(this.dist, V.d * this.pr, v) : this.dist; up = v ? lerp(this.up, V.h * this.pr, v) : this.up; fov = v ? lerp(this.fov, this.fl, v) : this.fov; this.ici = a; this.te = -1;
    }
    // Le bras tourne autour d'un point qui suit le skieur avec retard : en pivotant, la caméra ne coupe jamais au plus court à travers lui
    const vif = g.phase === 'descent' || p.action === 'avalanche' || p.action === 'slip', A = this.an; if (first) { this.a = a; A.set(p.x, p.y, p.z); } else { a = this._vire(v ? a - this.a : this._tour(a, this.a), fast ? 6.5 : 8, fast ? TOUR.file : this.vue ? TOUR.vue : TOUR.monte, dt); const q = k(vif ? 9 : 3.4); A.x += (p.x - A.x) * q; A.z += (p.z - A.z) * q; }
    const sx = Math.sin(a), sz = -Math.cos(a); let wx = A.x - sx * dist, wz = A.z - sz * dist; this._ressort('lev', 'vl', haut || first ? 0 : this._passer(wx, this.pos.y - this.lev, wz, sx, sz, p, vif ? .3 : .6), vif ? 3.5 : 1.8, dt); let wy = Math.max(p.y + up, this.ground(wx, wz) + lerp(1.3, 1.9, v));
    for (let i = 1; i < 5; i++) { const f = i / 5, h = this.ground(lerp(p.x, wx, f), lerp(p.z, wz, f)) + .7, line = lerp(p.y + 1.2, wy, f); if (h > line) wy += (h - line) / f; } wy += this.lev;
    const long = dist;   // la visée garde sa portée : de tout près, un point trop proche ferait tourner la tête
    // Une maison entre eux : le bras se raccourcit avant de la toucher, et se rallonge sans hâte
    if (this.ch.length || this.br < .999) {
      let b = 1; const ex = fast ? p.vx || 0 : Math.sin(p.travel) * p.speed, ez = fast ? p.vz || 0 : -Math.cos(p.travel) * p.speed, bras = (e) => { wx = A.x + (wx - A.x) * e; wz = A.z + (wz - A.z) * e; dist *= e; wy = Math.max(p.y + 1.2 + (wy - p.y - 1.2) * e + (1 - e) * 1.4, this.ground(wx, wz) + 1.1); };
      const D = Math.hypot(wx - A.x, wz - A.z), reste = haut ? 0 : v ? (this.vue ? this.cap - a : 0) : this._tour((fast ? this.yaw : this.vers) + this.off, a), tour = fast ? TOUR.file : TOUR.monte * .9;   // là où il sera, et vers où elle tourne
      for (const c of this.ch) for (let q = 0; q < 6; q++) { const h = q * (fast ? .14 : .26), l = this._longer(A.x + ex * h, A.z + ez * h), X = l.x, Z = l.z, a1 = a + clamp(reste, -tour * h, tour * h), m = marge(c, X, p.y + 1.2, Z), k = m < 0 ? .8 : 0, e = mur(c, X - Math.sin(a1) * k, p.y + 1.2, Z + Math.cos(a1) * k, X - Math.sin(a1) * D, wy, Z + Math.cos(a1) * D, Math.max(m, .02)); if (e < 2) b = Math.min(b, Math.max(.22, e - .03) + h * .2); }
      if (first) this.br = b; else this._ressort('br', 'vb', b, b < this.br ? (fast ? 7 : 4.5) : 1.7, dt); if (this.br < .999) bras(clamp(this.br, .16, 1));
    }
    if (v) this.fl += (clamp(Math.atan((wy - p.y - 1) / dist / (1 - 2 * V.ciel + V.bas)) * 360 / Math.PI, V.fov, V.large) - this.fl) * k(2);   // de l'horizon jusqu'à lui, tout tient dans l'image
    // Visée : s place le skieur dans la largeur (-1..1), q est le tangage. de : angle sous lequel la caméra plonge sur lui
    const tv = Math.tan(fov * Math.PI / 360), th = tv * this.cam.aspect, de = Math.atan2(wy - p.y - 1, dist), bas = Math.atan(.62 * tv) - de;                    // bas : tangage au-delà duquel il sortirait par le bas
    if (haut) { s = -.3 * this.cote; q = Math.atan(lerp(.35, .37, this.tele) * tv) - de; }
    else if (fast) { s = Math.sign(this.off) * .12 * clamp(Math.abs(this.off) / .4) + this.roll * 3.2; q = Math.min(Math.max(Math.atan(.24 * tv) - de, -Math.atan(.78 * tv)), bas); }           // au tiers bas, à l'extérieur du virage : on voit où il va ; l'horizon toujours dans le cadre
    else { loin = t.ahead * .4; s = Math.sign(this.off) * .2 * clamp(Math.abs(this.off) / .6); q = Math.atan2(p.y + t.lift - wy, dist + loin); }
    if (tr) q = lerp(q, clamp(Math.atan2(this.world.hole.rimY - wy, this.hd + dist * .8) - Math.atan(.4 * tv), -de, bas), tr);      // le trou dans la moitié haute, le skieur dans la moitié basse
    if (this.vois && !haut) q = lerp(q, Math.max(q, Math.min(bas, Math.atan2(this.world.vierge.y + this.world.vierge.h - wy, this.dv + dist * .9) - Math.atan(.60 * tv))), this.vois);                  // jamais coupée par le haut de l'image
    if (v) { s = lerp(s, Math.sign(this.ec) * .3 * clamp(Math.abs(this.ec) / .6), v); q = lerp(q, clamp(-Math.atan((1 - 2 * V.ciel) * tv), -de, Math.atan(V.bas * tv) - de), v); loin *= 1 - v; }
    const c = a - Math.atan(s * th), l = long + loin, lx = wx + Math.sin(c) * l, ly = wy + Math.tan(q) * l, lz = wz - Math.cos(c) * l;
    if (first) { this.pos.set(wx, wy, wz); this.look.set(lx, ly, lz); }
    else {
      const m = k(vif ? 11 : 4.5); this.pos.x = wx; this.pos.z = wz; this.pos.y += (wy - this.pos.y) * k(vif ? 6 : 2.6); this.look.x += (lx - this.look.x) * m; this.look.y += (ly - this.look.y) * m; this.look.z += (lz - this.look.z) * m;
    }
    const P = this.pos; P.y = Math.max(P.y, this.ground(P.x, P.z) + .7);
    for (const c of this.ch) if (mur(c, P.x, P.y, P.z, P.x, P.y, P.z, .3) === 0) { sortir(c, P, .32); P.y = Math.max(P.y, this.ground(P.x, P.z) + .7); }   // jamais dans une maison : elle glisse le long du mur ou du toit
    if (!fast && !haut) { const d = Math.hypot(p.x - P.x, p.z - P.z), D = Math.hypot(this.look.x - P.x, this.look.z - P.z), m = Math.atan2(p.y + .2 - P.y, d) + Math.atan(.72 * tv); if (Math.atan2(this.look.y - P.y, D) > m) this.look.y = P.y + Math.tan(m) * D; }   // de tout près aussi, ses skis restent au-dessus des touches
    for (const e of g.events) { if (e.type === 'touch') this.shake = Math.max(this.shake, .5); if (e.type === 'land') this.shake = Math.max(this.shake, clamp(e.v / 9)); if (e.type === 'fall' || e.type === 'slab') this.shake = 1; }
    this.shake *= Math.exp(-dt * 4); const h = this.shake * .08 + (g.phase === 'descent' ? clamp(p.speed / 22) * .012 : 0), T = this.T; this.roll += ((fast ? -p.lean * .055 * clamp(p.speed / 9) : 0) - this.roll) * k(4);   // en virage, l'horizon penche un peu avec lui
    this.cam.position.set(this.pos.x + Math.sin(T * 41) * h, this.pos.y + Math.sin(T * 53) * h, this.pos.z + Math.cos(T * 47) * h); this.cam.lookAt(this.look); if (this.roll) this.cam.rotateZ(this.roll);
    this.cam.fov = fov * tanguer(this.cam, g); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
  }
  // De combien tourner pour passer d'un cap à l'autre. En montée, toujours par l'amont : la caméra reste en aval du skieur et ne balaie jamais la pente du haut
  _tour(b, a) { if (this.mx * this.mx + this.mz * this.mz < .04) return angDiff(b, a); const m = Math.atan2(-this.mx, this.mz); return angDiff(b, m) - angDiff(a, m); }
  // Ressort amorti sur l'angle, à vitesse bornée : la vue part et s'arrête sans sécheresse, même quand le skieur fait volte-face
  _vire(e, w, max, dt) { const n = Math.ceil(dt * 60) || 1, h = dt / n; let d = 0; for (let i = 0; i < n; i++) { this.va = clamp(this.va + (w * w * (e - d) - 2 * w * this.va) * h, -max, max); d += this.va * h; } return this.a += d; }
  // Ressort amorti : part et arrive sans à-coup, et se laisse reprendre en route. w : raideur (rad/s)
  _ressort(x, v, but, w, dt) { const e = Math.exp(-w * dt), d = this[x] - but, b = this[v] + w * d; this[x] = but + (d + b * dt) * e; this[v] = (this[v] - w * b * dt) * e; }
  // Dix secondes au sommet, à ses pieds : la caméra tourne par le vide du nord, voit la Vierge de face puis de profil, passe derrière eux et recule en serrant le champ.
  // Ils gardent leur taille, le mont Blanc grandit au-dessus d'eux
  _sommet(p) {
    const T = tempsVue(p); if (this.te !== 1) { this.te = 1; this.s0 = this.ici ?? this.yaw; this.dy = angDiff(FACE, this.s0); if (this.dy > 1.9) this.dy -= TAU; this.d0s = this.dist; this.u0 = this.up; this.f0 = this.fov; }
    const n = this.tele = smooth(3.4, 7, T) * (1 - smooth(8.5, 10, T)), e = smooth(0, 2.4, T); this.cote = smooth(.6, 2.6, T); this.yaw = this.s0 + this.dy * smooth(0, 5.4, T); this.dist = lerp(lerp(this.d0s, 9.5, e), 28, n); this.up = lerp(lerp(this.u0, 2.5, e), 3.4, n); this.fov = lerp(lerp(this.f0, 46, e), 16, n);
  }
}
