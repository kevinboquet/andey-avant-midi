// Interface : l'altitude et l'heure pendant la course, les aides de jeu, ce que dit le papi, un titre qui s'efface, un compte rendu à la fin.
import { Vector3 } from 'three';
import { S, CLOCK0, CLOCK_RATE, CLOUD, toAlt } from '../core/constants.js';
import { clamp, lerp } from '../core/noise.js';
import { TRACK } from '../sim/tracks.js';
import { papiDansJournal } from '../sim/papi.js';
import { TACTILE, portrait } from '../core/ecran.js';
import { Aide, CSS_AIDE } from './aide.js';
import { Portrait } from './portrait.js';
import { Question } from './genepi.js';
import { Siege, boite, corps } from './place.js';

const NB = '\u00a0', FIN = '\u202f', ok = Number.isFinite;       // espaces insécables, large et fine
export const fmtAlt = (v) => { const n = Math.round(v), s = String(Math.abs(n)); return (n < 0 ? '−' : '') + s.replace(/\B(?=(\d{3})+$)/g, FIN); };
export const fmtClock = (s) => { const m = Math.floor(Math.max(0, s) / 60); return `${Math.floor(m / 60) % 24}${NB}h${NB}${String(m % 60).padStart(2, '0')}`; };
export const fmtDur = (s) => { s = Math.round(Math.abs(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60, d2 = (n) => String(n).padStart(2, '0'); return h ? `${h}${NB}h${NB}${d2(m)}` : m ? `${m}${NB}min${NB}${d2(r)}` : `${r}${NB}s`; };
const pct = (v) => `${Math.round(clamp(v) * 100)}${NB}%`;

const PLAQUE = 'rgba(20,28,40,.68)';                                          // la plaque des repères (aide.js)
const FAM = '"Avenir Next", Avenir, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const CSS = `
#ui{font-family:${FAM};color:#fff;-webkit-font-smoothing:antialiased}
#ui .titre{position:absolute;text-shadow:0 0 2px rgba(20,28,40,.4),0 0 14px rgba(20,28,40,.45);transition:opacity .9s ease,color .7s ease,text-shadow .7s ease}
#ui.encre .titre{color:#18202b;text-shadow:0 0 2px rgba(255,255,255,.5),0 0 12px rgba(255,255,255,.38)}
#ui.charge .titre{text-shadow:0 0 2px rgba(20,28,40,.7),0 0 5px rgba(20,28,40,.55),0 0 16px rgba(20,28,40,.6)}
#ui.encre.charge .titre{text-shadow:0 0 2px rgba(255,255,255,.85),0 0 5px rgba(255,255,255,.75),0 0 10px rgba(255,255,255,.7),0 0 20px rgba(255,255,255,.6)}
#ui .hud{position:absolute;left:clamp(18px,2vw,38px);top:clamp(14px,1.9vw,34px);padding:6px 11px;border-radius:4px;background:${PLAQUE};transition:opacity .9s ease;font-variant-numeric:tabular-nums lining-nums;line-height:1.25;opacity:0}
#ui .hud b{display:block;font-weight:600;font-size:clamp(20px,1.55vw,28px)}
#ui .hud span{display:block;font-weight:600;font-size:clamp(15px,1.1vw,20px)}
#ui .titre{left:0;right:0;top:15vh;text-align:center;font-weight:600;font-size:clamp(24px,2.5vw,46px);letter-spacing:.005em;opacity:0}
#ui.pret .titre{opacity:1}
#ui.joue .hud{opacity:1}#ui.joue .titre{opacity:0}
#ui .fin{position:absolute;top:50%;right:clamp(16px,4vw,72px);--h:min(100vh - 116px,(100vw - 32px)*1.25,1000px);width:calc(var(--h)*.8);opacity:0;visibility:hidden;transform:translateY(calc(-50% + 14px));transition:opacity .3s ease,transform .45s cubic-bezier(.2,.7,.2,1),visibility 0s .3s}
#ui .fin.vue{opacity:1;visibility:visible;transform:translateY(-50%);transition-delay:0s;pointer-events:auto}
#ui .fin canvas{display:block;width:100%;height:auto;aspect-ratio:4/5;border-radius:3px;box-shadow:0 2px 6px rgba(24,32,44,.16),0 18px 48px rgba(24,32,44,.26)}
#ui .gestes{display:flex;gap:10px;margin-top:14px}
#ui button{font:600 14px/1 ${FAM};height:40px;padding:0 18px;border:0;border-radius:3px;background:#f6f3ec;color:#1f2429;cursor:pointer;box-shadow:0 2px 6px rgba(24,32,44,.18);transition:background .15s}
#ui button:hover{background:#fff}#ui button:active{background:#e6e1d5}#ui button:focus-visible{outline:2px solid #1c56a6;outline-offset:2px}
#ui button[disabled]{cursor:default;color:#6b6962}
#ui .dit{position:absolute;left:0;top:0;opacity:0;visibility:hidden;transition:opacity .22s ease,visibility 0s .22s;will-change:transform;font-weight:600;font-size:clamp(14px,1vw,17px);line-height:1.25;color:#fff}
#ui .dit.vu{opacity:1;visibility:visible;transition-delay:0s}
#ui .dit div{position:absolute;bottom:22px;left:0;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:calc(100vw - 36px);padding:7px 11px;border-radius:4px;background:${PLAQUE};text-wrap:balance}
#ui .dit::after{content:'';position:absolute;left:-1px;bottom:0;width:2px;height:22px;background:${PLAQUE}}
#ui .dit.decale::after{visibility:hidden}
@media (max-width:760px){#ui .fin{right:50%;transform:translate(50%,calc(-50% + 14px))}#ui .fin.vue{transform:translate(50%,-50%)}}
@media (prefers-reduced-motion:reduce){#ui *{transition-duration:.01s!important}}`;
// Au doigt, 330 à 430 px de haut : tout se cale sur les bords sûrs (encoche, barre du bas). Le compte rendu devient une feuille : l'image entière à gauche, ce qu'elle porte de trop petit et les boutons à droite
const CSS_TACTILE = `
#ui.tactile .hud{left:max(12px,env(safe-area-inset-left,0px));top:max(8px,env(safe-area-inset-top,0px));padding:3px 9px;line-height:1.15}#ui.tactile .hud b{font-size:22px}#ui.tactile .hud span{font-size:17px}
#ui.tactile.compte .hud{opacity:0}
#ui.tactile .titre{left:50%;right:auto;top:max(15vh - 9px,62px);transform:translateX(-50%);width:max-content;padding:9px 20px 11px;border-radius:8px;background:${PLAQUE};color:#fff!important;text-shadow:none!important}
#ui .titre span{display:block;margin-top:2px;font-size:16px;letter-spacing:0}
#ui.tactile .dit div{max-width:250px;transform:translateX(calc(-50% + var(--dx,0px)))}
#ui.tactile button{height:44px;padding:0 16px;font-size:15px;white-space:nowrap}
#ui.tactile .fin{--b:max(10px,env(safe-area-inset-bottom,0px));--h:min(100vh - 10px - var(--b),620px);inset:0;width:auto;transform:translateY(14px);display:flex;align-items:center;justify-content:center;padding:10px max(12px,env(safe-area-inset-right,0px)) var(--b) max(12px,env(safe-area-inset-left,0px))}
@supports (height:1dvh){#ui.tactile .fin{--h:min(100dvh - 10px - var(--b),620px)}}
#ui.tactile .fin.vue{transform:none}#ui.tactile .fin:not(.ouverte){pointer-events:none}
#ui.tactile .feuille{box-sizing:border-box;display:flex;width:100%;max-width:calc(var(--h)*.8 + 470px);height:var(--h);overflow:hidden;border-radius:4px;background:#f6f3ec;box-shadow:0 2px 6px rgba(24,32,44,.16),0 18px 48px rgba(24,32,44,.26);color:#1f2429}
#ui.tactile .fin canvas{flex:none;width:calc(var(--h)*.8);height:var(--h);border-radius:0;box-shadow:none}
#ui .bilan{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:space-between;gap:10px;padding:18px 16px 14px 14px;font-variant-numeric:tabular-nums lining-nums;font-weight:500;font-size:clamp(14px,calc(var(--h)*.042),16px);line-height:1.2}
#ui .bilan dl{margin:0;display:grid;column-gap:22px}#ui .bilan dt{color:#6b6962;white-space:nowrap}#ui .bilan dd{margin:0;font-weight:600;white-space:nowrap}#ui .bilan .bleu{color:#1c56a6}
#ui .bilan .temps{grid-auto-flow:column;grid-template-rows:auto auto;justify-content:start;row-gap:2px;padding-bottom:10px;border-bottom:1px solid #d6d0c2}#ui .bilan .temps dt{font-size:.93em}#ui .bilan .temps dd{font-size:clamp(19px,calc(var(--h)*.06),23px)}
#ui .bilan .reste{grid-template-columns:auto auto;row-gap:clamp(6px,calc(var(--h)*.034 - 3px),13px);align-content:start;flex:1}#ui .bilan .reste div{display:flex;justify-content:space-between;gap:8px}
#ui.tactile .fin .gestes{margin:0;gap:8px}#ui.tactile .fin button{flex:1 1 auto;box-shadow:none;background:#e8e3d7}#ui.tactile .fin button:active{background:#d6d0c2}#ui.tactile .fin button.premier{background:#1f2429;color:#f6f3ec}#ui.tactile .fin button.premier:active{background:#3a4149}`;

const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; parent.append(e); return e; };

// Encre ou blanc ? Le décor passe du sous-bois à la neige en plein soleil : on relit de temps en temps les pixels
// rendus sous le texte, sans bloquer (tampon PBO + fence), et on choisit la teinte la plus contrastée.
const CAP = 1 << 18;
class Fond {
  constructor(ctx) {
    this.canvas = ctx.canvas; this.renderer = ctx.renderer; this.gl = ctx.renderer?.getContext?.(); this.encre = this.charge = false; this.last = -9; this.sync = null; this.n = 0; this.px = new Uint8Array(CAP);
    const gl = this.gl; this.on = !!gl?.fenceSync; if (this.on) { this.pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, CAP, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
    this._lire = () => this.lire();
  }
  update(time, e) {
    if (!this.on) return this; const gl = this.gl;
    if (this.sync) { const s = gl.clientWaitSync(this.sync, 0, 0); if (s !== gl.TIMEOUT_EXPIRED) { gl.deleteSync(this.sync); this.sync = null; if (s !== gl.WAIT_FAILED) this.juger(); } }
    else if (time - this.last > .6) { this.last = time; this.e = e; queueMicrotask(this._lire); }   // s'exécute juste après le rendu de cette image
    return this;
  }
  lire() {
    const gl = this.gl, b = this.e.getBoundingClientRect(), c = this.canvas, k = c.width / innerWidth; if (gl.isContextLost() || this.renderer.getRenderTarget() || b.width < 2) return;
    let x = b.left, w = b.width; if (w > innerWidth * .6) { x = innerWidth * .38; w = innerWidth * .24; } // le titre occupe toute la largeur : on ne lit que son centre
    const X = Math.max(0, x * k | 0), W = Math.min(512, c.width - X, w * k | 0), H = Math.min(CAP / 4 / W | 0, b.height * k | 0), Y = Math.max(0, c.height - (b.top * k | 0) - H); if (W < 2 || H < 2) return;
    this.n = W * H * 4; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.readPixels(X, Y, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }
  juger() {
    const gl = this.gl, p = this.px; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, p, 0, this.n); gl.deleteBuffer(this.pbo); this.pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, CAP, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    let s = 0, v = 0, m = 0; for (let i = 0; i < this.n; i += 52) { let l = (p[i] * .2126 + p[i + 1] * .7152 + p[i + 2] * .0722) / 255; l *= l; s += l; v += l * l; m++; } s /= m; v = Math.sqrt(Math.max(0, v / m - s * s));   // luminance relative approchée (gamma 2)
    if (s > .27) this.encre = true; else if (s < .19) this.encre = false;                    // à .22 les deux teintes se valent
    if (v > .1) this.charge = true; else if (v < .07) this.charge = false;                          // fond contrasté : halo plus dense
  }
}

// Ce que dit le papi : une ligne au-dessus de sa tête, 3 à 4 s. Elle se tait s'il sort du champ ou passe derrière le relief
class Bulle {
  constructor(ctx) { this.ctx = ctx; this.place = ctx.tactile?.cadre; this.v = new Vector3(); this.s = new Vector3(); this.e = el('div', 'dit', ctx.uiRoot); this.t = el('div', '', this.e, ' ').firstChild; this.e.setAttribute('aria-live', 'polite'); this.siege = this.place && new Siege(this.e, 100); this.reste = 0; this.x = NaN; this.y = 0; this.l = this.h = 0; this._vu = this._dec = false; }
  reset() { this.reste = 0; this.voir(false); }
  voir(v) { if (this._vu !== v) { this._vu = v; this.e.classList.toggle('vu', v); if (!v) { this.x = NaN; this.siege?.lever(); } } }
  update(dt, g, cam, aide, question) {
    if (g !== this.ctx.game) return this.reset();                               // le film rejoue une partie : il n'a pas de voix
    for (const e of g.events) if (e.type === 'papi') { this.t.data = e.text.replace(/ ([?!:;»])/g, FIN + '$1'); this.reste = Math.min(4, 2.6 + e.text.length / 42); if (this.place) { this._serrer(); this.siege.lever(); } this.l = this.e.firstChild.offsetWidth / 2; this.h = this.e.firstChild.offsetHeight; this.x = NaN; }
    if (this.reste <= 0) return; if (g.phase === 'end') this.reste = Math.min(this.reste, .6); this.reste -= dt; const p = g.papi; if (this.reste <= 0 || !p) return this.reset();
    const W = innerWidth, H = innerHeight, c = cam.position, v = this.v.set(p.x, p.y + 1.94, p.z), d = v.distanceTo(c), bout = Math.min(1, 1 - .6 / d); let ok = d < 90; const hf = this.ctx.world.hf;
    for (let i = 1; i < 14 && ok; i++) { const t = i / 14 * bout; if (hf.height(c.x + (p.x - c.x) * t, c.z + (p.z - c.z) * t) > c.y + (v.y - c.y) * t + .1) ok = false; }
    { const V = this.ctx.world.vierge, a = p.x - c.x, b = p.z - c.z, u = clamp(((V.x - c.x) * a + (V.z - c.z) * b) / (a * a + b * b)); if (u < 1 && Math.hypot(c.x + a * u - V.x, c.z + b * u - V.z) < V.a * .8) ok = false; }   // ni derrière le socle de la Vierge
    v.project(cam); let sx = (v.x * .5 + .5) * W, sy = (.5 - v.y * .5) * H; if (v.z > 1 || sx < -W * .02 || sx > W * 1.02 || sy < -H * .02 || sy > H * 1.1) ok = false; this.voir(ok); if (!ok) return; if (this.place) return this._caser(dt, g, cam, aide, question, sx, sy);
    const x0 = sx, y0 = sy; sx = Math.min(Math.max(sx, 18 + this.l), W - 18 - this.l); sy = Math.min(Math.max(sy, 40 + this.h), H * .8); if (sx - this.l < W * .17 && sy < H * .2 + this.h) sy = H * .2 + this.h;   // ni sur l'altitude et l'heure, ni hors de l'écran
    // Ni sur le skieur, ni sur sa jauge de souffle ou de conversion : au-dessus de lui si la place le permet, sinon du côté du papi
    const q = this.s.set(g.player.x, g.player.y + .9, g.player.z), k = H / (2 * Math.tan(cam.fov * Math.PI / 360) * Math.max(1, c.distanceTo(q))); q.project(cam); const X = (q.x * .5 + .5) * W, Y = (.5 - q.y * .5) * H, a = aide.arc._vu ? k * .75 + 46 : k * .6, ga = X - k * .6, dr = X + a, ht = Math.min(Y - k * 1.2, aide.arc._vu ? Y - 44 : H), bs = Math.max(Y + k, Y + 40) + (aide.geste._vu ? 70 : 0), sur = () => sx + this.l > ga - 6 && sx - this.l < dr + 6 && sy - 22 > ht - 6 && sy - 22 - this.h < bs + 6;
    if (sur() && ht + 16 > 40 + this.h) sy = ht + 16;
    for (const m of [aide.but, aide.voie]) if (m.e._vu && Math.abs(m.x - sx) < m.w + this.l + 8 && Math.abs(m.y - sy) < this.h + 8) sy = m.y + this.h + 8;      // jamais sur un repère : juste dessous
    if (sur()) { const l = 18 + this.l, u = ga - 6 - this.l, v = dr + 6 + this.l; sx = (x0 < X || v > W - l) && u > l ? u : Math.min(v, W - l); }
    if (this.x !== this.x || Math.abs(sx - this.x) > W * .3) { this.x = sx; this.y = sy; } else { const k = 1 - Math.exp(-dt * 18); this.x += (sx - this.x) * k; this.y += (sy - this.y) * k; }
    const dec = Math.abs(sx - x0) > 3 || Math.abs(sy - y0) > 3; if (dec !== this._dec) { this._dec = dec; this.e.classList.toggle('decale', dec); } this.e.style.transform = `translate3d(${this.x.toFixed(1)}px,${this.y.toFixed(1)}px,0)`;
  }
  // Au doigt, deux lignes : la plaque prend la largeur de la plus longue, pas celle où le texte a été coupé
  _serrer() { const d = this.e.firstChild, r = document.createRange(); d.style.width = ''; r.selectNodeContents(d); let w = 0; for (const q of r.getClientRects()) w = Math.max(w, q.width); if (w > 0) d.style.width = Math.ceil(w) + 23 + 'px'; }
  // Au doigt, elle reste près de sa tête, au-dessus ou à côté, là où elle ne cache ni la Vierge, ni le skieur et ses jauges, ni un repère, ni un bouton. x0, y0 : la tête
  _caser(dt, g, cam, aide, question, x0, y0) {
    const c = this.place, W = innerWidth, H = innerHeight, l = this.l, h = this.h, V = this.ctx.world.vierge, G = aide.genes.slice(), a0 = Math.max(12, c.g) + l, a1 = W - Math.max(12, c.d) - l, b0 = c.mp + 12 + h, b1 = H - Math.max(12, c.b), P = [];
    if (cam.position.distanceTo(V) < 90) { const s = boite(this.coins ??= [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [[i * V.a, 0, j * V.a], [i * V.a * .5, V.h, j * V.a * .5]])), V, cam); if (s) G.push([s, 8]); } if (aide.bArc) G.push([aide.bArc, 6]);
    if (question.vu) for (const e of question.e.children) { const r = e.getBoundingClientRect(); G.push([[r.left, r.top, r.right, r.bottom], 10]); } const S = corps(g.papi, cam), R = S ? (S[2] - S[0]) / 2 + 8 : 20;
    const poser = (x, y, prix, cote) => { x = clamp(x, a0, a1); y = clamp(y, b0, b1); P.push([x, y, [x - l, y - h, x + l, y], prix + .5 * Math.hypot(Math.max(0, Math.abs(x - x0) - l), y - y0 + 22), cote]); };      // y : bas de la plaque
    for (const m of [0, 34, 68]) for (const d of [0, .55, -.55, .9, -.9]) poser(x0 + d * l, y0 - 22 - m, Math.abs(d) * 20, 0); for (const m of [0, 40, -34, -68, -102]) for (const d of [1, -1]) for (const e of [0, 45]) poser(x0 + d * (R + l + e), y0 + h / 2 + 8 - m, 25, d);
    for (const m of [c.mh, c.mb]) poser(x0, Math.min(y0 - 22, m - 8), 20, 0); poser(c.md - 8 - l, y0, 30, 2); poser(c.mg + 8 + l, y0, 30, 3);      // il passe derrière un bloc de boutons : au-dessus du bloc, ou à son bord
    const [x, y] = this.siege.asseoir(P, G, dt), dec = Math.abs(x - x0) > l - 6 || Math.abs(y + 22 - y0) > 3;
    if (dec !== this._dec) { this._dec = dec; this.e.classList.toggle('decale', dec); } this.e.firstChild.style.setProperty('--dx', (x - x0).toFixed(1) + 'px'); this.e.style.transform = `translate3d(${x0.toFixed(1)}px,${(y + 22).toFixed(1)}px,0)`;       // la tige reste sur sa tête tant que la plaque est juste au-dessus
  }
}

export class Ui {
  constructor(ctx) {
    this.ctx = ctx; this.world = ctx.world; const root = this.root = ctx.uiRoot; el('style', '', root, CSS + CSS_AIDE + (TACTILE ? CSS_TACTILE : '')); if (TACTILE) root.classList.add('tactile');
    this.hud = el('div', 'hud', root); this.alt = el('b', '', this.hud, ' ').firstChild; this.hour = el('span', '', this.hud, ' ').firstChild; this._a = this._m = NaN;
    this.titre = el('div', 'titre', root, 'Andey avant midi'); if (TACTILE) el('span', '', this.titre, 'Touchez pour partir'); this.fin = null; this.shown = false; this._to = 0; this._t = null; this.fond = new Fond(ctx); this.aide = new Aide(ctx); this.dit = new Bulle(ctx); this.portrait = new Portrait(ctx); this.genepi = new Question(ctx);
    const q = ctx.query; if (q?.has('freeze') || q?.has('s') || q?.has('x')) this.play();      // vues de test : le titre ne sert à rien
    else { this._go = (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey && !portrait()) this.play(); }; addEventListener('keydown', this._go); addEventListener('pointerdown', this._go); }
  }
  play() { this.root.classList.add('joue'); if (this._go) { removeEventListener('keydown', this._go); removeEventListener('pointerdown', this._go); this._go = null; } }
  update(dt, g, camera, time) {
    if (TACTILE) this.portrait.suivre(true); if (this._go && (TACTILE ? g.time > 0 : performance.now() - (this._t ??= performance.now()) > 6000)) this.play();   // au doigt, le titre reste tant que le skieur attend
    const f = this._go ? this.fond.update(time, this.titre) : this.fond, e = (f.encre ? 1 : 0) + (f.charge ? 2 : 0); if (e !== this._e) { this._e = e; const l = this.root.classList; l.toggle('encre', f.encre); l.toggle('charge', f.charge); l.add('pret'); }
    this.aide.update(dt, g, camera); this.dit.update(dt, g, camera, this.aide, this.genepi); this.genepi.update(g);
    const a = Math.round(g.alt()), m = Math.floor(g.clock / 60);
    if (a !== this._a) { this._a = a; this.alt.data = fmtAlt(a) + NB + 'm'; } if (m !== this._m) { this._m = m; this.hour.data = fmtClock(m * 60); }
    if (g.phase === 'end') { if (!this.shown) { this.shown = true; this._to = setTimeout(() => this.showEnd(g), 700); } } else if (this.shown) this.reset();
  }
  reset() { this.aide.reset(); this.dit.reset(); this.genepi.voir(false); clearTimeout(this._to); this._clore?.(); this.shown = false; this.fin?.classList.remove('vue', 'ouverte'); this.root.classList.remove('compte'); if (this.fin?.contains(document.activeElement)) document.activeElement.blur(); }

  // --- Carte de fin -----------------------------------------------------------------------------------------------
  showEnd(g) {
    this.play(); this.game = g; if (TACTILE) return this._feuille(g);
    if (!this.fin) {
      this.fin = el('div', 'fin', this.root); this.cv = el('canvas', '', this.fin); this.cv.width = 1200; this.cv.height = 1500; this.cv.setAttribute('role', 'img');
      const bar = el('div', 'gestes', this.fin); this.voir = el('button', '', bar, 'Voir le film'); this.voir.type = 'button'; this.voir.onclick = () => this.ctx.film?.toggle?.(this.game); this.save = el('button', '', bar, 'Enregistrer l’image'); this.copy = el('button', '', bar, 'Copier'); this.save.type = this.copy.type = 'button'; this.copy.setAttribute('aria-live', 'polite');
      this.save.onclick = () => this._save(); this.copy.onclick = () => this._copy();
      for (const b of [this.voir, this.save, this.copy]) b.addEventListener('pointerup', () => setTimeout(() => b.blur(), 0));   // rend la barre d'espace au jeu
    }
    this.voir.style.display = this.ctx.film?.toggle ? '' : 'none'; drawCard(this.cv, g, this.world, true); const r = g.result || {}; this.cv.setAttribute('aria-label', ['Compte rendu de sortie', r.phrase, ok(r.clock) && 'arrivée à ' + fmtClock(r.clock)].filter(Boolean).join(', '));
    this.fin.offsetWidth; this.fin.classList.add('vue');
  }
  // Au doigt : la même image, entière, et à côté ses chiffres en grand. Le fichier à partager est prêt d'avance : Safari n'ouvre le partage que dans le geste
  _feuille(g) {
    if (!this.fin) {
      this.fin = el('div', 'fin', this.root); const f = el('div', 'feuille', this.fin), b = (t, c, y) => { const e = el('button', c, bar, t); e.type = 'button'; e.onclick = y; return e; }; this.cv = el('canvas', '', f); this.cv.width = 1200; this.cv.height = 1500; this.cv.setAttribute('role', 'img');
      const d = el('div', 'bilan', f); this.temps = el('dl', 'temps', d); this.reste = el('dl', 'reste', d); const bar = el('div', 'gestes', d);
      b('Rejouer', 'premier', () => window.andey.restart()); this.voir = b('Voir le film', '', () => this.ctx.film?.toggle?.(this.game)); this.save = b('Partager', '', () => this._partager());
    }
    drawCard(this.cv, g, this.world, false); const r = g.result || {}, [chr, t] = chiffres(g, r); this.cv.setAttribute('aria-label', ['Compte rendu de sortie', r.phrase, ok(r.clock) && 'arrivée à ' + fmtClock(r.clock)].filter(Boolean).join(', '));
    const ligne = (dl, [nom, v, c]) => { const p = dl === this.reste ? el('div', '', dl) : dl; el('dt', '', p, nom); el('dd', c === BLUE ? 'bleu' : '', p, v); }; this.temps.textContent = this.reste.textContent = ''; for (const l of [...chr.slice(-1), ...chr.slice(0, -1)]) ligne(this.temps, l); for (const l of t) ligne(this.reste, l);
    this.voir.style.display = this.ctx.film?.toggle ? '' : 'none'; this.photo = null; this.cv.toBlob((b) => { if (!b) return; const f = this.photo = new File([b], this._nom(), { type: 'image/png' }); let p = false; try { p = !!navigator.canShare?.({ files: [f] }); } catch {} this.partage = p; this.save.textContent = p ? 'Partager' : 'Enregistrer'; }, 'image/png');
    this.fin.offsetWidth; this.fin.classList.add('vue'); this.root.classList.add('compte'); this._ouvrir();
  }
  // Freiner et Sauter sont juste sous les boutons de la feuille : ils n'écoutent qu'après .9 s, et une demi-seconde après la dernière tape (2,5 s au plus)
  _ouvrir() {
    const t0 = performance.now(); let fin = t0 + 900; const doigt = () => { fin = Math.min(t0 + 2500, Math.max(fin, performance.now() + 550)); }, clore = this._clore = () => { clearTimeout(this._to); removeEventListener('touchstart', doigt, true); };
    const voir = () => { const n = fin - performance.now(); if (n > 0) this._to = setTimeout(voir, n); else { clore(); this.fin.classList.add('ouverte'); } }; addEventListener('touchstart', doigt, { capture: true, passive: true }); voir();
  }
  async _partager() {
    const f = this.photo; if (!f) return; if (this.partage) try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; console.warn('partage : ' + e.message); }   // refermé sans choisir : rien à dire
    const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000);
  }
  _nom() { return `andey-avant-midi-${fmtClock(this.game.result?.clock ?? this.game.clock).replace(/\s/g, '')}.png`; }
  // L'image exportée ne porte pas le rappel de la touche R
  blob() { const c = document.createElement('canvas'); c.width = 1200; c.height = 1500; drawCard(c, this.game, this.world, false); return new Promise((y, n) => c.toBlob((b) => (b ? y(b) : n(new Error('image vide'))), 'image/png')); }
  _say(b, text, back) { b.textContent = text; b.disabled = true; setTimeout(() => { b.textContent = back; b.disabled = false; }, 1600); }
  async _save() {
    try { const u = URL.createObjectURL(await this.blob()), a = document.createElement('a'); a.href = u; a.download = this._nom(); a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
    catch (e) { console.error(e); this._say(this.save, 'Échec de l’enregistrement', 'Enregistrer l’image'); }
  }
  async _copy() { // la promesse est passée telle quelle : Safari exige l'appel dans le geste
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.blob() })]); this._say(this.copy, 'Image copiée', 'Copier'); }
    catch (e) { console.warn('copie : ' + e.message); this._say(this.copy, 'Copie refusée', 'Copier'); }
  }
}

