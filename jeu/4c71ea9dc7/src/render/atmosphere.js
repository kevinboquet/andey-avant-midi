// Atmosphère commune à tous les matériaux : couche de nuages (densité par altitude, intégrée analytiquement),
// voile, ciel, soleil filtré par la couche. Tout le monde l'utilise, sinon les objets se détachent du brouillard.
// Le relief des nuages (clouds.js) remplace à l'écran cette couche moyenne : mêmes altitudes, même couleur moyenne.
import * as THREE from 'three';
import { CLOUD, toY } from '../core/constants.js';
import { sunDir } from '../sim/snow.js';
import { clamp, lerp, smooth, table } from '../core/noise.js';
import { shadowUniforms, SHADOW_GLSL } from './shadows.js';

// Réglage commun de la lumière sur les matières : neige, arbres, rochers, objets, skieurs, volutes. Une seule source, sinon deux neiges voisines n'ont pas la même couleur.
// soleil, ciel : poids du soleil et du ciel bleu (l'oeil s'est fait au plein soleil). blancs : part de la teinte du soleil ou des nuages que l'oeil efface sur ce qu'ils éclairent.
// Sous la couche, haut et bas : clarté reçue d'en haut et d'en bas, en parts du gris des nuages ; cote : surcroît du côté du soleil. Dans le nuage la lumière vient de partout
export const LUMIERE = { soleil: .88, ciel: .54, blancs: .42, haut: 1.40, bas: .72, cote: .5, hautNuage: 1.30, basNuage: 1.12, coteNuage: .10 };
const H0 = toY(CLOUD.top), V3 = () => ({ value: new THREE.Color() }), VOILE = 300;   // VOILE : hauteur (u) sur laquelle le voile au-dessus des nuages se divise par e
export const atmosUniforms = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: V3(), uSolCol: V3(), uAmbUp: V3(), uAmbDn: V3(), uCote: { value: new THREE.Vector2() },   // lumière sur les matières : voir atmosLumiere
  uZenith: V3(), uHorizon: V3(), uCloudCol: V3(),                                          // ciel et brouillard vus de la caméra
  uCielZ: V3(), uCielH: V3(), uGris: V3(), uNappe: V3(),                                   // vrai ciel au-dessus, lumière sous la couche, dessus de la nappe
  uFogY: { value: new THREE.Vector4(toY(CLOUD.base), toY(CLOUD.dense0), toY(CLOUD.dense1), toY(CLOUD.top)) },
  uFogB: { value: new THREE.Vector3(.00045, .14, .00011) }, uDans: { value: 0 }, uTime: { value: 0 }, uTrou: { value: new THREE.Vector3() }, uCam: { value: new THREE.Vector3() }, ...shadowUniforms,
};
// Pas de quantification du tampon de la scène (R11G11B10 : 6 bits de mantisse, 5 pour le bleu). La carte tronque au lieu d'arrondir : qui relit
// ce tampon ajoute un demi-pas, sinon l'image s'assombrit et jaunit d'un niveau
export const PAS_GLSL = 'vec3 pasHdr(vec3 c){ return exp2(floor(log2(max(c,1e-6)))-vec3(6.,6.,5.)); }';
export const ATMOS_GLSL = /* glsl */`
uniform vec3 uSunDir, uSunCol, uSolCol, uAmbUp, uAmbDn, uZenith, uHorizon, uCloudCol, uCielZ, uCielH, uGris, uNappe, uFogB, uCam, uTrou; uniform vec4 uFogY; uniform vec2 uCote; uniform float uTime, uDans;
float atmosBeta(float y){ return y<uFogY.x?uFogB.x : y<uFogY.y?mix(uFogB.x,uFogB.y,(y-uFogY.x)/(uFogY.y-uFogY.x)) : y<uFogY.z?uFogB.y : y<uFogY.w?mix(uFogB.y,uFogB.z,(y-uFogY.z)/(uFogY.w-uFogY.z)) : uFogB.z; }
// Primitive de la densité de la seule couche de nuages
float atmosF(float y){
  float a=clamp(y,uFogY.x,uFogY.y)-uFogY.x, b=clamp(y,uFogY.y,uFogY.z)-uFogY.y, c=clamp(y,uFogY.z,uFogY.w)-uFogY.z;
  float la=uFogY.y-uFogY.x, lc=uFogY.w-uFogY.z;
  return uFogB.y*(a*a/(2.*la)+b+c-c*c/(2.*lc)); }
// À moins de quelques mètres de l'oeil le nuage ne se voit pas encore : le premier plan garde ses noirs, puis tout tombe vite (à 15 m, rien n'a changé)
float atmosPres(float d){ return 1.-exp(-d*d*.0125); }
float atmosCloudDepth(vec3 a, vec3 b){ float d=distance(a,b), dy=b.y-a.y; if(abs(dy)<.05) return max(0.,atmosBeta(.5*(a.y+b.y))-(a.y<uFogY.x?uFogB.x:uFogB.z))*d*atmosPres(d); return abs(atmosF(b.y)-atmosF(a.y))/abs(dy)*d*atmosPres(d); }
// Trouées de la couche au point (x, z) de son dessus : 0..1, dérive lente. Mêmes valeurs en JS (trouee)
float atmosTrouee(vec2 q){ vec2 a=q*.047+uTime*vec2(.031,.011), b=a.yx*.31+vec2(.6,2.1); a+=1.5*sin(b*1.7)+.7*sin(a.yx*1.3+vec2(1.7,.4)); float n=sin(a.x)*sin(a.y*1.1); a=a*2.3+1.7; a+=.6*sin(a.yx); return .5+.28*n+.13*sin(a.x)*sin(a.y)+.13*sin(b.x)*sin(b.y); }
// Part du soleil direct qui atteint p à travers la couche. uTrou : x = déchirure (fin de matinée), y = percée, z = inégalité du dessus
float atmosSun(vec3 p){
  float t=(atmosF(1e4)-atmosF(p.y))/max(uSunDir.y,.12); t*=1.-.80*uTrou.y; if(t<.002) return 1.; if(t>15.&&uTrou.x<=0.) return 0.;
  float n=atmosTrouee(p.xz+uSunDir.xz*(max(uFogY.z-p.y,0.)/max(uSunDir.y,.12)));
  t*=1.+uTrou.z*(1.-2.*n); return mix(exp(-t),1.,uTrou.x>0.?smoothstep(1.02-uTrou.x,1.24-uTrou.x,n)*.9:0.); }
${SHADOW_GLSL}
// Ciel sans soleil. z, h : couleurs au zénith et à l'horizon
vec3 atmosDome(vec3 d, vec3 z, vec3 h){ return mix(h,z,1.-exp(-max(d.y,0.)*4.2)); }
// Disque d'un demi-degré, brûlé ; auréole en 1/angle² qui tombe vite, puis un voile large et faible
vec3 atmosSoleil(vec3 d){ float s=max(dot(d,uSunDir),0.), a=1.-s; return uSunCol*(smoothstep(.999972,.999986,s)*90.+exp(-a*9.)*(.00007/(a+.00004)+.032)); }
vec3 atmosSky(vec3 d){ return atmosDome(d,uZenith,uHorizon)+atmosSoleil(d)*smoothstep(uFogY.z,uFogY.w+6.,uCam.y); }
// Ciel vrai, au-dessus de la couche : bleu profond, bande laiteuse à l'horizon, plus clair du côté du soleil
vec3 atmosCiel(vec3 d){ float h=max(d.y,0.), m=dot(d,uSunDir), a=max(m,0.); vec3 c=mix(uCielH,uCielZ*vec3(1.1,1.02,.86),1.-exp(-h*8.6)); c=mix(c,uCielH*vec3(1.02,1.03,1.05),.50*exp(-h*17.)); a*=a; a*=a; c=max(mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.30),0.); return c*(.70+.16*m*m+.08*m)+uSunCol*.030*a*a+atmosSoleil(d); }
${PAS_GLSL}
// Trame d'un pas avant l'écriture : pas de paliers dans les grands aplats. h : bruit 0..1
vec3 atmosTrame(vec3 c, float h){
#ifdef TONE_MAPPING
  return c;       // ?post=0 : on écrit droit dans le canvas, déjà tramé
#else
  return c+(h-.5)*pasHdr(c);
#endif
}
// Facteur d'une ombre qui multiplie la scène : même trame, sinon la troncature jaunit la neige tout autour
vec3 atmosTrameMul(vec3 k, float h){ return k+h*vec3(.011,.011,.022); }
// ---- Lumière reçue par une matière, à multiplier par son albédo. Poids et balance des blancs sont déjà dans les uniformes (LUMIERE) : n'en ajouter aucun ailleurs ----
// uSunCol, elle, est la couleur du soleil dans l'air : ciel, nuages, brume. Jamais sur une matière
vec3 atmosAmbient(vec3 n){ return mix(uAmbDn,uAmbUp,n.y*.5+.5)*(1.+dot(n.xz,uCote)); }     // ciel et sol autour ; sous les nuages, un peu plus clair du côté du soleil
vec3 atmosDirect(float s){ return uSolCol*s; }                                             // soleil de face. s : part qui arrive (atmosSun x ombre du relief x castShadow)
vec3 atmosLumiere(vec3 n, float nl, float s, float ao){ return uSolCol*(s*nl)+atmosAmbient(n)*ao; }     // nl : cosinus avec le soleil, adouci ou non par la matière
// Voile d'air entre la caméra et p : bleuté et plus épais vers le bas au-dessus des nuages, gris et humide dessous
vec3 atmosVoile(vec3 col, vec3 v, float d, float py){
  float lo=min(py,uCam.y), hi=max(py,uCam.y), under=hi<=uFogY.x?1.:lo>=uFogY.x?0.:(uFogY.x-lo)/max(hi-lo,1e-3), a=max(lo-uFogY.w,0.)/${VOILE}., x=max(max(hi-uFogY.w,0.)/${VOILE}.-a,1e-3);
  float t=d*mix(uFogB.z*exp(-a)*(1.-exp(-x))/x,uFogB.x,under), g=dot(v,uSunDir), m=max(g,0.); m*=m; m*=m;
  return mix(uHorizon*mix(.90+.16*g*g+.10*g,1.,under)+uSunCol*(m*m*.07+m*.03),col,exp(-t*mix(vec3(.62,1.,1.6),vec3(1.),under))); }
// Couleur du brouillard moyen, vu dans la direction v
// uDans : 1 quand l'oeil est dans le nuage ; la lumière y vient de partout, un peu plus d'en haut
float atmosDans(vec3 v){ return 1.+uDans*(.36+.18*v.y+.06*dot(v.xz,uSunDir.xz)); }
vec3 atmosBrume(vec3 v){ float m=max(dot(v,uSunDir),0.); m*=m; return uCloudCol*atmosDans(v)+uSunCol*.10*m*m*m*smoothstep(uFogY.z,uFogY.w,uCam.y); }
vec3 atmosApply(vec3 col, vec3 p){ float d=distance(p,uCam); vec3 v=(p-uCam)/max(d,1e-3); float t=atmosCloudDepth(uCam,p);
  if(t<14.) col=atmosVoile(col,v,d,p.y); return t<1e-4?col:mix(atmosBrume(v),col,exp(-t)); }
`;
// Pour les matériaux intégrés de three (Lambert, Standard...) : remplace le brouillard standard par atmosApply.
export function patchAtmos(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev && prev.call(mat, sh, r); Object.assign(sh.uniforms, atmosUniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAtmosP;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 aw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\naw=instanceMatrix*aw;\n#endif\nvAtmosP=(modelMatrix*aw).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAtmosP;\n' + ATMOS_GLSL)
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb=atmosApply(gl_FragColor.rgb,vAtmosP);\n#include <tonemapping_fragment>');
  };
  mat.customProgramCacheKey = () => 'atmos' + (mat.userData.key || ''); return mat;
}

