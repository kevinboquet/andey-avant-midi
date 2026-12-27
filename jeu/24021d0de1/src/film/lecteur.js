// Relit le journal : un état qui imite la partie (Lecteur) et la neige telle qu'elle était à cet instant (Manteau).
import { SNOW } from '../core/constants.js';
import { angDiff, clamp } from '../core/noise.js';
import { CHAMPS, CLK, NT, PAPI, PH, PHASES, T, TETE, TPS } from './journal.js';

const { w: W, h: H } = SNOW, N = W * H;
const LISSE = new Set(['x', 'y', 'z']), CAP = new Set(['heading', 'travel', 'regard']), NET = new Set(['type', 'kickSide', 'kickFrom', 'kickTo', 'kickSet', 'actionDur']);   // le reste s'interpole droit

export class Lecteur {
  constructor(journal, game, tracks) {
    this.j = journal; const e = this.etat = Object.create(game); e.player = {}; e.papi = null; this.vieux = {}; e.events = []; e.tracks = { data: tracks.data, cap: tracks.cap, n: 0 }; e.running = true; e.result = null; e.phase = 'climb'; e.clock = e.time = 0; e.film = true;
    this.i = 0; this.ev = 0; this.t = -1;
  }
  _perso(o, cles, A, a, B, b, Z, z, D, d, u, h, h0, h1) {
    const j = this.j, act = cles.indexOf('action'), meme = act < 0 || A[a + act] === B[b + act] || (A[a + act] !== A[a + act] && B[b + act] !== B[b + act]);
    for (let i = 0; i < cles.length; i++) {
      const k = cles[i], p = A[a + i], q = B[b + i]; if (!(p < 9e29 && q < 9e29) || NET.has(k)) { o[k] = j.lire(p); continue; }
      if (LISSE.has(k)) { const r = Z[z + i], s = D[d + i], m0 = (q - r) / h0 * h, m1 = (s - p) / h1 * h, u2 = u * u, u3 = u2 * u; o[k] = (2 * u3 - 3 * u2 + 1) * p + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * q + (u3 - u2) * m1; }
      else if (CAP.has(k)) o[k] = p + angDiff(q, p) * u; else o[k] = meme && !(q < p && (k === 'actionT' || k === 'at')) ? p + (q - p) * u : p;
    }
  }
  // Place l'état à l'instant t. suite : les évènements depuis l'instant précédent sont rejoués
  poser(t, suite = false) {
    const j = this.j, e = this.etat, n = j.n; t = clamp(t, j.temps(0), j.fin); let i = this.i; if (!(i < n - 1 && j.temps(i) <= t && t < j.temps(i + 1))) i = this.i = Math.min(j.rang(t), n - 2);
    const A = j.ligne(i), a = j.o, B = j.ligne(i + 1), b = j.o, Z = j.ligne(Math.max(0, i - 1)), z = j.o, D = j.ligne(Math.min(n - 1, i + 2)), d = j.o, t0 = A[a + T], t1 = B[b + T], h = Math.max(1e-4, t1 - t0), u = clamp((t - t0) / h), h0 = Math.max(1e-4, t1 - Z[z + T]), h1 = Math.max(1e-4, D[d + T] - t0);
    e.phase = PHASES[A[a + PH]]; e.clock = A[a + CLK] + (B[b + CLK] - A[a + CLK]) * u; e.time = A[a + TPS] + (B[b + TPS] - A[a + TPS]) * u; e.tracks.n = A[a + NT]; this._perso(e.player, j.cles[0], A, a + TETE, B, b + TETE, Z, z + TETE, D, d + TETE, u, h, h0, h1);
    const v = A[a + PAPI] && B[b + PAPI]; e.papi = v ? this.vieux : null; if (v) { const o = TETE + CHAMPS, zp = Z[z + PAPI] ? Z : A, zo = Z[z + PAPI] ? z : a, dp = D[d + PAPI] ? D : B, dO = D[d + PAPI] ? d : b; this._perso(e.papi, j.cles[1], A, a + o, B, b + o, zp, zo + o, dp, dO + o, u, h, Math.max(1e-4, t1 - zp[zo + T]), Math.max(1e-4, dp[dO + T] - t0)); }
    e.events.length = 0; const E = j.evts; if (!suite) { this.ev = 0; while (this.ev < E.length && E[this.ev].t <= t) this.ev++; } else while (this.ev < E.length && E[this.ev].t <= t) e.events.push(E[this.ev++]);
    this.t = t; return e;
  }
}

