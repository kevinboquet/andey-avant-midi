// Journal de la partie, pour le film : l'état du joueur et du papi à chaque image (60 par seconde au plus), les évènements,
// et une photo de la neige toutes les 20 s, copiée par tranches. Tout est borné : une fois plein, on éclaircit le passé.
import { SNOW } from '../core/constants.js';
import { LEGER } from '../core/ecran.js';

const { w: W, h: H } = SNOW, N = W * H, RANG = 1024, CHAMPS = 96, TETE = 6, BLOCS = 60, PHOTOS = LEGER ? 12 : 28, LIGNES = 48;
const LARGE = TETE + CHAMPS * 2, NON = Math.fround(1e30), OUI = Math.fround(2e30), MOT = 1e31;   // codes hors de portée des vraies valeurs ; NaN = absent
export const PHASES = ['climb', 'summit', 'descent', 'end'], T = 0, PH = 1, NT = 2, CLK = 3, TPS = 4, PAPI = 5;   // en-tête d'une ligne

export class Journal {
  // noms des champs suivis, trouvés à la volée : le journal suit le jeu si un champ s'ajoute
  constructor(snow) { this.base = new Uint32Array(snow.texB.slice().buffer); this.mots = []; this.libres = []; this.zero(); }
  zero() {
    for (const p of this.photos || []) this.libres.push(p.A); this.blocs = (this.blocs || []).slice(0, 1); this.cles = [[], []]; this.vus = [new Set(), new Set()]; this.n = 0; this.fin = -1; this.apres = 0; this.guet = 0; this.pas = 1 / 61; this.curseur = -1; this.act = null;
    this.evts = []; this.photos = []; this.copie = null; this.cadence = 20;
  }
  ligne(i) { this.o = (i % RANG) * LARGE; return this.blocs[i / RANG | 0]; }                       // -> bloc, décalage dans this.o
  _guetter(q, p) { const c = this.cles[q], v = this.vus[q]; for (const k in p) if (!v.has(k)) { v.add(k); const t = typeof p[k]; if (k[0] !== '_' && c.length < CHAMPS && (p[k] === null || t === 'number' || t === 'boolean' || t === 'string')) c.push(k); else if (p[k] === undefined) v.delete(k); } }
  _ecrire(b, o, c, p) {
    for (let i = 0; i < c.length; i++) { const v = p[c[i]]; if (typeof v === 'number') b[o + i] = v; else if (v === true) b[o + i] = OUI; else if (v === false) b[o + i] = NON; else if (typeof v === 'string') { let m = this.mots.indexOf(v); if (m < 0) m = this.mots.push(v) - 1; b[o + i] = MOT * (m + 1); } else b[o + i] = NaN; }
  }
  // Une image de jeu. Renvoie sans rien faire si le temps n'avance pas
  noter(dt, g) {
    let t = g.time; if (g.phase === 'end') { this.apres += dt; t += this.apres; if (this.apres > 6) return; }
    if (t < this.fin - .5 && g.phase !== 'end') this.zero();
    for (let i = 0; i < g.events.length; i++) { const e = g.events[i]; this.evts.push({ ...e, t }); if (e.type === 'slab') this.photo(t, g, true); }
    if (this.copie) this._tranche(LIGNES); else if (t >= this.prochaine()) this.photo(t, g);
    if (this.curseur >= 0) this._eclaircir();
    const p = g.player, q = g.papi || null; if (this.n && t - this.fin < this.pas) return;
    if (this.n && t - this.fin < .25 && this.lx === p.x && this.lz === p.z && this.lh === p.heading && this.la === p.actionT && (!q || this.px === q.x && this.pz === q.z)) return;   // rien ne bouge
    if ((this.guet -= 1) < 0 || p.action !== this.act) { this.guet = 60; this.act = p.action; this._guetter(0, p); if (q) this._guetter(1, q); }
    this.lx = p.x; this.lz = p.z; this.lh = p.heading; this.la = p.actionT; if (q) { this.px = q.x; this.pz = q.z; }
    const k = this.n / RANG | 0; if (k >= this.blocs.length) { if (k >= BLOCS && this.curseur < 0) { this.curseur = 0; this.pas *= 2; } this.blocs.push(new Float32Array(RANG * LARGE)); }
    const b = this.ligne(this.n), o = this.o; b[o + T] = t; b[o + PH] = PHASES.indexOf(g.phase); b[o + NT] = g.tracks.n; b[o + CLK] = g.clock; b[o + TPS] = g.time; b[o + PAPI] = q ? 1 : 0;
    this._ecrire(b, o + TETE, this.cles[0], p); if (q) this._ecrire(b, o + TETE + CHAMPS, this.cles[1], q); this.n++; this.fin = t;
  }
  // Deux blocs pleins deviennent un : une ligne sur deux, un couple par image
  _eclaircir() {
    const i = this.curseur, a = this.blocs[i], b = this.blocs[i + 1]; if ((i + 2) * RANG > this.n) { this.curseur = -1; return; }
    for (let r = 0; r < RANG; r += 2) a.copyWithin(r / 2 * LARGE, r * LARGE, (r + 1) * LARGE); for (let r = 0; r < RANG; r += 2) a.set(b.subarray(r * LARGE, (r + 1) * LARGE), (RANG + r) / 2 * LARGE);
    this.blocs.splice(i + 1, 1); this.n -= RANG; this.curseur++;
  }