// Couleurs selon le sinus de la hauteur du soleil : [y, r, g, b]
const SOLEIL = [[0, 1.0, .52, .24], [.10, 1.50, .95, .50], [.20, 2.16, 1.52, .84], [.31, 2.60, 2.04, 1.34], [.42, 2.70, 2.38, 1.88], [.54, 2.74, 2.60, 2.34], [.65, 2.78, 2.70, 2.54]];
const ZENITH = [[0, .030, .070, .18], [.20, .036, .125, .38], [.35, .038, .150, .50], [.60, .044, .180, .58]];
const HORIZON = [[0, .42, .40, .44], [.20, .64, .74, .90], [.35, .58, .78, 1.04], [.60, .56, .80, 1.10]];
const GRIS = [[7 * 3600, .258, .288, .338], [7.5 * 3600, .361, .386, .424], [8.2 * 3600, .463, .488, .528], [9.5 * 3600, .590, .612, .645], [11 * 3600, .665, .685, .712]];   // lumière sous la couche, selon l'heure
const T = [0, 1, 2].map((i) => new Map([SOLEIL, ZENITH, HORIZON, GRIS].map((t) => [t, t.map((l) => [l[0], l[i + 1]])])));
const teinte = (c, t, x) => c.setRGB(table(T[0].get(t), x), table(T[1].get(t), x), table(T[2].get(t), x));