// --- Dessin de la carte (1200 x 1500) -----------------------------------------------------------------------------
const PAPER = '#f6f3ec', INK = '#1f2429', SOFT = '#6b6962', HAIR = '#d6d0c2', TINT = '#e8e3d7', BLUE = '#1c56a6';
const L = 84, R = 1116, COL = 690;                                // marges, colonne de droite
const font = (c, w, px) => { c.font = `${w} ${px}px ${FAM}`; };
function text(c, s, x, y, w, px, color = INK, align = 'left', halo = 0) {
  font(c, w, px); c.textAlign = align; if (halo) { c.strokeStyle = PAPER; c.lineWidth = halo; c.lineJoin = 'round'; c.strokeText(s, x, y); } c.fillStyle = color; c.fillText(s, x, y);
}
const line = (c, x0, y0, x1, y1, color = HAIR, w = 2) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };

function wrap(c, words, width) { const out = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (cur && c.measureText(t).width > width) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out; }
// Phrase : la plus grande taille qui tient en 3 lignes, puis lignes équilibrées
function phrase(c, s, y) {
  s = String(s).trim().replace(/\s+([:;!?»%])/g, FIN + '$1').replace(/«\s+/g, '«' + FIN); if (!s) return y; const words = s.split(' '); let px = 68, l;
  for (; px >= 34; px -= 2) { font(c, 600, px); l = wrap(c, words, R - L); if (l.length <= (px > 46 ? 3 : 4) && l.every((t) => c.measureText(t).width <= R - L)) break; }
  if (l.length > 4) { l.length = 4; l[3] = l[3].replace(/.{1,3}$/, '…'); }
  let a = 300, b = R - L; while (b - a > 8) { const m = (a + b) / 2, t = wrap(c, words, m); if (t.length > l.length || t.some((q) => c.measureText(q).width > m)) a = m; else b = m; } const k = wrap(c, words, b); if (k.length === l.length) l = k;
  for (const t of l) { y += px * 1.18; text(c, t, L, y, 600, px); } return y;
}
function rows(c, list, y, dy) {
  for (const [label, value, color] of list) {
    let px = 30; font(c, 600, px); const vw = c.measureText(value).width; text(c, value, R, y, 600, px, color || INK, 'right');
    font(c, 500, px); while (px > 20 && c.measureText(label).width > R - COL - vw - 18) font(c, 500, --px); text(c, label, COL, y, 500, px, color || SOFT); y += dy;
  }
  return y;
}

