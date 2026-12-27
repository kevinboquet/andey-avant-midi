// Le papi en collant : il double à 40 s, trace au plus sûr, attend un peu, accélère si on le rattrape, et a un avis sur tout.
// Rien ici ne touche au joueur : il s'écarte, il ne bloque pas. Seule sa trace compte, dans la neige (tassement) et à l'écran (journal).
// game.papi porte les mêmes champs que game.player, plus : phase, montre 0..1 (regarde sa montre), regard (cap où il regarde, ou null).
import { toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, mulberry, smooth } from '../core/noise.js';
import { TRACK } from './tracks.js';
import { KICK } from './climb.js';
import { PAPI } from './phrases.js';
import { MONTEE, DESCENTE, K } from './papi-trace.js';

const PAS = .5, MONT_BLANC = 2.12, MARQUE = .25;                                // MARQUE : ses points dans le journal (rupture .25 ou 1.25), pour la carte de fin
const DOUBLE = 40, ELAN = 15, RECUL = 28, COTE = 2.7;                          // il double à 40 s, parti 15 s plus tôt et 28 m derrière, à 2,7 m de côté
const PLACE = 1.15;                                                            // ses pieds ne viennent jamais plus près de ceux du joueur
const FLANE = .82, PATIENCE = 70, SOMMET = 45;                                 // allure de croisière quand on le suit ; secondes qu'il accepte de perdre à la montée, puis au sommet
export const papiDansJournal = (brk) => Math.abs(brk % 1 - MARQUE) < .1;

// --- Ligne : un point tous les 50 cm, avec cap, pente dans l'axe, abscisse sur l'itinéraire, vitesse naturelle et courbure
class Ligne {
  constructor(n) { for (const k of ['x', 'z', 'h', 'g', 's', 'v', 'c']) this[k] = new Float32Array(n); this.n = 0; this.k = []; this.len = 0; }
  // Courbe de Catmull-Rom par les points a..b de P (= [x, z, ...]), rééchantillonnée
  ajouter(P, a, b) {
    const p = (i, k) => P[clamp(i, a, b) * 2 + k], f = (i, t, k) => { const A = p(i - 1, k), B = p(i, k), C = p(i + 1, k), D = p(i + 2, k); return .5 * (2 * B + (C - A) * t + (2 * A - 5 * B + 4 * C - D) * t * t + (3 * B - A - 3 * C + D) * t * t * t); };
    const m = Math.max(1, Math.round((b - a) / PAS)); for (let q = this.n ? 1 : 0; q <= m; q++) { const u = a + (b - a) * q / m, i = Math.min(b - 1, Math.floor(u)); this.x[this.n] = f(i, u - i, 0); this.z[this.n++] = f(i, u - i, 1); }
  }
  // Reprend des points quelconques à pas constant
  uniforme(P, m) {
    let L = 0; for (let i = 1; i <= m; i++) L += Math.hypot(P[i * 2] - P[i * 2 - 2], P[i * 2 + 1] - P[i * 2 - 1]); const n = clamp(Math.round(L / PAS), 2, this.x.length - 1); this.n = n + 1; this.k.length = 0; this.x[0] = P[0]; this.z[0] = P[1]; let i = 1, a = 0, l = Math.hypot(P[2] - P[0], P[3] - P[1]);
    for (let q = 1; q <= n; q++) { const s = L * q / n; while (i < m && a + l < s) { a += l; i++; l = Math.hypot(P[i * 2] - P[i * 2 - 2], P[i * 2 + 1] - P[i * 2 - 1]); } const t = clamp((s - a) / (l || 1)); this.x[q] = P[i * 2 - 2] + (P[i * 2] - P[i * 2 - 2]) * t; this.z[q] = P[i * 2 - 1] + (P[i * 2 + 1] - P[i * 2 - 1]) * t; }
  }
  finir(w, ski) {
    const { n, x, z, h, g, s, v, c } = this, o = {}; this.len = (n - 1) * PAS; const bout = new Uint8Array(n); for (const k of this.k) bout[k] = 1;
    for (let i = 0; i < n; i++) { const a = i && !bout[i - 1] ? i - 1 : i, b = i < n - 1 && !bout[i] ? i + 1 : i; h[i] = Math.atan2(x[b] - x[a], -(z[b] - z[a])); w.hf.sample(x[i], z[i], o); g[i] = Math.atan(o.gx * Math.sin(h[i]) - o.gz * Math.cos(h[i])); s[i] = w.nearRoute(x[i], z[i]).s; }
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); c[i] = ski ? angDiff(h[b], h[a]) / ((b - a) * PAS || 1) : 0; }
    if (!ski) { for (let i = 0; i < n; i++) v[i] = Math.min(5.3, 1.92 / (Math.max(0, Math.sin(g[i])) + .13)) * 1.05 * Math.cos(g[i]); return this; }   // la croisière du jeu sur neige tassée
    // Descente : l'élan que donne la pente, borné par le virage, puis relu à l'envers pour ne jamais freiner fort
    let e = 2.4; for (let i = 0; i < n; i++) { const a = -9.81 * Math.sin(g[i]) - .42 - .0112 * e * e, q = Math.min(12.5, Math.sqrt(9.5 / (Math.abs(c[i]) + .01))); e = Math.min(q, Math.sqrt(Math.max(0, e * e + 2 * a * PAS))); e = Math.max(e, i * PAS < 4 ? 2.4 : 3.6); v[i] = e; }
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 3 * PAS)); return this;
  }
  lire(d, o) { const f = clamp(d / PAS, 0, this.n - 1.001), i = Math.floor(f), t = f - i, l = (a) => a[i] + (a[i + 1] - a[i]) * t; o.x = l(this.x); o.z = l(this.z); o.g = l(this.g); o.s = l(this.s); o.v = l(this.v); o.c = l(this.c); o.h = this.k.includes(i) ? this.h[i + 1] : this.h[i] + angDiff(this.h[i + 1], this.h[i]) * t; return o; }
}
const decoder = (D) => { const P = new Float64Array(D.length); let x = 0, z = 0; for (let i = 0; i < D.length; i += 2) { x += D[i]; z += D[i + 1]; P[i] = x / 20; P[i + 1] = z / 20; } return P; };
export class Trace {
  constructor(w) {
    const U = decoder(MONTEE), D = decoder(DESCENTE), up = this.up = new Ligne(U.length + 80), dn = this.dn = new Ligne(D.length + 8); let a = 0;
    for (const b of [...K, U.length / 2 - 1]) { up.ajouter(U, a, b); if (b < U.length / 2 - 1) up.k.push(up.n - 1); a = b; } up.finir(w, false); dn.ajouter(D, 0, D.length / 2 - 1); dn.finir(w, true);
  }
}