const lumi = (c) => c.r * .2126 + c.g * .7152 + c.b * .0722, blanc = (c, k) => { const l = lumi(c); return c.setRGB(lerp(c.r, l, k), lerp(c.g, l, k), lerp(c.b, l, k)); };
const mix = (o, a, b, k) => o.copy(a).lerp(b, k), jour = (y) => Math.exp(-.075 * Math.max(0, atmosUniforms.uFogY.value.w - 5 - y));   // jour : lumière qui reste à l'altitude y dans la couche
export const prim = (f, y) => { const a = clamp(y, f.x, f.y) - f.x, b = clamp(y, f.y, f.z) - f.y, c = clamp(y, f.z, f.w) - f.z; return a * a / (2 * (f.y - f.x)) + b + c - c * c / (2 * (f.w - f.z)); };

export class Atmosphere {
  constructor(scene) {
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); scene.add(this.sun, this.sun.target, this.hemi); this.sun.layers.enable(1); this.hemi.layers.enable(1);
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: atmosUniforms,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 vD;\n${ATMOS_GLSL}\nvoid main(){ vec3 d=normalize(vD); float t=0.; if(uCam.y<uFogY.w){ vec3 e=d; if(uCam.y<uFogY.z) e.y=max(e.y,.004); t=atmosCloudDepth(uCam,uCam+e*4e6); } gl_FragColor=vec4(atmosTrame(mix(atmosBrume(d),atmosCiel(d),exp(-t)),fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m); this.sky.frustumCulled = false; this.sky.renderOrder = -60;   // après le relief : seul le ciel visible est calculé (profondeur 1, la plus lointaine)
    scene.add(this.sky);
    this.t = -1; this.percee = 0; this.pos = new THREE.Vector3(); this.a = new THREE.Color(); this.b = new THREE.Color();
  }
  trouee(x, z) { // même calcul qu'atmosTrouee
    const t = atmosUniforms.uTime.value, S = Math.sin; let a = x * .047 + t * .031, b = z * .047 + t * .011; const c = b * .31 + .6, d = a * .31 + 2.1, a1 = a + 1.5 * S(c * 1.7) + .7 * S(b * 1.3 + 1.7), b1 = b + 1.5 * S(d * 1.7) + .7 * S(a * 1.3 + .4), n = S(a1) * S(b1 * 1.1);
    a = a1 * 2.3 + 1.7; b = b1 * 2.3 + 1.7; return .5 + .28 * n + .13 * S(a + .6 * S(b)) * S(b + .6 * S(a)) + .13 * S(c) * S(d);
  }
  // Part du soleil direct qui atteint l'altitude y (même calcul qu'atmosSun, inégalités moyennées). Couche déchirée : la plus belle trouée des environs.
  sunAt(y) {
    const u = atmosUniforms, f = u.uFogY.value;
    return Math.max(Math.exp(-u.uFogB.value.y * (prim(f, 1e4) - prim(f, y)) * (1 - .8 * this.percee) / Math.max(u.uSunDir.value.y, .12)), y < f.w ? this.proche : 0);
  }
  update(clock, cam, focusY, time) {
    const u = atmosUniforms, f = u.uFogY.value, s = sunDir(clock, this.s || (this.s = {})), L = u.uSunDir.value.set(s.x, s.y, s.z).normalize(), y = cam.position.y, c0 = this.a, c1 = this.b;
    let dt = this.t < 0 ? 9 : time - this.t; this.t = time; if (dt < 0 || dt > .5 || this.pos.distanceToSquared(cam.position) > 900) dt = 9; this.pos.copy(cam.position); u.uCam.value.copy(cam.position); u.uTime.value = time % 3600;
    // Fin de matinée : la couche s'amincit et se troue
    const tear = smooth(10.1 * 3600, 11.5 * 3600, clock); u.uTrou.value.set(tear * .8, this.percee, .55); u.uFogB.value.y = .14 * (1 - .8 * (this.clear || 0)) * (1 - .35 * tear);
    this.proche = 0; if (tear > 0) { const l = 1 / Math.max(s.y, .12), k = Math.max(f.z - focusY, 0) * l; for (let i = 0; i < 9; i++) this.proche = Math.max(this.proche, .9 * smooth(1.02 - u.uTrou.value.x, 1.24 - u.uTrou.value.x, this.trouee(cam.position.x + s.x * k + (i % 3 - 1) * 22, cam.position.z + s.z * k + ((i / 3 | 0) - 1) * 22))); }
    // Percée : près du dessus, la dernière volute s'écarte d'un coup et le soleil éclate
    this.percee = dt > 1 ? (y > H0 - 6 ? 1 : 0) : clamp(this.percee + (y > H0 - 6.5 ? dt / 1.1 : y < H0 - 12 ? -dt / 5 : 0)); u.uTrou.value.y = this.percee * this.percee * (3 - 2 * this.percee);
    f.w = H0 - 5 * u.uTrou.value.y;
    teinte(u.uSunCol.value, SOLEIL, s.y); teinte(u.uCielZ.value, ZENITH, s.y); teinte(u.uCielH.value, HORIZON, s.y); teinte(u.uGris.value, GRIS, clock);
    // Dessus de la nappe éclairé à plat ; dans la couche, la lumière baisse avec l'épaisseur au-dessus de soi
    const S = u.uSunCol.value, Z = u.uCielZ.value, H = u.uCielH.value, nap = clamp(s.y * .45 + .12) * .58, bl = clamp(s.y * .45 + .12) * .42 * (S.r * .25 + S.g * .65 + S.b * .1); u.uNappe.value.setRGB(S.r * nap + bl + H.r * .42 + Z.r * .5, S.g * nap + bl + H.g * .42 + Z.g * .5, S.b * nap + bl + H.b * .42 + Z.b * .5);      // le nuage brasse la lumière : il perd près de la moitié de l'or du soleil, à clarté égale
    const above = smooth(f.z + 4, f.w + 4, y); u.uDans.value = smooth(f.x, f.y, y) * (1 - smooth(f.z, f.w, y));
    mix(u.uCloudCol.value, u.uGris.value, u.uNappe.value, jour(y)); mix(u.uZenith.value, u.uGris.value, Z, above); mix(u.uHorizon.value, u.uGris.value, H, above);
    // Lumière sur les matières : grise dessous, venue de partout dans le nuage, blanche en approchant du soleil, bleue au-dessus
    const K = LUMIERE, fa = Math.max(smooth(f.w - 9, f.w + 7, focusY), u.uTrou.value.y * smooth(f.z - 4, f.w - 6, focusY)), dn = smooth(f.x, f.y, focusY); mix(c0, u.uGris.value, u.uNappe.value, jour(focusY)); blanc(c0, K.blancs); c1.setRGB(Z.r * 2.4 + H.r * .30, Z.g * 1.75 + H.g * .30, Z.b * 1.22 + H.b * .33).multiplyScalar(K.ciel);
    u.uAmbUp.value.copy(c0).multiplyScalar(lerp(K.haut, K.hautNuage, dn)).lerp(c1, fa); u.uAmbDn.value.copy(c0).multiplyScalar(lerp(K.bas, K.basNuage, dn)).lerp(c1.setRGB(.36, .42, .53).multiplyScalar(K.ciel), fa);
    const co = lerp(K.cote, K.coteNuage, dn) * (1 - fa) / (Math.hypot(L.x, L.z) || 1); u.uCote.value.set(L.x * co, L.z * co);
    u.uSolCol.value.copy(S); blanc(u.uSolCol.value, K.blancs).multiplyScalar(K.soleil * Math.sqrt(2 / lumi(S)));     // l'oeil s'habitue : un soleil bas éclaire moins qu'à midi, mais pas en proportion
    this.sun.color.copy(u.uSolCol.value); this.sun.intensity = 1.1 * this.sunAt(focusY); this.sun.position.copy(cam.position).addScaledVector(L, 80); this.sun.target.position.copy(cam.position);
    this.hemi.color.copy(u.uAmbUp.value); this.hemi.groundColor.copy(u.uAmbDn.value); this.hemi.intensity = 2.6; this.sky.position.copy(cam.position);
  }
}