// Les chiffres de la sortie : chronos, puis le reste. [nom, valeur, couleur]
function chiffres(g, r) {
  const time = ok(r.time) ? r.time : g.time, n = (v) => fmtAlt(v), chr = [], t = [];
  if (ok(r.climbTime)) chr.push(['Montée', fmtDur(r.climbTime)]); if (ok(r.descentTime)) chr.push(['Descente', fmtDur(r.descentTime)]); if (ok(time)) chr.push(r.isBest && ok(r.best) ? ['Chrono, record', fmtDur(time), BLUE] : ['Chrono', fmtDur(time)]);
  if (ok(r.portage)) t.push(['Portage', pct(r.portage)]); if (ok(r.skiable)) t.push(['Neige skiable', pct(r.skiable)]); if (ok(r.touches)) t.push(['Cailloux touchés', n(r.touches)]); if (ok(r.damage)) t.push(['Semelles usées', pct(r.damage)]);
  if (ok(r.slips)) t.push(['Peaux décrochées', n(r.slips)]); if (r.empties > 0) t.push(['Coups de pompe', n(r.empties)]); if (ok(r.falls)) t.push(['Chutes', n(r.falls)]); if (r.slabs > 0) t.push(['Plaques parties', n(r.slabs)]);
  if (ok(r.papi)) t.push([r.papi < 0 ? 'Avance sur le papi' : 'Retard sur le papi', fmtDur(r.papi)]); if (r.genepi) t.push(['Génépi', 'un coup']);
  if (ok(r.best) && Math.round(r.best) !== Math.round(time)) t.push([r.isBest ? 'Ancien record' : 'Record', fmtDur(r.best)]);
  return [chr, t];
}
export function drawCard(cv, g, world, hint) {
  const c = cv.getContext('2d'), r = g.result || {}, clock = ok(r.clock) ? r.clock : g.clock, [chr, t] = chiffres(g, r); c.setTransform(1, 0, 0, 1, 0, 0); c.textBaseline = 'alphabetic';
  c.fillStyle = PAPER; c.fillRect(0, 0, 1200, 1500);
  const top = fmtAlt(toAlt(world.cime.y)) + NB + 'm';
  text(c, 'Andey avant midi', L, 134, 600, 50); text(c, '12' + NB + 'mars', R, 134, 500, 30, SOFT, 'right');
  text(c, `Pointe d’Andey, ${top}, depuis les Chavannes`, L, 182, 500, 30, SOFT); line(c, L, 214, R, 214);
  let y = r.phrase ? phrase(c, r.phrase, 232) + 34 : 226;

  // Heure d'arrivée et chronos
  const gap = 43200 - clock, avant = r.beforeNoon ?? gap > 0, mn = Math.abs(720 - Math.floor(clock / 60));
  y += 128; text(c, fmtClock(clock), L - 5, y, 600, 128, avant ? BLUE : INK);
  text(c, mn === 0 ? 'à l’arrivée, midi pile' : `à l’arrivée, ${mn < 60 ? mn + NB + 'min' : fmtClock(mn * 60)} ${avant ? 'avant' : 'après'} midi`, L, y + 48, 500, 30, SOFT);
  rows(c, chr, y + 48 - (chr.length - 1) * 50, 50);

  y += 100; const ph = 250; profil(c, g, world, r, L, y, R - L, ph); y += ph + 92;
  // Tableau et mini-carte
  const bottom = 1398, h = bottom - y, dy = Math.min(50, (h - 20) / Math.max(1, t.length - 1)); rows(c, t, y + 21, dy);
  carte(c, g, world, L, y, t.length ? COL - 60 - L : R - L, h);

  text(c, 'Relief : ©' + NB + 'IGN', L, 1452, 500, 26, SOFT);
  if (hint) { const s = 'pour repartir'; text(c, s, R, 1452, 500, 26, SOFT, 'right'); const x = R - c.measureText(s).width - 12; c.strokeStyle = SOFT; c.lineWidth = 2; c.beginPath(); c.roundRect(x - 36, 1425, 36, 36, 5); c.stroke(); text(c, 'R', x - 18, 1452, 600, 25, INK, 'center'); }
}

