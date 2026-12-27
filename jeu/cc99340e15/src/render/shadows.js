// Ombres portées du soleil par les objets (arbres, skieur, papi, décor) : trois distances dans une seule texture de
// profondeur. Le relief a ses propres ombres (terrain.js) et ne se dessine pas ici.
// Un objet projette une ombre s'il est passé à add(). Tout shader qui inclut ATMOS_GLSL peut appeler castShadow(p, n).
import * as THREE from 'three';
import { sunDir } from '../sim/snow.js';
import { clamp } from '../core/noise.js';
import { LEGER } from '../core/ecran.js';

export const CAST = 2;                                      // calque des objets vus seulement par le soleil (imposteurs d'ombre)
export const SIZE = LEGER ? 1024 : 2048;                     // côté d'une distance (texels)
const EXT = [13, 62, 270], AHEAD = [0, 34, 170], EVERY = LEGER ? [1, 4, 12] : [1, 2, 7], DEPTH = [60, 170, 620];
export const shadowUniforms = { tCast: { value: null }, uCastM: { value: EXT.map(() => new THREE.Matrix4()) }, uCastOn: { value: 0 } };
export const SHADOW_GLSL = /* glsl */`
uniform highp sampler2DShadow tCast; uniform mat4 uCastM[3]; uniform float uCastOn;
float castTap(vec2 q, float z, float c){ return texture(tCast,vec3((clamp(q,${(1.5 / SIZE).toFixed(6)},${(1 - 1.5 / SIZE).toFixed(6)})+vec2(c,0.))*vec2(${(1 / 3).toFixed(8)},1.),z)); }
float castPcf(vec3 q, float c){ const float e=${(.9 / SIZE).toFixed(7)};   // tente 3x3 en 5 lectures filtrées par la carte
${LEGER ? '  return (castTap(q.xy+vec2(.6*e,.35*e),q.z,c)+castTap(q.xy+vec2(-.6*e,.35*e),q.z,c)+castTap(q.xy+vec2(0.,-.7*e),q.z,c))*(1./3.); }' : `  return .28*castTap(q.xy,q.z,c)+.18*(castTap(q.xy+vec2(e,.4*e),q.z,c)+castTap(q.xy+vec2(-.4*e,e),q.z,c)+castTap(q.xy+vec2(-e,-.4*e),q.z,c)+castTap(q.xy+vec2(.4*e,-e),q.z,c)); }`}
// Part du soleil direct qui atteint p (0 = à l'ombre d'un objet). n : normale géométrique, sert au décalage anti-moirage
float castShadow(vec3 p, vec3 n){
  if(uCastOn<.004) return 1.; float r=1.;
  for(int c=0;c<3;c++){ vec3 q=(uCastM[c]*vec4(p+n*${LEGER ? '(c==0?.035:c==1?.12:.5)' : '(c==0?.02:c==1?.07:.3)'},1.)).xyz; float b=max(abs(q.x-.5),abs(q.y-.5));
    if(b<.492&&q.z<1.){ r=castPcf(q,float(c)); float k=smoothstep(.40,.49,b); if(k>0.){ float far=1.; if(c<2){ vec3 s=(uCastM[c+1]*vec4(p+n*${LEGER ? '(c==0?.12:.5)' : '(c==0?.07:.3)'},1.)).xyz; far=castPcf(s,float(c+1)); } r=mix(r,far,k); } break; } }
  return mix(1.,r,uCastOn); }
`;

