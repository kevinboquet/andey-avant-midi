// Chaîne de rendu : scène opaque en HDR (anticrénelée) -> nuages (clouds.pass) -> effets transparents (calque FX) -> halo -> objectif, étalonnage.
// Toutes les couleurs restent linéaires et non bornées jusqu'à la dernière passe, seule à faire le rendu des tons.
import * as THREE from 'three';
import { atmosUniforms, PAS_GLSL } from './atmosphere.js';
import { lerp } from '../core/noise.js';
import { LEGER } from '../core/ecran.js';
import { Ivresse } from './ivresse.js';

export const FX = 1;                                        // calque des effets transparents, dessinés après les nuages, sans tampon de profondeur
export const depthUniforms = { tDepth: { value: null }, uRes: { value: new THREE.Vector4(1, 1, 1, 1) }, uNF: { value: new THREE.Vector2(.15, 60000) } };
export const DEPTH_GLSL = /* glsl */`
uniform highp sampler2D tDepth; uniform vec4 uRes; uniform vec2 uNF;   // uRes : taille, 1/taille
float linZ(float z){ return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x)); }     // profondeur du tampon -> distance le long de l'axe de la caméra
float sceneZ(vec2 frag){ return linZ(texelFetch(tDepth,ivec2(frag),0).r); }
// Effets du calque FX : 0 derrière le décor, fondu sur w mètres devant lui
float softZ(float w){ return clamp((sceneZ(gl_FragCoord.xy)-linZ(gl_FragCoord.z))/w,0.,1.); }
`;
const VS = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', LV = LEGER ? 5 : 6;
const DOWN = /* glsl */`uniform sampler2D t; uniform vec2 px; uniform float uFirst; varying vec2 vUv;
vec3 s(float x, float y){ return min(texture2D(t,vUv+vec2(x,y)*px).rgb,vec3(24.)); }
float w(vec3 c){ return uFirst>.5?1./(1.+max(c.r,max(c.g,c.b))):1.; }
void main(){ vec3 a=s(-1.,-1.), b=s(1.,-1.), c=s(-1.,1.), d=s(1.,1.), e=s(0.,0.), f=s(-2.,-2.), g=s(0.,-2.), h=s(2.,-2.), i=s(-2.,0.), j=s(2.,0.), k=s(-2.,2.), l=s(0.,2.), m=s(2.,2.);
  vec3 q0=(a+b+c+d)*.25, q1=(f+g+i+e)*.25, q2=(g+h+e+j)*.25, q3=(i+e+k+l)*.25, q4=(e+j+l+m)*.25; float w0=.5*w(q0), w1=.125*w(q1), w2=.125*w(q2), w3=.125*w(q3), w4=.125*w(q4);
  gl_FragColor=vec4((q0*w0+q1*w1+q2*w2+q3*w3+q4*w4)/(w0+w1+w2+w3+w4),1.); }`;