// La neige du jeu sert de scène : on garde la vraie de côté, on y pose les photos, on remet tout à la fin
const PROF = Float32Array.from({ length: 256 }, (_, i) => (i ? ((i + .5) / 255) ** 2 * 2.5 : 0)), PART = Float32Array.from({ length: 256 }, (_, i) => (i ? Math.min(1, (i + .5) / 255) : 0));
const FIXES = new Set(['alt', 'nx', 'ny', 'nz', 'shade', 'rock', 'water', 'scour', 'detail', 'snapA', 'snapB']);
export const mobiles = (s) => Object.keys(s).filter((k) => ArrayBuffer.isView(s[k]) && !FIXES.has(k));
export class Manteau {
  constructor(snow) { this.s = snow; const o = this.vrai = {}; for (const k of mobiles(snow)) o[k] = snow[k].slice(); this.clock = snow.clock; this.rang = snow._row; this.release = snow.release; this.p = null; this.n = 0; }
  rendre() { const s = this.s, o = this.vrai; for (const k in o) s[k].set(o[k]); s.clock = this.clock; s._row = this.rang; s.release = this.release; s.dirty = [[0, H]]; this.vrai = null; }
  // Photo la plus proche de t, sans jamais enjamber un départ de plaque
  choisir(j, t) {
    let r = null; const c = j.evts.filter((e) => e.type === 'slab').map((e) => e.t), sep = (a, b) => c.some((x) => x > Math.min(a, b) + 1e-3 && x <= Math.max(a, b)); for (const p of j.photos) if (!sep(p.t, t) && (!r || Math.abs(p.t - t) < Math.abs(r.t - t))) r = p; return r || j.photos[0];
  }
  poser(j, t, log) {
    const s = this.s, p = this.choisir(j, t); s.release = null; s.clock = -1; if (p !== this.p || log.n < this.n) {
      this.p = p; s.texA.set(p.A); const A = p.A, { depth, wet, crust, wind, slab, track, debris } = s; for (let k = 0, q = 0; k < N; k++, q += 4) { depth[k] = PROF[A[q]]; wet[k] = PART[A[q + 1]]; crust[k] = PART[A[q + 2]]; wind[k] = PART[A[q + 3]]; }
      const B = new Uint32Array(s.texB.buffer); B.set(j.base); for (let i = 0; i < p.m; i += 2) B[p.D[i]] = p.D[i + 1]; const b = s.texB; for (let k = 0, q = 0; k < N; k++, q += 4) { slab[k] = PART[b[q]]; track[k] = PART[b[q + 1]]; debris[k] = PART[b[q + 2]]; }
      s.dirty.length = 0; s.dirty.push([0, H]); this.n = p.n;
    }
    this.avancer(0, log);
  }
  // Suit la partie : tassement sous les nouvelles traces, plaque rejouée par la simulation elle-même
  avancer(dt, log, clock, evts) {
    const s = this.s, D = log.data; for (; this.n < log.n; this.n++) { const i = this.n * 6; if (D[i + 4] > 0) s.press(D[i], D[i + 1], D[i + 3] === 2 ? .2 : .3); }
    if (evts) for (const e of evts) if (e.type === 'slab') { s._acc?.fill(0); s.releaseSlab(e.x, e.z); } if (dt > 0 && s.release && !s.release.done) s.step(dt, clock);
  }
}
