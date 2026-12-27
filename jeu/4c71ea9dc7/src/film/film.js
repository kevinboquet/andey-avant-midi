// Mode film (F) : 60 s de la partie, sans interface, remontées comme un film de montagne, puis export en MP4.
// journal.js enregistre, suite.js complète une partie trop courte, plans.js choisit et cadre, lecteur.js rejoue, export.js encode.
import * as THREE from 'three';
import * as foret from '../render/trees.js';
import { LEGER, TACTILE, portrait } from '../core/ecran.js';
import { clamp, smooth, vnoise } from '../core/noise.js';
import { Journal } from './journal.js';
import { Lecteur, Manteau } from './lecteur.js';
import { completer } from './suite.js';
import { DUREE, monter, oeil } from './plans.js';
import { BANDE } from './scene.js';
import { ANNULE, Refus, debit, exporter, souffler } from './export.js';

const OUVRE = 1.1, FERME = 1.5, ELAN = 1.2, NOM = 'andey-avant-midi.mp4', VIDEO = LEGER ? { l: 1280, h: 720, ips: 30 } : { l: 1920, h: 1080, ips: 60 };       // VIDEO : taille de la vidéo enregistrée (environ 50 Mo sur téléphone, 150 Mo sur ordinateur) ; fondus de début et de fin (s) ; élan : ce qu'on rejoue hors champ avant chaque plan
const CSS = `
#ui>.film{position:absolute;inset:0;opacity:0;visibility:hidden}
#ui.film>:not(.film):not(style){visibility:hidden!important}#ui.film>:not(.film):not(style) *{visibility:hidden!important}#ui.film>.film{visibility:visible;opacity:1}
#ui .film .voile{position:absolute;inset:0;background:#000;opacity:0;transition:opacity 0s}#ui .film .voile.noir{opacity:1;transition:opacity var(--d,1.6s) cubic-bezier(.4,0,.7,1)}#ui .film .voile.demi{opacity:.42;transition:opacity .5s ease}
#ui .film .suite{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:14px;padding:16px;border-radius:4px;background:rgba(20,28,40,.68);opacity:0;visibility:hidden;transition:opacity .3s ease,visibility 0s .3s}
#ui .film .suite.bas{top:auto;bottom:clamp(36px,13vh,150px);transform:translateX(-50%)}#ui .film .suite.vue{opacity:1;visibility:visible;transition-delay:0s;pointer-events:auto}
#ui .film .gestes{margin:0;flex-wrap:wrap;justify-content:center}#ui .film [hidden]{display:none!important}
#ui .film p{margin:0;max-width:34em;text-align:center;font-weight:600;font-size:clamp(15px,1.05vw,18px);line-height:1.35;color:#fff;font-variant-numeric:tabular-nums}
#ui .film i{display:block;width:min(360px,70vw);height:3px;border-radius:2px;background:rgba(255,255,255,.25)}#ui .film i::after{content:'';display:block;height:100%;width:var(--p,0%);border-radius:2px;background:#fff}
html.film-joue,html.film-joue *{cursor:none!important}html.film-sort canvas#c{object-fit:contain}html.film-sort body{background:#000}`;
// Au doigt : une croix toujours visible pendant le film ; elle, ou un toucher n'importe où, mène au panneau (enregistrer, revoir, revenir au jeu)
const CSS_TACTILE = `
#ui.film>.film{pointer-events:auto}
#ui.tactile .film .croix{position:absolute;top:max(8px,env(safe-area-inset-top,0px));right:max(12px,env(safe-area-inset-right,0px));width:46px;height:46px;padding:0;display:grid;place-items:center;border-radius:8px;background:rgba(20,28,40,.5);color:#fff;box-shadow:none;transition:opacity .3s ease}
#ui .film .croix svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round}
#ui .film .suite.vue~.croix{opacity:0;pointer-events:none}
#ui.tactile .film .suite{width:max-content;max-width:calc(100vw - 24px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px));box-sizing:border-box}#ui.tactile .film .suite.bas{bottom:max(24px,env(safe-area-inset-bottom,0px))}`;
const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; parent.append(e); return e; };
const HABIT = { vertexShader: 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'varying vec2 vUv; uniform float uB, uK, uP; void main(){ float d=abs(vUv.y*2.-1.); gl_FragColor=vec4(0.,0.,0.,max(1.-uK,clamp((d-uB)*uP+.5,0.,1.))); }' };