const UP = /* glsl */`uniform sampler2D t; uniform vec2 px; uniform float uK; varying vec2 vUv;
vec3 s(float x, float y){ return texture2D(t,vUv+vec2(x,y)*px).rgb; }
void main(){ gl_FragColor=vec4((s(0.,0.)*4.+2.*(s(1.,0.)+s(-1.,0.)+s(0.,1.)+s(0.,-1.))+s(1.,1.)+s(-1.,1.)+s(1.,-1.)+s(-1.,-1.))/16.,uK); }`;
// Soleil dans le cadre : ce qu'on en voit vraiment, relevé dans la profondeur autour du disque (une fois par image, au sommet du triangle)
const VS_FINAL = /* glsl */`varying vec2 vUv; flat varying float vSol; uniform highp sampler2D tDepth; uniform vec4 uSol;
void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); vSol=0.; if(uSol.z>0.){ ivec2 n=textureSize(tDepth,0); float v=0., k=0.; for(int i=0;i<25;i++){ vec2 o=vec2(i%5-2,i/5-2); ivec2 p=ivec2(uSol.xy*vec2(n)+o*float(n.y)*.0022); if(p.x>=0&&p.y>=0&&p.x<n.x&&p.y<n.y) v+=step(1.,texelFetch(tDepth,p,0).r); k+=1.; } vSol=v/k*uSol.z; } }`;
const FINAL = /* glsl */`uniform sampler2D tCol, tBloom, tLens; uniform vec4 uSol; uniform vec3 uSolE; flat varying float vSol; uniform float uBloom, uExpo, uGrain, uVig, uT, uAsp; uniform vec3 uGain, uLift; varying vec2 vUv;
// Rendu des tons : droite dans les ombres et la neige à l'ombre, épaule longue et douce pour la neige au soleil.
// Un peu de la courbe suit la luminance, pour garder le bleu des ombres et l'or du matin.
vec3 pied(vec3 x){ return x*x*(1.+.03)/(x+.03); }
vec3 epaule(vec3 x){ return mix(x,1.-.38*exp(-(x-.62)/.38),step(.62,x)); }
vec3 tons(vec3 c){ float l=dot(c,vec3(.2126,.7152,.0722)), m=max(c.r,max(c.g,c.b)); vec3 k=c*(epaule(vec3(m)).x/max(m,1e-4)); return clamp(pied(mix(epaule(c),k,.35*(1.-smoothstep(1.7,4.,m)))),0.,1.); }      // très au-dessus du blanc, la pellicule ne garde plus de teinte
// Soleil dans l'objectif : quatre traits très fins par le diaphragme, plus nets quand une branche ou une arête mord le disque, et un léger voile
float eclat(vec2 d){ float r=length(d), e=0.; for(int i=0;i<4;i++){ float a=.23+float(i)*.7854, l=i%2==0?.034:.021; vec2 u=vec2(cos(a),sin(a)); float s=abs(dot(d,u)), p=dot(d,vec2(-u.y,u.x)), w=.0009+.0019*exp(-s/.012); e+=exp(-p*p/(w*w))*exp(-s/l); } return e*(vSol*(1.-.84*smoothstep(.5,1.,vSol)))*1.7+vSol*(.020*exp(-r*2.6)+.05*exp(-r*11.)); }
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec4 L=texture2D(tLens,vUv); vec2 uv=clamp(vUv+(L.xy*2.-1.)*.06*L.a,vec2(.001),vec2(.999));            // tLens : décalage (rg), blanc laiteux (b), présence (a)
  vec3 c=texture2D(tCol,uv).rgb, b=texture2D(tBloom,uv).rgb; c=mix(c,b,clamp(uBloom+L.a*L.b*.6,0.,1.)); c+=b*L.a*L.b*.25; if(vSol>0.) c+=uSolE*eclat((vUv-uSol.xy)*vec2(uAsp,1.));
  vec2 q=(vUv-.5)*vec2(uAsp,1.); c*=1.-uVig*smoothstep(.25,1.15,length(q));
  c=tons(max(c*uExpo*uGain+uLift,0.)); c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
  float g=h(gl_FragCoord.xy+fract(uT)*91.7)+h(gl_FragCoord.yx*1.13+fract(uT*1.7)*57.3)-1.; c+=g*(uGrain*(1.-.6*dot(c,vec3(.333)))+1./255.);
  gl_FragColor=vec4(c,1.); }`;

