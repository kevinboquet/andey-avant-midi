// Le terrain : anneaux emboîtés centrés sur la caméra (geometry clipmap) jusqu'à 1,5 km, puis une nappe polaire fixe pour
// les montagnes, dont les ravines et les bancs de rocher sont sculptés au démarrage. Seuls les secteurs vus sont dessinés.
// Neige vivante, ombres portées recalculées par bandes, traces dessinées dans trois fenêtres emboîtées.
import * as THREE from 'three';
import { atmosUniforms, ATMOS_GLSL } from './atmosphere.js';
import { SNOW, NEAR, CLOCK0, CLOCK_RATE } from '../core/constants.js';
import { DETAIL_N, freezingLevel, sunDir } from '../sim/snow.js';
import { clamp, smooth } from '../core/noise.js';
import { LEGER } from '../core/ecran.js';
import { allegerSol, TRACE_L } from './leger.js';
import { ruisseau } from './ruisseau.js';
import { heightGlsl, VERT, VERTL, FRAG, FRAGP, FRAGL, QUAD, GRAD, RELIEF, MONT, POLAIRE, SHADOW, AO, MATTEX, MATS, TILE, BRUIT, LARGE, TRACK_VERT, TRACK_FRAG } from './terrain-glsl.js';

const N = LEGER ? 96 : 128, HALF = N / 2, LEVELS = 8, STEP0 = LEGER ? .3 : .234375, MORPH = LEGER ? 10 : 14;   // cellules par côté, niveaux, pas du plus fin (la grille proche est à 0,6 et sa courbe est lisse), largeur du fondu. 160 et 0,1875 : même image à moins d'un pixel près, 0,6 ms de plus
const POL = { col: LEGER ? 1008 : 1152, row: LEGER ? 288 : 320, r0: 860, r1: 24000, sec: 24 }, MTN = LEGER ? 1536 : 3072, GRD = LEGER ? 1024 : 2048;   // nappe polaire (rayons en u), côté des textures de montagne, puis de pente ; col se divise par sec
// Cuisson des tuiles de matière : bandes par couche, assez pour qu'aucune ne dépasse 10 ms (puce M1). En tout le terrain reste sous 64 commandes en attente : au-delà le navigateur bloque la page
const BANDES = [2, 4, 6, 3, 8, 1, 2, 3, 6, 2];
const SHN = 1024, WIN = LEGER ? [25.6, 153.6] : [51.2, 307.2], SNAP = LEGER ? [3.2, 19.2] : [6.4, 38.4], TRK = LEGER ? [1024, 1024, TRACE_L] : [2048, 2048, 2048], PTW = 512;   // téléphone : fenêtres de traces deux fois plus petites, au même grain
const TIRE = [1.9, .8];                                                           // longueur (u) dont les talons suivent les pieds : à peaux, à ski
const val = (v) => ({ value: v }), hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

// La voiture au parking des Chavannes : sur le replat, le nez vers le chemin qui rejoint la route au nord. La même place pour PropsView._car
export const garee = (w) => ({ x: w.start.x + 5.6, z: w.start.z + .4, yaw: Math.PI / 2 + .2 });

export class TerrainView {
  constructor(ctx) {
    this.r = ctx.renderer; this.snow = ctx.snow; this.world = ctx.world; const hf = this.world.hf, gl = this.gl = this.r.getContext();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.tri = new THREE.BufferGeometry(); this.tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); this.tri.setIndex([0, 1, 2, 2, 1, 3]);
    this.pass = new THREE.Mesh(this.tri); this.pass.frustumCulled = false; this.stage = new THREE.Scene(); this.stage.matrixWorldAutoUpdate = false; this.stage.add(this.pass);

