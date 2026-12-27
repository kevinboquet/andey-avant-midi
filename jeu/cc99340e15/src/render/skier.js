// Le skieur (et le papi) : mélange de poses procédurales, cinématique inverse, skis posés sur la neige.
// Expose pour les autres modules (ctx.skierView) : breathPhase, breathRate, breath, mouth, face, ski[i].{pos,dir,q}, handW[i], tipW[i], landT, kickLanded, vis.
import * as THREE from 'three';
import { atmosUniforms } from './atmosphere.js';
import { T } from '../core/constants.js';
import { angDiff, clamp, lerp, smooth, vnoise } from '../core/noise.js';
import { ANKLE, B, buildBody, buildPole, buildSki, J, L, POLE, REST, SKI, SKIS, TOE } from './skier-rig.js';
import { bodyMaterial, contactMaterial, gearMaterial, NCAP } from './skier-mat.js';
import { K, NP, papi as allure, POSES, peelState } from './skier-poses.js';
import { boire, tete } from './flasque.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), M = () => new THREE.Matrix4(), PI2 = Math.PI * 2;
const SOFT = ['speed', 'lean', 'brake', 'tuck', 'crouch'], NAMES = Object.keys(POSES), RATE = { skins: 9, foot: 8, ski: 8, rest: 5, kick: 9, swap: 8, slip: 11, fall: 18, avalanche: 14, peel: 5 };
const eu = new THREE.Euler(0, 0, 0, 'YXZ'), eul = (q, fwd, right, yaw) => q.setFromEuler(eu.set(-fwd, -yaw, -right, 'YXZ')); // penché avant, roulis à droite, lacet à droite
const ARM0 = [0, 1].map((i) => V().subVectors(V(...J.elbow[i]), V(...J.shoulder[i])).normalize()); // bras de repos
const PIQUETS = [[-.66, .26, -.20, -.06], [-.47, .46, .13, -.17]], DEBOUT = [[.80, .30, 2.42, .055], [.60, .47, 2.22, -.045]]; // au sommet : bâtons plantés [x, avant, penché à droite, penché avant], skis debout [x, avant, orientation, penché]
const SAC = [V(0, -.23, .15), V(.93, .87, .88)]; // le sac, un peu plus petit que sa toile, accroché au bas du dos : la tête dépasse
const ONE = V(1, 1, 1), UP = V(0, 1, 0), t1 = V(), t2 = V(), t3 = V(), t4 = V(), t5 = V(), t6 = V(), tq = Q(), tq2 = Q(), tm = M();

