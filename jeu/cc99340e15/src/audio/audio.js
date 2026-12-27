// Son entièrement synthétisé. banque.js fabrique la matière (textures, sons brefs) ; ici, on la joue.
//   Son   : le graphe et tout ce qui se règle à chaque image, bâti sur un contexte quelconque (carte son ou rendu hors ligne)
//   Audio : la vie dans la page (premier geste, touche M, onglet caché) et offline() pour l'export du film
import { T, CLOUD, toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, mulberry, smooth, table, vnoise } from '../core/noise.js';
import { freezingLevel } from '../sim/snow.js';
import { SONS_PEEL } from '../render/skier-poses.js';
import { TACTILE } from '../core/ecran.js';
import * as poses from '../render/skier-poses.js';
import { SR, recettes } from './banque.js';
import { sourdine } from '../render/ivresse.js';
import { bruits } from './genepi.js';

const VOIX = 40, IN = .42, POSE = .552;                            // voix brèves au plus ; fin de l'inspiration ; instant où le ski claque (conversion)
const NO = { x: -Math.SQRT1_2, z: -Math.SQRT1_2 };                 // d'où vient le vent, repère monde (nord = -z)
// Force du vent par altitude : il se lève sur le plateau, tombe d'un coup en sortant des nuages, revient sur l'arête
const VENT = [[1040, .10], [1250, .13], [1420, .24], [1490, .62], [1590, .74], [1614, .60], [1640, .14], [1700, .17], [1770, .42], [1845, .74], [1866, .62], [1877, .42]];

// Montée, par type de neige : peau (niveau, grave, aigu), texture (niveau, aigu, vitesse), crissement
const PEAU = [];
PEAU[T.GRASS] = [.42, 500, 4200, .85, 6500, .9, 0]; PEAU[T.ROCK] = [.30, 700, 5200, 1.25, 9000, .9, .04]; PEAU[T.POWDER] = [.95, 160, 1500, .55, 1500, .8, 0]; PEAU[T.CRUST] = [.42, 420, 3600, 1.15, 7500, .85, 0]; PEAU[T.ICE] = [.45, 900, 6200, .85, 11000, .85, .22];
PEAU[T.WIND] = [.55, 300, 2600, .95, 3600, .85, .015]; PEAU[T.HEAVY] = [.40, 120, 1100, 1.0, 1500, .8, 0]; PEAU[T.SLAB] = [.50, 200, 1700, 1.05, 2000, .8, 0]; PEAU[T.WATER] = [.10, 300, 3000, 1.2, 6000, .9, 0];
// Descente : texture (niveau, aigu à l'arrêt, aigu lancé), carre (niveau, hauteur), gerbe (niveau, hauteur), cri, corps (le ski qui gronde sous le pied, plus il fait dur)
const GLISSE = [];
GLISSE[T.GRASS] = [1.05, 2600, 6000, .55, 2700, .15, 1800, 0, .40]; GLISSE[T.ROCK] = [1.6, 2800, 6500, 1.0, 1500, .1, 1500, .10, .30]; GLISSE[T.POWDER] = [.95, 520, 1700, .45, 700, .80, 980, 0, .10]; GLISSE[T.CRUST] = [1.15, 3000, 9000, 1.0, 2500, .28, 2300, .02, .62]; GLISSE[T.ICE] = [.70, 6000, 13000, .95, 4600, .28, 5600, .75, .80];
GLISSE[T.WIND] = [.90, 1500, 4400, .8, 1500, .45, 1700, .04, .55]; GLISSE[T.HEAVY] = [1.35, 420, 1250, .95, 560, .50, 620, 0, 0]; GLISSE[T.SLAB] = [1.45, 900, 3000, .95, 1350, .12, 1300, 0, 0]; GLISSE[T.WATER] = [1.5, 3000, 7000, .3, 2000, .8, 1500, 0, .3];
const AUTOUR = [[-3, -3], [3, -3], [-3, 3], [3, 3], [0, 7], [0, -7], [7, 0], [-7, 0]], { serre: SERRE, tombe: TOMBE, boucle: BOUCLE } = SONS_PEEL, CHANTS = ['noire', 'boreale', 'boreale', 'charbon'];
const DUR = [.35, 1, .1, .55, 1, .45, .05, .3, .5];                // dureté sous la pointe du bâton et le talon
// Safari n'ouvre le son que dans un doigt qui se lève, un clic ou une touche. On écoute en premier (capture) : un bouton qui garde son toucher pour lui ne nous en prive pas
const GESTES = TACTILE ? ['keydown', 'pointerdown', 'pointerup', 'touchend', 'click'] : ['keydown', 'pointerdown', 'touchend'];

// Paramètre lissé : n'écrit une automation que si la cible bouge vraiment. La toute première valeur est posée d'un coup.
class Param {
  constructor(p, v, lent = false) { this.p = p; this.v = v; this.neuf = true; p.value = v; if (lent) try { p.automationRate = 'k-rate'; } catch {} } // lent : un réglage par bloc de 128 valeurs, dix fois moins cher pour un filtre
  to(v, t, tau) { if (this.neuf) { this.neuf = false; this.v = v; this.p.setValueAtTime(v, t); return; } if (Math.abs(v - this.v) <= Math.abs(this.v) * .008 + 1e-5) return; this.v = v; this.p.setTargetAtTime(v, t, tau); }
}

class Son {
  constructor(ac, banque, ctx, brut = false) {
    this.ac = ac; this.B = banque; this.ctx = ctx; this.brut = brut; this.r = mulberry(404); this.voix = new Set(); this.tour = {}; this.dernier = {}; this.o = {};
    this.max = VOIX; this.zero(); this.batir();
  }
  zero() {
    this.neuf = true; this.nPas = this.nCyc = -1; this.vPas = this.vTon = this.vCyc = this.vGorge = 1; this.pas = -1; this.bout = 0; this.cad = 0; this.sp = 0; this.souffle = 1; this.ph = 0; this.phV = .45; this.lieu = 0; this.w = .1; this.wC = .1; this.bois = 0; this.boisC = 0; this.oree = 0; this.brume = 0; this.ouvert = 0; this.eau = 0; this.eauP = 0; this.eauPC = 0; this.chaud = 0; this.t = 0; this.pT = 0; this.act = null; this.cap = null;
    this.oiseau = 3; this.chant = null; this.pic = 14; this.lui = -1; this.luiS = 2; this.luiT = -9; this.piquets = this.piquets || [0, 1, 2].map(() => ({ q: null, f: 600, bat: 0, reste: 0 })); for (const k of this.piquets) { k.q = null; k.bat = 0; k.reste = 0; }
  }

