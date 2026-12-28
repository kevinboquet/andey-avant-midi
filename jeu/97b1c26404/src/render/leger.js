// Rendu allégé (téléphone) : ce qu'on retire aux grands shaders du sol et des nuages. Tout se fait par retouche du texte, d'un seul endroit ;
// sur ordinateur ces fonctions rendent le shader tel quel. Une retouche qui ne trouve plus son texte le dit dans la console et laisse le shader complet.
import { LEGER } from '../core/ecran.js';
import { NEAR, SNOW } from '../core/constants.js';

export const TILE_L = 704, TRACE_L = 1536;                     // sur téléphone : côté d'une tuile de matière (1024 ailleurs), largeur de la carte des traces lointaines (2048)
const f = (v) => { const s = String(+v); return /[.e]/.test(s) ? s : s + '.'; };
// L : [texte cherché, texte mis à la place, vrai s'il doit s'y trouver]. Un shader n'a pas tous les morceaux : seul un texte absent partout est une erreur
const vus = new Map(), retoucher = (s, L) => { for (const [a, b] of L) { const y = s.includes(a); vus.set(a, vus.get(a) || y); if (y) s = s.split(a).join(b); } return s; };
export const oublis = () => [...vus].filter((e) => !e[1]).map((e) => e[0].slice(0, 80));                 // lu par tools/iphone.mjs

const SOL = [
  // pente du terrain proche : une texture deux fois plus petite que la grille, lue par la courbe exacte
  ['ivec2 k=ivec2(gl_FragCoord.xy), n=NEAR_N-1; float h[9];', `if(uLoin<0.){ gl_FragColor=vec4(sd(tNear,NEAR_O,NEAR_C,NEAR_N,NEAR_O+gl_FragCoord.xy*${f(NEAR.w * NEAR.cell / 1024)}).yz,0.,1.); return; }\n  ivec2 k=ivec2(gl_FragCoord.xy), n=NEAR_N-1; float h[9];`],
  // état de la neige : quatre lectures au lieu de seize, le bruit fin cache les cellules
  ['float kb=smoothstep(.12,.20,FP);', 'float kb=1.;'],
  // plus d'ombre propre sur les vagues de vent (leur relief se lit déjà dans la lumière) ; celle des traces reste, en deux pas
  ['bool ras=jour>.03&&FP<.30&&n0>0.;', 'bool ras=false;'], ['if(ras&&FP<.09){ float h0=rel(t), o=1.; for(int i=0;i<4;i++){ float q=min(dep*1.1/tl,.30)*(i==0?.14:i==1?.36:i==2?.66:1.)', 'if(jour>.03&&n0>0.&&FP<.09){ float h0=rel(t), o=1.; for(int i=0;i<2;i++){ float q=min(dep*1.1/tl,.30)*(i==0?.3:.85)'],
  // scintillement : une seule taille de facette
  ['for(int k=0;k<2;k++){ float c=.009*exp2(l0+float(k));', 'for(int k=0;k<1;k++){ float c=.009*exp2(l0+float(k)); fr=0.;'],
  // cartes lues à un niveau calculé une fois pour toutes (LD), au lieu des dérivées : la carte d'un téléphone lit quatre fois moins vite avec elles
  ['vec2 DX, DY; vec3 PX, PY; float FP, LD;', `#define LG (LD-${f(Math.log2(TILE_L))})\nvec2 DX, DY; vec3 PX, PY; float FP, LD;`],
  ['textureGrad(tG,vec3(uvN*vec2(1.,.75),0.),DX/gd*2.2,DY/gd*2.2)', `textureLod(tG,vec3(uvN*vec2(1.,.75),0.),LG+${f(Math.log2(2.2 * 1024 / (NEAR.w * NEAR.cell)))})`],
  ['textureGrad(tStat,uvN,DX/NEAR_S,DY/NEAR_S)', `textureLod(tStat,uvN,LG+${f(Math.log2(1024 / (NEAR.w * NEAR.cell)))})`],
  ['#define TF(t,u,s,l) textureGrad(t,vec3(u,l),DX/s,DY/s)', '#define TF(t,u,s,l) textureLod(t,vec3(u,l),LG+log2(float(textureSize(t,0).x)/s.x))'],
  [`textureGrad(tShade,vec3((p-NEAR_O)/${f(1024 * SNOW.cell)},0.),DX/${f(1024 * SNOW.cell)},DY/${f(1024 * SNOW.cell)})`, `textureLod(tShade,vec3((p-NEAR_O)/${f(1024 * SNOW.cell)},0.),LG+${f(-Math.log2(SNOW.cell))})`],
  // pas de trace sous ce pixel : une lecture simple, rien d'autre
  ['if(k0>0.){ vec2 e; vec4 b=', 'if(k0>0.&&textureLod(tT0,q0,LG+log2(1024./uWin0.z)).a>0.){ vec2 e; vec4 b='],
  ['vec2 x=DX/S, y=DY/S, e=T/S; vec4 c=textureGrad(t,uv,x,y); s=vec2(0.);', 's=vec2(0.); if(textureLod(t,uv,LG-log2(T)).a<=0.) return vec4(0.); vec2 x=DX/S, y=DY/S, e=T/S; vec4 c=textureGrad(t,uv,x,y);'],
  // matières : une lecture au lieu de deux ou trois. Couleurs et types restent ceux de la physique, on les reconnaît donc pareil
  ['if(zo>0.&&FP<.4){ vec4 a=mr(8.,p,13.,vec2(.8,.6),.13); s+=tH*a.xy*zo*smoothstep(.4,.12,FP)*mix(.62,1.,jour); c=max(a.z,0.)*zo; }', 'if(zo>0.&&FP<.25){ vec4 a=mt(8.,p+VA*13.,13.,vec2(.8,.6),.13); s+=tH*a.xy*zo*smoothstep(.25,.10,FP)*mix(.62,1.,jour); c=max(a.z,0.)*zo; }'],
  ['vec4 a=mr(3.,p,8.3,vec2(.8,.6),.40), b=mt(3.,p,3.1,vec2(.28,.96),.09); s=mix(s,a.xy+b.xy,db);', 'vec4 a=mt(3.,p,8.3,vec2(.8,.6),.40); s=mix(s,a.xy,db);'],
  ['vg=mr(2.,p,13.,WIND,1.);', 'vg=mt(2.,p+(VK>hsh(gl_FragCoord.xy)?VB:VA)*13.,13.,WIND,1.);'],
  ['fac(5.,P,1.6,x,.0022*fp,q); float c=fac(0.,P,7.3,x,.16,q).z;', 'float c=0.;'],
  ['i=floor(l), k=l-i, Z=1.28*exp2(i); vec4 a=tuile(vec3(p/Z,5.),k), b=tuile(vec3(p.yx/(Z*2.)+.31,5.),0.); return vec3(mix(a.xy,b.yx,k)*.0072,mix(a.z,b.z,k)*2.); }', 'i=floor(l+hsh(gl_FragCoord.xy)), Z=1.28*exp2(i); vec4 a=tuile(vec3(p/Z+i*.31,5.),max(l-i,0.)); return vec3(a.xy*.0072,a.z*2.); }'],
  ['vec3 gr=FP<.045?grain(p)', 'vec3 gr=FP<.022?grain(p)'], ['smoothstep(.045,.008,FP)*(.35+', 'smoothstep(.022,.006,FP)*(.35+'],
  // fenêtres de traces de 1024 texels
  ['const float e=1./2048.;', 'const float e=1./1024.;'], ['uWin1.z/2048.', 'uWin1.z/1024.'], ['NEAR_S.x/2048.', `NEAR_S.x/${f(TRACE_L)}`],
  // masque du soleil et du ciel sur deux canaux au lieu de quatre
  ['gl_FragColor=vec4(0.,0.,0.,s/12.);', 'gl_FragColor=vec4(0.,s/12.,0.,1.);'], ['ao=sh.a,', 'ao=sh.g,'], ['ao=mix(1.,sh.a,.8)', 'ao=mix(1.,sh.g,.8)'],
  // nappe des montagnes : un même secteur d'index pour tous, la colonne de départ vient de la matrice
  ['int w=textureSize(tPol,0).x; vP=texelFetch(tPol,ivec2(gl_VertexID%w,gl_VertexID/w),0).xyz;', 'int w=textureSize(tPol,0).x, n=w/24+1; vP=texelFetch(tPol,ivec2((gl_VertexID%n+int(modelMatrix[3].x+.5))%w,gl_VertexID/n),0).xyz;'],
];
export const allegerSol = (s) => (LEGER ? retoucher(s, SOL) : s);