const lum = (c) => c.r * .25 + c.g * .65 + c.b * .1;
export class Post {
  constructor(ctx) {
    this.ctx = ctx; const v = (x) => ({ value: x }), one = new THREE.DataTexture(new Uint8Array([128, 128, 0, 0]), 1, 1); one.needsUpdate = true;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))); this.quad.frustumCulled = false; this.stage = new THREE.Scene(); this.stage.matrixWorldAutoUpdate = false; this.stage.add(this.quad);
    const m = (fragmentShader, uniforms, o) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, ...o });
    this.copy = m(PAS_GLSL + 'uniform sampler2D t; varying vec2 vUv; void main(){ vec3 c=texture2D(t,vUv).rgb; gl_FragColor=vec4(c+.5*pasHdr(c),1.); }', { t: v(null) });
    this.down = m(DOWN, { t: v(null), px: v(new THREE.Vector2()), uFirst: v(0) }); this.up = m(UP, { t: v(null), px: v(new THREE.Vector2()), uK: v(.6) }, { blending: THREE.NormalBlending, transparent: true });
    // Réglages lus par la dernière passe : l'atmosphère et le film peuvent les animer
    this.u = { tCol: v(null), tBloom: v(null), tLens: v(one), uBloom: v(.055), uExpo: v(.65), uGrain: v(.010), uVig: v(.16), uT: v(0), uAsp: v(1.78), uGain: v(new THREE.Vector3(1, 1, 1)), uLift: v(new THREE.Vector3()), uSol: v(new THREE.Vector4()), uSolE: atmosUniforms.uSunCol, tDepth: depthUniforms.tDepth }; this.final = m(FINAL, this.u, { vertexShader: VS_FINAL }); this.ivresse = new Ivresse(m, FINAL, this.u, { vertexShader: VS_FINAL }); this.size = new THREE.Vector2();
    this.off = ctx.query?.get('post') === '0'; this.vu = this.choc = this.perce = 0; this.pos = new THREE.Vector3(); this.sol = new THREE.Vector3(); this.o = {};
  }
  _rt(w, h, o) { return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, ...o }); }
  _alloc(w, h) {
    this.w = w; this.h = h; for (const t of [this.main, this.mix, ...(this.lv || [])]) { t?.depthTexture?.dispose(); t?.dispose(); }
    // Tampon anticrénelé en R11G11B10 : moitié moins de mémoire de tuile, donc 1 à 2,5 ms de gagnées sur puce Apple. Le sol et le ciel sont tramés à l'écriture (atmosTrame)
    this.main = this._rt(w, h, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: true, samples: LEGER ? 2 : 4, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); this.mix = this._rt(w, h);
    this.lv = []; for (let i = 1; i <= LV; i++) this.lv.push(this._rt(Math.max(2, w >> i), Math.max(2, h >> i), LEGER ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : {}));   // téléphone : image deux fois moins haute, un niveau de moins pour la même largeur de halo
    depthUniforms.tDepth.value = this.main.depthTexture; depthUniforms.uRes.value.set(w, h, 1 / w, 1 / h); this.u.uAsp.value = w / h;
  }
  resize() { this.ctx.renderer.getDrawingBufferSize(this.size); if (this.size.x !== this.w || this.size.y !== this.h) this._alloc(this.size.x, this.size.y); }
  // Quad plein cadre dans une cible (null = écran), sans effacer. Sert aussi à clouds.js et fx.js
  draw(mat, target) { const r = this.ctx.renderer; this.quad.material = mat; r.setRenderTarget(target); r.render(this.stage, this.cam); }
  // Adaptation de l'oeil : lumière moyenne de la neige devant soi, suivie avec retard. Lente à se refermer, d'où l'éblouissement au sortir des nuages
  _oeil(dt, game) {
    const { camera, world, atmos } = this.ctx, a = atmosUniforms, L = a.uSunDir.value, e = camera.matrixWorld.elements, p = camera.position, k = 1 / (Math.hypot(e[8], e[10]) || 1), amb = lum(a.uAmbUp.value) * lerp(.39, 1.67, a.uTrou.value.y), sol = lum(a.uSolCol.value) * .57;   // sous la couche, la photo s'ouvre d'une demi-valeur : sans soleil, la neige reste la surface la plus claire
    const nap = p.y > a.uFogY.value.w ? lum(a.uNappe.value) * .92 : 0; let m = 0, haut = 0; for (let i = 0; i < 4; i++) { const d = 12 + 26 * i, o = world.hf.sample(p.x - e[8] * k * d, p.z - e[10] * k * d, this.o), v = o.y < a.uFogY.value.w - 6 && nap ? nap : amb + sol * Math.max(0, L.y - L.x * o.gx - L.z * o.gz) / Math.hypot(o.gx, 1, o.gz) * atmos.sunAt(Math.max(o.y, p.y - 2)); m += v / 4; haut = Math.max(haut, v); }
    const vu = .5 * m + .5 * haut, saut = !this.vu || this.pos.distanceToSquared(p) > 900; this.pos.copy(p); this.vu = saut ? vu : this.vu * Math.pow(vu / this.vu, 1 - Math.exp(-dt / (vu > this.vu ? 1.9 : 1.3)));
    // Le soleil qui éclate surprend l'oeil : tout blanchit un instant, puis la pupille se ferme
    this.choc = saut ? 0 : (this.choc + Math.max(0, atmos.percee - this.perce) * 1.6) * Math.exp(-dt / .95); this.perce = atmos.percee;
    this.u.uExpo.value = .65 * Math.pow(1.45 / this.vu, .42) * (1 + .95 * this.choc * this.choc + .25 * this.choc); this.u.uBloom.value = .05 + .20 * this.choc; this.u.uGain.value.set(1 + .03 * this.choc, 1, 1 - .05 * this.choc);
  }
  // Où est le soleil dans l'image (0..1), et s'il perce au-dessus des nuages
  _soleil(camera) {
    const f = atmosUniforms.uFogY.value, s = this.sol.copy(atmosUniforms.uSunDir.value).transformDirection(camera.matrixWorldInverse), z = -s.z; if (z < .2) { this.u.uSol.value.z = 0; return; }
    const e = camera.projectionMatrix.elements, x = .5 + .5 * e[0] * s.x / z, y = .5 + .5 * e[5] * s.y / z, k = Math.min(1, Math.max(0, (camera.position.y - f.z) / (f.w + 6 - f.z))) * Math.min(1, Math.max(0, 1 + 25 * Math.min(x, y, 1 - x, 1 - y))); this.u.uSol.value.set(x, y, k, 0);
  }
  render(dt, game) {
    const { renderer: r, scene, camera, clouds } = this.ctx; if (this.off) { r.setRenderTarget(null); r.render(scene, camera); return; }
    this.resize(); const ac = r.autoClear, mask = camera.layers.mask; this._oeil(dt, game); depthUniforms.uNF.value.set(camera.near, camera.far); this.u.uT.value += dt || .016;
    camera.layers.set(0); r.setRenderTarget(this.main); r.autoClear = false; r.clear(true, true, false); r.render(scene, camera);
    // clouds.pass(entrée, sortie) dessine l'image avec les nuages dans la sortie et renvoie vrai ; sinon simple copie
    if (!clouds?.pass?.(this.main.texture, this.mix, game)) { this.copy.uniforms.t.value = this.main.texture; this.draw(this.copy, this.mix); }
    camera.layers.set(FX); r.setRenderTarget(this.mix); r.render(scene, camera); camera.layers.mask = mask;
    let src = this.mix, w = this.w, h = this.h; for (let i = 0; i < LV; i++) { const u = this.down.uniforms, t = this.lv[i]; u.t.value = src.texture; u.px.value.set(1 / w, 1 / h); u.uFirst.value = i ? 0 : 1; this.draw(this.down, t); src = t; w = t.width; h = t.height; }
    for (let i = LV - 1; i > 0; i--) { const u = this.up.uniforms, t = this.lv[i]; u.t.value = t.texture; u.px.value.set(1 / t.width, 1 / t.height); this.draw(this.up, this.lv[i - 1]); }
    this.u.tCol.value = this.mix.texture; this.u.tBloom.value = this.lv[0].texture; this._soleil(camera); this.draw(this.ivresse.passe(game, this.final, (x, c = null) => this.draw(x, c)), null); r.autoClear = ac;
  }
}