  // --- Neige ------------------------------------------------------------------------------------------------------
  prochaine() { const p = this.photos[this.photos.length - 1]; return p ? p.t + this.cadence : 0; }
  photo(t, g, coulee = false) {
    if (this.copie) this._tranche(H);
    if (this.photos.length >= PHOTOS) { this.cadence *= 2; this.photos = this.photos.filter((p, i) => (i & 1) === 0 || p.coulee || (this.libres.push(p.A), false)); }
    const p = { t, n: g.tracks.n, A: this.libres.pop() || new Uint8Array(N * 4), D: new Uint32Array(8192), m: 0, coulee, snow: g.snow }; this.photos.push(p); this.copie = { p, j: 0 }; return p;
  }
  _tranche(n) { // texA entière, texB par différences : traces, plaque et débris n'en touchent qu'une petite part
    const { p, j } = this.copie, e = Math.min(H, j + n), a = p.snow.texA, B = this.texB?.buffer === p.snow.texB.buffer ? this.texB : (this.texB = new Uint32Array(p.snow.texB.buffer)), Z = this.base;
    p.A.set(a.subarray(j * W * 4, e * W * 4), j * W * 4);
    for (let k = j * W, f = e * W; k < f; k++) if (B[k] !== Z[k]) { if (p.m + 2 > p.D.length) { const D = new Uint32Array(p.D.length * 2); D.set(p.D); p.D = D; } p.D[p.m++] = k; p.D[p.m++] = B[k]; }
    if (e >= H) { p.snow = null; this.copie = null; } else this.copie.j = e;
  }
  achever() { if (this.copie) this._tranche(H); }

  // Copie qui peut continuer sans toucher à l'original (partie complétée par un pilote). Les blocs pleins sont partagés
  bouture() {
    const j = Object.create(Journal.prototype); Object.assign(j, this); j.libres = []; j.copie = null; j.curseur = -1; j.blocs = this.blocs.slice(); const k = this.n / RANG | 0; if (j.blocs[k]) j.blocs[k] = j.blocs[k].slice();
    j.cles = this.cles.map((c) => c.slice()); j.vus = this.vus.map((v) => new Set(v)); j.mots = this.mots.slice(); j.evts = this.evts.slice(); j.photos = this.photos.slice(); return j;
  }
  octets() { return this.blocs.length * RANG * LARGE * 4 + (this.photos.length + this.libres.length) * N * 4 + this.photos.reduce((s, p) => s + p.D.byteLength, 0) + N * 4; }

  // --- Relecture --------------------------------------------------------------------------------------------------
  temps(i) { const b = this.ligne(i); return b[this.o + T]; }
  rang(t) { let a = 0, b = this.n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.temps(m) <= t) a = m; else b = m - 1; } return a; }
  lire(v) { return v !== v ? null : v < 9e29 ? v : v === NON ? false : v === OUI ? true : this.mots[Math.round(v / MOT) - 1]; }
}
export { TETE, CHAMPS, LARGE, N };
