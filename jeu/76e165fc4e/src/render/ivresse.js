// La descente au génépi : la dernière passe de l'image vue par quelqu'un qui a bu un coup, et la caméra qui tangue à peine.
// À jeun, rien de tout cela n'est dessiné ni lu : la passe normale sert telle quelle. Tout est lent (moins d'un demi-battement par seconde), rien ne clignote.
import * as THREE from 'three';
import { smooth } from '../core/noise.js';
import { LEGER } from '../core/ecran.js';

const TAU = Math.PI * 2, onde = (t, T, d = 0) => .5 + .5 * Math.sin(TAU * (t / T + d)), doux = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');   // doux : l'appareil demande moins de mouvement, l'image ne tangue plus et ne se dédouble qu'un peu
export const ivre = (g) => (g.film ? 0 : g.ivresse || 0);                         // le film est tourné par quelqu'un d'autre, qui est à jeun
// Vagues communes : écart des deux images (elles se séparent, puis se recollent), mise au point perdue puis reprise. t = temps de jeu
const ecart = (t) => .10 + .90 * smooth(.35, .98, onde(t, 6.4)), flou = (t) => smooth(.50, .97, onde(t, 9.1, .18));

// Greffe sur la dernière passe : l'endroit où l'on lit l'image ondule, et on la lit deux fois, nette et floue.
// Les mélanges se font sur des couleurs tassées (à peu près ce que voit l'oeil) : en lumière linéaire, la neige au soleil effacerait le skieur
const TETE = /* glsl */`uniform vec4 uIv; uniform vec3 uEc; uniform sampler2D tFlou;   // uIv : ivresse, temps, mise au point perdue, format de l'image ; uEc : demi-écart des deux images, part de la houle
float libre(vec2 u){ vec2 d=(u-vec2(.5,.42))/vec2(.31,.38); return smoothstep(.45,1.35,length(d)); }                         // 0 devant les skis, où la neige doit rester lisible ; 1 tout autour
vec2 bord(vec2 u){ return smoothstep(0.,.08,min(u,1.-u)); }                                                                    // rien ne bouge au ras du cadre : on ne lit jamais hors de l'image
vec2 houle(vec2 u){ float t=uIv.y, x=u.x*uIv.w; return bord(u)*uEc.z*uIv.x*(.35+.65*libre(u))*vec2(1./uIv.w,1.)*vec2(.0105*sin(u.y*5.3+t*1.15)+.0055*sin(u.y*11.+x*3.+t*-1.7),.0085*sin(x*4.1-t*1.3)+.0045*sin(x*8.7+u.y*4.+t*1.9)); }
vec3 tasse(vec3 c){ return sqrt(c/(1.+max(c.r,max(c.g,c.b)))); }
vec3 vue(vec2 u, float f){ u=clamp(u,.001,.999); vec3 c=tasse(texture2D(tCol,u).rgb);
  #ifndef SOBRE
  c=mix(c,tasse(texture2D(tFlou,u).rgb),f);
  #endif
  return c; }
vec3 voir(vec2 u){ float l=libre(vUv), I=uIv.x, k=mix(.28,.46,l), f=clamp(I*(.42*l*l+uIv.z*mix(.34,.60,l)),0.,1.);               // k : force de la seconde image, qui reste pâle devant les skis ; f : flou, aux bords toujours un peu, partout par moments
  vec2 e=2.*uEc.xy*bord(vUv)*mix(.5,1.,l); vec3 c=mix(vue(u-e*k,f),vue(u+e*(1.-k),f),k);
  #ifdef SOBRE
  c=mix(c,tasse(texture2D(tFlou,u).rgb),f);
  #endif
  c*=c; float m=max(c.r,max(c.g,c.b)); c/=max(1.-m,.02); m/=max(1.-m,.02);
  return c*mix(vec3(1.),vec3(1.05,1.005,.915),I*smoothstep(.15,1.4,m)); }
`;
const COUTURES = [['void main(){', TETE + 'void main(){'], ['clamp(vUv+', 'clamp(vUv+houle(vUv)+'], ['texture2D(tCol,uv).rgb', 'voir(uv)']];
// L'image floue : un quart de la taille, puis un huitième et retour, bien lisse. px : demi-point de la source
const RED = 'uniform sampler2D t; uniform vec2 px; varying vec2 vUv; vec3 s(float x, float y){ return min(texture2D(t,vUv+vec2(x,y)*px).rgb,vec3(24.)); } void main(){ gl_FragColor=vec4((s(-2.,-2.)+s(2.,-2.)+s(-2.,2.)+s(2.,2.))*.25,1.); }';
const AGR = 'uniform sampler2D t; uniform vec2 px; varying vec2 vUv; vec3 s(float x, float y){ return texture2D(t,vUv+vec2(x,y)*px).rgb; } void main(){ gl_FragColor=vec4((s(-2.,0.)+s(2.,0.)+s(0.,2.)+s(0.,-2.)+2.*(s(-1.,1.)+s(1.,1.)+s(1.,-1.)+s(-1.,-1.)))/12.,1.); }';