// --- Plume : un stylo par skieur sur le même journal. Quand la main change, les deux derniers points sont redonnés : le ruban reste continu
export class Plume {
  constructor(log, marque = 0) { this.log = log; this.marque = marque; this.a = [0, 0, 0, 0, 0]; this.b = [0, 0, 0, 0, 0]; this.vider(); }
  vider() { this.n = 0; this.pied = -1; if (this.log.main === this) this.log.main = null; }
  push(x, z, h, kind, k, brk) {
    const l = this.log, m = this.marque; if (l.n >= l.cap - 4) return;
    if (kind === TRACK.FOOT) { if ((l.n & 1) === this.pied) l.push(x, z, h, TRACK.SKIN, 0, 1 + MARQUE); this.pied = l.n & 1; }          // un point muet garde l'alternance gauche, droite
    else if (l.main !== this && !brk && this.n) { const { a, b } = this; if (this.n > 1) l.push(a[0], a[1], a[2], a[3], a[4], 1 + m); l.push(b[0], b[1], b[2], b[3], b[4], (this.n > 1 ? 0 : 1) + m); }
    l.main = this; l.push(x, z, h, kind, k, brk + m); if (brk || kind === TRACK.FOOT) this.n = 0;
    const t = this.a; this.a = this.b; this.b = t; t[0] = x; t[1] = z; t[2] = h; t[3] = kind; t[4] = k; this.n = Math.min(2, this.n + 1);
  }
}

export class Guide {
  constructor(game) {
    this.g = game; this.w = game.world; const t = new Trace(game.world); this.up = t.up; this.dn = t.dn; this.tmp = new Ligne(240); this.o = {}; this.sn = {}; this.q = {}; this.plume = new Plume(game.tracks, MARQUE); this.partie = 0; this.vue = false;
    this.tx = new Float32Array(256); this.tz = new Float32Array(256); this.p = {}; this.moments = {}; game.papi = null;
  }
  reset() {
    this.partie++; this.rnd = mulberry(this.partie * 7919 + (globalThis.document ? Date.now() % 9973 : 3)); this.t = 0; this.td = DOUBLE; this.plume.vider(); this.absent(); this.etape = 'attente'; this.moments = { double: null, sommet: null, depart: null, arrivee: null };
    this.dits = {}; this.muet = 0; this.bavard = 0; this.calme = {}; this.file = null; this.ne = 0; this.perdu = 0; this.fonce = 0; this.gap = 0; this.D = 99; this.fog = 0; this.k = 1; this.G = 15; this.arret = this.adieu = false; this.perdu2 = 0; this.n = 0;
    this.semer();
  }
  // Les pas que le joueur aurait faits pour arriver là : 40 m en ligne droite
  semer() { const q = this.g.player, sx = Math.sin(q.heading), sz = -Math.cos(q.heading); this.nt = 100; for (let i = 0; i < 100; i++) { this.tx[i] = q.x - sx * (99 - i) * .4; this.tz[i] = q.z - sz * (99 - i) * .4; } }
  absent() { this.g.papi = null; this.etape = 'absent'; }
  // Corps au repos : mêmes champs que le joueur
  naitre(x, z, h, ski) {
    Object.assign(this.p, { mode: ski ? 'ski' : 'skins', phase: ski ? 'descent' : 'climb', x, y: 0, z, vx: 0, vy: 0, vz: 0, speed: 0, heading: h, travel: h, airborne: false, airT: 0, breath: 1, pace: .4, stride: 0, action: null, actionT: 0, actionDur: 1, at: 0, kickSide: 1, kickFrom: h, kickTo: h, kickEasy: true, lean: 0, crouch: 0, brake: 0, tuck: 0, slope: 0, side: 0, damage: 0, stability: 1, type: 2, depth: .3, wet: .2, nx: 0, ny: 1, nz: 0, turn: 0, montre: 0, regard: null });
    this.v = 0; this.ex = this.ez = this.dh = this.ux = this.uz = this.creuse = 0; this.ecart = { x: 0, z: 0 }; this.pasDeCote = { x: 0, z: 0 }; this.tourne = false; this.suit = { x, z, vx: 0, vz: 0 }; this.cote = COTE; this.px = x; this.pz = z; this.cut = true; this.n = 0; this.poser(0, x, z, h); this.g.papi = this.p;
  }
  // Vue de test : m mètres devant le joueur, puis il rejoint sa trace (2 m de côté à la descente, pour qu'on le voie)
  devant(m = 6) {
    const q = this.g.player, ski = this.g.phase === 'descent', c = ski ? 2 : 0, x = q.x + Math.sin(q.heading) * m + Math.cos(q.heading) * c, z = q.z - Math.cos(q.heading) * m + Math.sin(q.heading) * c; this.naitre(x, z, q.heading, ski); this.v = ski ? 6 : 2.6; this.p.speed = this.v; this.p.vx = Math.sin(q.heading) * this.v; this.p.vz = -Math.cos(q.heading) * this.v; this.p.stride = .2; this.rejoindre();
  }
  // Pour le filmer : il part de derrière et double dans tant de secondes
  doubler(dans = ELAN) { const q = this.g.player, i = (this.nt - 1) & 255; if (Math.hypot(q.x - this.tx[i], q.z - this.tz[i]) > 1) this.semer(); this.td = this.t + dans; this.etape = 'attente'; this.g.papi = null; this.plume.vider(); }