// Mêmes demandes que export.js : si aucune ne passe, on ne propose pas d'enregistrer
async function saitCoder() {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return false;
  for (const codec of ['avc1.64002a', 'avc1.640032', 'avc1.4d002a', 'avc1.640028', 'avc1.42002a']) try { if ((await VideoEncoder.isConfigSupported({ codec, width: VIDEO.l, height: VIDEO.h, bitrate: debit(VIDEO), framerate: VIDEO.ips, latencyMode: 'quality', avc: { format: 'avc' } })).supported) return true; } catch {} return false;
}

export class Film {
  constructor(ctx) {
    this.ctx = ctx; this.journal = new Journal(ctx.snow); this.etape = null; this.bandes = true; this.camera = { p: new Float32Array(6), e: new THREE.Euler(0, 0, 0, 'YXZ') }; this.cadre = (cam) => this._cadrer(cam); this.ordre = 0;
    this.habit = new THREE.ShaderMaterial({ ...HABIT, uniforms: { uB: { value: 1 }, uK: { value: 1 }, uP: { value: 500 } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this._touche = (e) => this._clavier(e); this._taille = (e) => { if (this.etape === 'export') e.stopImmediatePropagation(); };
  }
  record(dt, game) { if (!this.etape) this.journal.noter(dt, game); }
  reset() { this.journal.zero(); if (this.etape) this._quitter(false); }           // la partie recommence pendant le film : la neige a déjà été remise à neuf
  toggle(game) { if (this.etape) this.sortir(); else this.lancer(game || this.ctx.game).catch((e) => { console.error(e); this._quitter(true); }); }
  // F ou Échap : le film s'arrête sur le panneau ; depuis le panneau, retour au jeu
  sortir() { if (this.etape === 'joue') this._panneau('demi'); else if (this.etape === 'export') this._stopper(); else this._quitter(true); }

  // --- Entrée et sortie -------------------------------------------------------------------------------------------
  async lancer(game) {
    const { ctx } = this, tour = ++this.ordre, pret = () => tour === this.ordre; this.etape = 'prepare'; this.game = game; this.video = null; this._dom(); this._veiller(true); ctx.loop.paused = true; ctx.input?.release?.(); addEventListener('keydown', this._touche, true); addEventListener('keyup', this._touche, true); addEventListener('resize', this._taille, true);
    ctx.uiRoot.classList.add('film'); document.documentElement.classList.add('film-joue'); const court = game.phase !== 'end'; this.voile.style.setProperty('--d', court ? '2.4s' : '.7s'); this.voile.className = 'voile'; this.voile.offsetWidth; this.voile.classList.add('noir'); document.activeElement?.blur?.();
    const cam = ctx.camera; this.garde = { near: cam.near, far: cam.far, jeu: ctx.game, clear: ctx.atmos.clear, ac: ctx.renderer.autoClear }; this.greffes = []; this._greffer();
    await souffler(); if (!pret()) return; this.manteau = new Manteau(ctx.snow); const J = this.journal; J.achever(); let j = J, traces = game.tracks; await souffler();
    if (court) { j = J.bouture(); if (game.time > .5 && game.time - (j.photos[j.photos.length - 1]?.t ?? -9) > 5) { j.photo(Math.max(game.time, 0), game); j.achever(); } if (pret()) { const g = await this._parTranches(completer(game, j), pret); if (g) traces = g.tracks; } }
    if (!pret()) return; const m = await this._parTranches(monter(j, ctx.world, ctx.props, ctx.snow), pret); if (!pret()) return; if (!m?.plans.length) throw new Error('film : aucun plan');
    this.film = j; this.montage = m; let d = 0; for (const p of m.plans) { p.debut = d; d += p.d; } this.duree = d; this.traces = traces; await this._voileNoir(court ? 0 : 700); if (pret()) this.jouer();
  }
  async _voileNoir(ms) { const t = performance.now(); while (performance.now() - t < ms && +getComputedStyle(this.voile).opacity < .995) await new Promise((ok) => setTimeout(ok, 30)); }
  // Déroule un générateur par tranches de 9 ms, la page reste vivante
  async _parTranches(it, pret) { for (;;) { const t = performance.now(); let r; do { r = it.next(); if (r.done) return r.value; } while (performance.now() - t < 9); await souffler(); if (!pret()) return null; } }
  // Remplace une méthode le temps du film, sans toucher au module
  _greffe(o, nom, f) { if (!o || typeof o[nom] !== 'function') return; const d = Object.getOwnPropertyDescriptor(o, nom), v = o[nom]; o[nom] = f(v.bind(o)); this.greffes.push(() => { if (d) Object.defineProperty(o, nom, d); else delete o[nom]; }); }
  _greffer() {
    const { ctx } = this, oeil2 = this.faux = Object.create(ctx.camera), P = new THREE.Vector3(); Object.defineProperty(oeil2, 'position', { value: P }); this._greffe(ctx.ui, 'update', () => () => {});
    this._greffe(ctx.terrain, 'update', (f) => (dt, g, cam, t) => { this._centre(P, cam.position, g.player); f(dt, g, oeil2, t); });     // le détail du sol se partage entre l'oeil et le skieur
    this._greffe(ctx.props, 'update', (f) => (dt, g, cam, t) => { f(dt, g, cam, t); foret.propUniforms?.uFocus?.value.copy(cam.position); });   // aucun arbre ne s'efface devant le skieur : le cadre l'évite déjà
    this._greffe(ctx.audio, 'update', (f) => (...a) => { if (this.etape === 'joue') f(...a); });
  }
  _centre(o, c, p) { const d = Math.hypot(p.x - c.x, p.z - c.z), k = this.plan && this.plan.foc > 110 ? 1 : .5 * smooth(30, 80, d); o.set(c.x + (p.x - c.x) * k, c.y, c.z + (p.z - c.z) * k); }
  _quitter(rendre) {
    if (!this.etape) return; const { ctx } = this, g = this.game; this.ordre++; this.etape = null; this.video = null; this._veiller(false); this._stopper(); cancelAnimationFrame(this.raf); for (const f of this.greffes) f(); this.greffes = []; removeEventListener('keydown', this._touche, true); removeEventListener('keyup', this._touche, true); removeEventListener('resize', this._taille, true); this._toile(false);
    if (this.manteau) { if (rendre) this.manteau.rendre(); this.manteau = null; } const s = this.garde, c = ctx.camera; c.near = s.near; c.far = s.far; ctx.game = s.jeu; ctx.atmos.clear = s.clear; ctx.renderer.autoClear = s.ac; this.film = this.montage = this.lecteur = this.traces = this.plan = null;
    ctx.uiRoot.classList.remove('film'); document.documentElement.classList.remove('film-joue'); this.suite.classList.remove('vue'); this.voile.className = 'voile'; ctx.input?.release?.();
    if (rendre) for (const [n, m] of Object.entries(ctx.mods)) if (n !== 'ui' && n !== 'input' && n !== 'film') m.reset?.(g); if (ctx.shadows) ctx.shadows.tick = 0; ctx.loop.paused = false;
  }

  // --- Lecture ----------------------------------------------------------------------------------------------------
  _ouvrir() { this.lecteur = new Lecteur(this.film, this.game, this.traces); this.ctx.game = this.lecteur.etat; this.k = -1; this.t = 0; }
  jouer() {
    this._veiller(true); this._ouvrir(); this.etape = 'joue'; document.documentElement.classList.add('film-joue'); this.suite.classList.remove('vue'); this.voile.className = 'voile'; const tour = ++this.ordre; let der = 0; this.trous = 0;
    const f = (now) => { if (tour !== this.ordre || this.etape !== 'joue') return; if (portrait()) { der = 0; this.raf = requestAnimationFrame(f); return; } if (this.ctx.loop.trente && der && now - der < 26) { this.raf = requestAnimationFrame(f); return; } const dt = der ? Math.min((now - der) / 1000, .05) : 1 / 60; if (der && now - der > 40) this.trous++; der = now; this.t += dt; if (this.t >= this.duree) { this.image(this.duree - 1e-3, dt); return this._panneau('noir'); } this.image(this.t, dt); this.raf = requestAnimationFrame(f); };
    this.image(0, 1 / 60); this.raf = requestAnimationFrame(f);
  }
  // Rend l'image du film à l'instant T (s). dt : durée de l'image à l'écran
  image(T, dt) {
    const { ctx } = this, L = this.montage.plans; let k = Math.max(0, this.k); if (T < L[k].debut) k = 0; while (k < L.length - 1 && T >= L[k + 1].debut - 1e-6) k++; const p = L[k], tj = p.t0 + p.rate * (T - p.debut), coupe = k !== this.k; this.T = T; if (coupe) this._couper(k, tj);
    const sdt = dt * p.rate, e = this.lecteur.poser(tj, !coupe); if (!coupe) this.manteau.avancer(sdt, e.tracks, e.clock, e.events); ctx.draw(sdt, sdt, e, this.cadre);
    const u = this.habit.uniforms, r = ctx.renderer, a = r.domElement.width / r.domElement.height; u.uB.value = this.bandes && a < BANDE ? a / BANDE : 1.01; u.uP.value = r.domElement.height / 2; u.uK.value = Math.min(smooth(0, OUVRE, T), smooth(this.duree, this.duree - FERME, T));
    if (u.uB.value < 1 || u.uK.value < 1) { r.autoClear = false; ctx.post.draw(this.habit, null); r.autoClear = this.garde.ac; } return e;
  }
  // Nouveau plan : neige du moment, puis un court élan hors champ pour que gestes, buée et gerbes soient déjà en route
  _couper(k, t) {
    const { ctx } = this, p = this.plan = this.montage.plans[k], L = this.lecteur, H = 1 / 30, V = [ctx.skier, ctx.papi, ctx.fx], t0 = Math.max(0, t - ELAN * Math.max(.6, p.rate)); this.k = k; let e = L.poser(t0); this.manteau.poser(this.film, t, { data: e.tracks.data, n: e.tracks.n }); ctx.atmos.clear = p.clair; this._cadrer(ctx.camera);
    for (const m of V) m?.reset?.(e); for (let q = t0; q < t - 1e-4; q += H) { e = L.poser(Math.min(q + H, t), true); this.manteau.avancer(H, e.tracks, e.clock, e.events); for (const m of V) m?.update?.(H, e, ctx.camera, e.time); }
    ctx.props?.reset?.(e); ctx.clouds?.reset?.(e); if (ctx.shadows) ctx.shadows.tick = 0;
  }
  _cadrer(cam) {
    const p = this.plan, u = clamp(((this.T ?? 0) - p.debut) / p.d), o = oeil(p.N, u, this.camera.p), t = this.T ?? 0, main = p.g === 'suivi' ? (p.r < 20 ? 1 : .35) : p.r < 25 ? .45 : .1, b = (s, f) => (vnoise(t * f + s * 17.3, s * 3.1, 5) - .5) * 2, tH = 18 / o[5], n = main * tH * .012;   // main : infime respiration du cadreur, proportionnée au champ
    cam.position.set(o[0], o[1], o[2]); const e = this.camera.e; e.set(o[4] + n * (b(1, .7) + .4 * b(2, 1.9)), -(o[3] + n * (b(3, .6) + .4 * b(4, 1.7))), n * .25 * b(5, .5)); cam.quaternion.setFromEuler(e); cam.fov = 2 * Math.atan(tH / cam.aspect) * 180 / Math.PI; cam.near = clamp(p.r * .05, .15, 4); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    if (o[5] > 90 && this.ctx.props) { const P = this.ctx.props; if (P.lp) P.lp.x = 1e9; if (P.forest?.lp) P.forest.lp.x = 1e9; }                 // très longue focale : un degré suffit à changer la liste des arbres
  }

  // --- Panneau ----------------------------------------------------------------------------------------------------
  _dom() {
    if (this.dom) return; const r = this.ctx.uiRoot; el('style', '', r, CSS); this.dom = el('div', 'film', r); this.voile = el('div', 'voile', this.dom); const s = this.suite = el('div', 'suite', this.dom); this.mot = el('p', '', s); this.mot.setAttribute('role', 'status'); this.jauge = el('i', '', s); const g = el('div', 'gestes', s), b = (t, f) => { const e = el('button', '', g, t); e.type = 'button'; e.onclick = f; return e; };
    this.bEnr = b(TACTILE ? 'Enregistrer la vidéo' : 'Enregistrer en MP4', () => (this.video ? this._partager() : this.enregistrer())); this.bVoir = b('Revoir', () => this.jouer()); this.bJeu = b('Revenir au jeu', () => this._quitter(true)); this.bNon = b('Annuler', () => this._stopper()); if (TACTILE) this._doigt(r);
  }
  _doigt(r) {
    el('style', '', r, CSS_TACTILE); const x = this.croix = el('button', 'croix', this.dom); x.type = 'button'; x.setAttribute('aria-label', 'Arrêter le film'); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';
    this.dom.addEventListener('click', (e) => { if (this.etape === 'joue' || (this.etape === 'prepare' && e.target.closest('.croix'))) this.sortir(); }); this.suite.addEventListener('click', (e) => e.stopPropagation()); this.sait = false; saitCoder().then((v) => { this.sait = v; if (this.etape === 'panneau') this.bEnr.hidden = !v; });
  }
  // Une minute sans toucher : le téléphone s'éteindrait pendant le film ou son enregistrement
  async _veiller(oui) { if (!TACTILE) return; try { if (!oui) { const w = this.veille; this.veille = null; await w?.release(); } else if (navigator.wakeLock && !this.veille && !document.hidden) { const w = this.veille = await navigator.wakeLock.request('screen'); w.addEventListener('release', () => { if (this.veille === w) this.veille = null; }); if (!this.etape) this._veiller(false); } } catch {} }
  // Le partage de l'iPhone range la vidéo dans Photos ; il lui faut son propre toucher, une fois le fichier prêt
  async _partager() { const f = this.video; try { await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; console.warn('partage : ' + e.message); this._telecharger(f); } }
  _telecharger(f) { const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = NOM; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  _montrer(mot, export_ = false) { this.mot.textContent = mot; this.mot.hidden = !mot; this.jauge.hidden = this.bNon.hidden = !export_; this.suite.classList.toggle('bas', export_); this.bEnr.hidden = this.bVoir.hidden = this.bJeu.hidden = export_; if (TACTILE) { this.bEnr.textContent = this.video ? 'Partager la vidéo' : 'Enregistrer la vidéo'; if (!this.sait) this.bEnr.hidden = true; } }
  _panneau(voile, mot = '') { this.ordre++; cancelAnimationFrame(this.raf); this.etape = 'panneau'; if (voile) this.voile.className = 'voile ' + voile; this.voile.style.setProperty('--d', '.01s'); this._montrer(mot); document.documentElement.classList.remove('film-joue'); this.suite.classList.add('vue'); this.ctx.audio?.reset?.(this.lecteur.etat); this.bEnr.focus({ preventScroll: true }); }
  _clavier(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return; const c = e.code || e.key, m = (e.key || '').toLowerCase() === 'm'; if (m && this.etape !== 'export') return; e.stopImmediatePropagation(); if (e.type === 'keyup') return;
    if (c === 'KeyF' || c === 'Escape') { e.preventDefault(); if (!e.repeat) this.sortir(); } else if (!/^(Tab|Enter|NumpadEnter|Space)$/.test(c)) { if (/^(Arrow|Key)/.test(c)) e.preventDefault(); } else if (this.etape === 'joue') e.preventDefault();
  }
  _stopper() { if (this.jeton) this.jeton.stop = true; }

  // --- Export -----------------------------------------------------------------------------------------------------
  _toile(oui, l, h) { // la toile du jeu prend la taille de la vidéo, puis retrouve celle de la fenêtre
    const { renderer: r, camera: c } = this.ctx; if (oui) { this.dpr = r.getPixelRatio(); r.setPixelRatio(1); r.setSize(l, h, false); c.aspect = l / h; this.ctx.post.resize(l, h); document.documentElement.classList.add('film-sort'); } else if (this.dpr) { r.setPixelRatio(this.dpr); this.dpr = 0; document.documentElement.classList.remove('film-sort'); const e = this.etape; this.etape = null; dispatchEvent(new Event('resize')); this.etape = e; }
  }
  // Rend un Blob MP4. debut, duree : extrait (s)
  async fabriquer({ l = VIDEO.l, h = VIDEO.h, ips = VIDEO.ips, debut = 0, duree = this.duree, progres = () => {} } = {}) {
    const jeton = this.jeton = { stop: false }, F = this.film, G = this.game, N = this.traces, P = this.montage.plans, fin = this.duree - 1e-3, n = Math.round(duree * ips), A = this.ctx.audio, avecSon = typeof A?.offline === 'function', part = avecSon ? .1 : 0; this.etape = 'export';
    const son = async () => { // l'état du jeu à chaque image, sans rendu ; l'annulation n'attend pas la fin du calcul
      if (!avecSon) return null; const L = new Lecteur(F, G, N); let k = -1;
      const etat = (i) => { if (jeton.stop) throw new Error(ANNULE); const T = Math.min(debut + i / ips, fin); let q = Math.max(0, k); while (q < P.length - 1 && T >= P[q + 1].debut - 1e-6) q++; const p = P[q], e = L.poser(p.t0 + p.rate * (T - p.debut), q === k); k = q; this._oreille(e, p, T); progres(part * i / n); return e; };
      const guet = async () => { while (!jeton.stop && !jeton.fait) await new Promise((ok) => setTimeout(ok, 60)); return null; }; try { return await Promise.race([A.offline(duree, ips, etat), guet()]); } catch (x) { if (!jeton.stop) console.warn('son du film : ' + x.message); return null; } finally { jeton.fait = true; }
    };
    try { this._ouvrir(); this._toile(true, l, h); return await exporter({ canvas: this.ctx.canvas, l, h, ips, duree, son, progres: (v) => progres(part + (1 - part) * v), stop: () => jeton.stop, image: (i) => { this.image(Math.min(debut + i / ips, fin), 1 / ips); this.temoin?.(i); } }); } finally { if (this.etape === 'export') this._toile(false); }
  }
  // Le son a besoin de savoir où est l'oreille : la caméra du plan, sans la déplacer vraiment
  _oreille(e, p, T) { const c = this.micro || (this.micro = new THREE.PerspectiveCamera()), o = oeil(p.N, clamp((T - p.debut) / p.d), this._o || (this._o = new Float32Array(6))); c.position.set(o[0], o[1], o[2]); c.rotation.set(o[4], -o[3], 0, 'YXZ'); c.updateMatrixWorld(); e.cam = c; }
  async enregistrer() {
    if (this.etape !== 'panneau') return; this._veiller(true); let vu = -1; this.voile.className = 'voile'; this._montrer('Enregistrement : 0 %', true); this.jauge.style.setProperty('--p', '0%'); this.bNon.focus({ preventScroll: true }); let mot = '';
    try {
      const b = await this.fabriquer({ progres: (v) => { const n = Math.floor(v * 100); if (n !== vu) { vu = n; this.mot.textContent = `Enregistrement : ${n} %`; this.jauge.style.setProperty('--p', n + '%'); } } }), f = TACTILE ? new File([b], NOM, { type: 'video/mp4' }) : b; let p = false; try { p = TACTILE && !!navigator.canShare?.({ files: [f] }); } catch {} if (p) { this.video = f; mot = 'La vidéo est prête.'; } else { this._telecharger(f); mot = 'La vidéo est dans vos téléchargements.'; }
    } catch (e) { if (e.message !== ANNULE) { if (!(e instanceof Refus)) console.error(e); mot = e instanceof Refus ? e.message : 'L’enregistrement a échoué. Réessayez en fermant d’autres onglets.'; } }
    if (this.etape === 'export') this._panneau('noir', mot);
  }
}