export class Shadows {
  constructor(ctx) {
    this.ctx = ctx; this.casters = []; const d = new THREE.DepthTexture(SIZE * 3, SIZE, LEGER ? THREE.UnsignedShortType : THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;   // téléphone : 16 bits (1 cm au pire), le seul format de profondeur que sa carte sait lisser
    this.rt = new THREE.WebGLRenderTarget(SIZE * 3, SIZE, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: d, generateMipmaps: false }); shadowUniforms.tCast.value = d;
    const r = ctx.renderer, o = r.getRenderTarget(); r.setRenderTarget(this.rt); r.clear(true, true, false); r.setRenderTarget(o);   // une carte vide mais valide, même sans soleil
    this.cams = EXT.map((e, i) => { const c = new THREE.OrthographicCamera(-e, e, e, -e, 0, DEPTH[i]); c.layers.set(CAST); return c; });
    this.tick = 0; this.s = {}; this.L = new THREE.Vector3(); this.X = new THREE.Vector3(); this.Y = new THREE.Vector3(); this.c = new THREE.Vector3(); this.f = new THREE.Vector3(); this.B = new THREE.Matrix4(); this.on = 0;
    this.std = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); this.std.colorWrite = false;
  }
  // object : objet à dessiner dans la carte. material : sa version « profondeur » (mêmes déplacements de sommets) ; par défaut MeshDepthMaterial (gère les os).
  // Un objet réservé à l'ombre : object.layers.set(CAST). avant(camera, i) : appelé avant chaque rendu de la distance i (listes d'instances).
  add(object, material = this.std, avant = null) { object.traverse((o) => o.layers.enable(CAST)); this.casters.push({ object, material, avant }); return object; }
  // Force du soleil au sol près du joueur : rien à dessiner sous les nuages
  update(dt, game, camera) {
    const u = shadowUniforms, { renderer: r, scene } = this.ctx, s = sunDir(game.clock, this.s), p = game.player, k = this.ctx.atmos.sunAt ? this.ctx.atmos.sunAt(p.y) : 1; this.on = clamp(k * 3) * clamp((s.y - .03) * 20); u.uCastOn.value = this.casters.length && this.on > .004 ? this.on : 0;   // en deçà, plus aucun shader ne lit la carte : sous les nuages, il ne reste que 1e-20 de soleil et on la dessinait pour rien
    if (!u.uCastOn.value) { this.tick = 0; return; }
    const L = this.L.set(s.x, s.y, s.z).normalize(), X = this.X.set(L.z, 0, -L.x).normalize(), Y = this.Y.crossVectors(L, X); camera.getWorldDirection(this.f); const fh = Math.hypot(this.f.x, this.f.z) || 1;
    const old = r.getRenderTarget(), ac = r.autoClear, swap = this.casters; r.autoClear = false; let bound = false;
    for (let i = 0; i < 3; i++) {
      if (this.tick && (LEGER ? this.tick + i * 2 : this.tick) % EVERY[i]) continue; const cam = this.cams[i], e = EXT[i], t = 2 * e / SIZE, c = this.c.set(p.x + this.f.x / fh * AHEAD[i], p.y, p.z + this.f.z / fh * AHEAD[i]);
      if (i) c.y = Math.max(p.y - e * .5, Math.min(p.y + e * .5, this.ctx.world.hf.height(c.x, c.z)));
      const a = Math.round(c.dot(X) / t) * t, b = Math.round(c.dot(Y) / t) * t, l = c.dot(L) + DEPTH[i] * .5; cam.position.set(0, 0, 0).addScaledVector(X, a).addScaledVector(Y, b).addScaledVector(L, l); cam.quaternion.setFromRotationMatrix(this.B.makeBasis(X, Y, L)); cam.updateMatrixWorld();
      if (!bound) { bound = true; for (const o of swap) if (o.object.isMesh) { o.keep = o.object.material; o.object.material = o.material; } else o.object.traverse((m) => { if (m.isMesh) { m.userData.keep = m.material; m.material = o.material; } }); }
      for (const o of swap) o.avant?.(cam, i);
      this.rt.viewport.set(i * SIZE, 0, SIZE, SIZE); this.rt.scissor.set(i * SIZE, 0, SIZE, SIZE); this.rt.scissorTest = true; r.setRenderTarget(this.rt); r.clear(false, true, false); r.render(scene, cam);
      u.uCastM.value[i].set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    }
    if (bound) for (const o of swap) if (o.object.isMesh) o.object.material = o.keep; else o.object.traverse((m) => { if (m.isMesh) m.material = m.userData.keep; });
    this.tick++; r.setRenderTarget(old); r.autoClear = ac;
  }
}