// Nuages : moins de pas, et des pas un peu plus longs près du bord
export const PAS_NUAGES = .62;
const NUAGES = [
  ['for(int k=0;k<6;k++){ t=min(tp+pas,t1); pas*=1.3;', 'for(int k=0;k<4;k++){ t=min(tp+pas*1.35,t1); pas*=1.5;'],
  ['float R=min(ds,230.), k=pow((R+12.)/22.,1./4.)', 'float R=min(ds,230.), k=pow((R+12.)/22.,1./3.)'], ['for(int i=0;i<4;i++){ z*=k;', 'for(int i=0;i<3;i++){ z*=k;'],
  ['float x=16.; for(int i=0;i<3;i++,x*=3.1){', 'float x=22.; for(int i=0;i<2;i++,x*=4.6){'],
  ['for(float i=.5;i<7.;i+=1.){ vec3 p=uCam+v*(R*i/7.); s+=trou(p.xz+Lh*(uFogY.z-p.y)); }', 'for(float i=.5;i<4.;i+=1.){ vec3 p=uCam+v*(R*i/4.); s+=1.75*trou(p.xz+Lh*(uFogY.z-p.y)); }'],
];
export const allegerNuages = (s) => (LEGER ? retoucher(s, NUAGES) : s);

// Arbres au loin : une seule des vues cuites par pixel, tirée au sort là où deux voisines se relaient ; au-dessus de 48 pixels de haut elles se fondent comme sur ordinateur (la trame s'y verrait). Plus de jour entre les aiguilles : ce motif plus fin qu'un pixel perçait des points blancs
const FONDU = 'for(int i=0;i<4;i++){ vec2 s=vec2(i&1,i>>1), g=mix(1.-fr,fr,s); float w=g.x*g.y; if(w<.02) continue; vec2 uv=cell(c0+s,v,q); vec4 e=textureLod(uA,uv,la); e.a*=w; if(e.a<.004+.04*br) continue; a+=vec4(e.rgb*e.a,e.a); b+=textureLod(uB,uv,lb)*e.a; }';
const ARBRES = [['a.a-=.42*nu*(1.-ha);', ''], [FONDU, `if(vS.y<2.){ ${FONDU} }
  else { vec2 uv=cell(c0+step(vec2(ign(gl_FragCoord.xy),ign(gl_FragCoord.yx+7.)),fr),v,q); a=textureLod(uA,uv,la); if(a.a<.02+.03*br) discard; b=textureLod(uB,uv,lb)*a.a; a.rgb*=a.a; }`]];
export const allegerArbres = (s) => (LEGER ? retoucher(s, ARBRES) : s);