  // --- Graphe ----------------------------------------------------------------------------------------------------------
  batir() {
    const ac = this.ac, gain = (v = 0) => { const g = ac.createGain(); g.gain.value = v; return g; }, chain = (...n) => { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); return n[n.length - 1]; };
    const filt = (type, f, q = .7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }, pan = () => ac.createStereoPanner();
    const P = this.P = {}, par = (k, p, v = p.value) => (P[k] = new Param(p, v, !k.endsWith('G'))); this.src = [];
    const loop = (nom, rate = 1) => { const s = ac.createBufferSource(), b = this.B[nom][0]; s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.start(0, this.r() * b.duration); this.src.push(s); return s; };
    const mono = (n) => { const g = gain(1); g.channelCount = 1; g.channelCountMode = 'explicit'; n.connect(g); return g; };
    // Sortie : voile (enseveli sous la neige), compresseur doux, volume, puis une courbe qui arrondit les derniers décibels : jamais d'écrêtage
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -19; comp.knee.value = 14; comp.ratio.value = 2.6; comp.attack.value = .010; comp.release.value = .26;
    const arr = ac.createWaveShaper(), n = 4097, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * 2.5, a = Math.abs(x); cv[i] = Math.sign(x) * (a < .62 ? a : .62 + .35 * Math.tanh((a - .62) / .35)); } arr.curve = cv;
    const voile = filt('lowpass', 19000, .5); this.mix = gain(1); this.maitre = gain(0); chain(this.mix, voile, comp, this.maitre, gain(.38), arr, ac.destination); par('voile', voile.frequency);
    // Trois bus : près du skieur, au loin dans le décor, et les chocs qui portent jusqu'aux parois
    this.pres = gain(1); this.loin = gain(1); this.fort = gain(1); for (const b of [this.pres, this.loin, this.fort]) b.connect(this.mix);
    // Une seule réverbération, courte et diffuse (des troncs) ; les parois d'en face sont quatre retards sourds qui passent dedans
    const conv = ac.createConvolver(), eF = gain(), eL = gain(), entree = gain(1); entree.channelCount = 1; entree.channelCountMode = 'explicit'; conv.buffer = this.B.echo[0]; chain(entree, conv, this.mix); eF.connect(entree); chain(eL, entree); par('echoF', eF.gain); par('echoL', eL.gain);
    chain(this.pres, gain(.10), eF); chain(this.loin, gain(.9), eF); chain(this.fort, gain(.35), eF); const paroi = gain(1); this.fort.connect(paroi); chain(this.loin, gain(.25), paroi);
    for (const [r, g, f] of [[.34, .8, 1900], [.53, .5, 1500], [.94, .5, 1000], [1.57, .28, 700]]) { const d = ac.createDelay(2); d.delayTime.value = r; chain(paroi, d, filt('lowpass', f, .5), gain(g), eL); }

    // Vent : souffle placé d'où il vient, lit diffus, deux sifflements d'arête, neige qui file au ras du sol, houle dans les sapins
    const v1 = loop('vent'), v2 = loop('vent', .77), v3 = loop('vent', 1.31), ai = loop('aigu'), te = loop('tenu'), vm = mono(v1), tm = gain(1); te.connect(tm);
    const dH = filt('highpass', 130, .5), dF = filt('lowpass', 500, .5), dG = gain(), dP = pan(), h1 = filt('bandpass', 600, 19), h2 = filt('bandpass', 900, 26), hG1 = gain(), hG2 = gain(), hP = pan(), lF = filt('lowpass', 260, .4), lG = gain(), aG = gain(), fF = filt('bandpass', 900, .5), fG = gain();
    chain(vm, dH, dF, dG, dP, this.mix); chain(tm, h1, hG1, hP, this.mix); chain(tm, h2, hG2, hP); chain(v2, lF, lG, this.mix); chain(ai, aG, dP); chain(v3, fF, fG, this.mix);
    par('dirF', dF.frequency); par('dirG', dG.gain); par('dirP', dP.pan); par('hur1F', h1.frequency); par('hur2F', h2.frequency); par('hur1G', hG1.gain); par('hur2G', hG2.gain); par('hurP', hP.pan); par('litF', lF.frequency); par('litG', lG.gain); par('ailG', aG.gain); par('forF', fF.frequency); par('forG', fG.gain);
    // Air de la vitesse : grondement aux oreilles et souffle qui monte
    const xF = filt('bandpass', 500, .45), xG = gain(), xA = gain(); chain(v2, xF, xG, this.mix); chain(ai, xA, this.mix); par('airF', xF.frequency); par('airG', xG.gain); par('airA', xA.gain);

    // Sous les skis : peau de phoque, neuf neiges mélangées, puis à la descente la carre, la gerbe et le cri
    const sP = pan(), pH = filt('highpass', 200, .5), pL = filt('lowpass', 2000, .5), pG = gain(), tB = gain(1), tL = filt('lowpass', 4000, .5), tG = gain(); chain(loop('peau'), pH, pL, pG, sP, this.pres); chain(tB, tL, tG, sP); par('solP', sP.pan); par('peauH', pH.frequency); par('peauL', pL.frequency); par('peauG', pG.gain); par('texL', tL.frequency); par('texG', tG.gain);
    this.tex = []; this.texR = []; for (let k = 0; k < 9; k++) { const s = loop('neige' + k), g = gain(); chain(s, g, tB); this.tex.push(new Param(g.gain, 0)); this.texR.push(new Param(s.playbackRate, 1)); }
    const cB = filt('bandpass', 2000, .7), cG = gain(), cP = pan(), gB = filt('bandpass', 1500, .55), gG = gain(), kr = loop('cri'), kG = gain(); chain(tB, cB, cG, cP, this.pres); chain(ai, mono(gain(1)), gB); chain(tm, gB, gG, cP); chain(kr, kG, cP); par('carF', cB.frequency); par('carG', cG.gain); par('carP', cP.pan); par('gerF', gB.frequency); par('gerG', gG.gain); par('criG', kG.gain); par('criR', kr.playbackRate);
    const oB = filt('bandpass', 430, .5), oG = gain(); chain(tm, oB, oG, cP); par('corG', oG.gain); par('corF', oB.frequency);
    const aR = loop('arrache'), rG = gain(), rP = pan(); chain(aR, rG, rP, this.pres); par('arrG', rG.gain); par('arrR', aR.playbackRate); par('arrP', rP.pan);

    // Respiration : un souffle dans quatre formants
    const as = loop('aspi'), sG = gain(); [[600, 3.5, 1], [1300, 5, .7], [2500, 6, .5], [3700, 6, .32]].forEach(([f, q, g], i) => { const b = filt('bandpass', f, q); chain(as, b, gain(g), sG); par('for' + i, b.frequency); }); sG.connect(this.pres); par('souG', sG.gain);

    // Sources placées dans le décor : ruisseau, trois piquets, papi
    this.lieuEau = this.place(gain); chain(loop('ruisseau'), this.lieuEau.in);
    for (let i = 0; i < 3; i++) { const q = this.piquets[i], L = q.lieu = this.place(gain), a = filt('bandpass', 600, 30), b = filt('bandpass', 1220, 34), g = gain(), c = gain(.35); chain(tm, a, g, L.in); chain(tm, b, c, g); q.a = new Param(a.frequency, 600, true); q.b = new Param(b.frequency, 1220, true); q.g = new Param(g.gain, 0); }
    this.lieuPapi = this.place(gain); const pp = gain(); chain(loop('peau', 1.1), pp, this.lieuPapi.in); par('luiG', pp.gain);
    this.maitre.gain.setValueAtTime(0, ac.currentTime);
  }
  // Source placée : aigus perdus au loin et dans le dos, écart d'intensité et de temps entre les deux oreilles
  place(gain) {
    const ac = this.ac, e = gain(1), lp = ac.createBiquadFilter(), g = gain(0), m = ac.createChannelMerger(2), o = [0, 1].map((c) => { const d = ac.createDelay(.004), a = gain(.7); g.connect(d); d.connect(a); a.connect(m, 0, c); return [new Param(d.delayTime, .001), new Param(a.gain, .7)]; });
    lp.type = 'lowpass'; lp.Q.value = .5; lp.frequency.value = 8000; e.channelCount = 1; e.channelCountMode = 'explicit'; e.connect(lp); lp.connect(g); m.connect(this.loin); return { in: e, lp: new Param(lp.frequency, 8000, true), g: new Param(g.gain, 0), o };
  }
  poser(L, pan, dos, g, f, t, tau = .08) { L.g.to(g * (1 - .3 * dos), t, tau); L.lp.to(f * (1 - .72 * dos), t, tau); for (let c = 0; c < 2; c++) { const s = c ? pan : -pan; L.o[c][0].to(.001 - .00034 * s, t, tau); L.o[c][1].to(Math.cos((1 - s) * Math.PI / 4), t, tau); } }

  // Oreille : à la place de la caméra pour les directions (ce qu'on voit à droite s'entend à droite), au skieur pour les distances
  ecoute(cam, p, dt) {
    let rx, rz, fx, fz; if (cam?.matrixWorld) { const m = cam.matrixWorld.elements, a = 1 / (Math.hypot(m[0], m[2]) || 1), b = 1 / (Math.hypot(m[8], m[10]) || 1); rx = m[0] * a; rz = m[2] * a; fx = -m[8] * b; fz = -m[10] * b; this.cx = m[12]; this.cz = m[14]; }
    else { this.cap = this.cap === null ? p.heading : this.cap + angDiff(p.heading, this.cap) * (1 - Math.exp(-dt * 1.6)); fx = Math.sin(this.cap); fz = -Math.cos(this.cap); rx = -fz; rz = fx; this.cx = p.x - fx * 6; this.cz = p.z - fz * 6; }
    this.rx = rx; this.rz = rz; this.fx = fx; this.fz = fz; this.px = p.x; this.pz = p.z;
  }
  situer(x, z) { const dx = x - this.cx, dz = z - this.cz, a = dx * this.rx + dz * this.rz, b = dx * this.fx + dz * this.fz, h = Math.hypot(a, b); this.pan = a / (h + .8); this.dos = b < 0 ? -b / (h + .8) : 0; this.dist = Math.hypot(x - this.px, z - this.pz); }

  // --- Voix brèves -------------------------------------------------------------------------------------------------------
  // g gain, pan -1..1, v vitesse de lecture, lp coupe-haut (0 = aucun)
  jouer(nom, t, g, pan = 0, v = 1, bus = this.pres, lp = 0) {
    const L = this.B[nom]; if (!L || g < .002 || this.voix.size >= this.max) return null; let k = this.r() * L.length | 0; if (k === this.tour[nom]) k = (k + 1) % L.length; this.tour[nom] = k;
    const ac = this.ac, s = ac.createBufferSource(), e = ac.createGain(), p = ac.createStereoPanner(); s.buffer = L[k]; s.playbackRate.value = v; e.gain.value = g; p.pan.value = clamp(pan, -1, 1); let f = null;
    if (lp) { f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = .5; s.connect(f); f.connect(e); } else s.connect(e); e.connect(p); p.connect(bus); this.voix.add(s); s.env = e;
    s.onended = () => { s.disconnect(); f?.disconnect(); e.disconnect(); p.disconnect(); this.voix.delete(s); }; s.start(t); return s;
  }
  var(k = .1) { return 1 + (this.r() - .5) * 2 * k; }
  decor(nom, t, g, x, z, port, v = 1, bus = this.loin) { this.situer(x, z); const d = this.dist; return this.jouer(nom, t, g / (1 + (d / port) ** 2), this.pan, v, bus, Math.max(900, 15000 * Math.exp(-d / 38) * (1 - .6 * this.dos))); }

  // --- Évènements -----------------------------------------------------------------------------------------------------------
  evenement(ev, t, g) {
    if (ev.type === 'papi') return this.parler(ev, t); const p = g.player, v = ev.v || 0, r = this.r; if (t - (this.dernier[ev.type] ?? -9) < .07) return; this.dernier[ev.type] = t;
    const c = (r() - .5) * .5, J = (n, d, k, pan = 0, vit = this.var(.07), bus) => this.jouer(n, t + d, k, pan, vit, bus), S = 'pas' + p.type, dur = DUR[p.type] ?? .3;
    switch (ev.type) {
      case 'touch': { const k = clamp(.55 + (p.speed || 0) / 14, .55, 1.2); J('caillou', 0, 2.6 * k, c); J('cale', .012, .5 * k, c); break; }
      case 'slip': J('derape', 0, 1.6, c); J(S, .05, 1.0, c); J('ouf', .10, .7); J('baton', .28, .9, -c); break;
      case 'kickOK': { const d = p.action === 'kick' ? Math.max(0, POSE - (p.actionT || 0)) * 1.2 : 0, s = p.kickSide || 1; J('cale', d, 2.4, .15 * s, this.var(.03), this.fort); J('claque', d, 1.1, .15 * s, 1.12, this.fort); break; } // clac net, au moment où le ski se pose
      case 'kickFail': J('patte', 0, 2.0, .1); J('patte', .13, 1.7, -.15, .88); J('derape', .16, 1.3); break;
      case 'jump': J('tissu', 0, 1.2, 0, 1.15); J(S, 0, .5, 0, 1.2); break;
      case 'land': { const k = clamp(v / 7.5, .22, 1.15); J('reception', 0, 3.2 * k); J(S, .004, 2.2 * k, -.12, .92); J(S, .012, 1.8 * k, .12, 1.04); J('tissu', .02, .9 * k); if (dur > .5) J('claque', 0, 1.6 * k, 0, 1, this.fort); if (k > .6) J('ouf', .06, .9 * k); break; }
      case 'fall': { const k = clamp(.45 + v / 16, .5, 1.1); for (let i = 0, q = 0; i < 5; i++) { const e = k * (1 - i * .17); J('chute', q, 3.0 * e, c * i * .8, 1.08 - i * .05); J(S, q + .02, 1.5 * e, -c * i, .95); if (i < 3) J(r() < .5 ? 'cale' : 'claque', q + .05 + .1 * r(), .9 * e, r() - .5); J('tissu', q + .03, 1.2 * e, c); q += .17 + r() * .16; } J('derape', .1, 1.5 * k); J('ouf', .08, 1.6); J('ouf', 1.5, .9, 0, .9); break; }
      case 'slab': J('whoumpf', 0, 3.4, 0, 1, this.fort); J('ouf', .5, .8, 0, 1.15); break;
      case 'unski': case 'reski': { const on = ev.type === 'reski'; J('tissu', 0, .8); for (let i = 0; i < 2; i++) { const q = .10 + i * 1.3, s = i ? .25 : -.25; J('fixation', q, 1.9, s, on ? .96 : 1.10, this.fort); if (on) J('claque', q + .07, .8, s, 1.1); else { J(S, q + .28, .9, s); J('tissu', q + .45, .9, s); } } if (!on) J('claque', 2.1, .5, .2, 1.3); break; } // le ressort, un ski après l'autre
      case 'tree': { const k = clamp(v / 7, .18, 1); J('branche', 0, 2.2 * k, c); if (k > .3) J('chute', 0, 2.4 * k, c); J('paquet', .18, .5 + .8 * k, c * 1.5, this.var(.1)); break; }
      case 'empty': J('ouf', 0, 2.2, 0, .86); J('baton', .22, 1.1, -.25); J('baton', .31, 1.1, .25); break;
      case 'summit': J('ouf', .5, .8, 0, .82); break;
      case 'genepi': case 'hoquet': bruits(ev.type, v, J); break;
    }
  }
  instant(x, T1, v, t) { return x > this.w0 && x <= this.w1 ? t + Math.max(1e-4, (x - T1) / v) : 0; } // moment exact où le geste atteint x d'ici l'image suivante, 0 sinon
  // Le ski amont se pose au même endroit du geste, réussi ou non : c'est le repère de rythme. L'autre suit.
  actions(p, dt, t) {
    const a = p.action; if (!a || dt <= 0) { if (!a) this.act = null; return; } if (a !== 'kick' && a !== 'peel' && a !== 'rest') { this.act = a; return; }
    const T1 = p.actionT || 0, v = 1 / (a === 'kick' ? 1.2 : a === 'peel' ? 10 : 5); if (this.act !== a || T1 < this.t0 - .2) this.t0 = T1 - v * dt * 1.5; this.act = a; this.w0 = this.t0; this.w1 = T1 + v * dt; this.t0 = Math.max(this.t0, this.w1); let q; const s = p.kickSide || 1, S = 'pas' + p.type;
    if (a === 'kick') { if ((q = this.instant(.03, T1, v, t))) this.jouer('tissu', q, .9, .1 * s, 1.1); if ((q = this.instant(POSE, T1, v, t))) { this.jouer('claque', q, 1.5, .18 * s, this.var(.04), this.fort); this.jouer(S, q, 1.4, .18 * s); } if ((q = this.instant(.66, T1, v, t))) this.jouer('tissu', q, .6, -.1 * s); if ((q = this.instant(.95, T1, v, t))) { this.jouer('claque', q, 1.0, -.12 * s, 1.08, this.fort); this.jouer(S, q, 1.0, -.12 * s); this.jouer('baton', q + .05, .8, .3 * s); } }
    if (a === 'peel') { for (const x of SERRE) if ((q = this.instant(x, T1, v, t))) this.jouer('fixation', q, .8, x === SERRE[0] ? .2 : -.2, 1.15); for (const x of TOMBE) if ((q = this.instant(x, T1, v, t))) { this.jouer('claque', q, .8, x === TOMBE[0] ? .2 : -.2, .95); this.jouer(S, q, .8, x === TOMBE[0] ? .2 : -.2); } for (const x of BOUCLE) if ((q = this.instant(x, T1, v, t))) this.jouer(x > .95 ? 'baton' : 'cale', q, 1.0, x === .87 ? .15 : -.15, .92); }
    if (a === 'rest') { if ((q = this.instant(.92, T1, v, t))) this.jouer('baton', q, .8, .25); }
  }

  // --- À chaque image ----------------------------------------------------------------------------------------------------------
  update(dt, g, cam, t, time) {
    const p = g.player, P = this.P; if (!p) return; const on = dt > 0 && g.phase !== 'end' ? 1 : 0, d = dt || 1 / 60; if (dt > 0) this.t += dt;
    this.ecoute(cam, p, d); const ev = g.events; if (ev) for (let i = 0; i < ev.length; i++) this.evenement(ev[i], t, g); this.actions(p, dt, t);
    if ((this.lieu -= d) <= 0) { this.lieu = .2; this.releve(p, g); }
    const k = this.neuf ? 1 : 1 - Math.exp(-d / 1.1); this.neuf = false; this.wC += (this.w - this.wC) * k; this.boisC += (this.bois - this.boisC) * k; this.eauPC += (this.eauP - this.eauPC) * Math.min(1, k * 2);
    this.vent(t, time, p); this.sol(p, g, dt, d, on, t, time); this.respire(p, g, dt, d, t); if (dt > 0) this.vivant(dt, g, t, time); this.papi(g, dt, d, t);
    // Pris dans la coulée : la neige bouche les oreilles, puis il s'extirpe
    const b = p.action === 'avalanche' ? smooth(.03, .10, p.actionT) * (1 - smooth(.62, .88, p.actionT)) : 0; P.voile.to(19000 * Math.pow(.030, b) * sourdine(g), t, .15);
    P.echoF.to(.30 + 1.1 * this.boisC, t, .4); P.echoL.to(.22 * this.ouvert * (1 - this.boisC * .7), t, .6);
  }
  // Ce qui entoure le skieur, relu cinq fois par seconde
  releve(p, g) {
    const w = this.ctx.world, alt = toAlt(p.y), k = w.statAt(p.x, p.z), st = w.stat, expo = k < 0 || !st ? .3 : st[k * 4 + 2] / 255, h = w.hole; let c = Math.min(1, w.canopy(p.x, p.z) / 10); for (const m of AUTOUR) c += Math.min(1, w.canopy(p.x + m[0], p.z + m[1]) / 10);
    const trou = h && p.y < h.rimY - 1 && Math.hypot(p.x - h.x, p.z - h.z) < h.r * 1.2 ? .22 : 1, calme = g.phase === 'summit' ? .16 : g.phase === 'end' ? .5 : 1;
    this.bois = smooth(.12, .5, c / 9) * (alt < 1500 ? 1 : .45); this.w = table(VENT, alt) * (.82 + .5 * expo) * (1 - .55 * this.bois) * trou * calme; this.brume = smooth(1455, 1500, alt) * (1 - smooth(1585, CLOUD.top, alt)); this.ouvert = smooth(CLOUD.top - 5, CLOUD.top + 30, alt) * .8 + .2 * (1 - this.brume);
    this.oree = .45 * smooth(1260, 1130, alt); this.chaud = clamp((freezingLevel(g.clock ?? 27000) - alt) / 380 + .25, 0, 1.6) * (alt > CLOUD.top ? 1.2 : .8);
    // Ruisseau : barycentre des mailles mouillées alentour, les plus proches pèsent le plus. Enfoui le matin, il se découvre avec la fonte.
    let e = 0, ex = 0, ez = 0; if (k >= 0 && st) { const C = 1.2, i0 = k % 1024, j0 = k / 1024 | 0; for (let j = -18; j <= 18; j += 2) for (let i = -18; i <= 18; i += 2) { const a = i0 + i, b = j0 + j; if (a < 0 || b < 0 || a > 1023 || b > 767) continue; const q = st[(b * 1024 + a) * 4 + 1]; if (q < 128) continue; const m = 1 / (3 + (i * i + j * j) * C * C) ** 1.3; e += m; ex += m * i * C; ez += m * j * C; } }
    this.eau = e; if (e > 0) { this.situer(p.x + ex / e, p.z + ez / e); this.eauP = this.pan * Math.min(1, this.dist / 4); this.eauD = this.dos; this.eauN = this.dist; }
  }
  // Le vent. Rafales : montée rapide, longue retombée. Elles forcent et éclaircissent tout ensemble.
  vent(t, time, p) {
    const P = this.P, W = this.wC, lent = .46 * vnoise(time * .14, 3.7, 5) + .34 * vnoise(time * .36, 8.1, 6) + .20 * vnoise(time * 1.05, 2.4, 7), raf = Math.pow(smooth(.12, .84, lent), 1.15), U = W * (.46 + 1.0 * raf + .14 * (vnoise(time * 2.7, 9.2, 3) - .5)), n = Math.pow(U, 1.35); this.raf = raf; this.U = U;
    const dev = (1 - this.brume) * .7 * (vnoise(time * .05, 1.5, 9) * 2 - 1), cd = Math.cos(dev), sd = Math.sin(dev), wx = NO.x * cd - NO.z * sd, wz = NO.x * sd + NO.z * cd, pan = wx * this.rx + wz * this.rz, face = (wx * this.fx + wz * this.fz) * .5 + .5; // fixe dans le brouillard : on s'y oriente
    P.dirP.to(Math.sign(pan) * Math.pow(Math.abs(pan), .8) * lerp(.7, .92, this.brume), t, .12); P.dirG.to(1.15 * n * lerp(.72, 1.12, face), t, .22); P.dirF.to((260 + 1150 * U) * lerp(.55, 1.25, face), t, .2);
    const s = smooth(.34, 1.0, U) * (1 - .45 * this.brume); P.hur1G.to(4.6 * s * s * lerp(.55, 1, face), t, .3); P.hur2G.to(3.0 * s ** 3, t, .22); P.hur1F.to(330 + 420 * U + 60 * vnoise(time * .8, 5.5, 4), t, .2); P.hur2F.to(560 + 760 * U + 110 * vnoise(time * 1.3, 2.2, 8), t, .16); P.hurP.to(clamp(pan * .8 + .25 * (vnoise(time * .1, 7.7, 2) - .5), -.9, .9), t, .2);
    P.litG.to(.95 * Math.pow(U, 1.2) + .035, t, .3); P.litF.to(170 + 420 * U, t, .3); P.ailG.to(.50 * smooth(.25, 1.25, U) ** 1.8 * lerp(.6, 1, face), t, .25);
    P.forG.to(this.boisC * (.12 + .75 * Math.pow(raf, 1.4)) * (.35 + W * 1.8), t, .45); P.forF.to(620 + 720 * raf, t, .4);
    const v = clamp(((p.speed || 0) - 1.5) / 18); P.airG.to(1.55 * Math.pow(v, 1.7), t, .1); P.airF.to(320 + 950 * v, t, .12); P.airA.to(.55 * v * v * (1 + .5 * (p.tuck || 0)), t, .12);
  }

  // Prochain passage de la phase x d'ici l'image suivante, à l'instant exact : la cadence n'a pas de gigue. cote : pied concerné (1 droite, -1 gauche)
  phase(x, h, v, t) { const m = Math.floor(this.h1 - x) + x; if (m <= this.h0 || v < .15) return 0; this.cote = (Math.floor(m) & 1) === 0 ? 1 : -1; return t + Math.max(1e-4, (m - h) / v); }
  // Pas et glisse
  sol(p, g, dt, d, on, t, time) {
    const P = this.P, ski = p.mode === 'ski', pied = p.mode === 'foot', type = p.racle ? T.ROCK : p.type ?? 2, h = (p.stride || 0) * 2, dh = this.pas < 0 ? 0 : h - this.pas, ok = on && dh >= 0 && dh < 1.4 && !p.action && !p.airborne; this.cad += ((ok && dt > 0 ? Math.min(dh / dt, 7) : 0) - this.cad) * (1 - Math.exp(-d * 12)); if (this.pas < 0 || h < this.pas - .01) this.bout = h; this.pas = h;
    const n = Math.floor(h); if (n !== this.nPas) { this.nPas = n; this.vPas = this.var(.22); this.vTon = this.var(.13); } const phi = h - n, droite = (n & 1) === 0 ? 1 : -1, dur = DUR[type], v = this.cad, S = 'pas' + type; this.sp += ((p.airborne ? 0 : p.speed || 0) * on - this.sp) * (1 - Math.exp(-d * (p.airborne ? 60 : 16)));
    this.h0 = this.bout; this.h1 = ok && v > .15 ? h + v * d : h; this.bout = Math.max(this.bout, this.h1); let q;
    if (pied) { // la botte s'enfonce, le bâton d'en face pique
      if ((q = this.phase(.06, h, v, t))) { const k = .8 * clamp(.75 + (p.speed || 0) * .22, .7, 1.3); this.jouer(S, q, 1.15 * k * this.var(.18), -this.cote * .16, this.var(.06)); this.jouer('tissu', q + .05, .28 * k, 0, this.var(.1)); if (this.cote > 0) this.jouer(dur > .5 ? 'pique' : 'baton', q + .03, (dur > .5 ? .45 : .6) * k, this.cote * .35, this.var(.06)); }
    } else if (!ski) { // le talon retombe sur la fixation (ou sur la cale quand ça monte), le poids tasse la neige
      const raide = (p.slope || 0) > .15, k = .78 * clamp(.55 + .22 * v, .5, 1.25);
      if ((q = this.phase(.05, h, v, t))) this.jouer(dur > .5 ? 'pique' : 'baton', q, (dur > .5 ? .62 : .80) * k * this.var(.2), this.cote * .38, this.var(.06));
      if ((q = this.phase(.63, h, v, t))) { this.jouer(raide ? 'cale' : 'talon', q, (raide ? .95 : .72) * k * this.var(.2), this.cote * .17, this.var(.04)); this.jouer(S, q + .015, .62 * k * this.var(.2), this.cote * .17, this.var(.08)); }
      if ((q = this.phase(.32, h, v, t))) this.jouer('tissu', q, .20 * k, -this.cote * .1, this.var(.12));
    }
    let gP = 0, gT = 0, tL = 2000, tR = 1, pan = 0, tau = .022, cri = 0, criR = 1, gC = 0, gO = 0, gG = 0, gF = 1500, cF = 2000, cPan = 0;
    if (!ski && !pied) {
      const M = PEAU[type], x = clamp(phi / (.80 + .07 * this.vTon)), e = x < 1 ? Math.pow(Math.sin(Math.PI * Math.pow(x, .82)), 1.25) : 0, k = e * Math.sqrt(clamp(v / 2.2, 0, 1.5)) * smooth(.12, .5, v) * this.vPas; // la peau file, accroche, se tait
      gP = M[0] * k * .44; gT = M[3] * k * .44; tL = M[4] * (.65 + .5 * e); tR = M[5] * (.8 + .35 * e); cri = M[6] * k * smooth(.3, .75, vnoise(time * 2.3, 6.1, 3)); criR = .72 + .16 * e; pan = droite * .17; P.peauH.to(M[1], t, .05); P.peauL.to(M[2] * (.7 + .45 * e) * this.vTon, t, .03);
    } else if (ski) {
      const M = GLISSE[type], s = this.sp, k = clamp(s / 15, 0, 1.25), lean = Math.abs(p.lean || 0), br = p.brake || 0, E = clamp(s / 8, 0, 1.3) * (.75 * Math.pow(lean, 1.3) * (1 - .6 * br) + 1.05 * br), fond = 1 + .35 * smooth(.15, .6, p.depth || 0);
      gT = M[0] * Math.pow(k, .85) * (.50 - .15 * lean) * (1 + .5 * (p.damage || 0)); tL = lerp(M[1], M[2], k); tR = .72 + .62 * k; tau = .045; pan = clamp(p.lean || 0, -1, 1) * .10; gC = M[3] * E * 1.15; cF = M[4] * (.72 + .45 * k) * (1 - .22 * br); gG = M[5] * E * fond * 1.25; gF = M[6] * (.7 + .5 * k); cri = M[7] * Math.pow(E, 1.25) * .8; criR = .78 + .35 * k + .10 * (vnoise(time * 3, 4.4, 3) - .5); cPan = clamp((p.lean || 0) * -.38, -.5, .5); gO = 2.6 * M[8] * (.55 * Math.pow(k, .85) + .85 * E) * (.8 + .4 * vnoise(time * 7, 5.2, 8)); P.corF.to(340 + 260 * k, t, .08); gT *= 1.12; gC *= 1.12; gG *= 1.12; gO *= 1.12;
    } else if (type !== T.ICE && type !== T.ROCK && ok) { gT = .28 * smooth(.18, .55, p.depth || 0) * smooth(.2, 1.2, v) * Math.sin(Math.PI * phi) * this.vPas; tL = PEAU[type][4]; tR = .85; tau = .04; } // à pied dans la neige profonde, on brasse
    if (p.action === 'slip' || (p.action === 'fall' && !p.airborne)) { const k = clamp((p.speed || 0) / 5) * on; gT = 1.0 * k; tL = GLISSE[type][2]; tR = .9; gG = .35 * k; gF = GLISSE[type][6]; } // glissade
    P.solP.to(pan, t, .04); P.peauG.to(gP, t, tau); P.texG.to(gT, t, tau); P.texL.to(tL, t, .04); P.carG.to(gC, t, .035); P.carF.to(cF, t, .05); P.carP.to(cPan, t, .06); P.gerG.to(gG, t, .05); P.gerF.to(gF, t, .06); P.criG.to(cri, t, .03); P.corG.to(gO, t, .04); P.criR.to(criR, t, .06);
    for (let i = 0; i < 9; i++) { this.tex[i].to(i === type ? 1 : 0, t, .035); if (i === type) this.texR[i].to(tR, t, .05); }
    // Au sommet, la peau s'arrache du ski, l'une après l'autre
    let ar = 0, k = 0, cote = .2; if (p.action === 'peel' && dt > 0 && poses.peelState) { const o = this.o, a = p.actionT || 0; poses.peelState(a, o); const s0 = o.s0, s1 = o.s1; poses.peelState(a + .002, o); const d0 = (s0 - o.s0) / .002, d1 = (s1 - o.s1) / .002; ar = Math.max(d0, d1); k = d1 > d0 ? 1 - s1 : 1 - s0; cote = d1 > d0 ? .2 : -.2; } P.arrG.to(clamp(ar / 11, 0, 1.2) * .95, t, .04); P.arrR.to(.8 + .55 * k, t, .08); P.arrP.to(cote, t, .1);
  }

  // Respiration, la seule jauge : à peine un filet quand le souffle est plein, un halètement rauque quand il est vide
  respire(p, g, dt, d, t) {
    const P = this.P; this.souffle += (clamp(p.breath ?? 1) - this.souffle) * (1 - Math.exp(-d * 3)); const e = 1 - this.souffle; let ph = this.brut ? g.breathPhase : this.ctx.fx?.breathPhase;
    if (!Number.isFinite(ph)) { const eff = clamp(e * .85 + Math.max(0, (p.pace || 0) - .4) * .45); this.phV += (lerp(.45, 1.3, smooth(.05, .95, eff)) - this.phV) * (1 - Math.exp(-d * .8)); this.ph += dt * this.phV; ph = this.ph; } ph -= Math.floor(ph); if (ph < this.nCyc - .3) { this.vCyc = this.var(.16); this.vGorge = this.var(.05); } this.nCyc = ph;
    const eff = clamp(e * .9 + Math.max(0, (p.pace || 0) - .5) * .35 * (g.phase === 'climb' ? 1 : 0)), fort = smooth(.35, .95, eff), inh = ph < IN, u = inh ? ph / IN : (ph - IN) / (1 - IN), arret = p.action === 'rest' ? 1.25 : 1, sous = p.action === 'avalanche' && p.actionT < .5 ? 0 : 1; // bouche fermée sous la neige
    const env = inh ? Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .85) * 1.03)), 1.1) * lerp(.42, .62, fort) : smooth(0, lerp(.22, .10, fort), u) * Math.pow(Math.max(0, 1 - u * 1.06), lerp(1.7, 1.15, fort)) * 1.3;
    P.souG.to(env * sous * arret * (dt > 0 ? 1 : 0) * (g.phase === 'end' ? .6 : 1) * lerp(.11, 3.0, Math.pow(eff, 1.25)) * this.vCyc, t, .022);
    // Inspiration : claire, aspirée entre les dents. Expiration : gorge ouverte, plus grave avec la fatigue.
    if (inh) { P.for0.to((lerp(820, 700, fort) + 120 * u) * this.vGorge, t, .04); P.for1.to((1750 + 250 * u) * this.vGorge, t, .04); P.for2.to(2900 + 200 * u, t, .04); P.for3.to(4300, t, .04); } else { const o = lerp(480, 640, fort); P.for0.to(o * (1.08 - .30 * u) * this.vGorge, t, .04); P.for1.to(lerp(1500, 1180, fort) * (1.05 - .15 * u), t, .04); P.for2.to(2450 - 200 * u, t, .04); P.for3.to(3500, t, .04); }
  }

  // Tout ce qui vit autour : ruisseau, dégel, mésanges, pic, piquets
  vivant(dt, g, t, time) {
    const r = this.r, p = g.player, ch = this.chaud, w = this.ctx.world, clk = g.clock ?? 27000, heure = smooth(26000, 36000, clk);
    const e = clamp(this.eau * 2.4) * (.25 + .75 * heure); this.poser(this.lieuEau, clamp(this.eauPC, -.9, .9), this.eauD || 0, .52 * Math.pow(e, .7) * (.8 + .4 * vnoise(time * .7, 3.1, 8)) * (this.eau > 0 ? 1 : 0), lerp(1300, 9000, heure) * Math.exp(-(this.eauN || 0) / 40), t, .35);
    // Gouttes : de rares à pressées au fil de la matinée. Dans la neige un trou mat, sur le caillou un « plic ».
    const fonte = clamp(ch) ** 1.5 * (.18 + 1.0 * this.boisC + .10 * this.ouvert) * (1 - .85 * this.brume); if (p.speed < 8 && this.hasard(6.5 * fonte, dt)) { const a = r() * 6.283, q = 1.5 + 11 * r() * r(); this.decor(r() < .30 + .35 * heure ? 'plic' : 'goutte', t + r() * dt, .22 + .4 * r() * r(), p.x + Math.cos(a) * q, p.z + Math.sin(a) * q, 9, this.var(.2)); }
    // Un paquet de neige glisse d'un vrai sapin
    if (this.hasard(.05 * this.boisC * clamp(ch * 1.2, .12, 1.2), dt)) { const a = r() * 6.283, q = 7 + 22 * r(), b = w.treeNear?.(p.x + Math.cos(a) * q, p.z + Math.sin(a) * q, 4); if (b) this.paquet(b.x, b.z, t, .7 + .8 * r()); }
    // Oiseaux : l'un chante trois ou quatre fois de la même branche, puis se tait. Moins nombreux quand la matinée avance.
    const aube = Math.max(this.boisC, this.oree) * (1 - .55 * smooth(30600, 37800, clk)) * (p.speed < 7 ? 1 : 0); if (aube > .15 && (this.oiseau -= dt * aube) <= 0) { const c = this.chant || (this.chant = { n: 0 }); if (c.n <= 0) { const a = r() * 6.283, q = 12 + 30 * r() + 30 * this.oree; c.x = p.x + Math.cos(a) * q; c.z = p.z + Math.sin(a) * q; c.n = 2 + r() * 3 | 0; c.k = CHANTS[r() * 4 | 0]; c.v = this.var(.03); } this.decor(c.k, t, 1.05, c.x, c.z, 26, c.v); this.oiseau = --c.n > 0 ? 2.4 + 1.8 * r() : 4 + 9 * r(); }
    if (aube > .2 && (this.pic -= dt * aube) <= 0) { const a = r() * 6.283, q = 38 + 30 * r(); this.decor('pic', t, 3.0, p.x + Math.cos(a) * q, p.z + Math.sin(a) * q, 34, this.var(.05)); this.pic = r() < .4 ? 7 + 3 * r() : 26 + 30 * r(); }
    // Piquets : chacun siffle sa note dans les rafales, et son ruban claque contre le bois. Repères à l'oreille, dans l'axe de la trace.
    const L = w.poles, V = this.piquets; if (L && this.brume > .02) { const i0 = this.proche(L, p); for (let j = 0; j < 3; j++) { const i = i0 - 1 + j, q = V[((i % 3) + 3) % 3]; if (q.i !== i || !q.q) { q.i = i; q.q = L[i] || null; q.f = 520 + 300 * ((i * .618) % 1); } } } else for (const q of V) q.q = null;
    for (const q of V) { const s = q.q; if (!s) { q.g.to(0, t, .25); continue; } this.situer(s.x, s.z); const D = this.dist, U = this.U * (.75 + .5 * vnoise(time * .9 + q.i * 5.3, 1.2, 4)), n = this.brume / (1 + (D / 7) ** 2); this.poser(q.lieu, this.pan, this.dos, n, 7500 * Math.exp(-D / 45), t); const f = q.f * (.80 + .42 * U); q.a.to(f, t, .12); q.b.to(f * 2.03, t, .12); q.g.to(13 * smooth(.12, .85, U) ** 1.2, t, .12);
      if (q.reste > 0 ? (q.bat -= dt) <= 0 : this.hasard(.9 * smooth(.35, .8, U), dt)) { if (q.reste <= 0) q.reste = 3 + r() * 6 | 0; q.reste--; q.bat = (.075 + .05 * r()) / (.7 + .4 * U); this.jouer('claquement', t, 3.2 * n * (.4 + .6 * r()) * (.6 + .5 * U), 0, this.var(.05) * (.86 + .28 * ((q.i * .38) % 1)), q.lieu.in); } }
  }
  hasard(parS, dt) { return this.r() < parS * dt; }
  proche(L, p) { let b = 0, m = 1e9; for (let i = 0; i < L.length; i++) { const d = (L[i].x - p.x) ** 2 + (L[i].z - p.z) ** 2; if (d < m) { m = d; b = i; } } return b; }
  paquet(x, z, t = this.ac.currentTime, v = 1) { this.decor('paquet', t, 1.15 * v, x, z, 15, this.var(.12)); }

  // Le papi : son pas léger, son sifflotement quand il est près, son avis marmonné
  papi(g, dt, d, t) {
    const q = g.papi, L = this.lieuPapi, P = this.P; if (!q || dt <= 0) { P.luiG.to(0, t, .1); if (!q) { this.lui = -1; if (this.air) this.taire(t); } return; }
    this.situer(q.x, q.z); const D = this.dist, n = 1 / (1 + (D / 9) ** 2) * smooth(60, 25, D); this.poser(L, this.pan, this.dos, n, 14000 * Math.exp(-D / 30), t); const ski = q.mode === 'ski'; P.luiG.to(ski && !q.airborne ? 1.1 * clamp((q.speed || 0) / 12) : 0, t, .06);
    const h = (q.stride || 0) * 2; if (this.lui >= 0 && Math.floor(h) !== Math.floor(this.lui) && !ski && !q.action && D < 30) this.jouer(q.mode === 'foot' ? 'pas' + (q.type ?? 2) : 'passe', t, .85, 0, this.var(.06), L.in); this.lui = h;
    if (t < this.luiT || D > 32 || (q.speed || 0) > 7) { if (this.air && D > 40) this.taire(t); return; } if ((this.luiS -= dt) <= 0) { this.luiS = 7 + 7 * this.r(); this.air = this.jouer('siffle', t, 1.15, 0, this.var(.02), L.in); }
  }
  taire(t) { const s = this.air; this.air = null; if (s) { s.env.gain.setTargetAtTime(0, t, .03); try { s.stop(t + .25); } catch {} } }
  parler(ev, t) { if (this.air) this.taire(t); this.luiT = t + 3.2; this.luiS = Math.max(this.luiS, 3); const n = (ev.text || '').length; this.jouer('grogne', t + .08, 2.2, 0, .97 + .06 * this.r(), this.lieuPapi.in); if (n > 34) this.jouer('grogne', t + 1.35, 1.9, 0, .93 + .06 * this.r(), this.lieuPapi.in); }

  volume(v, t, tau) { this.maitre.gain.cancelScheduledValues(t); this.maitre.gain.setTargetAtTime(v, t, tau); }
  reset() { // coupe court aux sons en cours, sans clic
    const t = this.ac.currentTime; this.zero(); this.dernier = {}; this.air = null; for (const s of this.voix) { s.env.gain.setTargetAtTime(0, t, .012); try { s.stop(t + .08); } catch {} }
  }
}