  step(dt) {
    if (this.etape === 'absent') return; const g = this.g, q = g.player; this.t += dt; this.suivre(q); if (this.etape === 'attente') { if (this.t < this.td - ELAN || g.phase === 'summit') return; this.approcher(0); }
    const p = this.p; this.muet -= dt; this.bavard += dt; this.fonce -= dt; this.creuse -= dt; if (this.n++ % 12 === 0) this.juger(q);
    if (this.etape === 'double') this.approcher(dt); else if (this.etape === 'sommet') this.contempler(dt); else if (this.etape === 'arrivee') { p.montre += (smooth(2, 3, this.t - this.moments.arrivee) - p.montre) * dt * 4; this.poser(dt, p.x, p.z, p.heading + angDiff(this.versJoueur(), p.heading) * (1 - Math.exp(-dt * 2))); } else this.avancer(dt);
    this.tracer(); this.ecouter(dt, q);
  }
  suivre(q) { const i = (this.nt - 1) & 255; if (Math.hypot(q.x - this.tx[i], q.z - this.tz[i]) >= .4) { const j = this.nt++ & 255; this.tx[j] = q.x; this.tz[j] = q.z; } }
  // Point des pas du joueur, b mètres en arrière
  derriere(b, o) { const q = this.g.player, t = this.nt - 1, r = Math.hypot(q.x - this.tx[t & 255], q.z - this.tz[t & 255]); let f, x, z, X, Z; if (b <= r) { f = r > 0 ? b / r : 0; x = q.x; z = q.z; X = this.tx[t & 255]; Z = this.tz[t & 255]; } else { const u = Math.min(250, (b - r) / .4), i = Math.floor(u), a = (t - i) & 255, c = (t - i - 1) & 255; f = u - i; x = this.tx[a]; z = this.tz[a]; X = this.tx[c]; Z = this.tz[c]; } o.x = x + (X - x) * f; o.z = z + (Z - z) * f; return o; }
  versJoueur() { const q = this.g.player, p = this.p; return Math.atan2(q.x - p.x, -(q.z - p.z)); }