// Profil altimétrique : game.profile = [[t, altitude réelle], ...] ; sans lui, celui de l'itinéraire
function profil(c, g, world, r, x, y, w, h) {
  let P = Array.isArray(g.profile) && g.profile.length > 1 ? g.profile.filter((p) => ok(p?.[0]) && ok(p?.[1])) : []; const real = P.length > 1; if (!real) P = world.route.map((p) => [p.s, p.alt]);
  const t0 = P[0][0], t1 = Math.max(t0 + 1e-3, P[P.length - 1][0]), lo = 1000, hi = Math.max(1960, ...world.route.map((p) => p.alt + 70)), X = (t) => x + (t - t0) / (t1 - t0) * w, Y = (a) => y + h - (clamp(a, lo, hi) - lo) / (hi - lo) * h;
  let k = 0; P.forEach((p, i) => { if (p[1] > P[k][1]) k = i; });
  c.save(); c.beginPath(); c.moveTo(X(t0), y + h); for (const p of P) c.lineTo(X(p[0]), Y(p[1])); c.lineTo(X(t1), y + h); c.closePath(); c.fillStyle = TINT; c.fill(); c.restore();
  for (let a = 1200; a < hi; a += 200) { line(c, x, Y(a), x + w, Y(a), a % 400 ? 'rgba(107,105,98,.34)' : 'rgba(107,105,98,.15)', 1.5); }
  const trace = (a, b, color, lw) => { c.strokeStyle = color; c.lineWidth = lw; c.lineJoin = c.lineCap = 'round'; c.beginPath(); for (let i = a, px = -9; i <= b; i++) { const q = X(P[i][0]); if (i === a) c.moveTo(q, Y(P[i][1])); else if (q - px > .8 || i === b) c.lineTo(q, Y(P[i][1])); else continue; px = q; } c.stroke(); };
  trace(0, k, INK, 4); if (k < P.length - 1) trace(k, P.length - 1, BLUE, 5);
  for (const a of [1400, 1800]) text(c, fmtAlt(a), x, Y(a) - 8, 500, 25, SOFT, 'left', 0);
  line(c, x, y + h, x + w, y + h, INK, 2);
  if (real) { // heures sous l'axe
    const abs = t1 > 20000 ? (t) => t : (t) => CLOCK0 + t * CLOCK_RATE, inv = t1 > 20000 ? (s) => s : (s) => (s - CLOCK0) / CLOCK_RATE, a = abs(t0), b = abs(t1), st = [900, 1800, 3600, 7200, 10800, 21600].find((s) => (b - a) / s <= 9) || 43200;
    for (let s = Math.ceil(a / st) * st; s <= b; s += st) { const q = X(inv(s)); if (q > x + w - 34 && s > a + st) continue; line(c, q, y + h, q, y + h + 9, INK, 2); text(c, st < 3600 ? fmtClock(s) : Math.round(s / 3600) % 24 + NB + 'h', clamp(q, x + 14, x + w - 14), y + h + 38, 500, 25, SOFT, q > x + w - 30 ? 'right' : q < x + 30 ? 'left' : 'center'); }
  }
  const s = P[k], q = X(s[0]), v = Y(s[1]), lab = fmtAlt(s[1]) + NB + 'm' + (real ? ' à ' + fmtClock(t1 > 20000 ? s[0] : CLOCK0 + s[0] * CLOCK_RATE) : ''); font(c, 600, 27); const lw = c.measureText(lab).width, right = q + 18 + lw < x + w;
  c.fillStyle = INK; c.beginPath(); c.arc(q, v, 7, 0, 7); c.fill(); text(c, lab, right ? q + 18 : q - 18, v - 8, 600, 27, INK, right ? 'left' : 'right', 6);
}