// --- Banque de sons : fabriquée dans un travailleur, à défaut par petites tranches ici --------------------------------------
const BASE = 18;                                                    // les boucles sortent en premier : dès qu'elles sont là, le jeu peut sonner
function fabriquer(B, base) {
  let recus = 0; const ranger = (nom, v, ch) => { const b = new AudioBuffer({ numberOfChannels: ch.length, length: ch[0].length, sampleRate: SR }); ch.forEach((a, c) => b.copyToChannel(a, c)); (B[nom] || (B[nom] = []))[v] = b; if (++recus === base.n) base.ok(); };
  const ici = async () => { for (const [nom, v, f] of recettes()) { if (B[nom]?.[v]) continue; ranger(nom, v, f()); await new Promise((r) => setTimeout(r)); } };
  return new Promise((ok, ko) => { let w; try { w = new Worker(new URL('./banque.js', import.meta.url), { type: 'module' }); } catch { return ici().then(ok, ko); } w.onmessage = ({ data: m }) => { if (m.fin) { w.terminate(); ok(); } else ranger(m.nom, m.v, m.ch); }; w.onerror = (e) => { e.preventDefault?.(); w.terminate(); ici().then(ok, ko); }; });
}

export class Audio {
  constructor(ctx) {
    this.ctx = ctx; this.ac = null; this.son = null; this.started = this.muted = this.chut = false; this.banque = {}; this.vu = 0;
    this.base = new Promise((ok) => { this.pret = fabriquer(this.banque, { n: BASE, ok }); }); this.pret.catch((e) => console.warn('son : ' + e.message)); Promise.race([this.base, this.pret]).then(() => { if (this.ac && !this.son) this._monter(); }).catch((e) => console.warn('son : ' + e.message));
    if (TACTILE) try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}   // iPhone : le jeu s'entend même quand l'interrupteur est sur silence
    if (ctx.canvas) this._ouvrir();
    this._geste = (e) => { if (e.type === 'keydown') this._key(e); this.start(); };
    for (const k of GESTES) addEventListener(k, this._geste, TACTILE);
    this._vis = () => this._veille(document.hidden); document.addEventListener('visibilitychange', this._vis); if (TACTILE) addEventListener('pageshow', this._vis);
    this._garde = setInterval(() => { if (TACTILE) this._pouls(); const s = this.son; if (s && this.started && !this.coupe && this.ac.currentTime - this.vu > .45) { this.coupe = true; s.volume(0, this.ac.currentTime, .08); } }, 250); // plus personne n'anime le son (pause, film en cours d'export) : silence
  }
  // Ouvrir la sortie audio coûte ~130 ms : on le fait au chargement, en sommeil. Le premier geste ne fait que réveiller.
  _ouvrir() { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; try { this.ac = new AC({ latencyHint: 'interactive', sampleRate: SR }); if (!this.started) this.ac.suspend().catch(() => {}); if (this.banque.echo) this._monter(); } catch (e) { this.ac = null; console.warn('son : ' + e.message); } }
  _monter() { this.son = new Son(this.ac, this.banque, this.ctx); this.vu = this.ac.currentTime; this.son.volume(this._niveau(), this.ac.currentTime, .35); }
  _niveau() { return this.muted || this.chut || document.hidden || this.coupe ? 0 : 1; }   // coupe : plus personne n'anime le son, une rotation ou un retour d'appel ne doit pas le rouvrir
  start() { // à chaque geste : réveille le contexte, et le relance si le navigateur l'a retenu
    if (!this.ac) this._ouvrir(); if (!this.ac) return; const premier = !this.started; this.started = true; if (premier || (this.ac.state !== 'running' && !document.hidden)) this.ac.resume().catch(() => {});
    else if (this.fige && !document.hidden) { this.fige = false; this.ac.suspend().then(() => this.ac?.resume()).catch(() => {}); }
  }
  // Après un appel ou un passage en arrière-plan, l'iPhone dit parfois « running » alors que l'horloge du son ne bouge plus : le prochain toucher relance tout.
  // État « interrupted » (appel, Siri) : Safari reprend seul à la fin ; sinon on redemande, et le prochain toucher fait le reste
  _pouls() {
    const ac = this.ac, n = performance.now(); if (!ac || !this.started || document.hidden) { this._pn = 0; return; }
    if (ac.state !== 'running') { this._pn = 0; this.fige = false; if (ac.state === 'interrupted' && !(this._re > n)) { this._re = n + 1500; ac.resume().catch(() => {}); } return; }
    if (ac.currentTime !== this._pt || !this._pn) { this._pt = ac.currentTime; this._pn = n; this.fige = false; } else if (n - this._pn > 700) this.fige = true;
  }
  _key(e) { // M, par la lettre : la touche n'est pas à la même place en AZERTY
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; const k = (e.key || '').toLowerCase(); if (k === 'm' || (k.length !== 1 && e.code === 'KeyM')) { e.preventDefault(); this.mute(!this.muted); }
  }
  mute(v) { this.muted = v; if (this.son) this.son.volume(this._niveau(), this.ac.currentTime, .03); }
  silence(v) { this.chut = v; if (this.son) this.son.volume(this._niveau(), this.ac.currentTime, .05); } // pour le film : se taire sans toucher au choix du joueur
  _veille(cache) { // onglet caché : fondu puis suspension (sinon les boucles resteraient figées sur leur dernier niveau)
    const ac = this.ac; if (!ac || !this.started) return; clearTimeout(this._to); if (cache) { this.son?.volume(0, ac.currentTime, .02); this._to = setTimeout(() => ac.suspend(), 140); } else { ac.resume().catch(() => {}); this.son?.volume(this._niveau(), ac.currentTime, .1); }
  }
  update(dt, g, cam, time) {
    const s = this.son; if (!s || !this.started || this.ac.state !== 'running') return; const t = this.ac.currentTime; this.vu = t; if (this.coupe) { this.coupe = false; s.volume(this._niveau(), t, .12); } s.update(dt, g, cam, t, time);
  }
  // Le même son, rendu sans jouer : etat(i) donne l'état g de l'image i (g.cam : caméra du film, à défaut derrière le skieur). -> AudioBuffer 48 kHz stéréo
  async offline(duree, ips, etat) {
    await this.pret; const n = Math.max(1, Math.round(duree * ips)), oc = new OfflineAudioContext(2, Math.max(1, Math.round(duree * SR)), SR), s = new Son(oc, this.banque, this.ctx, true), pas = 1 / ips, V = s.maitre.gain; let faute = null;
    const image = (i) => { try { const g = etat(i); if (g) s.update(pas, g, g.cam || null, i * pas, i * pas); } catch (e) { faute = faute || e; } };
    V.setValueAtTime(0, 0); V.linearRampToValueAtTime(1, .03); V.setValueAtTime(1, Math.max(.03, duree - .06)); V.linearRampToValueAtTime(0, duree); image(0);
    if (oc.suspend) { const suite = (i) => { if (i < n) oc.suspend(i * pas).then(() => { image(i); suite(i + 1); oc.resume(); }); }; suite(1); } else { s.max = 1e9; for (let i = 1; i < n; i++) image(i); } // sans suspension possible : tout est programmé d'avance, aux mêmes instants
    const b = await oc.startRendering(); if (faute) throw faute; return b;
  }
  reset() { this.son?.reset(); }
  dispose() { clearInterval(this._garde); for (const k of GESTES) removeEventListener(k, this._geste, TACTILE); document.removeEventListener('visibilitychange', this._vis); removeEventListener('pageshow', this._vis); this.ac?.close?.(); this.ac = this.son = null; }
}