    // Textures de données
    const data = (a, w, h, fmt, type, filt = THREE.NearestFilter) => { const t = new THREE.DataTexture(a, w, h, fmt, type); t.minFilter = t.magFilter = filt; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
    const height = (g) => data(g.a, g.w, g.h, THREE.RedFormat, THREE.FloatType);
    this.tA = data(this.snow.texA, SNOW.w, SNOW.h, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter); this.tB = data(this.snow.texB, SNOW.w, SNOW.h, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    const half = new Uint16Array(DETAIL_N * DETAIL_N); for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(this.snow.detail[i]);
    const det = data(half, DETAIL_N, DETAIL_N, THREE.RedFormat, THREE.HalfFloatType, THREE.LinearFilter); det.wrapS = det.wrapT = THREE.RepeatWrapping;
    const st = new Uint8Array(SNOW.w * SNOW.h * 4), s0 = this.world.stat, cn = this.world.canopyMap, ru = ruisseau(this.world); for (let k = 0; k < SNOW.w * SNOW.h; k++) { const q = k * 4; st[q] = s0[q]; st[q + 1] = ru[k]; st[q + 2] = Math.min(255, cn[k] < 6 ? 0 : cn[k] / 4 * .4 / 25 * 255); st[q + 3] = s0[q + 3]; }
    { const s = this.world.start; for (let j = -14; j < 15; j++) for (let i = -14; i < 15; i++) { const k = this.world.statAt(s.x + 2 + i * SNOW.cell, s.z + 4 + j * SNOW.cell); if (k >= 0) st[k * 4] *= smooth(9, 16, Math.hypot(i, j) * SNOW.cell); } }   // le talus du parking est en herbe, pas en rocher
    const stat = data(st, SNOW.w, SNOW.h, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter); stat.generateMipmaps = true; stat.minFilter = THREE.LinearMipmapLinearFilter; stat.anisotropy = 4;
    this.H = { tNear: val(height(hf.near)), tMid: val(height(hf.mid)), tFar: val(height(hf.far)), tSnowA: val(this.tA), tDetail: val(det) };
    this.glsl = heightGlsl(hf);

    // Gradients, tuiles de matière, masques d'ombre
    const rt = (w, h, o) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, ...o });
    const mat = (fs, uniforms, vs = QUAD, o = {}) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { uStrip: this.strip, ...uniforms }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...o });
    this.strip = val(new THREE.Vector2(0, 1));
    const dt = rt(DETAIL_N, DETAIL_N, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, generateMipmaps: false }), lm = mat(LARGE(BRUIT), { tDet: val(det) }); this._draw(lm, dt); lm.dispose(); det.dispose(); this.H.tDetail.value = dt.texture;
    const array = (n, d, o) => new THREE.WebGLArrayRenderTarget(n, n, d, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4, generateMipmaps: true, ...o });
    const layers = (m, t, d, set, n = [1, 1, 1]) => { for (let l = 0; l < d; l++) { set(l, m.uniforms); this._cuire(m, t, n[l] || 4, l, l === d - 1); } m.dispose(); return t; };
    const bake = { ...this.H, uOrg: val(new THREE.Vector2()), uCell: val(1), uLoin: val(-1) }, at = (g, n, k) => { bake.uOrg.value.set(g.x0, g.z0); bake.uCell.value = g.w * g.cell / n; bake.uLoin.value = k; };
    const tG = layers(mat(allegerSol(GRAD(this.glsl)), bake), array(GRD, 3, { type: THREE.HalfFloatType, format: THREE.RGFormat }), 3, (l) => (l ? at(l < 2 ? hf.mid : hf.far, GRD, l - 1) : (bake.uLoin.value = -1)));
    const rel = [0, 1].map((k) => { const o = rt(MTN, MTN, { type: THREE.FloatType, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }), m = mat(RELIEF(this.glsl), bake); at(k ? hf.far : hf.mid, MTN, k); this._cuire(m, o, 6); m.dispose(); return o; });
    const tMont = layers(mat(MONT(this.glsl), { ...bake, tRel: val(null) }), array(MTN, 2, {}), 2, (l, u) => { at(l ? hf.far : hf.mid, MTN, l); u.tRel.value = rel[l].texture; }, [2, 2]);
    const pol = rt(POL.col, POL.row, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }), pm = mat(POLAIRE(this.glsl), { ...bake, tRelM: val(rel[0].texture), tRelF: val(rel[1].texture), uPol: val(new THREE.Vector4(POL.col, POL.row, POL.r0, POL.r1)) }); this._draw(pm, pol); pm.dispose(); for (const o of rel) o.dispose();
    const mt = this.tiles = layers(mat(MATTEX, { uLayer: val(0) }), array(TILE, MATS, {  wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }), MATS, (l, u) => (u.uLayer.value = l), BANDES);
    this.shade = new THREE.WebGLArrayRenderTarget(SHN, SHN, 3, { depthBuffer: false, format: LEGER ? THREE.RGFormat : THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    const mw = hf.mid.w * hf.mid.cell / SHN, fw = hf.far.w * hf.far.cell / SHN; this.layers = [{ o: new THREE.Vector2(NEAR.x0, NEAR.z0), c: SNOW.cell, h: SNOW.h, rows: 16 }, { o: new THREE.Vector2(hf.mid.x0, hf.mid.z0), c: mw, h: SHN, rows: 12 }, { o: new THREE.Vector2(hf.far.x0, hf.far.z0), c: fw, h: SHN, rows: 12 }].map((l) => ({ ...l, y: 0 }));
    const un = { ...this.H, tStat: val(stat), uOrg: val(null), uCell: val(1), uSun: val(new THREE.Vector3()) };
    const keep = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true };
    if (LEGER) Object.assign(keep, { blendSrc: THREE.ConstantColorFactor, blendDst: THREE.OneMinusConstantColorFactor, blendColor: new THREE.Color(1, 0, 0) });       // téléphone : deux canaux, l'ombre en rouge, l'ouverture du ciel en vert (leger.js) ; l'ombre s'écrit sans toucher au vert
    const ao = mat(allegerSol(AO(this.glsl)), un); this.shMat = mat(SHADOW(this.glsl), un, QUAD, keep); this.shClock = -1e9;
    this.layers.forEach((l, i) => { un.uOrg.value = l.o; un.uCell.value = l.c; this._draw(ao, this.shade, i); });

    // Traces : journal en texture, trois fenêtres (fine et moyenne autour du skieur, globale sur la grille proche)
    this.capR = 65536; this.pts = new Float32Array(PTW * 4 * Math.ceil(this.capR * 4 / PTW)); this.tP = data(this.pts, PTW, this.pts.length / PTW / 4, THREE.RGBAFormat, THREE.FloatType);
    const wt = (w, h) => rt(w, h, { type: THREE.UnsignedByteType, anisotropy: 4 });
    this.wins = [...WIN, NEAR.w * NEAR.cell].map((s, i) => ({ rt: wt(TRK[i], i === 2 ? TRK[i] * .75 : TRK[i]), size: s, tex: s / TRK[i], asp: i === 2 ? .75 : 1, done: 0, v: [0, 0], b: new Float32Array(8), off: new THREE.Vector3(i === 2 ? NEAR.x0 : 1e9, NEAR.z0, s), every: [1, 3, 9][i] }));
    const q = new THREE.InstancedBufferGeometry(), qp = [], qi = []; for (let i = 0; i <= 4; i++) { qp.push(i / 4, -1, 0, i / 4, 1, 0); if (i < 4) qi.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); }
    q.setAttribute('position', new THREE.Float32BufferAttribute(qp, 3)); q.setIndex(qi); q.instanceCount = 0; this.tg = q;
    this.tm = mat(TRACK_FRAG, { tPts: val(this.tP), uFirst: val(0), uWin: val(null), uTexel: val(1), uAsp: val(1) }, TRACK_VERT, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, side: THREE.DoubleSide });
    this.plumes = [0, 1].map((i) => ({ i, n: 0, kind: 0, k: 0, x: 0, z: 0, h: 0, u: 0, v: 0, w: 0, s: 0, g: 0, f: 0, d: 0, der: new Int32Array(8), nd: 0, m: 0, X: 0, Z: 0, U: 0, V: 0, tx: 0, tz: 0, a: 0, b: 0, c: 0, l: 0, maj: 0, t: new Float32Array(5) })); this.tick = 0; this.vu = new THREE.Vector2(); this._vierge();

    // Matériau et anneaux
    this.uniforms = { ...atmosUniforms, ...this.H, tMat: val(mt.texture), tShade: val(this.shade.texture), tG: val(tG.texture), tMont: val(tMont.texture), tPol: val(pol.texture), tSnowB: val(this.tB), tStat: val(stat), tT0: val(this.wins[0].rt.texture), tT1: val(this.wins[1].rt.texture), tT2: val(this.wins[2].rt.texture),
      uWin0: val(this.wins[0].off), uWin1: val(this.wins[1].off), uCtr: val(new THREE.Vector2()), uFreeze: val(1130), uElapsed: val(0), uDebug: val(0), uTr0: val(new THREE.Vector4()), uTr1: val(new THREE.Vector3()), uSom: val(new THREE.Vector2()) }; this._trou();
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT(this.glsl, HALF, MORPH), fragmentShader: allegerSol(FRAG(this.glsl, ATMOS_GLSL)), uniforms: this.uniforms });
    this.matP = new THREE.ShaderMaterial({ vertexShader: this.mat.vertexShader, fragmentShader: allegerSol(FRAGP(this.glsl, ATMOS_GLSL)), uniforms: this.uniforms });
    this.matL = new THREE.ShaderMaterial({ vertexShader: allegerSol(VERTL), fragmentShader: allegerSol(FRAGL(this.glsl, ATMOS_GLSL)), uniforms: this.uniforms });
    this._rings(ctx.scene); this._polar(); this._s = {}; this._c = new THREE.Vector3(); this._upload(this.tA, 0, SNOW.h); this._upload(this.tB, 0, SNOW.h);
  }

  // Plan moyen de la lèvre du trou : ce qui passe dessous est à l'ombre
  _trou() {
    const h = this.world.hole, hf = this.world.hf, n = 24, q = h.r * 1.45; let A = 0, B = 0, C = 0; for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), y = hf.height(h.x + c * q, h.z + s * q); A += c * y * 2 / n / q; B += s * y * 2 / n / q; C += y / n; }
    this.uniforms.uTr0.value.set(h.x, h.z, h.r, 0); this.uniforms.uTr1.value.set(A, B, C); { const V = this.world.vierge, P = this.world.pied; this.uniforms.uSom.value.set((V.x + P.x) / 2, (V.z + P.z) / 2); }
  }
  // Dessine un quad plein cadre (ou une bande) dans une cible, sans effacer
  _draw(m, target, layer = 0, mesh = this.pass, clear = false) {
    const r = this.r, old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false; mesh.material = m; r.setRenderTarget(target, layer); if (clear) { r.getClearColor(TerrainView.C); const a = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(TerrainView.C, a); }
    if (m) r.render(this.stage, this.cam); r.setRenderTarget(old); r.autoClear = ac;
  }
  // Cuisson : le même quad en n bandes, une commande chacune (viser 8 ms au plus sur puce M1). D'un seul tenant, une matière lourde prend 60 ms :
  // sur une machine chargée le système la tue, et le contexte WebGL avec. Les mipmaps attendent la dernière bande (fin) : demandés sur une texture neuve, ils la font d'abord remplir de zéros
  _cuire(m, t, n, layer = 0, fin = true) {
    const x = t.texture, mip = fin && x.minFilter === THREE.LinearMipmapLinearFilter; x.generateMipmaps = false; t.scissorTest = true;
    for (let i = 0; i < n; i++) { const y = Math.round(i * t.height / n); t.scissor.set(0, y, t.width, Math.round((i + 1) * t.height / n) - y); if (i === n - 1) x.generateMipmaps = mip; this._draw(m, t, layer); this.gl.flush(); } t.scissorTest = false;
  }
  _clear(w) { w.done = 0; w.b.fill(0); this._draw(null, w.rt, 0, this.pass, true); }

  _rings(scene) {
    const n = N + 1, Q = N / 4, pos = new Float32Array(n * n * 3); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 3; pos[k] = i - HALF; pos[k + 2] = j - HALF; }
    const attr = new THREE.BufferAttribute(pos, 3), quad = (ix, i0, i1, j0, j1) => { for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const a = j * n + i; ix.push(a, a + n, a + n + 1, a, a + n + 1, a + 1); } };
    const geo = (ix, extra) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', attr); g.setIndex(new THREE.BufferAttribute(new Uint16Array(ix), 1)); return Object.assign(g, extra); };
    // Anneau percé d'un trou décalé de [0|1, 0|1] : douze pavés rangés en tournant, deux fois de suite, pour ne dessiner que l'arc visible
    const AR = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [0, 3], [0, 2], [0, 1]];
    const ring = (dx, dz) => { const cx = [0, Q + dx, 2 * Q + dx, 3 * Q + dx, N], cz = [0, Q + dz, 2 * Q + dz, 3 * Q + dz, N], ix = [], at = [0], box = AR.map(([a, b]) => [cx[a] - HALF, cx[a + 1] - HALF, cz[b] - HALF, cz[b + 1] - HALF]); for (let k = 0; k < 24; k++) { const [a, b] = AR[k % 12]; quad(ix, cx[a], cx[a + 1], cz[b], cz[b + 1]); at.push(ix.length); } return geo(ix, { at, box }); };
    const mid = []; quad(mid, Q, 3 * Q, Q, 3 * Q); this.hole = [ring(0, 0), ring(1, 0), ring(0, 1), ring(1, 1)]; this.group = new THREE.Group(); this.group.name = 'terrain'; scene.add(this.group);
    const add = (g, l) => { const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = -100 + l; this.group.add(m); return m; }, fr = new THREE.Frustum(), pv = new THREE.Matrix4(), bx = new THREE.Box3(), vis = new Uint8Array(12);
    this.core = add(geo(mid), 0); this.levels = []; for (let l = 0; l < LEVELS; l++) { const m = add(this.hole[0], l); this.levels.push(m);
      m.onBeforeRender = (r, sc, cam, g) => { const e = m.matrix.elements, s = e[0]; fr.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); let gap = 0, end = 0, run = 0;
        for (let k = 0; k < 12; k++) { const b = g.box[k]; bx.min.set(e[12] + (b[0] - 2) * s, -420, e[14] + (b[2] - 2) * s); bx.max.set(e[12] + (b[1] + 2) * s, 640, e[14] + (b[3] + 2) * s); vis[k] = fr.intersectsBox(bx) ? 1 : 0; }
        for (let k = 0; k < 24; k++) { run = vis[k % 12] ? 0 : run + 1; if (run > gap && run <= 12) { gap = run; end = k + 1; } } end %= 12; g.setDrawRange(g.at[end], g.at[end + 12 - gap] - g.at[end]); }; }
  }
  _polar() { // la nappe : positions lues dans tPol, un maillage par secteur, écarté s'il est hors champ
    const { col: C, row: R, sec: K, r0, r1 } = POL, w = C / K; let ix, q = 0;
    // Téléphone : un seul secteur d'index, sur 16 bits, que chaque maillage relit en tournant (sa colonne de départ est dans sa matrice, voir leger.js) : 0,1 Mo au lieu de 6,6
    if (LEGER) { ix = new Uint16Array(w * (R - 1) * 6); for (let i = 0; i < w; i++) for (let j = 0; j < R - 1; j++) { const a = j * (w + 1) + i, b = a + 1, n = w + 1; ix.set([a, b, b + n, a, b + n, a + n], q); q += 6; } } else { ix = new Uint32Array(C * (R - 1) * 6); for (let i = 0; i < C; i++) for (let j = 0; j < R - 1; j++) { const a = j * C + i, b = j * C + (i + 1) % C; ix[q++] = a; ix[q++] = b; ix[q++] = b + C; ix[q++] = a; ix[q++] = b + C; ix[q++] = a + C; } }
    const index = new THREE.BufferAttribute(ix, 1); this.far = []; for (let k = 0; k < K; k++) { const g = new THREE.BufferGeometry(); g.setIndex(index); g.setDrawRange(LEGER ? 0 : k * w * (R - 1) * 6, w * (R - 1) * 6);
      const m = new THREE.Mesh(g, this.matL), P = m.userData.coins = []; m.frustumCulled = false; m.matrixAutoUpdate = false; if (LEGER) { m.matrix.setPosition(k * w, 0, 0); m.matrixWorldNeedsUpdate = true; } m.renderOrder = -80; this.group.add(m); this.far.push(m); for (let i = 0; i < 12; i++) { const a = (k + (i % 3) / 2) / K * 2 * Math.PI, r = i < 6 ? r0 : r1 * 1.01; P.push(new THREE.Vector3(Math.sin(a) * r, i % 6 < 3 ? -420 : 1300, -Math.cos(a) * r)); } }
    this.fr = new THREE.Frustum(); this.pv = new THREE.Matrix4();
  }
  _sectors(cam) { // un secteur est écarté si ses douze coins sont du mauvais côté d'un même plan, ou si la caméra est au coeur des nuages
    cam.updateMatrixWorld(); const pl = this.fr.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).planes, f = this.uniforms.uFogY.value, y = cam.position.y, blind = y > f.y - 8 && y < f.z;
    for (const m of this.far) { let on = !blind; for (let i = 0; i < 5 && on; i++) { on = false; for (const c of m.userData.coins) if (pl[i].distanceToPoint(c) > 0) { on = true; break; } } m.visible = on; }
  }
  _place(x, z) {
    this.uniforms.uCtr.value.set(x, z); let px = 0, pz = 0; const mx = SNOW.w * SNOW.cell / 2 - 32 - Math.abs(x), mz = SNOW.h * SNOW.cell / 2 - 32 - Math.abs(z);
    for (let l = 0; l < LEVELS; l++) { const s = STEP0 * 2 ** l, cx = Math.floor(x / (2 * s)) * 2 * s, cz = Math.floor(z / (2 * s)) * 2 * s, m = this.levels[l]; m.material = Math.min(mx, mz) > (HALF + 3) * s ? this.matP : this.mat; if (l) m.geometry = this.hole[Math.round((px - cx) / s) + 2 * Math.round((pz - cz) / s)]; m.matrix.set(s, 0, 0, cx, 0, s, 0, 0, 0, 0, s, cz, 0, 0, 0, 1); m.matrixWorldNeedsUpdate = true; if (!l) { this.core.material = m.material; this.core.matrix.copy(m.matrix); this.core.matrixWorldNeedsUpdate = true; } px = cx; pz = cz; }
  }

  // Envoi de lignes entières, sans réallouer la texture
  _upload(t, r0, r1) {
    const r = this.r, gl = this.gl, p = r.properties.get(t); if (!p.__webglTexture) r.initTexture(t); const s = r.state, f = t.type === THREE.FloatType, w = t.image.width;
    s.activeTexture(gl.TEXTURE0); s.bindTexture(gl.TEXTURE_2D, p.__webglTexture); s.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); s.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); s.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r0, w, r1 - r0, gl.RGBA, f ? gl.FLOAT : gl.UNSIGNED_BYTE, t.image.data, r0 * w * 4); s.unbindTexture();
  }
  _snow() {
    const d = this.snow.dirty; if (!d.length) return; d.sort((a, b) => a[0] - b[0]); let a = d[0][0], b = d[0][1];
    for (let i = 1; i <= d.length; i++) { const e = d[i]; if (e && e[0] <= b + 4) { b = Math.max(b, e[1]); continue; } this._upload(this.tA, a, b); this._upload(this.tB, a, b); if (e) { a = e[0]; b = e[1]; } }
  }

  // Ombres portées : une bande par image et par échelle, tout d'un coup si l'heure a sauté
  _shadows(clock) {
    const u = this.shMat.uniforms, s = sunDir(clock, this._s), jump = Math.abs(clock - this.shClock) > 240; if (!jump && clock === this.shClock) return; this.shClock = clock; u.uSun.value.set(s.x, Math.max(s.y, .02), s.z).normalize();
    for (let i = 0; i < 3; i++) { const l = this.layers[i]; u.uOrg.value = l.o; u.uCell.value = l.c; if (jump) { l.y = 0; this.strip.value.set(0, l.h / SHN); } else { const e = Math.min(l.h, l.y + l.rows); this.strip.value.set(l.y / SHN, e / SHN); l.y = e >= l.h ? 0 : e; } this._draw(this.shMat, this.shade, i); }
    this.strip.value.set(0, 1);
  }

  // ---------- traces ----------
  // Le journal devient une courbe : chaque point ajoute un tronçon entre deux milieux, avec le point pour contrôle. Quatre texels : départ, contrôle | arrivée, abscisse, longueur | type, intensités, germe | présences, dérapages
  _rec(ax, az, cx, cz, bx, bz, s, l, kind, k0, k1, g, f0, f1, d0 = 0, d1 = 0) {
    if (this.nr === this.capR - 5) return -1; const P = this.pts, n = this.nr++, i = n * 16; P[i] = ax; P[i + 1] = az; P[i + 2] = cx; P[i + 3] = cz; P[i + 4] = bx; P[i + 5] = bz; P[i + 6] = s; P[i + 7] = l;
    P[i + 8] = kind; P[i + 9] = k0; P[i + 10] = k1; P[i + 11] = g; P[i + 12] = f0; P[i + 13] = f1; P[i + 14] = d0; P[i + 15] = d1; return n;
  }
  // Tronçon d'un stylo : l'intensité, la présence et le dérapage reprennent là où le tronçon d'avant les a laissés
  _bout(q, ax, az, cx, cz, bx, bz, f1, k1, d1) {
    const l = (2 * Math.hypot(bx - ax, bz - az) + Math.hypot(cx - ax, cz - az) + Math.hypot(bx - cx, bz - cz)) / 3, n = this._rec(ax, az, cx, cz, bx, bz, q.s, l, q.kind, q.k, k1, q.g, q.f, f1, q.d, d1);
    if (n >= 0) q.der[q.nd++ & 7] = n; q.s += l; q.f = f1; q.k = k1; q.d = d1;
  }
  // Fin de trace : on repasse de la neige vierge sur les derniers mètres, de plus en plus couvrante
  _fin(q, L) {
    const P = this.pts, n = q.n > 1, X = n ? (q.u + q.x) / 2 : q.x, Z = n ? (q.v + q.z) / 2 : q.z, a = q.X - q.x, b = q.Z - q.z, l = Math.hypot(a, b) || 1; let e = 0;
    if (Math.hypot(q.X - X, q.Z - Z) > .01) this._bout(q, X, Z, n ? q.x : (X + q.X) / 2, n ? q.z : (Z + q.Z) / 2, q.X, q.Z, q.f, q.k, q.d); this._rec(q.X, q.Z, q.X + a / l * .3, q.Z + b / l * .3, q.X + a / l * .6, q.Z + b / l * .6, 0, .6, 3, 1, 1, 0, 1, 1, q.d, q.d);
    for (let j = 0; j < Math.min(8, q.nd) && e < L; j++) { const i = q.der[(q.nd - 1 - j) & 7] * 16, l = P[i + 7]; this._rec(P[i], P[i + 1], P[i + 2], P[i + 3], P[i + 4], P[i + 5], 0, l, 3, 1, 1, 0, 1 - smooth(0, L, e + l), 1 - smooth(0, L, e), P[i + 14], P[i + 15]); e += l; } q.n = q.nd = q.m = q.l = 0; q.maj++;
  }
  _pas(x, z, h, k, pair) { const s = Math.sin(h), c = -Math.cos(h), e = pair ? -.13 : .13, a = x - c * e, b = z + s * e, L = .34; this._rec(a - s * L, b - c * L, a, b, a + s * L, b + c * L, -L, 2 * L, 2, k, k, hash(x, z) * 97, 1, 1); }
  _debut(q, x, z, h, kind, k, f) { q.n = q.m = 1; q.nd = 0; q.x = q.X = q.tx = x; q.z = q.Z = q.tz = z; q.h = h; q.kind = kind; q.k = k; q.s = f * 2; q.f = 0; q.d = 0; q.c = 0; q.g = Math.floor(hash(x, z) * 97) + q.i * 13; }
  // Le journal suit les pieds ; la trace, elle, est ce que laissent les talons des skis, tirés derrière à TIRE u : un ski ne serpente pas plus court que lui.
  // Dans une longue courbe le talon coupe à l'intérieur : c, courbure lissée, l'y ramène
  _trait(q, x, z, h, kind, k, brk, pair) {
    if (!k) return; const dx = x - q.X, dz = z - q.Z, d = Math.hypot(dx, dz);
    if (kind === 2) { if (q.n) this._fin(q, .8); this._pas(x, z, h, k, pair); q.X = x; q.Z = z; return; }
    if (q.n && (d < 1e-4 || q.m > 1 && x === q.U && z === q.V)) return;                         // points redonnés quand l'autre personnage reprend le journal
    if (!q.n || d > 4) { const saut = q.n && kind === 1 && q.kind === 1 && d < 60, hier = !q.i && !kind && q.k < .36; if (q.n) this._fin(q, saut ? .9 : 2); if (hier && this.pose) this._arrivee(q, x, z); if (!q.n) return this._debut(q, x, z, h, kind, k, saut ? .6 : !kind && k < .36 ? 1 : 0); return this._trait(q, x, z, h, kind, k, 0); }
    const dX = dx / d, dZ = dz / d; if (q.m > 1 && q.a * dX + q.b * dZ < .5 || kind !== q.kind) { if (Math.hypot(q.X - q.x, q.Z - q.z) > .05) this._point(q, q.X, q.Z, q.h, q.kind, q.k, 0); q.tx = q.X; q.tz = q.Z; q.c = 0; q.m = 1; }   // conversion : la trace va jusqu'à l'angle et repart de là
    q.U = q.X; q.V = q.Z; q.X = x; q.Z = z; const L = TIRE[kind], ex = x - q.tx, ez = z - q.tz, e = Math.hypot(ex, ez), l = e - L;
    if (l > 0) { const a = ex / e, b = ez / e; if (q.m > 1) q.c += (clamp((q.a * b - q.b * a) / Math.max(l, .2), -.3, .3) - q.c) * (1 - Math.exp(-l / 4)); q.a = a; q.b = b; q.m = 2; q.tx += a * l; q.tz += b * l; const o = q.c * L * L / 2, X = q.tx + b * o, Z = q.tz - a * o; if (Math.hypot(X - q.x, Z - q.z) > .3) this._point(q, X, Z, h, kind, k, brk); }
    else if (q.m < 2) { q.a = dX; q.b = dZ; q.m = 2; }
    this._tete(q, dX, dZ);
  }
  // En attendant la suite : du dernier point jusque sous les pieds. Ce bout provisoire (germe + 1000 : sans trou de bâton) vit hors du journal, dans les quatre dernières places ;
  // quand il change, _poser redessine ce qu'il couvrait. t : son cadre, et sa demi-largeur
  _tete(q, dX, dZ) {
    const n = q.n > 1, X = n ? (q.u + q.x) / 2 : q.x, Z = n ? (q.v + q.z) / 2 : q.z, l = Math.hypot(q.X - X, q.Z - Z), f = Math.max(q.f, smooth(0, 2, q.s + l)), d = q.d * .3, e = q.kind ? .3 : .8, ex = q.X + dX * e, ez = q.Z + dZ * e, t = q.t, m = this.nr; q.maj++; q.l = l; if (l < .01) { q.l = 0; return; }
    this.nr = this.capR - 4 + q.i * 2; this._rec(X, Z, n ? q.x : (X + q.X) / 2, n ? q.z : (Z + q.Z) / 2, q.X, q.Z, q.s, l, q.kind, q.k, q.k, q.g + 1000, q.f, f, q.d, d); this._rec(q.X, q.Z, q.X + dX * e / 2, q.Z + dZ * e / 2, ex, ez, q.s + l, e, q.kind, q.k, q.k, q.g + 1000, f, 0, d, 0); this.nr = m;   // les skis de travers : la trace se referme sous les pieds
    t[0] = Math.min(X, q.x, q.X, ex); t[1] = Math.min(Z, q.z, q.Z, ez); t[2] = Math.max(X, q.x, q.X, ex); t[3] = Math.max(Z, q.z, q.Z, ez); t[4] = .85 + 1.4 * Math.abs(q.d);
  }
  // Une fenêtre à jour : on rend la neige d'avant sous les bouts provisoires qui ont bougé, on ajoute les tronçons nouveaux, puis les bouts provisoires d'aujourd'hui. Les mipmaps attendent le dernier dessin
  _poser(w, full, tetes) {
    const T = w.rt.texture, B = w.b, P = this.pts, u = this.tm.uniforms, A = this.plumes, a = A[0], b = A[1], n = this.nr; let da = tetes && (full || a.maj !== w.v[0]), db = tetes && (full || b.maj !== w.v[1]); u.uWin.value = w.off; u.uTexel.value = w.tex; u.uAsp.value = w.asp; this.pass.geometry = this.tg; T.generateMipmaps = false;
    if (full) { this._draw(null, w.rt, 0, this.pass, true); B.fill(0); } else if (da !== db && B[2] > B[0] && B[6] > B[4] && B[0] < B[6] && B[4] < B[2] && B[1] < B[7] && B[5] < B[3]) da = db = true;
    for (let i = 0; i < 2; i++) if (i ? db : da) { const o = i * 4, x0 = B[o], z0 = B[o + 1], x1 = B[o + 2], z1 = B[o + 3]; if (!(x1 > x0)) continue; const k = 1 / w.tex, L = w.rt.width, px = clamp(Math.floor((x0 - w.off.x) * k), 0, L), pz = clamp(Math.floor((z0 - w.off.y) * k), 0, L), pw = clamp(Math.ceil((x1 - w.off.x) * k), 0, L) - px, ph = clamp(Math.ceil((z1 - w.off.y) * k), 0, L) - pz; B[o + 2] = B[o] = 0; if (pw < 1 || ph < 1) continue;
      w.rt.scissor.set(px, pz, pw, ph); w.rt.scissorTest = true; this._draw(null, w.rt, 0, this.pass, true); let r0 = -1, r1 = 0;
      for (let j = 0; j <= w.done; j++) { let ok = false; if (j < w.done) { const e = j * 16, m = 1.7, X = P[e], Z = P[e + 1], U = P[e + 4], V = P[e + 5]; ok = Math.min(X, U) - m < x1 && Math.max(X, U) + m > x0 && Math.min(Z, V) - m < z1 && Math.max(Z, V) + m > z0; } if (ok) { if (r0 < 0) r0 = j; r1 = j + 1; } else if (r0 >= 0 && (j - r1 > 12 || j === w.done)) { this._lot(w, r0, r1 - r0); r0 = -1; } }
      w.rt.scissorTest = false; w.rt.scissor.set(0, 0, w.rt.width, w.rt.height); }
    if (n > w.done) this._lot(w, w.done, n - w.done); w.done = n;
    for (let i = 0; i < 2; i++) if (i ? db : da) { const q = A[i], o = i * 4, t = q.t; w.v[i] = q.maj; if (q.l) { const m = t[4] + w.tex * 3; B[o] = t[0] - m; B[o + 1] = t[1] - m; B[o + 2] = t[2] + m; B[o + 3] = t[3] + m; this._lot(w, this.capR - 4 + i * 2, 2); } }
    T.generateMipmaps = true; this._lot(w, 0, 0); this.pass.geometry = this.tri;
  }
  _lot(w, i, n) { this.tm.uniforms.uFirst.value = i; this.tg.instanceCount = n; this._draw(this.tm, w.rt); }
  _point(q, x, z, h, kind, k, brk) {
    const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz) || 1e-3, dX = dx / d, dZ = dz / d, mx = (q.x + x) / 2, mz = (q.z + z) / 2, sh = Math.sin(q.h) + Math.sin(h), ch = Math.cos(q.h) + Math.cos(h), f = smooth(0, 2, q.s + d); if (brk && d > 1.2) k *= .5;   // un petit saut : le ski marque moins, sans que le trait se coupe
    let o = kind ? clamp((sh * dZ + ch * dX) / Math.max(.3, Math.hypot(sh, ch)), -1, 1) : 0; if (kind) { const t = -Math.sign(q.c) * Math.min(.30, Math.abs(q.c) * 1.7) * smooth(.42, .9, k), w = Math.sign(Math.abs(t) > Math.abs(o) ? t : o) || 1; o = w * Math.min(.85, Math.max(Math.abs(o), Math.abs(t))); }   // une courbe appuyée élargit la trace, même sans déraper
    if (q.n > 1) { const ax = (q.u + q.x) / 2, az = (q.v + q.z) / 2, e = Math.hypot(q.x - q.u, q.z - q.v) || 1, eX = (q.x - q.u) / e, eZ = (q.z - q.v) / e;
      if (kind !== q.kind) { this._bout(q, ax, az, (ax + q.x) / 2, (az + q.z) / 2, q.x, q.z, q.f, k, q.d); q.n = 1; }
      else if (eX * dX + eZ * dZ < .5) { // demi-tour : les deux branches se croisent, les skis ont piétiné l'angle
        const F = q.f, B = .45; this._bout(q, ax, az, q.x, q.z, q.x + eX * B, q.z + eZ * B, 0, k, 0); if (!kind) this._rec(q.x - eX * 1.15, q.z - eZ * 1.15, q.x, q.z, q.x + eX * 1.15, q.z + eZ * 1.15, -1.15, 2.3, 4, k, k, q.g + q.s % 31, F, F, Math.atan2(eX * dZ - eZ * dX, eX * dX + eZ * dZ), Math.atan2(eX * dZ - eZ * dX, eX * dX + eZ * dZ));
        this._bout(q, q.x - dX * B, q.z - dZ * B, q.x, q.z, mx, mz, F, k, o); }
      else this._bout(q, ax, az, q.x, q.z, mx, mz, f, k, o); }
    if (q.n === 1) { q.kind = kind; q.d = o; this._bout(q, q.x, q.z, (q.x + mx) / 2, (q.z + mz) / 2, mx, mz, f, k, o); }
    q.u = q.x; q.v = q.z; q.x = x; q.z = z; q.h = h; q.n = 2;
  }
  // L'itinéraire est une ligne brisée : on en arrondit les angles
  _lisse(s) { let x = 0, z = 0, dx = 0, dz = 0; for (let i = -4; i <= 4; i++) { const p = this.world.onRoute(Math.max(0, s + i * .7)); x += p.x / 9; z += p.z / 9; dx += p.dx / 9; dz += p.dz / 9; } return { x, z, dx, dz }; }
  // Skieur posé en pleine montée sans y avoir marché : la trace par laquelle il serait venu
  _arrivee(q, x, z) {
    const w = this.world, r = w.nearRoute(x, z), S = r.s; if (S < 2.5) return; const o = this._lisse(S), b = Math.sin(S * .11) * .9, N = Math.min(60, Math.floor(S / .7) - 1); let A = 0, B = 0, F = 0;
    for (let j = N; j > 0; j--) { const a = S - j * .7, p = this._lisse(a), e = smooth(Math.min(18, N), 0, j), t0 = Math.sin(a * .11) * .9, t = t0 - b * e, X = p.x - p.dz * t + (x - o.x) * e, Z = p.z + p.dx * t + (z - o.z) * e, C = p.x - p.dz * t0, D = p.z + p.dx * t0, f = Math.hypot(X - C, Z - D) < .5 ? 1 : 0;   // tant qu'il met ses skis dans la trace d'hier, la sienne la remplace
      if (j < N && F + f > 0) this._rec(A, B, (A + C) / 2, (B + D) / 2, C, D, 0, .7, 3, 1, 1, 0, F, f, .5, .5); A = C; B = D; F = f;
      if (q.n) this._trait(q, X, Z, 0, 0, .55, 0); else this._debut(q, X, Z, 0, 0, .55, S < 40 ? 1 : 0); } this._trait(q, x, z, 0, 0, .55, 0);
  }
  // Neige vierge, sauf ce qu'ont laissé la voiture venue de la route, et celui qui en est descendu
  _vierge() {
    this.up = this.nr = this.nu = 0; this.vu.set(this.world.start.x, this.world.start.z); for (const w of this.wins) this._clear(w); for (const q of this.plumes) { q.n = q.nd = q.k = q.m = q.l = 0; q.maj++; }
    const { x: cx, z: cz, yaw } = garee(this.world), fx = Math.cos(yaw), fz = -Math.sin(yaw);
    for (const e of [-1, 1]) { let ax = 0, az = 0, bx = 0, bz = 0, l = 0; for (let j = 0; j < 30; j++) { // deux ornières, qui suivent le chemin vers la route et se perdent
        const t = -1.35 + j * 1.1, a = yaw + .0012 * Math.max(0, t - 2) ** 1.25, x = cx + Math.cos(a) * t + Math.sin(a) * e * .69 + .03 * Math.sin(t * .9 + e), z = cz - Math.sin(a) * t + Math.cos(a) * e * .69, k = 1 - smooth(14, 30, t); if (j > 1) { const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = (bx + x) / 2, nz = (bz + z) / 2, d = Math.hypot(nx - mx, nz - mz); this._rec(mx, mz, bx, bz, nx, nz, l, d, 5, .55, .55, 7 + e, j === 2 ? 0 : k, k); l += d; } ax = bx; az = bz; bx = x; bz = z; } }
    // Une seule marche : la portière, le coffre, puis le départ de la trace, où l'on chausse
    const c = this._lisse(1.5), P = [[cx + fx * .35 + fz * 1.12, cz + fz * .35 - fx * 1.12], [cx - fx * 1.2 + fz * 1.15, cz - fz * 1.2 - fx * 1.15], [cx - fx * 2.35 + fz * .5, cz - fz * 2.35 - fx * .5], [(cx - fx * 2.35) * .5 + c.x * .5 + .35, (cz - fz * 2.35) * .5 + c.z * .5 - .3], [c.x - c.dx * .55, c.z - c.dz * .55]];
    let n = 0, rest = .2; for (let i = 0; i < P.length - 1; i++) { const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)], at = (u, q) => .5 * (2 * p1[q] + (p2[q] - p0[q]) * u + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * u * u + (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * u * u * u); let X = p1[0], Z = p1[1];
      for (let v = 1; v <= 60; v++) { const x = at(v / 60, 0), z = at(v / 60, 1), d = Math.hypot(x - X, z - Z); rest -= d; if (rest < 0 && d) { rest = .66 + .13 * (hash(n, 5) - .5); const h = Math.atan2(x - X, -(z - Z)) + (n & 1 ? -.13 : .13) + .16 * (hash(n, 17) - .5), w = .05 * (hash(n, 3) - .5); this._pas(x + Math.cos(h) * w, z + Math.sin(h) * w, h, .62 + .38 * hash(n, 23), n & 1); n++; } X = x; Z = z; } }
    const h = Math.atan2(c.dx, -c.dz); for (const [a, b, r, k] of [[-.42, -.22, -.25, .8], [-.18, .30, .35, .7], [.12, -.30, -.1, .55]]) this._pas(c.x + c.dx * a - c.dz * b, c.z + c.dz * a + c.dx * b, h + r, k, b > 0);
    { const a = P[2]; for (const [u, v, r] of [[.05, .42, 2.5], [-.35, .10, 1.5]]) this._pas(a[0] - fz * v + fx * u, a[1] + fx * v + fz * u, Math.atan2(fx, -fz) + r - 1.5, .6, v > .2); }   // devant le coffre, il a sorti les skis
  }

  _tracks(log, game, x, z) {
    if (log.n < this.up) this._vierge(); const J = this.plumes[0], Q = this.plumes[1], D = log.data, p = game.player; this.pose = Math.hypot(p.x - this.vu.x, p.z - this.vu.y) > 2.4; this.vu.set(p.x, p.z);   // d'une image à l'autre on ne fait pas 2 u : le skieur vient d'être posé là
    for (let i = this.up; i < log.n; i++) { const o = i * 6, b = D[o + 5]; let X = D[o], Z = D[o + 1]; if (D[o + 4] < .36 && D[o + 4]) { const m = Math.min(4, i, log.n - 1 - i); let c = 1; for (let j = 1; j <= m; j++) for (let e = -j; e <= j; e += 2 * j) if (D[o + e * 6 + 4] === D[o + 4]) { X += D[o + e * 6]; Z += D[o + e * 6 + 1]; c++; } X /= c; Z /= c; }   // trace d'hier : angles arrondis
      this._trait(b % 1 > .1 ? Q : J, X, Z, D[o + 2], D[o + 3], D[o + 4], b >= .5 ? 1 : 0, i & 1); } this.up = log.n;
    if (Q.n && !game.papi) this._fin(Q, 2);
    if (J.k < .36 && this.pose && p.mode === 'skins' && game.phase === 'climb') { if (J.n) this._fin(J, 2); this._arrivee(J, p.x, p.z); }
    if (this.nr > this.nu) { this._upload(this.tP, Math.floor(this.nu * 4 / PTW), Math.floor((this.nr * 4 - 1) / PTW) + 1); this.nu = this.nr; } if (J.maj + Q.maj !== this.nv) { this.nv = J.maj + Q.maj; this._upload(this.tP, this.pts.length / PTW / 4 - 1, this.pts.length / PTW / 4); }
    this.tick++;
    for (let i = 0; i < 3; i++) {
      const w = this.wins[i]; let full = false;
      if (i < 2) { const s = SNAP[i], ox = Math.round((x - w.size / 2) / s) * s, oz = Math.round((z - w.size / 2) / s) * s; if (Math.max(Math.abs(ox - w.off.x), Math.abs(oz - w.off.y)) > s * 1.01) { w.off.x = ox; w.off.y = oz; if (w.done) full = true; w.done = 0; } }
      if (full || !(this.tick % w.every) && (this.nr > w.done || i < 2 && (J.maj !== w.v[0] || Q.maj !== w.v[1]))) this._poser(w, full, i < 2);
    }
  }

  update(dt, game, camera) {
    const p = game.player, c = camera.position, d = Math.hypot(p.x - c.x, p.z - c.z), k = d < 40 ? .5 * Math.min(1, (40 - d) / 15) : 0, x = c.x + (p.x - c.x) * k, z = c.z + (p.z - c.z) * k, u = this.uniforms;
    this._place(x, z); u.uFreeze.value = freezingLevel(game.clock); u.uElapsed.value = Math.max(0, (game.clock - CLOCK0) / CLOCK_RATE);
    this._sectors(camera); this._snow(); this._shadows(game.clock); this._tracks(game.tracks, game, x, z);
  }
  reset(game) {
    this._upload(this.tA, 0, SNOW.h); this._upload(this.tB, 0, SNOW.h); this.snow.dirty.length = 0; this._vierge(); this._shadows(game.clock);
  }

  // Test : évalue le GLSL du terrain en des points [x, z, ...] -> [hauteur, relèvement, eff, bruit fin, ...]
  probe(xz) {
    const n = xz.length / 2, w = 64, h = Math.ceil(n / w), a = new Float32Array(w * h * 4); for (let i = 0; i < n; i++) { a[i * 4] = xz[i * 2]; a[i * 4 + 1] = xz[i * 2 + 1]; }
    const t = new THREE.DataTexture(a, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; const o = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const m = new THREE.ShaderMaterial({ vertexShader: QUAD, uniforms: { uStrip: this.strip, ...this.H, tQ: val(t) }, depthTest: false, blending: THREE.NoBlending, fragmentShader: `${this.glsl}\nuniform highp sampler2D tQ; void main(){ vec2 p=texelFetch(tQ,ivec2(gl_FragCoord.xy),0).xy; float n=detailAt(p); gl_FragColor=vec4(groundH(p),liftH(p),effOf(depthAt(p),n),n); }` });
    this._draw(m, o); const r = new Float32Array(w * h * 4); this.r.readRenderTargetPixels(o, 0, 0, w, h, r); t.dispose(); o.dispose(); m.dispose(); return r.subarray(0, n * 4);
  }
}
TerrainView.C = new THREE.Color();