// ---------------------------------------------------------------- vue
export class SkierView {
  // opts.tenue : 'papi' ou rien. opts.de(game) : le personnage à montrer (mêmes champs que game.player), null = absent
  constructor(ctx, opts = {}) {
    const { scene } = ctx; this.ctx = ctx; this.world = ctx.world; this.snow = ctx.snow; this.tenue = opts.tenue === 'papi' ? 'papi' : 'joueur'; this.de = opts.de || ((g) => g.player); if (!opts.tenue) ctx.skierView = this;
    this.root = new THREE.Group(); scene.add(this.root);
    // Corps
    const papi = this.papi = this.tenue === 'papi'; this.k = papi ? .955 : 1; this.root.scale.setScalar(this.k); const u = this.u = { uVis: { value: 1 }, uNeige: { value: new THREE.Vector2() }, uFlex: { value: new Float32Array(5) }, uA: { value: Array.from({ length: NCAP }, () => new THREE.Vector4()) }, uB: { value: Array.from({ length: NCAP }, () => V()) } };
    this.bones = REST.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; }); this.skeleton = new THREE.Skeleton(this.bones, REST.map((m) => m.clone().invert()));
    this.body = new THREE.SkinnedMesh(buildBody(this.tenue), bodyMaterial(papi, u)); this.body.bindMode = THREE.DetachedBindMode; this.body.bind(this.skeleton, M()); this.body.frustumCulled = false; this.root.add(this.body);
    // Matériel
    const gear = gearMaterial(papi, u), sg = buildSki(this.tenue); this.SK = SKIS[this.tenue]; this.iSkin = new THREE.InstancedBufferAttribute(new Float32Array([1, 1]), 1); sg.setAttribute('iSkin', this.iSkin);
    this.skis = new THREE.InstancedMesh(sg, gear, 2); this.poles = new THREE.InstancedMesh(buildPole(this.tenue), gear, 2); for (const m of [this.skis, this.poles]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.root.add(m); }
    // Bande de peau que l'on tire
    const rg = new THREE.PlaneGeometry(1, 1, 1, 10), rn = rg.attributes.position.count; rg.setAttribute('aSki', new THREE.BufferAttribute(Float32Array.from({ length: rn * 4 }, (_, i) => [(i >> 3) / 40, (i >> 2 & 1) * 2 - 1, 3, 0][i & 3]), 4)); rg.setAttribute('iSkin', new THREE.BufferAttribute(new Float32Array(rn).fill(1), 1));
    this.rib = new THREE.Mesh(rg, gear); this.rib.frustumCulled = false; this.rib.visible = false; this.root.add(this.rib);
    // Occlusion de contact : petite grille drapée sur la neige
    const g = new THREE.BufferGeometry(), N = this.gn = 11, ix = [], e = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { e.push(i / (N - 1) * 2 - 1, j / (N - 1) * 2 - 1); const a = j * N + i; if (i < N - 1 && j < N - 1) ix.push(a, a + 1, a + N + 1, a, a + N + 1, a + N); }
    g.setIndex(ix); g.setAttribute('aE', new THREE.Float32BufferAttribute(e, 2)); this.shP = new THREE.BufferAttribute(new Float32Array(N * N * 3), 3).setUsage(THREE.DynamicDrawUsage); this.shN = new THREE.BufferAttribute(new Float32Array(N * N * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.shP); g.setAttribute('aN', this.shN);
    this.shadow = new THREE.Mesh(g, contactMaterial(u)); this.shadow.frustumCulled = false; this.shadow.renderOrder = -50; scene.add(this.shadow); ctx.shadows?.add(this.root);
    // État
    this.w0 = {}; this.w = {}; this.lastT = {}; this.P = new Float32Array(NP); this.PL = new Float32Array(NP); this.PD = new Float32Array(NP); this.S = new Float32Array(NP); this.o = {};
    this.c = { T: this.lastT, peel: {}, look: 0, turn: 0 }; this.skinState = [1, 1];
    this.ski = [0, 1].map(() => ({ pos: V(), dir: V(0, 0, -1), q: Q(), lpos: V(), lq: Q(), ground: 0, on: 1, sp: V(), sq: Q(), wo: V(), wq: Q() })); this.ankle = [V(), V()]; this.bootQ = [Q(), Q()]; this.hipP = [V(), V()]; this.kneeP = [V(), V()];
    this.shP2 = [V(), V()]; this.elP = [V(), V()]; this.hy = [V(0, -1, 0), V(0, -1, 0)]; this.el = [0, 1].map(() => ({ p: V(), d: V(), o: V() })); this.cf = [V(0, -1, 0), V(0, -1, 0)]; this.pd = [V(0, -1, 0), V(0, -1, 0)]; this.grip = [V(), V()]; this.tipL = [V(), V()]; this.handW = [V(), V()]; this.tipW = [V(), V()]; this.mouth = V(); this.face = V(0, 0, -1);
    this.qB = Q(); this.qP = Q(); this.qS = Q(); this.qC = Q(); this.qH = Q(); this.qN = Q(); this.qY = Q(); this.pP = V(); this.pS = V(); this.pC = V(); this.pN = V(); this.pH = V(); this.mid = V();
    this.breathPhase = 0; this.breathRate = .45; this.breath = 0; this.landT = 0; this.cut = 0; this.vis = 1; this.frozen = ctx.query?.has?.('freeze'); this.reset(ctx.game);
  }
  reset(game) {
    const p = this.de(game) || game.player; for (const n of NAMES) { this.w[n] = this.w0[n] = 0; this.lastT[n] = 0; } this.snap = true; this.vh = p.heading; this.prevH = p.heading; this.hOff = 0; this.prevAct = null; this.len = 2.5; this.lastStride = p.stride || 0; this.m = 0; this.amp = 0; this.air = 0; this.flail = 0; this.push = 0; this.brakeSide = 1; this.spY = 0; this.spV = 0; this.lvy = 0; this.lpy = p.y; this.rolls = 1; this.fallSide = 1; this.unski = p.mode !== 'foot'; this.pack = p.mode === 'foot' ? 1 : 0; this.skinState[0] = this.skinState[1] = p.mode === 'ski' ? 0 : 1; this.tired = 0; this.kickLanded = false; this.plantT = 1; this.sens = 0; this.av0 = 1; this.c.avant = 1; this.c.aval = this.c.montre = this.c.rg = this.c.regard = 0; this.c.planteI = this.c.salutI = 1; this.u.uNeige.value.set(0, 0);
  }
  // Hauteur de neige sous un point du repère local (x droite, f avant), relative aux pieds du joueur
  g(x, f) { const p = this.p, k = this.k, wx = p.x + k * (this.ch * x + this.shh * f), wz = p.z + k * (this.shh * x - this.ch * f); return (this.world.hf.sample(wx, wz, this.o).y + this.snow.surface(wx, wz) - p.y) / k; }

  update(dt, game, camera, time) {
    const q0 = this.de(game), p = this.p = q0 || game.player; this.root.visible = this.shadow.visible = !!q0; if (!q0) { this.snap = true; return; } const c = this.c, snap = this.snap || (dt === 0 && this.frozen), k = (r) => (snap ? 1 : 1 - Math.exp(-r * dt)); this.snap = false;
    const vh0 = this.vh; this.kc = k(30); this.ka = snap ? 9 : dt * 15.7; this.la = snap ? 9 : dt * 11; this.lk = k(20); this.think(dt, game, time, k, snap); this.elan(dt, snap, this.vh - vh0);
    // Mélange des poses : poids lissés deux fois, pour partir et arriver sans à-coup
    const act = p.action || (p.mode === 'foot' ? 'foot' : p.mode === 'ski' ? 'ski' : 'skins'), q = k(1.7 * RATE[act]); let sum = 0;
    for (const n of NAMES) { const t = n === act ? 1 : 0; this.w0[n] += (t - this.w0[n]) * q; this.w[n] += (this.w0[n] - this.w[n]) * q; if (this.w[n] < .004 && !t) { this.w[n] = 0; if (this.w0[n] < .01) this.w0[n] = 0; } sum += this.w[n]; }
    const P = this.P, S = this.S; P.fill(0); for (const n of NAMES) { const w = this.w[n] / sum; if (w > 0) { POSES[n](S, c); if (this.papi) allure(S, c, n); for (let i = 0; i < NP; i++) P[i] += S[i] * w; } }
    // Une action relancée alors que sa pose s'efface encore (conversions enchaînées) : l'écart de pose est gardé puis fondu
    const D = this.PD, Q = this.PL, e = Math.exp(-9 * dt); for (let i = 0; i < NP; i++) { if (snap) D[i] = 0; else if (this.racc) D[i] = Q[i] - P[i]; P[i] += D[i]; D[i] *= e; Q[i] = P[i]; } this.racc = false;
    P[K.PY] += this.spY; tete(this, P); this.solve(P); boire(this); this.gear(P); this.contact(); this.finesse(camera);
  }

  // Les pointes de bâton gardent leur élan : si la cible saute (début ou fin d'action, bosse), l'écart est absorbé en un sixième de seconde. Après une conversion, le repère tourne et la mémoire avec lui
  elan(dt, snap, r) {
    this.sd = snap ? -1 : dt > 0 ? 3.2 * Math.max(dt, .008) : 0; this.ed = Math.exp(-13 * dt); if (Math.abs(r) > 1e-4) { tq.setFromAxisAngle(UP, r); for (const s of this.el) { s.p.applyQuaternion(tq); s.d.applyQuaternion(tq); s.o.applyQuaternion(tq); } for (const h of this.hy) h.applyQuaternion(tq); for (const h of this.cf) h.applyQuaternion(tq); for (const h of this.pd) h.applyQuaternion(tq); }
  }
  suit(n, v) {
    const s = this.el[n]; if (this.sd < 0) { s.p.copy(v); s.d.set(0, 0, 0); s.o.set(0, 0, 0); return; } if (this.sd === 0) { v.add(s.o); return; } const x = v.x - s.p.x, y = v.y - s.p.y, z = v.z - s.p.z, ex = x - s.d.x, ey = y - s.d.y, ez = z - s.d.z; if (ex * ex + ey * ey + ez * ez > this.sd * this.sd) { s.o.x -= ex; s.o.y -= ey; s.o.z -= ez; } s.d.set(x, y, z); s.p.copy(v); s.o.multiplyScalar(this.ed); if (s.o.lengthSq() > 1.4) s.o.setLength(1.18); v.add(s.o);
  }

  // Lecture du joueur : rythmes, transitions, souffle
  // Soleil caché par le relief : marche vers le soleil, une fois toutes les 12 images
  sunlit(k, snap) {
    this.sunN = (this.sunN || 0) + 1; if (snap || this.sunN % 12 === 1) { const p = this.p, u = atmosUniforms.uSunDir.value, y0 = p.y + 1; let v = u.y > .01 ? 1 : 0; for (let d = 3; d < 520 && v > 0; d *= 1.17) v = Math.min(v, smooth(-.012, .010, (y0 + u.y * d - this.world.hf.height(p.x + u.x * d, p.z + u.z * d)) / d)); this.visT = v; }
    this.vis += (this.visT - this.vis) * k(3); this.u.uVis.value = this.vis;
  }
  think(dt, game, time, k, snap) {
    this.sunlit(k, snap);
    const p = this.p, c = this.c, a = p.action, foot = p.mode === 'foot';
    if (a) { if (a !== this.prevAct) this.begin(a, p, game); this.lastT[a] = p.actionT; } else if (this.prevAct) this.lastT[this.prevAct] = 1;
    // Cap affiché : suit le joueur, absorbe les sauts de cap (fin de chute), sauf après une conversion où les skis y sont déjà
    const jump = angDiff(p.heading, this.prevH); if (Math.abs(jump) > .3 && !(this.prevAct === 'kick' && !a) && !snap) this.hOff -= jump; if (snap) this.hOff = 0; this.prevH = p.heading; this.hOff = angDiff(this.hOff, 0) * (1 - k(6)); this.vh = p.heading + this.hOff; this.ch = Math.cos(this.vh); this.shh = Math.sin(this.vh); this.prevAct = a;
    // Souffle. Le gonflement (breath) va de -1 (vide) à 1 (plein) ; l'expiration occupe la seconde moitié de la phase
    const br = clamp(p.breath), eff = clamp(((1 - br) * .85 + Math.max(0, (p.pace || 0) - .4) * .45)); this.breathRate += (lerp(.45, 1.3, smooth(.05, .95, eff)) - this.breathRate) * k(.8); this.breathPhase = (this.breathPhase + dt * this.breathRate) % 1; const f = this.breathPhase; this.breath = f < .42 ? -Math.cos(Math.PI * f / .42) : Math.cos(Math.PI * (f - .42) / .58);
    this.tired += ((this.papi ? 0 : 1 - smooth(.10, .72, br)) - this.tired) * k(2); c.papi = this.papi ? 1 : 0; c.vie = this.papi ? .15 : 1; c.tired = this.tired; c.b = this.breath;
    // Cadence : amplitude calée sur la distance réellement parcourue par cycle, pour que le pied d'appui ne patine pas
    const ds = p.stride - this.lastStride; this.lastStride = p.stride; const def = foot ? 1.35 : 2.5; if (snap) this.len = def; else if (ds > 1e-4 && dt > 0 && !a) this.len += (clamp(p.speed * dt / ds, .5, 6) - this.len) * k(2);
    const mv = a ? 0 : p.speed, gait = smooth(.05, .7, mv), A = foot ? Math.min(.36, this.len * .25) : Math.min(.42, this.len * .165) * (this.papi ? .9 : 1) * (1 - .3 * smooth(.25, .7, p.slope || 0)); this.m += (gait * clamp(A / .4) * (foot ? 1 : lerp(.62, 1, smooth(1, 3.5, mv))) - this.m) * k(5); this.amp += (A * gait * (foot ? 1 : lerp(.65, 1, smooth(1, 3.5, mv))) - this.amp) * k(5);
    c.gait = (c.gait ?? 0) + (gait - (c.gait ?? 0)) * k(5); c.m = this.m; c.A = this.amp; c.len = this.len; c.ph = p.stride; c.p = p; c.t = time; for (const q of SOFT) c[q] = (c[q] ?? 0) + ((p[q] || 0) - (c[q] ?? 0)) * k(15); c.depth = Math.max(0, p.depth || 0);
    c.soft = p.type === T.POWDER || p.type === T.HEAVY ? 1 : p.type === T.ICE || p.type <= T.ROCK ? 0 : .35; /* pente lue sur le terrain : à l'arrêt comme en marche */ const o = this.world.hf.sample(p.x, p.z, this.o), gf = o.gx * Math.sin(p.heading) - o.gz * Math.cos(p.heading), gr = o.gx * Math.cos(p.heading) + o.gz * Math.sin(p.heading), va = clamp(Math.atan2(-gr, -gf), -1.25, 1.25) * smooth(.06, .28, Math.hypot(gf, gr)); c.slope = (c.slope ?? 0) + (Math.atan(gf) - (c.slope ?? 0)) * k(8); c.side = (c.side ?? 0) + (Math.atan(gr) - (c.side ?? 0)) * k(8); c.aval += (va - c.aval) * k(4);
    if (gait > .3 || snap) this.av0 = Math.cos(PI2 * p.stride) >= 0 ? 1 : -1; c.avant += (this.av0 - c.avant) * k(3); /* le pied resté devant à l'arrêt */ c.turn += ((p.turn || 0) - c.turn) * k(4); c.look = (vnoise(time * .23, 4.2, 7) - .5) * 1.3;
    // Conversion : cap de départ relatif au cap affiché, angle total
    const from = p.kickFrom ?? p.heading; c.a0 = angDiff(from, this.vh); c.th = p.kickTo !== undefined && p.kickTo !== null ? angDiff(p.kickTo, from) : (p.kickSide || 1) * 2; if (Math.sign(c.th) !== Math.sign(p.kickSide || 1) && Math.abs(c.th) > .3) c.th += (p.kickSide || 1) * PI2;
    // Descente
    this.air += ((p.airborne ? 1 : 0) - this.air) * k(p.airborne ? 9 : 14); c.air = this.air; c.jambes = (c.jambes ?? 0) + (smooth(-3.6, .8, p.vy || 0) - (c.jambes ?? 0)) * k(10); const fl = smooth(.52, .12, p.stability) * smooth(1.5, 6, p.speed) + (p.airborne ? .22 : 0); this.flail += (Math.min(1, fl) - this.flail) * k(6); c.flail = this.flail;
    if (p.brake < .08) { const s = Math.abs(p.lean) > .12 ? p.lean : p.side || 0; if (Math.abs(s) > .02) this.brakeSide = Math.sign(s); } c.brakeSide = (c.brakeSide ?? this.brakeSide) + (this.brakeSide - (c.brakeSide ?? this.brakeSide)) * k(9);
    const sk = p.mode === 'ski' && !a, ti = sk ? Math.atan(p.speed * p.lean * lerp(2.75, 1.5, clamp(p.speed / 18)) * .052) * (this.papi ? .62 : 1) * (1 - .6 * (p.brake || 0)) * (p.airborne ? .3 : 1) : 0; c.tilt = (c.tilt ?? 0) + (clamp(ti, -.76, .76) - (c.tilt ?? 0)) * k(8);
    if (Math.abs(p.lean) > .10 && Math.sign(p.lean) !== this.sens) { if (this.sens && sk && p.speed > 2.5) { this.plantT = 0; c.planteI = p.lean > 0 ? 1 : 0; } this.sens = Math.sign(p.lean); } this.plantT = Math.min(1, this.plantT + dt / .56); c.plante = smooth(0, .34, this.plantT) * (1 - smooth(.44, 1, this.plantT)); c.entre = (c.entre ?? 0) + ((this.plantT < .5 ? 1 : 0) - (c.entre ?? 0)) * k(9);
    this.push += ((p.speed < 3.2 && p.brake < .2 && !p.airborne && ds > 1e-5 && p.mode === 'ski' && !a ? 1 : 0) - this.push) * k(5); c.push = this.push; c.rolls = this.rolls; c.fallSide = this.fallSide; c.unski = this.unski; peelState(this.lastT.peel, c.peel);
    // Salut du papi, du côté du joueur. La neige colle aux chaussures en poudreuse, au corps dans les chutes, puis s'en va
    const sa = p.salut || 0; c.salutT = sa; c.salut = smooth(0, .26, sa) * (1 - smooth(.74, 1, sa)); if (this.papi) { const o = game.player, d = angDiff(Math.atan2(o.x - p.x, p.z - o.z), this.vh); const vu = Number.isFinite(p.regard) && sa <= 0; let e = vu ? angDiff(p.regard, this.vh) : d; if (Math.abs(e) > 2.5 && e * c.regard < 0) e = -e; /* derrière lui : il garde son côté */ c.regard += (clamp(e, -1.8, 1.8) - c.regard) * k(5); c.rg += ((vu ? 1 : 0) - c.rg) * k(2.5); c.montre = clamp(p.montre || 0); if (sa < .02) c.salutI = d >= 0 ? 1 : 0; }
    const ne = this.u.uNeige.value, but = c.soft * clamp(c.depth * 3) * (p.mode === 'skins' ? .62 : .85), roule = a === 'fall' ? .62 : a === 'avalanche' ? .72 : a === 'slip' ? .22 : 0; ne.x += (but - ne.x) * (snap ? .8 : but > ne.x ? k(.5 * clamp(p.speed)) : k(.08)); ne.y += (roule - ne.y) * (roule > ne.y ? k(4) : k(.05));
    // Le bassin encaisse les bosses : ressort amorti excité par l'accélération verticale des pieds
    if (dt > 0 && !snap) { const vy = clamp((p.y - this.lpy) / dt, -20, 20), ac = clamp((vy - this.lvy) / dt, -45, 45); this.lvy = lerp(this.lvy, vy, k(22)); const n = Math.min(dt, .033); this.spV += (-ac * .19 * (p.mode === 'ski' ? 1 : .4) - 190 * this.spY - 19 * this.spV) * n; this.spY = clamp(this.spY + this.spV * n, -.22, .06); } else { this.spY = 0; this.spV = 0; this.lvy = 0; } this.lpy = p.y;
    // Skis sur le dos : pendant l'action « swap », le trajet suit les mains
    const Ts = this.lastT.swap, goal = foot ? 1 : 0; if (a === 'swap') { const u = this.unski ? smooth(.50, .80, Ts) : 1 - smooth(.14, .44, Ts); this.pack += (u - this.pack) * k(22); } else this.pack += (goal - this.pack) * k(9);
    // Peaux : collées à la montée, retirées au sommet
    for (let i = 0; i < 2; i++) { const g = p.action === 'peel' ? (i ? c.peel.s1 : c.peel.s0) : game.phase === 'climb' ? 1 : p.mode === 'ski' || game.phase === 'descent' || game.phase === 'end' ? 0 : this.skinState[i]; this.skinState[i] = g; this.iSkin.array[i] = g; } this.iSkin.needsUpdate = true;
    // Repère sonore et visuel : le ski amont claque
    this.landT = Math.max(0, this.landT - dt); if (a === 'kick') { if (p.actionT > .545 && !this.kickLanded) { this.kickLanded = true; this.landT = .3; } } else this.kickLanded = false;
  }
  begin(a, p, game) { this.racc = this.w[a] > .02; if (a === 'fall') { this.rolls = p.speed > 7 ? 2 : 1; this.fallSide = p.lean < 0 ? -1 : 1; } if (a === 'swap') this.unski = p.mode !== 'foot'; if (a === 'kick') this.kickLanded = p.actionT > .56; void game; }

  // Vecteur de pose -> os
  solve(P) {
    const p = this.p, { qB, qP, qS, qC, qH, qN, qY, pP, pS, pC, pN, pH, mid } = this, airH = p.airborne ? Math.max(0, p.y - (this.world.hf.sample(p.x, p.z, this.o).y + this.snow.surface(p.x, p.z))) : 0, GAv = clamp(P[K.GA]);
    const c0 = this.g(0, 0); void airH; eul(qB, P[K.TP], P[K.TR], P[K.TY]); let yb = 0; const pk = this.pack, sink = -.006;
    // Skis (ou pieds) posés sur la neige
    for (let i = 0; i < 2; i++) {
      const s = this.ski[i], k = i ? K.RFX : K.LFX, x = P[k], f = P[k + 1], yaw = P[k + 3], on = s.on = (1 - pk) * (1 - (1 - (i ? this.c.peel.c1 : this.c.peel.c0)) * clamp(this.w.peel)), a = lerp(.16, .62, on), b = lerp(.09, .24, on), dx = Math.sin(yaw), df = Math.cos(yaw);
      const hc = this.g(x, f), h1 = this.g(x + dx * a, f + df * a), h0 = this.g(x - dx * a, f - df * a), hr = this.g(x + df * b, f - dx * b), hl = this.g(x - df * b, f + dx * b); const mm = (h1 - h0) * .25; let gy = Math.max(hc, (h1 + h0) * .5, this.g(x + dx * a * .5, f + df * a * .5) - mm, this.g(x - dx * a * .5, f - df * a * .5) + mm), pg = Math.atan2(h1 - h0, 2 * a), rg = -Math.atan2(hr - hl, 2 * b);
      if (this.air > .01) { const t = this.air, up = Math.max(0, -c0); gy = lerp(gy, gy + up, 1); pg = lerp(pg, clamp(this.c.slope * .8, -.6, .4), t); rg *= 1 - t; } else if (p.airborne) gy += Math.max(0, -c0);
      const lifted = clamp(P[k + 2] / .12), roll = rg * (1 - .75 * lifted) + P[k + 5]; pg *= 1 - .55 * lifted; s.ground = gy; yb += gy * .5;
      eul(s.lq, -(pg * lerp(.55, 1, on) + P[k + 4]), roll, yaw); eul(s.sq, -pg, rg, yaw); s.sp.set(x, gy + .006, -f); s.lpos.set(x, gy + P[k + 2] + SKI.stand * on - (sink * on + P[K.SINK] * (on < .5 ? 1 : 0)) * (1 - lifted) + .052 * Math.abs(Math.sin(P[k + 5])) * on, -f);
    }
    // Bassin : hauteur bornée par la portée des jambes
    eul(tq, P[K.PP], P[K.PR], P[K.PW]); qP.copy(qB).multiply(tq); const stand = SKI.stand * Math.max(this.ski[0].on, this.ski[1].on); pP.set(P[K.PX], yb + stand + J.pelvis[1] + P[K.PY] - P[K.SINK], -P[K.PF]); let cut = 0;
    for (let i = 0; i < 2; i++) { this.boot(i, P); t1.set(J.hip[i][0], J.hip[i][1] - J.pelvis[1], J.hip[i][2]).applyQuaternion(qP).add(pP); const a = this.ankle[i], Lm = L.thigh + L.shin - .008, hz = Math.hypot(t1.x - a.x, t1.z - a.z), d = t1.y - a.y - Math.sqrt(Math.max(Lm * Lm - hz * hz, .05)), s = .06; cut = Math.max(cut, d > s ? d : d > -s ? (d + s) ** 2 / (4 * s) : 0); }
    this.cut += (cut - this.cut) * this.kc; pP.y -= this.cut * GAv;
    if (GAv < .999) for (let i = 0; i < 2; i++) { const s = this.ski[i], k = i ? K.RFX : K.LFX; t1.set(P[k], -.80 + P[k + 2], -P[k + 1]).applyQuaternion(qB).add(pP); const gy = this.g(t1.x, -t1.z) - .10 - 1.1 * P[K.SINK]; if (t1.y < gy) t1.y = gy; s.lpos.lerp(t1, 1 - GAv); eul(tq, -P[k + 4], P[k + 5], P[k + 3]); tq2.copy(qB).multiply(tq); s.lq.slerp(tq2, 1 - GAv); this.boot(i, P); }
    for (let i = 0; i < 2; i++) this.tenu(i);
    this.bone(B.PELVIS, pP, qP);
    // Colonne, tête
    eul(tq, P[K.SP] * .5, P[K.SR] * .5, P[K.SY] * .5); pS.set(0, .12, 0).applyQuaternion(qP).add(pP); qS.copy(qP).multiply(tq); this.bone(B.SPINE, pS, qS);
    pC.set(0, .18, .01).applyQuaternion(qS).add(pS); qC.copy(qS).multiply(tq); const bs = 1 + .018 * this.breath * (.4 + this.tired); tm.compose(pC, qC, t1.set(1 + (bs - 1) * .5, 1, bs)); this.bones[B.CHEST].matrixWorld.copy(tm); this.bones[B.SAC].matrixWorld.copy(tm).multiply(tm.compose(SAC[0], tq2.setFromAxisAngle(t2.set(1, 0, 0), clamp(this.spY * .6, -.07, .05)), SAC[1])).multiply(tm.makeTranslation(-SAC[0].x, -SAC[0].y, -SAC[0].z));
    pN.set(0, .22, .005).applyQuaternion(qC).add(pC); eul(tq, -P[K.HP], P[K.HR], P[K.HY]); qH.copy(qB).multiply(tq); const an = qC.angleTo(qH); if (an > 1.05) qH.slerp(qC, 1 - 1.05 / an); qN.copy(qC).slerp(qH, .5); this.bone(B.NECK, pN, qN); pH.set(0, .08, -.01).applyQuaternion(qN).add(pN); this.bone(B.HEAD, pH, qH);
    // Épaules
    mid.set(0, 0, 0); for (let i = 0; i < 2; i++) { const s = J.shoulder[i]; this.shP2[i].set(s[0] * (this.papi ? .90 : 1), s[1] - J.chest[1] + P[K.SH] * .05 - (this.papi ? .024 : 0), s[2] - J.chest[2] - P[K.SF] * .055).applyQuaternion(qC).add(pC); mid.addScaledVector(this.shP2[i], .5); }
    eul(tq, 0, 0, P[K.PW] + P[K.SY]); qY.copy(qB).multiply(tq); for (let i = 0; i < 2; i++) this.arm(i, P);
    // Jambes
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1, H = this.hipP[i].set(J.hip[i][0], J.hip[i][1] - J.pelvis[1], J.hip[i][2]).applyQuaternion(qP).add(pP), A = this.ankle[i]; const ou = g * (1 - P[K.KO]); t2.set(.16 * ou + P[K.KX], 0, -.6).applyQuaternion(this.ski[i].lq); t3.set(.10 * ou, .05, -.4).applyQuaternion(qP); t2.add(t3); this.ik(H, A, L.thigh, L.shin, t2, this.kneeP[i], t4); this.limb(B.THIGH + i, H, this.kneeP[i], t4); this.limb(B.SHIN + i, this.kneeP[i], A, t4); this.bone(B.FOOT + i, A, this.bootQ[i]); this.flex(2 + i, H, this.kneeP[i], A); this.flex(i, this.shP2[i], this.elP[i], this.handW[i]); } this.u.uFlex.value[4] = smooth(.05, .9, P[K.SP]);
    this.root.position.set(p.x, p.y, p.z); this.root.rotation.y = -this.vh; this.root.updateMatrixWorld(true); const R = this.root.matrixWorld;
    this.mouth.set(0, .045, -.115).applyQuaternion(qH).add(pH).applyMatrix4(R); this.face.set(0, 0, -1).applyQuaternion(qH).transformDirection(R);
  }
  boot(i, P) { const s = this.ski[i], q = this.bootQ[i], h = P[(i ? K.RFX : K.LFX) + 6]; eul(tq, h, 0, 0); q.copy(s.lq).multiply(tq); t1.set(TOE[0], TOE[1], TOE[2]).applyQuaternion(s.lq).add(s.lpos); this.ankle[i].set(ANKLE[0], ANKLE[1] - TOE[1], ANKLE[2] - TOE[2]).applyQuaternion(q).add(t1); }
  bone(k, pos, q) { this.bones[k].matrixWorld.compose(pos, q, ONE); }
  limb(k, a, b, front) { // os y = a -> b, z = front orthogonalisé
    const e = this.bones[k].matrixWorld.elements; let yx = b.x - a.x, yy = b.y - a.y, yz = b.z - a.z, l = 1 / (Math.hypot(yx, yy, yz) || 1); yx *= l; yy *= l; yz *= l; let xx = yy * front.z - yz * front.y, xy = yz * front.x - yx * front.z, xz = yx * front.y - yy * front.x; l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l;
    e[0] = xx; e[1] = xy; e[2] = xz; e[3] = 0; e[4] = yx; e[5] = yy; e[6] = yz; e[7] = 0; e[8] = xy * yz - xz * yy; e[9] = xz * yx - xx * yz; e[10] = xx * yy - xy * yx; e[11] = 0; e[12] = a.x; e[13] = a.y; e[14] = a.z; e[15] = 1;
  }
  // Fermeture d'une articulation, 0 tendue .. 1 pliée : creuse les plis de l'étoffe
  flex(j, a, b, c) { t1.subVectors(b, a).normalize(); t2.subVectors(c, b).normalize(); this.u.uFlex.value[j] = smooth(.10, 1.7, Math.acos(clamp(t1.dot(t2), -1, 1))); }
  // Deux os : place l'articulation médiane du côté de pole. b est ramené à portée. front = direction du genou, normale à l'axe
  ik(a, b, l1, l2, pole, mid, front) {
    t5.subVectors(b, a); let d = t5.length() || 1e-3; t5.multiplyScalar(1 / d); const dm = (l1 + l2) * .9985; if (d > dm) { d = dm; b.copy(a).addScaledVector(t5, d); } d = Math.max(d, Math.abs(l1 - l2) + .05);
    front.copy(pole).addScaledVector(t5, -pole.dot(t5)); if (front.lengthSq() < 1e-6) front.set(0, 0, -1).addScaledVector(t5, t5.z); front.normalize(); const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1); mid.copy(a).addScaledVector(t5, l1 * ca).addScaledVector(front, l1 * Math.sqrt(1 - ca * ca));
  }
  arm(i, P) {
    const g = i ? 1 : -1, h = i ? K.RX : K.LX, S = this.shP2[i], H = this.grip[i], E = this.elP[i], k = i ? K.RTX : K.LTX, el = P[i ? K.ER : K.EL], G = P[i ? K.GR : K.GL];
    H.set(P[h], P[h + 1], -P[h + 2]).applyQuaternion(this.qY).add(this.mid); if (this.w.peel > .01) this.prise(i, H); const gy = this.g(H.x, -H.z) + .06; if (G > .001) H.y = lerp(H.y, gy, G); else if (H.y < gy) H.y = gy;
    const ar = smooth(.30, -.06, P[h + 2]); t6.set(g * (.38 + el + .10 * ar), lerp(-.75, -.12, ar) + el * .5, lerp(.48, .85, ar) - el * .15).applyQuaternion(this.qY); /* coude : vers le bas quand la main est devant, vers l'arrière quand elle passe la hanche */ this.ik(S, H, L.uarm, L.farm + L.grip, t6, E, t4); /* le coude tourne autour du bras sans jamais basculer d'un coup */ { const cf = this.cf[i], a = Math.acos(clamp(cf.dot(t4), -1, 1)); if (a > this.la) { if (a > 3) cf.x += .1; t4.lerp(cf, 1 - this.la / a).normalize(); this.ik(S, H, L.uarm, L.farm + L.grip, t6.copy(t4), E, t4); } cf.copy(t4); t6.copy(t4); }
    // Bâton : de la main vers la pointe plantée, ou direction libre
    const pl = clamp(P[k + 3]), T0 = this.tipL[i], free = t3.set(P[k + 4], P[k + 5], -P[k + 6]).applyQuaternion(this.qY).normalize(); t1.set(P[k], this.g(P[k], P[k + 1]) + P[k + 2] - .03, -P[k + 1]).sub(H); const dl = t1.length() || 1; t1.multiplyScalar(1 / dl); free.lerp(t1, pl).normalize(); const len = lerp(POLE.grip, clamp(dl, .55, POLE.grip), pl);
    T0.copy(H).addScaledVector(free, len); const tg = this.g(T0.x, -T0.z) - .05; if (T0.y < tg) { T0.y = tg; free.subVectors(T0, H).normalize(); }
    const pd = this.pd[i], sw = Math.acos(clamp(pd.dot(free), -1, 1)), sm = Math.min(this.la * (.85 + 3 * pl) / Math.max(sw, 1e-4), lerp(this.lk, 1, pl)); if (sm < 1) free.lerp(pd, 1 - sm).normalize(); pd.copy(free); T0.copy(H).addScaledVector(free, len); this.suit(i, T0); free.subVectors(T0, H).normalize(); T0.copy(H).addScaledVector(free, len);     // un bâton se balance, il ne se téléporte pas : au passage à la verticale, la pointe entre un instant dans la neige
    // Main : l'axe du poing suit le bâton (ou l'avant du bras quand le bâton est planté à côté)
    const up = free.negate(), pk = P[K.PARK], y = t1.subVectors(H, E).normalize(); if (pk > .001) up.lerp(t2.copy(t4).negate(), pk).normalize(); const dy = y.dot(up), da = Math.abs(dy), my = dy < 0 ? .72 : .50;
    if (da > my) { y.addScaledVector(up, -dy).addScaledVector(t4, -.35 * smooth(.85, .99, da)); y.addScaledVector(up, -y.dot(up)).normalize().multiplyScalar(Math.sqrt(1 - my * my)).addScaledVector(up, Math.sign(dy) * my); } // le bâton pivote un peu dans la main avant que le poignet ne casse
    const hy = this.hy[i], ea = Math.acos(clamp(hy.dot(y), -1, 1)); if (ea > this.ka) y.lerp(hy, 1 - this.ka / ea).normalize(); hy.copy(y); // jamais plus de 900 °/s : la main ne saute pas d'un appui à l'autre
    const uh = t5.copy(up).addScaledVector(y, -y.dot(up)).normalize(), X = t2.crossVectors(y, uh), e = this.bones[B.HAND + i].matrixWorld.elements; e[0] = X.x; e[1] = X.y; e[2] = X.z; e[3] = 0; e[4] = y.x; e[5] = y.y; e[6] = y.z; e[7] = 0; e[8] = uh.x; e[9] = uh.y; e[10] = uh.z; e[11] = 0; e[15] = 1; const wx = H.x - y.x * L.grip, wy = H.y - y.y * L.grip, wz = H.z - y.z * L.grip; e[12] = wx; e[13] = wy; e[14] = wz;
    // Bâton : matrice d'instance
    const m = tm.identity().elements; if (pk > .001) { const Q = PIQUETS[i]; t4.set(Q[0], this.g(Q[0], Q[1]) - .16, -Q[1]); T0.lerp(t4, pk); up.lerp(t5.set(Q[2], 1, -Q[3]), pk).normalize(); }
    const dt = -(y.x * up.x + y.y * up.y + y.z * up.z); let ax = -y.x - up.x * dt, ay = -y.y - up.y * dt, az = -y.z - up.z * dt; const l = 1 / Math.max(1e-4, Math.hypot(ax, ay, az)); ax *= l; ay *= l; az *= l; m[0] = ax; m[1] = ay; m[2] = az; m[4] = up.x; m[5] = up.y; m[6] = up.z; m[8] = ay * up.z - az * up.y; m[9] = az * up.x - ax * up.z; m[10] = ax * up.y - ay * up.x; m[12] = T0.x; m[13] = T0.y; m[14] = T0.z; this.poles.setMatrixAt(i, tm);
    // Bras définitif, jusqu'au poignet. L'épaule suit le bras sans prendre sa vrille
    const wr = this.handW[i].set(wx, wy, wz); this.ik(S, wr, L.uarm, L.farm, t6, E, t4); t4.negate(); this.limb(B.UARM + i, S, E, t4); this.limb(B.FARM + i, E, wr, t4); t1.copy(ARM0[i]).applyQuaternion(this.qC); t2.subVectors(E, S).normalize(); tq.setFromUnitVectors(t1, t2).multiply(this.qC); this.bone(B.UTW + i, S, tq); this.bone(B.CLAV + i, S, tq2.copy(this.qC).slerp(tq, .30));
  }
  // Ski sous le pied, posé sur la neige une fois déchaussé, ou planté debout, talon dans la neige, semelle vers lui
  tenu(i) {
    const s = this.ski[i], g = i ? 1 : -1, c = this.c.peel, wp = clamp(this.w.peel), ch = lerp(1, i ? c.c1 : c.c0, wp), h = (i ? c.h1 : c.h0) * wp, q = s.wq.copy(s.lq), o = s.wo.set(0, 0, -.045).applyQuaternion(q).add(s.lpos); o.addScaledVector(t2.set(0, 1, 0).applyQuaternion(q), -SKI.stand * s.on);
    if (ch < .999) { o.lerp(t2.set(0, 0, -.045).applyQuaternion(s.sq).add(s.sp), 1 - ch); q.slerp(s.sq, 1 - ch); }
    if (h > .001) { const D = DEBOUT[i]; t2.set(D[0], this.g(D[0], D[1]) + .64, -D[1]); eul(tq2, -1.47, 0, 0); tq2.premultiply(t4q.setFromAxisAngle(UP, D[2])).premultiply(t4q.setFromAxisAngle(t3.set(0, 0, 1), D[3])); const a = Math.sin(Math.PI * h); o.lerp(t2, h); o.y += .20 * a; o.x += .06 * g * a; q.slerp(tq2, h); }
  }
  // Main posée sur un ski pendant le déroulé du sommet
  prise(i, H) {
    const c = this.c.peel, w = (i ? c.dw : c.gw) * clamp(this.w.peel); if (w < .001) return; const n = i ? c.di : c.gi, z = i ? c.dz : c.gz, y = i ? -c.dy : 0, x = i ? 0 : -.05;
    t4.set(x, y, z).applyQuaternion(this.ski[0].wq).add(this.ski[0].wo); t5.set(x, y, z).applyQuaternion(this.ski[1].wq).add(this.ski[1].wo); H.lerp(t4.lerp(t5, n), w);
  }
  // Skis aux pieds, en main (peaux) ou croisés sur le sac
  gear() {
    const pk = this.pack; this.rib.visible = false; if (this.w.peel > .5) this.ribbon();
    for (let i = 0; i < 2; i++) {
      const s = this.ski[i], g = i ? 1 : -1, q = tq.copy(s.wq), o = t1.copy(s.wo);
      if (pk > .001) { // croisés en X sur le sac, dessus vers l'arrière
        const e = pk; t2.set(.035 * g, .10, .385 + .028 * g).applyQuaternion(this.qC).add(this.pC); eul(tq2, -Math.PI / 2 - .02, 0, 0); t3.set(0, 0, 1); tq2.premultiply(t4q.setFromAxisAngle(t3, .30 * g)); tq2.premultiply(this.qC); o.lerp(t2, e); const arc = Math.sin(Math.PI * e); o.x += .62 * g * arc; o.y += .20 * arc; q.slerp(tq2, e);
      }
      tm.compose(o, q, ONE); this.skis.setMatrixAt(i, tm); s.pos.copy(o).applyMatrix4(this.root.matrixWorld); s.dir.set(0, 0, -1).applyQuaternion(q).transformDirection(this.root.matrixWorld); s.q.copy(this.root.quaternion).multiply(q); s.wo.copy(o);
      this.tipW[i].copy(this.tipL[i]).applyMatrix4(this.root.matrixWorld); this.handW[i].applyMatrix4(this.root.matrixWorld);
    }
    this.skis.instanceMatrix.needsUpdate = this.poles.instanceMatrix.needsUpdate = true;
  }
  ribbon() { // de la limite de collage jusqu'à la main droite, puis pendue au poing avant de finir dans la veste
    const c = this.c.peel, i = c.i, s = i ? c.s1 : c.s0, pend = c.pend, b = this.grip[1], a = t3; if (s < .995 && s > .02) a.set(0, -.006, this.SK.len - this.SK.av - s * this.SK.len).applyQuaternion(this.ski[i].wq).add(this.ski[i].wo); else if (pend > .02) a.copy(b).addScaledVector(UP, -.80 * pend); else return; this.rib.visible = true; const P = this.rib.geometry.attributes.position, n = 11;
    for (let j = 0; j < n; j++) { const u = j / (n - 1), sag = Math.sin(Math.PI * u); for (let k = 0; k < 2; k++) P.setXYZ(j * 2 + k, lerp(a.x, b.x, u) + (k ? .042 : -.042), lerp(a.y, b.y, u) + .05 * sag, lerp(a.z, b.z, u) + .10 * sag); } P.needsUpdate = true; this.rib.geometry.computeVertexNormals();
  }
  // Occlusion de contact : quelques capsules et une grille de 2,8 x 2,2 m alignée sur les skis
  contact() {
    const p = this.p;
    for (let i = 0; i < 2; i++) { this.cap(i * 3, this.hipP[i], this.kneeP[i], .085); this.cap(i * 3 + 1, this.kneeP[i], this.ankle[i], .070); const s = this.ski[i], z1 = this.SK.av - .09, z0 = this.SK.len - this.SK.av - .06; s.lq.setFromRotationMatrix(this._m(i)); t2.set(0, .008, -z1).applyQuaternion(s.lq).add(s.wo); t3.set(0, .008, z0).applyQuaternion(s.lq).add(s.wo); this.cap(i * 3 + 2, t2, t3, .034); }
    this.cap(6, this.pP, this.pN, .15); for (let i = 0; i < 2; i++) { const e = this.poles.instanceMatrix.array, o = i * 16; t2.set(e[o + 12], e[o + 13], e[o + 14]); t3.set(e[o + 4], e[o + 5], e[o + 6]).multiplyScalar(.30).add(t2); this.cap(7 + i, t2, t3, .016); } const N = this.gn, pa = this.shP.array, na = this.shN.array, o = this.o, C = this.ch, S = this.shh; let q = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++, q += 3) { const a = (j / (N - 1) * 2 - 1) * 1.4, b = (i / (N - 1) * 2 - 1) * 1.1, x = p.x + S * a + C * b, z = p.z - C * a + S * b; this.world.hf.sample(x, z, o); pa[q] = x; pa[q + 1] = o.y + this.snow.surface(x, z) + .022; pa[q + 2] = z; const l = 1 / Math.hypot(o.gx, 1, o.gz); na[q] = -o.gx * l; na[q + 1] = l; na[q + 2] = -o.gz * l; }
    this.shP.needsUpdate = this.shN.needsUpdate = true;
  }
  cap(n, a, b, r) { const R = this.root.matrixWorld, D = this.u.uB.value[n]; t1.copy(a).applyMatrix4(R); this.u.uA.value[n].set(t1.x, t1.y, t1.z, r); D.copy(b).applyMatrix4(R); if (t1.distanceToSquared(D) < 1e-5) D.y += .01; }
  // Deux finesses de maillage : la fine sert au film et aux gros plans
  finesse(cam) { const d = cam.position.distanceTo(this.root.position) * Math.tan((cam.fov || 48) * .00873), w = d < (this.gros ? 2.5 : 2.1); if (w !== this.gros) { this.gros = w; const [a, n] = this.body.geometry.userData[w ? 'fin' : 'loin']; this.body.geometry.setDrawRange(a, n); } }
  _m(i) { this.skis.getMatrixAt(i, tm); return tm; }
}
const t4q = Q();