export class Ivresse {
  // fabrique(source, uniforms, options) : celle de Post, dont on partage les réglages. Refait avec elle après une panne de la carte
  constructor(fabrique, source, u, o) {
    let s = source; for (const [a, b] of COUTURES) { if (!s.includes(a)) { console.warn('vision ivre : dernière passe méconnaissable (' + a + ')'); this.mat = null; return; } s = s.replace(a, b); }
    const v = (x) => ({ value: x }), c = () => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false }); this.f = [c(), c(), c()]; this.red = fabrique(RED, { t: v(null), px: v(new THREE.Vector2()) }); this.agr = fabrique(AGR, { t: v(null), px: v(new THREE.Vector2()) });
    this.u = { ...u, uIv: v([0, 0, 0, 1.78]), uEc: v([0, 0, 1]), tFlou: v(this.f[2].texture) }; this.mat = fabrique(s, this.u, { ...o, defines: LEGER ? { SOBRE: 1 } : {} }); this.neuf = true;
  }
  flouter(dessine) {
    const s = this.u.tCol.value, W = s.image.width, H = s.image.height, [a, b, c] = this.f, w = Math.max(2, W >> 2), h = Math.max(2, H >> 2); if (a.width !== w || a.height !== h) { a.setSize(w, h); c.setSize(w, h); b.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); }
    const pas = (m, t, d) => { m.uniforms.t.value = t; m.uniforms.px.value.set(.5 / t.image.width, .5 / t.image.height); dessine(m, d); }; pas(this.red, s, a); pas(this.red, a.texture, b); pas(this.agr, b.texture, c);
  }
  // Matière de la dernière passe pour cette image. dessine(matière, cible) : celle de Post
  passe(g, normale, dessine) {
    if (!this.mat) return normale; if (this.neuf) { this.neuf = false; this.flouter(dessine); dessine(this.mat); }     // traduite d'avance, pendant le chargement : la première gorgée ne doit rien coûter
    const I = ivre(g); if (I < .004) return normale; this.flouter(dessine); const t = g.time, m = doux?.matches ? .5 : 1, e = I * ecart(t) * m, A = this.u.uAsp.value;
    const a = this.u.uIv.value; a[0] = I; a[1] = t % 7200; a[2] = flou(t); a[3] = A; const c = this.u.uEc.value; c[0] = .016 * e / Math.max(1, A / 1.78); c[1] = .0055 * e * Math.sin(t * .31); c[2] = m < 1 ? .15 : 1; return this.mat;
  }
}
// Caméra : un roulis lent de deux degrés et demi au plus, un champ qui respire, et un rien plus serré pendant qu'il boit. Rend le facteur du champ
export function tanguer(cam, g) {
  const I = ivre(g), b = g.film ? 0 : g.player.boire || 0, k = b ? 1 - .08 * smooth(.3, 1.3, b) * (1 - smooth(2.45, 3, b)) : 1; if (!I || doux?.matches) return k; const t = g.time; cam.rotateZ(I * (.034 * Math.sin(t * .66 + .4) + .009 * Math.sin(t * 1.53))); return k * (1 + I * .022 * Math.sin(t * .52));
}
// Son : part des aigus que gardent les oreilles (1 : tout)
export const sourdine = (g) => { const I = ivre(g); return I ? Math.pow(.10, I * (.12 + .88 * smooth(.45, .95, onde(g.time, 9.1, .10)))) : 1; };
