// La descente au génépi : la dernière passe de l'image vue par quelqu'un qui a bu un coup, et la caméra qui tangue à peine.
// À jeun, rien de tout cela n'est dessiné ni lu : la passe normale sert telle quelle. Tout est lent (moins d'un demi-battement par seconde), rien ne clignote.
import { smooth } from '../core/noise.js';
import { LEGER } from '../core/ecran.js';

const TAU = Math.PI * 2, onde = (t, T, d = 0) => .5 + .5 * Math.sin(TAU * (t / T + d));
export const ivre = (g) => (g.film ? 0 : g.ivresse || 0);                         // le film est tourné par quelqu'un d'autre, qui est à jeun
// Vagues communes : écart des deux images (elles se séparent, puis se recollent), mise au point perdue puis reprise. t = temps de jeu
const ecart = (t) => .14 + .86 * smooth(.28, .97, onde(t, 6.4)), flou = (t) => smooth(.50, .97, onde(t, 9.1, .18));

// Greffe sur la dernière passe : l'endroit où l'on lit l'image ondule, et on la lit deux fois
const TETE = /* glsl */`uniform vec4 uIv; uniform vec2 uEc;   // uIv : ivresse, temps, mise au point perdue, format de l'image ; uEc : demi-écart des deux images
float libre(vec2 u){ vec2 d=(u-vec2(.5,.42))/vec2(.31,.38); return smoothstep(.45,1.35,length(d)); }                         // 0 devant les skis, où la neige doit rester lisible ; 1 tout autour
vec2 houle(vec2 u){ float t=uIv.y, x=u.x*uIv.w; return uIv.x*(.35+.65*libre(u))*vec2(1./uIv.w,1.)*vec2(.0105*sin(u.y*5.3+t*1.15)+.0055*sin(u.y*11.+x*3.+t*-1.7),.0085*sin(x*4.1-t*1.3)+.0045*sin(x*8.7+u.y*4.+t*1.9)); }
vec3 lu(vec2 p){ vec3 c=texture2D(tCol,clamp(p,.001,.999)).rgb; return c/(1.+max(c.r,max(c.g,c.b))); }                        // couleurs tassées avant le mélange : la neige au soleil n'efface plus le skieur
vec3 voir(vec2 u){ float l=libre(vUv), I=uIv.x; vec2 d=min(vUv,1.-vUv); u=.5+(u-.5)*(1.-.036*I);                              // un rien resserrée : on ne lit jamais hors de l'image
  vec2 e=uEc*mix(.46,1.,l)*mix(.25,1.,smoothstep(0.,.06,min(d.x,d.y))), r=e*.42*l+(vUv-.5)*l*I*(.006+.014*uIv.z);             // e : écart des deux images ; r : étalement des bords, au grain, sans copies en escalier
  float k=mix(.29,.46,l);                                                                                                    // devant les skis, une image l'emporte : on ne se perd pas de vue
  #ifdef SOBRE
  float q=h(gl_FragCoord.xy)-.5; vec3 c=mix(lu(u-e+r*q),lu(u+e-r*q),k);
  #else
  vec3 a=vec3(0.), z=vec3(0.); for(int i=0;i<3;i++){ float q=(float(i)+h(gl_FragCoord.xy+float(i)*17.3))/3.-.5; a+=lu(u-e+r*q); z+=lu(u+e+r*q); } vec3 c=mix(a,z,k)/3.;
  #endif
  c/=max(1.-max(c.r,max(c.g,c.b)),.004);
  vec3 b=texture2D(tBloom,u).rgb; float m=max(c.r,max(c.g,c.b)); c=mix(c,b,I*clamp(.62*l*l+uIv.z*mix(.30,.62,l),0.,.85));      // bords flous, et tout le reste par moments
  return c*mix(vec3(1.),vec3(1.05,1.005,.915),I*smoothstep(.15,1.4,m)); }
`;
const COUTURES = [['void main(){', TETE + 'void main(){'], ['clamp(vUv+', 'clamp(vUv+houle(vUv)+'], ['texture2D(tCol,uv).rgb', 'voir(uv)']];

export class Ivresse {
  // fabrique(source, uniforms, options) : celle de Post, dont on partage les réglages. Refait avec elle après une panne de la carte
  constructor(fabrique, source, u, o) {
    let s = source; for (const [a, b] of COUTURES) { if (!s.includes(a)) { console.warn('vision ivre : dernière passe méconnaissable (' + a + ')'); this.mat = null; return; } s = s.replace(a, b); }
    this.u = { ...u, uIv: { value: [0, 0, 0, 1.78] }, uEc: { value: [0, 0] } }; this.mat = fabrique(s, this.u, { ...o, defines: LEGER ? { SOBRE: 1 } : {} }); this.neuf = true;
  }
  // Matière de la dernière passe pour cette image
  passe(g, normale, dessine) {
    if (!this.mat) return normale; if (this.neuf) { this.neuf = false; dessine(this.mat); }     // traduite d'avance, pendant le chargement : la première gorgée ne doit rien coûter
    const I = ivre(g); if (I < .004) return normale; const t = g.time, e = I * ecart(t), A = this.u.uAsp.value;
    const a = this.u.uIv.value; a[0] = I; a[1] = t % 7200; a[2] = flou(t); a[3] = A; const c = this.u.uEc.value; c[0] = .0195 * e / Math.max(1, A / 1.78); c[1] = .0060 * e * Math.sin(t * .31); return this.mat;
  }
}
// Caméra : un roulis lent de deux degrés et demi au plus, et un champ qui respire. Rend le facteur du champ
export function tanguer(cam, g) {
  const I = ivre(g); if (!I) return 1; const t = g.time; cam.rotateZ(I * (.034 * Math.sin(t * .66 + .4) + .009 * Math.sin(t * 1.53))); return 1 + I * .022 * Math.sin(t * .52);
}
// Son : part des aigus que gardent les oreilles (1 : tout)
export const sourdine = (g) => { const I = ivre(g); return I ? Math.pow(.10, I * (.12 + .88 * smooth(.45, .95, onde(g.time, 9.1, .10)))) : 1; };