  // Dépassement : ses pas suivent ceux du joueur, déboîtent, et arrivent à sa hauteur à l'heure dite, quoi que fasse le joueur
  approcher(dt) {
    const g = this.g, q = g.player, tau = this.t - this.td, b = Math.max(0, -RECUL * tau / ELAN), A = this.derriere(b + 1.5, this.o), ax = A.x, az = A.z, B = this.derriere(Math.max(0, b - 1.5), this.o), h = Math.hypot(B.x - ax, B.z - az) > .3 ? Math.atan2(B.x - ax, -(B.z - az)) : q.heading; let x = (ax + B.x) / 2, z = (az + B.z) / 2;
    if (this.etape !== 'double') { this.etape = 'double'; const c = this.choisirCote(q), e = c * smooth(12, 4, b); this.naitre(x + Math.cos(h) * e, z + Math.sin(h) * e, h, g.phase === 'descent'); this.cote = c; this.hd = h; }
    if (b > 11 && this.n % 24 === 1) this.cote = this.choisirCote(q);
    const p = this.p; this.hd += clamp(angDiff(h, this.hd), -2.4 * dt, 2.4 * dt); const w = this.cote * smooth(12, 4, b), lead = p.speed / 6 + Math.max(0, 1.5 - b) / 2; x += Math.cos(this.hd) * w + Math.sin(this.hd) * lead; z += Math.sin(this.hd) * w - Math.cos(this.hd) * lead;
    const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz) || .01; if (d < 2.2) { x = q.x + dx / d * 2.2; z = q.z + dz / d * 2.2; }
    if (!dt) return; this.tronc(dt, x, z); x = this.nx; z = this.nz; const e = this.ecart; this.glisser(dt, e, x - p.x, z - p.z, 11, 6, 45); const nx = p.x + e.x * dt, nz = p.z + e.z * dt, v = Math.hypot(nx - p.x, nz - p.z) / dt; p.pace = .45; this.poser(dt, nx, nz, v > .6 ? p.heading + angDiff(Math.atan2(nx - p.x, -(nz - p.z)), p.heading) * (1 - Math.exp(-5 * dt)) : p.heading);
    if (tau >= 0) { this.v = p.speed; this.moments.double ??= this.t; this.creuse = 7; this.rejoindre(); this.prevoir('double', .5); }
  }
  // Du côté de sa trace, là où les troncs laissent la place
  choisirCote(q) {
    const l = this.g.phase === 'descent' ? this.dn : this.up, s = this.w.nearRoute(q.x, q.z).s + (l === this.up ? 16 : -16); let i = 0; while (i < l.n - 1 && (l === this.up ? l.s[i] < s : l.s[i] > s)) i++; const c = Math.cos(q.travel), n = Math.sin(q.travel), sg = (l.x[i] - q.x) * c + (l.z[i] - q.z) * n > 0 ? 1 : -1; let best = 1e9, r = sg * COTE;
    for (const e of [COTE, 2.2, 3.2, -COTE, -2.2, -3.2]) { let k = Math.abs(Math.abs(e) - COTE) + (e < 0 ? 1.5 : 0); for (let d = -4; d < 9; d += 1) { const x = q.x + n * d + c * e * sg, z = q.z - c * d + n * e * sg; if (this.pris(x, z)) k += 2; } if (k < best) { best = k; r = e * sg; } } return r;
  }

  // Rejoint sa trace par une courbe douce, au point qui demande le moins de détour, sans tronc sur le chemin
  rejoindre() {
    const p = this.p, ski = p.mode === 'ski', l = ski ? this.dn : this.up, s0 = this.w.nearRoute(p.x, p.z).s, h = p.heading, sg = ski ? -1 : 1, m = 40, P = new Float64Array((m + 1) * 2); let a = 0, best = 1e9, bi = -1; while (a < l.n - 40 && (l.s[a] - s0) * sg < 1) a++;
    const courbe = (i) => { const X = l.x[i], Z = l.z[i], d = Math.hypot(X - p.x, Z - p.z), H = l.h[i]; for (let q = 0; q <= m; q++) { const t = q / m, t2 = t * t, t3 = t2 * t, u = 2 * t3 - 3 * t2 + 1, v = t3 - 2 * t2 + t, r = -2 * t3 + 3 * t2, y = t3 - t2; P[q * 2] = u * p.x + v * d * Math.sin(h) + r * X + y * d * Math.sin(H); P[q * 2 + 1] = u * p.z - v * d * Math.cos(h) + r * Z - y * d * Math.cos(H); } return d; };
    for (let i = a; i < Math.min(l.n - 12, a + 130); i += 2) {
      if (l.k.some((k) => k >= i - 1 && k < i + 5)) continue; const d = courbe(i); if (d < 5) continue; const c = Math.atan2(l.x[i] - p.x, -(l.z[i] - p.z)); this.w.hf.sample((p.x + l.x[i]) / 2, (p.z + l.z[i]) / 2, this.o); const g = Math.atan(this.o.gx * Math.sin(c) - this.o.gz * Math.cos(c)) * 57.3;
      let e = d + 9 * Math.abs(angDiff(c, h)) + 9 * Math.abs(angDiff(l.h[i], c)) + Math.max(0, Math.abs(g) - (ski ? 28 : 15)) * 2; for (let q = 2; q < m; q += 2) if (this.w.treeNear(P[q * 2], P[q * 2 + 1], .85)) e += 9; else if (this.w.chaletNear(P[q * 2], P[q * 2 + 1], 1.1)) e += 40; if (e < best) { best = e; bi = i; }
    }
    if (bi < 0) bi = Math.min(a, l.n - 12); courbe(bi); const T = this.tmp; T.uniforme(P, m); T.finir(this.w, ski); this.suite = [l, bi * PAS]; this.l = T; this.d = 0; this.ik = 0; this.ex = this.ez = this.ux = this.uz = this.ecart.x = this.ecart.z = this.pasDeCote.x = this.pasDeCote.z = 0; this.dh = angDiff(p.heading, T.h[0]); this.etape = 'rejoint';
  }

  // Dix fois par seconde : où est le joueur, faut-il l'attendre ou filer
  juger(q) {
    const p = this.p, g = this.g, s = this.w.nearRoute(q.x, q.z).s, sp = this.etape === 'trace' || this.etape === 'rejoint' ? this.l.lire(this.d, this.q).s : this.w.nearRoute(p.x, p.z).s, alt = toAlt(q.y), bas = p.phase === 'descent' || p.phase === 'end', memeSens = bas === (g.phase === 'descent' || g.phase === 'end'); this.D = Math.hypot(q.x - p.x, q.z - p.z); this.fog = smooth(1455, 1500, alt) * (1 - smooth(1560, 1610, alt)); const voile = smooth(1370, 1440, alt) * (1 - smooth(1570, 1620, alt));      // dès qu'on y voit moins, il reste plus près
    const gap = !memeSens ? (bas ? 999 : -999) : bas ? s - sp : sp - s; if (this.gap < -2 && gap > .5 && gap < 30 && this.D < 16) this.prevoir('redouble', .3); this.gap = gap;
    const G = this.G = bas ? lerp(24, 10, voile) : lerp(15, 5.5, voile), perdu = bas ? this.perdu2 : this.perdu, prime = bas ? 12 : PATIENCE;
    if (this.arret) this.arret = gap > G * 1.25 && this.D > 7 && this.perdu < PATIENCE && !bas; else this.arret = gap > G * 2.1 && this.perdu < PATIENCE - 6 && !bas && g.phase === 'climb';
    // Devant sans forcer : qui le suit de près monte à son pas, qui le dépasse le réveille
    const pas = bas ? 1.02 : FLANE; this.k = this.fonce > 0 ? 1.22 : gap < 0 ? lerp(pas + .1, 1.45, clamp(-gap / 8)) : gap < G ? lerp(pas + .1, pas, clamp(gap / 4)) : perdu < prime ? lerp(pas, bas ? .8 : .55, clamp((gap - G) / (G * (bas ? 2 : 1)))) : pas + .08;
    if (bas) this.k = Math.min(this.k, 1.1);
    if (this.D < 3.8 && Math.abs(gap) < 5 && q.speed > .8 && !q.action && this.fonce < -20 && this.etape === 'trace' && gap > -1) { this.fonce = 4; this.prevoir('rattrape', .25); }
    else if (gap < -3 && gap > -13 && this.D < (bas ? 6 : 13)) this.prevoir('devant', .4);
  }
  avancer(dt) {
    const p = this.p, l = this.l, g = this.g, q = g.player, ski = p.mode === 'ski';
    if (p.action === 'kick') { // conversion propre, au bon moment
      p.at += dt; p.actionT = clamp(p.at / KICK.total); p.travel = p.at > KICK.land ? p.kickFrom + angDiff(p.kickTo, p.kickFrom) * clamp((p.at - KICK.land) / (KICK.total - KICK.land)) : p.kickFrom; const e = this.l.lire(this.l.k[this.ik] * PAS - .01, this.q), at = p.travel; this.placer(dt, e, p.kickFrom, true); p.heading = p.kickFrom; p.travel = at; p.speed = p.vx = p.vz = 0; if (p.at >= KICK.total) { p.action = null; p.heading = p.travel = p.kickTo; this.ik++; this.cut = false; } else return;
    }
    const f = l.lire(this.d, this.q), k = l.k[this.ik], dk = k === undefined ? 1e9 : k * PAS - this.d; let want = f.v * (this.k ?? 1); if (l === this.tmp) want = Math.max(f.v, q.speed + (this.D < 8 ? 1.7 : .4)); if (!ski && this.gap > -14 && (this.fonce > 0 || (this.creuse > 0 && this.gap < 11))) want = Math.max(want, q.speed + (this.fonce > 0 ? .8 : 1.7)); if (!ski) want = Math.min(want, l === this.tmp ? 9 : 7.6);
    if (this.arret && l !== this.tmp && !ski && f.g < .5 && dk > 2 && this.d > 4) { want = 0; } if (!ski && l === this.up && this.gap > this.G) this.perdu += dt * Math.max(0, 1 - this.v / f.v / FLANE) * (dk < 3 ? 0 : 1); else if (ski && l === this.dn) this.perdu2 += dt * Math.max(0, 1 - this.v / f.v);
    want *= this.ceder(q);
    const fin = l === this.up || l === this.dn ? l.len - this.d : 1e9; want = Math.min(want, Math.sqrt(6.4 * Math.max(0, Math.min(dk, fin) - .02)) + .15); const v0 = this.v; this.v += clamp(want - this.v, -dt * (ski ? 5 : 4.5), dt * (ski ? 5 : 2.6)); this.d += this.v * dt;
    p.montre += ((this.v < .05 ? 1 : 0) - p.montre) * (1 - Math.exp(-dt * (this.v < .05 ? 1.2 : 5))); p.regard = this.v < .05 ? this.versJoueur() : null;
    if (dk < .025 + this.v * dt) { this.d = k * PAS; this.v = 0; const e = l.lire(this.d - .01, this.q), h0 = e.h, h1 = l.h[k + 1]; this.placer(dt, e, h0); p.heading = p.travel = h0; p.kickFrom = h0; const th = angDiff(h1, h0); p.kickTo = h0 + th; p.kickSide = th > 0 ? 1 : -1; p.action = 'kick'; p.at = p.actionT = 0; p.actionDur = KICK.total; p.kickSet = KICK.land; p.speed = 0; p.montre = 0; return; }
    if (this.d >= l.len - .02 || fin < .12) { if (l === this.tmp) { this.d = this.suite[1] + (this.d - l.len); this.l = this.suite[0]; this.ik = 0; while (this.l.k[this.ik] * PAS <= this.d + .3) this.ik++; this.etape = 'trace'; } else return this.arriver(); }
    const e = this.l.lire(this.d, this.q); if (ski) { const L = clamp(e.c * this.v * this.v / 8.5, -1, 1); p.lean += (L - p.lean) * (1 - Math.exp(-6 * dt)); p.brake += (clamp((v0 - this.v) / dt / 5 - .35) - p.brake) * (1 - Math.exp(-5 * dt)); p.tuck += ((Math.abs(L) < .16 && this.v > 4 && this.v < 9.5 && e.g > -.2 ? .75 : 0) - p.tuck) * (1 - Math.exp(-2.5 * dt)); p.crouch += (clamp((this.v - 6) / 20) - p.crouch) * dt * 4; }
    p.pace = ski ? clamp(this.v / 12, .2, 1) : .4; this.placer(dt, e, e.h);
  }
  // Le joueur va lui couper la route : il lève le pied, ou passe franchement devant
  ceder(q) {
    const p = this.p; if (this.D > 14 || q.action || q.speed < .8 || this.g.phase === 'end') return 1; const vx = Math.sin(q.travel) * q.speed, vz = -Math.cos(q.travel) * q.speed, wx = vx - p.vx, wz = vz - p.vz, rx = q.x - p.x, rz = q.z - p.z, w2 = wx * wx + wz * wz, t = -(rx * wx + rz * wz) / (w2 || 1); if (t < 0 || t > 1.7 || Math.hypot(rx + wx * t, rz + wz * t) > 1.9 || Math.abs(Math.sin(angDiff(q.travel, p.travel))) < .5) return 1;
    return (rx + vx * t) * Math.sin(p.travel) - (rz + vz * t) * Math.cos(p.travel) > p.speed * t ? .3 : 1.35;
  }
  // Sur la ligne, plus un écart si le joueur occupe la trace ou s'il arrive vite derrière. L'écart est un vecteur du monde : une conversion ne le retourne pas
  placer(dt, e, h, lent = false) {
    const q = this.g.player, s = Math.sin(h), c = Math.cos(h), rx = q.x - e.x, rz = q.z - e.z, qx = q.vx || Math.sin(q.travel) * q.speed, qz = q.vz || -Math.cos(q.travel) * q.speed, vl = q.action ? 0 : qx * c + qz * s, al = rx * s - rz * c, la = rx * c + rz * s + vl * .3, ski = this.p.mode === 'ski', vr = Math.abs(this.v - qx * s + qz * c), R = ski ? 2.6 : 2.2, a = this.ex * c + this.ez * s, coupe = !lent && q.speed > 1 && Math.abs(vl) > .77 * q.speed; let but = lent ? a : coupe && Math.abs(la) < 5 ? clamp(a, -3.4, 3.4) : 0;
    if (!coupe && Math.abs(la - (lent ? a : 0)) < R && Math.abs(al) < (lent ? 2.5 : 3.5 + vr * 1.6) && this.g.phase !== 'end') { let sg = Math.sign(a - la) || 1; if (Math.abs(a) < .05) sg = la > 0 ? -1 : 1; but = la + sg * R; if (this.pris(e.x + c * but, e.z + s * but) && !this.pris(e.x + c * (la - sg * R), e.z + s * (la - sg * R))) but = la - sg * R; }
    const e2 = this.ecart; this.glisser(dt, e2, c * but - this.ex, s * but - this.ez, lent ? 1.8 : Math.min(ski ? 6 : 3.4, 1.6 + (but ? 1.2 + vr * .9 + Math.abs(vl) : 0)), 6, ski ? 26 : 18); this.ex += e2.x * dt; this.ez += e2.z * dt; const cote = this.v > .3 ? Math.atan2(e2.x * c + e2.z * s, Math.max(1, this.v)) * .8 : 0; this.dh += (cote - this.dh) * (1 - Math.exp(-8 * dt));
    this.tronc(dt, e.x + this.ex, e.z + this.ez, h); this.poser(dt, this.nx, this.nz, h + this.dh);
  }
  // Vitesse o vers un but à (dx, dz) de là : au plus vm, élan et freinage bornés par a. Un écart ne démarre ni ne s'arrête d'un coup
  glisser(dt, o, dx, dz, vm, k, a) { const d = Math.hypot(dx, dz) || 1, q = Math.min(vm / d, k), x = dx * q - o.x, z = dz * q - o.z, m = Math.min(1, a * dt / (Math.hypot(x, z) || 1)); o.x += x * m; o.z += z * m; }
  pris(x, z) { return this.w.treeNear(x, z, .9) || this.w.chaletNear(x, z, 1.1) || this.w.vide(x, z); }   // un tronc, un mur ou le vide occupe la place
  // Si le joueur lui arrive droit dessus, il s'efface d'un pas du côté où il passera (et garde ce côté) ; puis il contourne les troncs. Tout en douceur
  tronc(dt, x, z, h) {
    const q = this.g.player; let u = 0, v = 0; if (h !== undefined && this.D < 16 && this.g.phase !== 'end') {
      const wx = q.vx || Math.sin(q.travel) * q.speed, wz = q.vz || -Math.cos(q.travel) * q.speed, a = (q.action ? 0 : wx) - Math.sin(h) * this.v, b = (q.action ? 0 : wz) + Math.cos(h) * this.v, w = Math.hypot(a, b), rx = q.x - x, rz = q.z - z, t = clamp(-(rx * a + rz * b) / (w * w || 1), 0, 1); let mx = rx + a * t, mz = rz + b * t, m = Math.hypot(mx, mz);
      if (m < 1.7) { if (m < .12 && w > .5) { mx = -b / w; mz = a / w; m = 0; } else { mx /= m || 1; mz /= m || 1; } const f = (this.ux * mx + this.uz * mz > .2 && m < .9 && w > 2.5 ? -1.7 - m : 1.7 - m) * smooth(1, .4, t); u = -mx * f; v = -mz * f; }
    }
    const t = this.w.treeNear(x + u, z + v, .85) || this.w.treeNear(x + this.ux, z + this.uz, .6); if (t) { const X = x + u - t.x, Z = z + v - t.z, l = Math.hypot(X, Z) || .01; if (l < .85) { u += X / l * (.85 - l); v += Z / l * (.85 - l); } }
    this.glisser(dt, this.pasDeCote, u - this.ux, v - this.uz, 5.5, 8, 34); this.ux += this.pasDeCote.x * dt; this.uz += this.pasDeCote.z * dt; this.nx = x + this.ux; this.nz = z + this.uz;
    const b = this.w.butee(this.nx, this.nz, 1); if (b) { this.nx = b.x; this.nz = b.z; this.ux = b.x - x; this.uz = b.z - z; }   // un mètre au moins de la Vierge, de sa croix et des murs : il les longe
  }
  // Pose les pieds sur la neige et remplit les champs lus par les vues
  poser(dt, x, z, h) {
    const j = this.g.player, jx = x - j.x, jz = z - j.z, jd = Math.hypot(jx, jz); if ((jd < 2 * PLACE || this.tourne) && this.g.phase !== 'end' && !(this.g.genepi.mene && this.etape === 'sommet')) { const r = jd < 2 * PLACE ? PLACE + jd * jd / 4 / PLACE : jd; let a = jd > .01 ? Math.atan2(jz, jx) : Math.atan2(Math.sin(h), Math.cos(h)); if (dt > 0) { const a0 = Math.atan2(this.p.z - j.z, this.p.x - j.x), e = angDiff(a, a0), m = (this.v + 4) * dt / r; this.tourne = Math.abs(e) > m; if (this.tourne) a = a0 + Math.sign(e) * m; } x = j.x + Math.cos(a) * r; z = j.z + Math.sin(a) * r; const b = this.w.butee(x, z, .5); if (b) { x = b.x; z = b.z; } }   // chacun sa place : de plus près, il contourne le joueur en restant à PLACE de lui, et cela commence en douceur à deux fois cette distance ; il passe d'un côté à l'autre en marchant
    const p = this.p, S = this.suit; if (dt > 0 && Math.hypot(x - p.x, z - p.z) < 6) { // il rejoint la place voulue comme un corps : 60 u/s² au plus, d'où que vienne l'écart
      const tx = clamp((x - S.x) / dt, -16, 16), tz = clamp((z - S.z) / dt, -16, 16), ax = 200 * (x - p.x) + 24 * (tx - S.vx), az = 200 * (z - p.z) + 24 * (tz - S.vz), m = Math.min(1, 60 / (Math.hypot(ax, az) || 1)) * dt; S.x = x; S.z = z; S.vx += ax * m; S.vz += az * m; x = p.x + S.vx * dt; z = p.z + S.vz * dt;
      const u = x - j.x, v = z - j.z, l = Math.hypot(u, v) || .01; if (l < 1.05 && this.g.phase !== 'end') { x += u / l * (1.05 - l); z += v / l * (1.05 - l); } const b = this.w.butee(x, z, .5); if (b) { x = b.x; z = b.z; }
    } else { S.x = x; S.z = z; S.vx = p.vx; S.vz = p.vz; }
    const o = this.w.hf.sample(x, z, this.o), y = o.y + this.g.snow.surface(x, z), k = dt > 0 ? 1 - Math.exp(-14 * dt) : 1; if (dt > 0) { p.vx += ((x - p.x) / dt - p.vx) * k; p.vz += ((z - p.z) / dt - p.vz) * k; p.vy += ((y - p.y) / dt - p.vy) * k; } p.x = x; p.y = y; p.z = z;
    p.turn = clamp(angDiff(h, p.heading) / Math.max(dt, 1e-3) / 1.2, -1, 1); p.heading = h; const v = Math.hypot(p.vx, p.vz); p.speed = p.mode === 'ski' ? Math.hypot(v, p.vy) : v; if (v > .4) p.travel += angDiff(Math.atan2(p.vx, -p.vz), p.travel) * (dt > 0 ? 1 - Math.exp(-8 * dt) : 1); else if (p.mode !== 'ski') p.travel = h;
    p.slope = Math.atan(o.gx * Math.sin(h) - o.gz * Math.cos(h)); p.side = Math.atan(o.gx * Math.cos(h) + o.gz * Math.sin(h)); p.nx = -o.gx; p.nz = -o.gz; p.stride += p.mode === 'ski' ? (v < 3.2 && v > .5 ? dt * .9 : 0) : dt * v / Math.max(2.5, 1.6 + .62 * v);
    if ((this.nn = (this.nn || 0) + 1) % 4 === 0 || !dt) { const s = this.g.snow.sample(x, z, this.sn); p.type = s.type; p.depth = s.eff; p.wet = s.wet; }
  }
  tracer() {
    const p = this.p, ski = p.mode === 'ski', d = Math.hypot(p.x - this.px, p.z - this.pz); if (p.phase === 'summit' || p.phase === 'end' || p.depth <= .04) { this.cut = true; return; } if (d < (ski ? .55 : .7) && !this.cut) return;
    this.plume.push(p.x, p.z, p.heading, ski ? TRACK.SKI : TRACK.SKIN, ski ? clamp(.45 + .5 * Math.abs(p.lean)) : .5, this.cut || d > 3 ? 1 : 0); this.g.snow.press(p.x, p.z, .3); this.px = p.x; this.pz = p.z; this.cut = false;
  }
  arriver() { const p = this.p, haut = this.l === this.up; this.v = 0; this.ecart.x = p.vx; this.ecart.z = p.vz; p.speed = p.vx = p.vy = p.vz = 0; p.lean = p.tuck = p.crouch = p.brake = 0; if (haut) { this.ex = p.x - this.up.x[this.up.n - 1] - this.ux; this.ez = p.z - this.up.z[this.up.n - 1] - this.uz; this.etape = 'sommet'; p.phase = 'summit'; this.moments.sommet = this.t; p.at = 0; } else { this.etape = 'arrivee'; p.phase = 'end'; this.moments.arrivee = this.t; } }
  // Au sommet : il enlève ses peaux, regarde le Mont-Blanc, et plonge juste avant le joueur
  contempler(dt) {
    const g = this.g, q = g.player, p = this.p, t = this.t - this.moments.sommet, presse = g.phase !== 'climb', D = presse ? 4 : 8, L = this.up; p.montre = 0; p.regard = MONT_BLANC; if (g.genepi.mene) { this.ecart.x = this.ecart.z = this.ux = this.uz = this.pasDeCote.x = this.pasDeCote.z = 0; this.nx = L.x[L.n - 1] + this.ex; this.nz = L.z[L.n - 1] + this.ez; } else { this.glisser(dt, this.ecart, -this.ex, -this.ez, 2.2, 1.8, 14); this.ex += this.ecart.x * dt; this.ez += this.ecart.z * dt; this.tronc(dt, L.x[L.n - 1] + this.ex, L.z[L.n - 1] + this.ez, p.heading); } this.poser(dt, this.nx, this.nz, p.heading + angDiff(MONT_BLANC, p.heading) * (1 - Math.exp(-dt * 1.6)));
    if (p.mode !== 'ski') { if (t > .8 && Math.abs(this.ex) + Math.abs(this.ez) < .3) { if (!p.action) { p.action = 'peel'; p.actionDur = D; p.at = 0; } p.at += dt * 8 / D; p.actionT = clamp(p.at / 8); if (p.at >= 8) { p.action = null; p.mode = 'ski'; } } return; }
    if (g.phase === 'climb' && !presse) { p.montre = smooth(14, 15, t) * (1 - smooth(18, 19, t)); if (t < SOMMET + 8 || (t < SOMMET + 25 && this.gap > -999 && this.D < 45)) return; }
    if (g.phase === 'summit') { if (q.at > 6 && !this.adieu) { this.adieu = true; this.prevoir('sommet', 0); } if (q.at < 7.4) return; }
    this.adieu = false; p.phase = 'descent'; this.moments.depart = this.t; this.etape = 'trace'; this.l = this.dn; this.d = 0; this.ik = 0; this.ux = this.uz = this.ecart.x = this.ecart.z = this.pasDeCote.x = this.pasDeCote.z = 0; this.ex = p.x - this.dn.x[0]; this.ez = p.z - this.dn.z[0]; this.dh = angDiff(p.heading, this.dn.h[0]); this.v = 1; this.cut = true; this.arret = false; p.regard = null; p.montre = 0;
  }
  // Retard du joueur sur lui, en secondes de jeu. Encore en route : temps qu'il lui reste, en négatif
  retard() {
    if (!this.g.papi) return undefined; if (this.moments.arrivee !== null) return this.t - this.moments.arrivee; let r = 0; const l = this.dn, desc = this.p.phase === 'descent';
    for (let i = desc && this.l === l ? Math.floor(this.d / PAS) : 0; i < l.n; i++) r += PAS / Math.max(1, l.v[i]); if (!desc) r += 6 + (this.l === this.up ? (this.up.len - this.d) / 4.6 : 0); return -Math.max(1, r);
  }

  // --- Ce qu'il dit
  prevoir(cle, dans) { if (this.etape === 'double' || this.g.phase === 'end' || this.t < (this.calme[cle] ?? -1) || (this.file && RANG.indexOf(this.file.cle) <= RANG.indexOf(cle))) return; this.file = { cle, t: dans }; }
  ecouter(dt, q) {
    const g = this.g, ev = g.events; if (ev.length < this.ne) this.ne = 0; for (; this.ne < ev.length; this.ne++) { const c = OUIE[ev[this.ne].type]; if (c && this.D < 30) this.prevoir(c, c === 'chute' ? 1.6 : .7); }
    if (this.n % 24 === 0 && g.phase !== 'summit') { if (q.breath < .16 && g.phase === 'climb') this.prevoir('souffle', .3); if (this.fog > .8 && this.D < 14) this.prevoir('brouillard', 1); if (this.arret && this.v < .05 && this.D < 22) this.prevoir('attente', .2); if (this.gap === 999 && this.D < 16) this.prevoir('croise', 0); if (this.p.phase === 'descent' && this.gap < 30 && this.gap > 3 && this.D < 22) this.prevoir('descente', .4); if (this.bavard > 34 && this.D < 13 && g.phase === 'climb') this.prevoir('bavard', 0); }
    if (this.file && (this.file.t -= dt) <= 0) { const c = this.file.cle; if (this.muet > 0 && c !== 'double' && c !== 'sommet') { if (this.file.t < -4) this.file = null; return; } this.file = null; if (this.audible(q) || c === 'sommet') this.dire(c); }
  }
  audible(q) { const p = this.p, r = Math.abs(angDiff(Math.atan2(p.x - q.x, -(p.z - q.z)), q.travel)), bas = this.g.phase === 'descent'; return this.D < 26 && (r < (bas ? .75 : .85) || this.D < (bas ? 4 : 9)); }     // à portée de voix, et à peu près dans l'image
  dire(cle) { // jamais deux fois la même tant que la liste n'est pas épuisée
    const L = PAPI[cle], p = this.p; let d = this.dits[cle] || 0; if (d === (1 << L.length) - 1) d = 0; let i = Math.floor(this.rnd() * L.length); while (d >> i & 1) i = (i + 1) % L.length; this.dits[cle] = d | 1 << i; this.muet = 14; this.bavard = 0; this.calme[cle] = this.t + (CALME[cle] || 22);
    this.g.events.push({ type: 'papi', x: p.x, y: p.y, z: p.z, v: 1, text: L[i], cle });
  }
}
// Ce qui l'emporte quand plusieurs choses arrivent ensemble, et temps mort par sujet
const RANG = ['double', 'sommet', 'plaque', 'chute', 'croise', 'rattrape', 'redouble', 'conversion', 'pied', 'souffle', 'glisse', 'caillou', 'devant', 'attente', 'brouillard', 'descente', 'bavard'];
const OUIE = { slab: 'plaque', fall: 'chute', kickFail: 'conversion', unski: 'pied', empty: 'souffle', slip: 'glisse', touch: 'caillou' };
const CALME = { double: 5, rattrape: 24, devant: 26, brouillard: 40, souffle: 45, caillou: 60, glisse: 45, pied: 35, descente: 24, attente: 35, bavard: 60, croise: 300, redouble: 25 };
