// Touffes d'herbe en volume autour de la caméra : elles percent la neige mince, cassent le bord des plaques et donnent
// sa hauteur au pré vu en rasant. Semis fixe dans le monde, par pavés ; chaque pavé ne garde que ce que la neige découvre.
// La couleur est celle du sol (HERBE, terrain-glsl.js), si bien qu'au loin les touffes rentrent dans le pré sans se voir.
import * as THREE from 'three';
import { atmosUniforms, ATMOS_GLSL } from './atmosphere.js';
import { HERBE } from './terrain-glsl.js';
import { SNOW } from '../core/constants.js';
import { DETAIL_AMP, DETAIL_CELL, DETAIL_N } from '../sim/snow.js';
import { clamp, hash2, mulberry } from '../core/noise.js';
import { LEGER } from '../core/ecran.js';

const PAVE = 12, CASE = .3, M = PAVE / CASE, CAP = M * M, COTE = LEGER ? 7 : 9, LOIN = LEGER ? 30 : 42, PRES = LEGER ? 9 : 14;   // côté d'un pavé, écart entre deux touffes, pavés par côté, portée, distance où les brins se plient
const BRINS = LEGER ? [8, 4] : [11, 5], TOUR = 150, f = (v) => { const s = String(+v); return /[.e]/.test(s) ? s : s + '.'; };   // brins par touffe (près, loin) ; images entre deux relevés d'un pavé
const VERT = /* glsl */`
${ATMOS_GLSL}
uniform highp sampler2D tDetail; uniform highp sampler2DArray tShade; uniform float uPx;   // uPx : taille d'un pixel à 1 u
attribute vec4 iA, iB; varying vec3 vC;                                                      // iA : pied, rang ; iB : pente (x, z), neige au pied, taille
${HERBE}
void main(){
  vec3 B=iA.xyz; float d=distance(B,uCam), r=iA.w, k=position.x, t=position.y;
  float s=iB.w*smoothstep(0.,.10,mix(1.,.30,smoothstep(${LEGER ? '7.' : '12.'},${f(LOIN - 6)},d))-r)*smoothstep(${f(LOIN)},${f(LOIN - 12)},d)*smoothstep(.085,.015,iB.z); if(k>${f(BRINS[1] - .5)}) s*=smoothstep(${f(PRES - 1)},${f(PRES - 6)},d);
  if(s<.02){ gl_Position=vec4(2.,2.,2.,1.); vC=vec3(0.); return; }
  vec4 h=fract(sin(vec4(12.9,78.2,37.7,94.7)*(r*61.3+k*1.713+fract(B.x*.173)*7.))*vec4(43758.5,24634.6,35412.3,51731.8)), q=fract(h*vec4(17.3,31.7,23.1,41.9));
  vec2 g=iB.xy; float st=length(g); vec2 D=st>.03?-g/st:vec2(.8,.6); vec3 N=normalize(vec3(-g.x,1.,-g.y)), T=normalize(vec3(D.x,dot(g,D),D.y)), S=cross(N,T);   // N : pente, T : vers l'aval
  // Chaque brin : couché vers l'aval, en éventail, plié par son poids ; quelques-uns restent dressés
  float a=(h.x+h.y-1.)*2.1+.7*sin(r*91.+B.z), e=mix(.12,.95,h.z*h.z)*(k<1.?1.35:1.), L=s*mix(.10,.30,h.w)*(k<1.?1.25:1.), ca=cos(a);
  vec3 F=T*ca+S*sin(a), P=B+(S*(q.x-.5)*.15+T*(q.y-.5)*.12)*s+(F*cos(e)*t+N*sin(e)*t*(1.45-.75*t))*L, W=normalize(cross(F*cos(e)+N*sin(e)*(1.45-1.5*t),uCam-P));
  float w=max(mix(.0028,.0056,q.z)*s,uPx*d*.42)*(1.-.75*t); P+=W*w*position.z;
  // Même couleur que le sol, plus claire vers la pointe, trempée au pied quand la neige est tout près
  vec2 p=B.xz; vec3 n=textureLod(tDetail,vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*${f(.37 / (DETAIL_CELL * DETAIL_N))},0.).gba; vec4 sh=textureLod(tShade,vec3((p-vec2(${f(SNOW.x0)},${f(SNOW.z0)}))/${f(1024 * SNOW.cell)},0.),0.);
  float so=atmosSun(B)*sh.r; if(so>.02) so*=castShadow(B+N*.1,N); vec3 c=herbe(.18+.80*t,.02+1.1*q.w,clamp(.60+1.1*n.y+.9*n.z+.5*(fract(r*37.3)-.5),0.,1.),smoothstep(.02,.45,n.x-n.z*.6)*.7,smoothstep(-.07,.01,iB.z)*(1.-t));
  c*=atmosLumiere(normalize(N+.35*W*position.z+.25*F),max(0.,.35+.65*dot(N,uSunDir)),so,mix(1.,sh.${LEGER ? 'g' : 'a'},.85)*mix(.60,1.12,t));
  vC=atmosApply(c,P); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
const FRAG = 'varying vec3 vC; void main(){ gl_FragColor=vec4(vC,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';

export class TouffesView {
  constructor(ctx) {
    this.ctx = ctx; this.hf = ctx.world.hf; this.snow = ctx.snow; this.group = new THREE.Group(); this.group.name = 'touffes'; ctx.scene.add(this.group);
    // Le semis : un seul pavé de places tirées au sort, rangées par rang ; le pavé lointain ne dessine que les premiers rangs
    const r = mulberry(4211), o = Array.from({ length: CAP }, (_, i) => [i, r()]).sort((a, b) => a[1] - b[1]); this.ou = new Float32Array(CAP * 2); o.forEach(([i], k) => { this.ou[k * 2] = (i % M + .08 + .84 * r()) * CASE; this.ou[k * 2 + 1] = (Math.floor(i / M) + .08 + .84 * r()) * CASE; });
    this.uniforms = { ...atmosUniforms, tDetail: { value: null }, tShade: { value: null }, uPx: { value: .001 } };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
    const base = BRINS.map((n, l) => { const P = [], I = [], Q = l ? [[0, -1], [0, 1], [1, 0]] : [[0, -1], [0, 1], [.5, -1], [.5, 1], [1, 0]]; for (let k = 0; k < n; k++) { const b = P.length / 3; for (const [t, c] of Q) P.push(k, t, c); I.push(...(l ? [0, 1, 2] : [0, 1, 2, 2, 1, 3, 2, 3, 4]).map((i) => b + i)); } return [new THREE.Float32BufferAttribute(P, 3), new THREE.Uint16BufferAttribute(I, 1)]; });
    this.paves = Array.from({ length: COTE * COTE }, () => {
      const A = new Float32Array(CAP * 4), B = new Float32Array(CAP * 4), a = new THREE.InstancedBufferAttribute(A, 4), b = new THREE.InstancedBufferAttribute(B, 4); a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
      const g = base.map(([p, i]) => { const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', p); q.setAttribute('iA', a); q.setAttribute('iB', b); q.setIndex(i); q.instanceCount = 0; return q; }), m = new THREE.Mesh(g[0], this.mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; m.renderOrder = -90; this.group.add(m);
      return { i: 1e9, j: 1e9, n: 0, su: false, vu: -1e9, A, B, a, b, g, m, S: new Float32Array(CAP * 4), r: { start: 0, count: 0 }, box: new THREE.Box3() };   // S : hauteur, pente (x, z) et bruit fin de chaque place, une fois pour toutes
    });
    this.o = {}; this.F = new THREE.Frustum(); this.V = new THREE.Matrix4(); this.D = new THREE.Vector3(); this.tick = 0;
  }
  // Relevé d'un pavé : qui dépasse de la neige, en ce moment
  _releve(p) {
    const { snow, hf, o, ou } = this, W = SNOW.w, H = SNOW.h, C = SNOW.cell, x0 = p.i * PAVE, z0 = p.j * PAVE; p.vu = this.tick; p.n = 0; p.m.visible = false;
    const i0 = Math.max(0, Math.floor((x0 - SNOW.x0) / C) - 1), j0 = Math.max(0, Math.floor((z0 - SNOW.z0) / C) - 1), i1 = Math.min(W - 1, i0 + PAVE / C + 2), j1 = Math.min(H - 1, j0 + PAVE / C + 2); let min = 9; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) min = Math.min(min, snow.depth[j * W + i]); if (min > .26 || i0 > W - 8 || j0 > H - 8) return;
    const S = p.S; if (!p.su) { p.su = true; for (let k = 0; k < CAP; k++) { const x = x0 + ou[k * 2], z = z0 + ou[k * 2 + 1]; hf.sample(x, z, o); S[k * 4] = o.y; S[k * 4 + 1] = o.gx; S[k * 4 + 2] = o.gz; S[k * 4 + 3] = snow.detailAt(x, z) - .5; } }
    const st = this.st, A = p.A, B = p.B; let n = 0, lo = 1e9, hi = -1e9; for (let k = 0; k < CAP; k++) {
      const x = x0 + ou[k * 2], z = z0 + ou[k * 2 + 1], u = (x - SNOW.x0) / C - .5, v = (z - SNOW.z0) / C - .5, d = snow._bil(snow.depth, u, v), e = d + S[k * 4 + 3] * DETAIL_AMP * clamp(1.6 - d * 2.2, .15, 1) - .04; if (e > .085) continue;
      const c = (Math.round(v) * W + Math.round(u)) * 4, bas = Math.hypot(S[k * 4 + 1], S[k * 4 + 2]); if (snow.texB[c + 3] > 128 || st[c] > 92 || st[c + 1] > 176 || bas > 1.1) continue;    // ni sur la roche, ni dans le lit du ruisseau, ni sur les parois
      const h = hash2(p.i * 131 + k, p.j, 77), y = S[k * 4] + Math.min(1.1, d * .45) - .012; A[n * 4] = x; A[n * 4 + 1] = y; A[n * 4 + 2] = z; A[n * 4 + 3] = k / CAP; B[n * 4] = S[k * 4 + 1]; B[n * 4 + 1] = S[k * 4 + 2]; B[n * 4 + 2] = e; B[n * 4 + 3] = (.72 + .75 * h * h + (h > .97 ? .3 : 0)) * (1 - .8 * S[k * 4 + 3]); n++; lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    p.n = n; if (!n) return; p.r.count = n * 4; p.a.updateRanges[0] = p.b.updateRanges[0] = p.r; p.a.needsUpdate = p.b.needsUpdate = true; p.box.min.set(x0 - .3, lo - .1, z0 - .3); p.box.max.set(x0 + PAVE + .3, hi + .4, z0 + PAVE + .3);
  }
  update(dt, game, cam) {
    const T = this.ctx.terrain, c = cam.position, u = this.uniforms; if (!T) return; u.tDetail.value = T.uniforms.tDetail.value; u.tShade.value = T.uniforms.tShade.value; this.st = T.uniforms.tStat.value.image.data; this.tick++;
    u.uPx.value = 2 * Math.tan(cam.fov * Math.PI / 360) / this.ctx.renderer.domElement.height; cam.updateMatrixWorld(); const F = this.F.setFromProjectionMatrix(this.V.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    // Pavés en tore autour de la caméra : celui qu'elle quitte resservira devant elle. Un relevé par image, deux après un saut ; d'abord ce qui est devant et près
    const I = Math.floor(c.x / PAVE) - (COTE >> 1), J = Math.floor(c.z / PAVE) - (COTE >> 1); cam.getWorldDirection(this.D); let b0 = null, b1 = null, w0 = 0;
    for (let s = 0; s < COTE * COTE; s++) { const p = this.paves[s], a = s % COTE, b = (s / COTE) | 0, i = I + ((a - I) % COTE + COTE) % COTE, j = J + ((b - J) % COTE + COTE) % COTE;
      if (p.i !== i || p.j !== j) { p.i = i; p.j = j; p.su = false; p.n = 0; p.vu = -1e9; p.m.visible = false; }
      const dx = Math.max(0, i * PAVE - c.x, c.x - (i + 1) * PAVE), dz = Math.max(0, j * PAVE - c.z, c.z - (j + 1) * PAVE), d = p.d = Math.hypot(dx, dz), dos = ((i + .5) * PAVE - c.x) * this.D.x + ((j + .5) * PAVE - c.z) * this.D.z < -8, w = p.vu < 0 ? 1e6 - d - (dos ? 99 : 0) : this.tick - p.vu > TOUR && d < LOIN ? this.tick - p.vu : 0; if (w > w0) { w0 = w; b1 = b0; b0 = p; }
    }
    if (b0) this._releve(b0); if (b1 && b1.vu < 0) this._releve(b1);
    for (const p of this.paves) { const on = p.n > 0 && p.d < LOIN && F.intersectsBox(p.box); p.m.visible = on; if (!on) continue; const l = p.d < PRES ? 0 : 1, g = p.g[l], x = clamp((p.d - (LEGER ? 7 : 12)) / (LOIN - 18)), part = 1 - .7 * x * x * (3 - 2 * x); let n = p.n; if (part < 1) { let a = 0, b = p.n; while (a < b) { const m = (a + b) >> 1; if (p.A[m * 4 + 3] < part) a = m + 1; else b = m; } n = a; } p.m.geometry = g; g.instanceCount = n; }
  }
  reset() { for (const p of this.paves) p.vu = -1e9; }
}