// La Vierge d'Andey en tout petit, pied du socle en (x, y) : socle évasé, robe, tête voilée penchée vers la droite. 44 de haut
function silhouette(x, y) { const p = new Path2D(), l = (a, b) => p.lineTo(x + a, y - b); p.moveTo(x - 11, y); l(-8, 17); l(-5.5, 17); p.bezierCurveTo(x - 4.5, y - 26, x - 6.5, y - 33, x - 3.6, y - 38); p.bezierCurveTo(x - 3, y - 44, x + 4, y - 45, x + 4, y - 39); l(3.4, 36.5); l(7, 34); l(5, 30.5); p.bezierCurveTo(x + 4.4, y - 26, x + 5, y - 22, x + 5.8, y - 17); l(8, 17); l(11, 0); p.closePath(); return p; }
// Mini-carte : relief ombré, courbes de niveau tous les 50 m tirées du terrain du jeu, traces de la sortie
function carte(c, g, world, x, y, w, h) {
  let a = 1e9, b = -1e9, d = 1e9, e = -1e9; const add = (X, Z) => { if (X < a) a = X; if (X > b) b = X; if (Z < d) d = Z; if (Z > e) e = Z; }; for (const p of world.route) add(p.x, p.z);
  const tr = g.tracks, D = tr?.data, n = D ? Math.min(tr.n, D.length / 6 | 0) : 0; let own = 0; for (let i = 0; i < n; i++) if (D[i * 6 + 4] >= .36 && !papiDansJournal(D[i * 6 + 5]) && ok(D[i * 6]) && ok(D[i * 6 + 1])) { add(D[i * 6], D[i * 6 + 1]); own++; }
  const k = Math.min(w / ((b - a) * 1.12 + 20), h / ((e - d) * 1.12 + 20)), cx = (a + b) / 2, cz = (d + e) / 2, X = (q) => x + w / 2 + (q - cx) * k, Y = (q) => y + h / 2 + (q - cz) * k;
  const px = 5, nx = Math.ceil(w / px) + 1, ny = Math.ceil(h / px) + 1, H = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = toAlt(world.hf.height(cx + (i * px - w / 2) / k, cz + (j * px - h / 2) / k));
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  // Ombrage, lumière au nord-ouest comme sur toutes les cartes
  const im = document.createElement('canvas'); im.width = nx; im.height = ny; const q = im.getContext('2d'), I = q.createImageData(nx, ny), sc = k * S / px;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const i1 = Math.min(i + 1, nx - 1), i0 = Math.max(i - 1, 0), j1 = Math.min(j + 1, ny - 1), j0 = Math.max(j - 1, 0), gx = (H[j * nx + i1] - H[j * nx + i0]) / (i1 - i0) * sc, gz = (H[j1 * nx + i] - H[j0 * nx + i]) / (j1 - j0) * sc, s = (gx + gz) * .5 / Math.hypot(gx, gz, 1), o = (j * nx + i) * 4; I.data[o] = 88; I.data[o + 1] = 82; I.data[o + 2] = 70; I.data[o + 3] = clamp(.13 + s * .42, 0, .5) * 255; }
  q.putImageData(I, 0, 0); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(im, 0, 0, nx, ny, x - px / 2, y - px / 2, nx * px, ny * px);
  for (const major of [0, 1]) { // marching squares
    c.beginPath(); for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const o = j * nx + i, A = H[o], B = H[o + 1], C = H[o + nx + 1], E = H[o + nx], mx = Math.max(A, B, C, E); for (let v = Math.ceil(Math.min(A, B, C, E) / 50) * 50; v < mx; v += 50) {
        if ((v % 200 === 0) !== !!major) continue; let m = 0, ax = 0, ay = 0; const X0 = x + i * px, Y0 = y + j * px;
        const hit = (u, s, t) => { const xx = X0 + s * px, yy = Y0 + t * px; if (m++ & 1) { c.moveTo(ax, ay); c.lineTo(xx, yy); } else { ax = xx; ay = yy; } };
        if ((A < v) !== (B < v)) hit(0, (v - A) / (B - A), 0); if ((B < v) !== (C < v)) hit(0, 1, (v - B) / (C - B)); if ((C < v) !== (E < v)) hit(0, (v - E) / (C - E), 1); if ((E < v) !== (A < v)) hit(0, 0, (v - A) / (E - A));
      }
    }
    c.strokeStyle = major ? 'rgba(88,82,70,.55)' : 'rgba(88,82,70,.26)'; c.lineWidth = major ? 1.8 : 1.2; c.stroke();
  }
  // Traces : montée à l'encre, à pied en pointillé, descente en bleu. Intensité < .36 : la trace d'hier, pas la nôtre ; celle du papi n'y est pas non plus
  const path = (kind) => { const o2 = new Path2D(); let lx = 0, ly = 0, on = false; for (let i = 0; i < n; i++) { const o = i * 6; if (papiDansJournal(D[o + 5])) continue; const px = X(D[o]), py = Y(D[o + 1]); if (Math.round(D[o + 3]) !== kind || D[o + 4] < .36 || !ok(px)) { on = false; continue; } const d = Math.hypot(px - lx, py - ly); if (!on || (D[o + 5] > .5 && d > 6)) o2.moveTo(px, py); else if (d > 1.6) o2.lineTo(px, py); else continue; on = true; lx = px; ly = py; } return o2; };
  const pen = (p, color, lw, dash = []) => { c.setLineDash(dash); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = color; c.lineWidth = lw; c.stroke(p); c.setLineDash([]); };
  if (own > 1) { const up = path(TRACK.SKIN), foot = path(TRACK.FOOT), down = path(TRACK.SKI); pen(up, PAPER, 7); pen(foot, PAPER, 7); pen(down, PAPER, 9.5); pen(down, BLUE, 5.5); pen(up, INK, 2.6); pen(foot, INK, 3.6, [.1, 8]); }
  else { c.beginPath(); world.route.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](X(p.x), Y(p.z))); c.lineCap = 'round'; c.setLineDash([.1, 9]); c.strokeStyle = INK; c.lineWidth = 3.6; c.stroke(); c.setLineDash([]); }
  const s = world.vierge, sx = X(s.x), sy = Y(s.z), v = silhouette(sx, sy + 8); c.fillStyle = INK; c.strokeStyle = PAPER; c.lineWidth = 6; c.stroke(v); c.fill(v); text(c, 'Andey', clamp(sx, x + 44, x + w - 44), sy - 42, 600, 27, INK, 'center', 6);
  const o = world.start, ox = X(o.x), oy = Y(o.z); c.beginPath(); c.arc(ox, oy, 7, 0, 7); c.fillStyle = PAPER; c.strokeStyle = INK; c.lineWidth = 4; c.fill(); c.stroke(); text(c, 'Les Chavannes', clamp(ox, x + 100, x + w - 100), oy + (oy > y + 48 ? -20 : 38), 600, 27, INK, 'center', 6);
  // Échelle réelle et nord
  const m = 500 * S * k, bx = x + 16, by = y + h - 16; line(c, bx, by, bx + m, by, PAPER, 9); line(c, bx, by, bx + m, by, INK, 3); text(c, '500' + NB + 'm', bx + m + 10, by + 8, 500, 25, INK, 'left', 6);
  const u = x + w - 24, z = y + h - 92; line(c, u, z, u, z + 38, PAPER, 8); line(c, u, z, u, z + 38, INK, 2.5); c.beginPath(); c.moveTo(u, z - 6); c.lineTo(u + 7, z + 10); c.lineTo(u - 7, z + 10); c.fillStyle = INK; c.fill(); text(c, 'N', u, z + 66, 600, 25, INK, 'center', 6);
  c.restore();
}
