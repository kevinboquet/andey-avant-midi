// GLSL du terrain. Les fonctions de hauteur, d'épaisseur et de bruit fin reproduisent à l'identique
// Heightfield.sample, Snow.surface, Snow.detailAt et Snow.sample().eff (voir tools/test-terrain.mjs).
import { SNOW, ALT0, S } from '../core/constants.js';
import { DETAIL_N, DETAIL_CELL, DETAIL_AMP } from '../sim/snow.js';
import { RIVE } from './ruisseau.js';
import { LEGER } from '../core/ecran.js';
import { TILE_L } from './leger.js';
import { CHAUSSEE } from '../world/route.js';

const f = (v) => { const s = String(+v); return /[.e]/.test(s) ? s : s + '.'; };
const grid = (n, g) => `const vec2 ${n}_O=vec2(${f(g.x0)},${f(g.z0)}); const float ${n}_C=${f(g.cell)}; const ivec2 ${n}_N=ivec2(${g.w},${g.h}); const vec2 ${n}_S=vec2(${f(g.w * g.cell)},${f(g.h * g.cell)});\n`;
export const BAND = 60;   // largeur (u) du raccord entre la grille proche et la grille intermédiaire

// ---------- relief et neige : commun au vertex, au fragment, aux masques et au test ----------
export const heightGlsl = (hf) => /* glsl */`
uniform highp sampler2D tNear, tMid, tFar, tSnowA, tDetail;
${grid('NEAR', hf.near)}${grid('MID', hf.mid)}${grid('FAR', hf.far)}${grid('SN', SNOW)}
const vec2 LIM=-NEAR_O-2.;             // au-delà : même marge que Heightfield.inNear(x, z, 2)
// B-spline cubique uniforme, 16 lectures exactes
float spline(highp sampler2D t, vec2 o, float c, ivec2 n, vec2 p){
  vec2 u=(p-o)/c-.5, i=floor(u), q=u-i, q2=q*q, q3=q2*q; ivec2 k=ivec2(i);
  vec4 wx=vec4(1.-3.*q.x+3.*q2.x-q3.x, 4.-6.*q2.x+3.*q3.x, 1.+3.*q.x+3.*q2.x-3.*q3.x, q3.x)/6.;
  vec4 wz=vec4(1.-3.*q.y+3.*q2.y-q3.y, 4.-6.*q2.y+3.*q3.y, 1.+3.*q.y+3.*q2.y-3.*q3.y, q3.y)/6.;
  int a=clamp(k.x-1,0,n.x-4); float y=0.;
  for(int j=0;j<4;j++){ int r=clamp(k.y-1+j,0,n.y-1);
    y+=wz[j]*dot(wx,vec4(texelFetch(t,ivec2(a,r),0).r,texelFetch(t,ivec2(a+1,r),0).r,texelFetch(t,ivec2(a+2,r),0).r,texelFetch(t,ivec2(a+3,r),0).r)); }
  return y; }
float midK(vec2 p){ vec2 e=abs(p-MID_O-.5*MID_S)/(.5*MID_S); return 1.-smoothstep(.86,.985,max(e.x,e.y)); }   // 1 = grille intermédiaire
float midFar(vec2 p){ float k=midK(p); if(k>=1.) return spline(tMid,MID_O,MID_C,MID_N,p); float f=spline(tFar,FAR_O,FAR_C,FAR_N,p); return k<=0.?f:mix(f,spline(tMid,MID_O,MID_C,MID_N,p),k); }
float outside(vec2 p){ vec2 e=max(abs(p)-LIM,0.); return length(e); }
float nearK(vec2 p){ return 1.-smoothstep(0.,${f(BAND)},outside(p)); }                                        // 1 = grille proche
float groundH(vec2 p){
  float k=nearK(p); if(k>=1.) return spline(tNear,NEAR_O,NEAR_C,NEAR_N,p);
  float y=midFar(p); if(k<=0.) return y; vec2 q=2.*clamp(p,-LIM,LIM)-p;                     // détail fin replié en miroir, puis estompé
  return y+(spline(tNear,NEAR_O,NEAR_C,NEAR_N,q)-midFar(q))*k; }
// Épaisseur de neige : interpolation bilinéaire des valeurs décodées, comme Snow._bil
float decD(float r){ return r>0.?(r*255.+.5)*(r*255.+.5)*${f(2.5 / 65025)}:0.; }
float depthAt(vec2 p){ vec2 u=(p-SN_O)/SN_C-.5, i=clamp(floor(u),vec2(0.),vec2(SN_N-2)), q=clamp(u-i,0.,1.); ivec2 k=ivec2(i);
  return mix(mix(decD(texelFetch(tSnowA,k,0).r),decD(texelFetch(tSnowA,k+ivec2(1,0),0).r),q.x),mix(decD(texelFetch(tSnowA,k+ivec2(0,1),0).r),decD(texelFetch(tSnowA,k+ivec2(1,1),0).r),q.x),q.y); }
float liftH(vec2 p){ float k=nearK(p); return k<=0.?0.:k*clamp(depthAt(p)*.45,0.,1.1); }
// Bruit fin partagé avec la physique
const float DK=${f(1 / (DETAIL_CELL * DETAIL_N))};
vec4 detail4(vec2 p){ vec4 a=textureLod(tDetail,vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*(DK*.37),0.); return vec4(.6*textureLod(tDetail,p*DK,0.).r+.4*a.r,a.gba); }   // bruit fin, puis trois bruits larges (20, 7 et 2 u) pour la matière
float detailAt(vec2 p){ return .6*textureLod(tDetail,p*DK,0.).r+.4*textureLod(tDetail,vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*(DK*.37),0.).r; }
float effOf(float d, float n){ return d+(n-.5)*${f(DETAIL_AMP)}*clamp(1.6-d*2.2,.15,1.); }
`;

export const VERT = (glsl, half, band) => /* glsl */`
${glsl}
uniform vec2 uCtr; varying vec3 vP;
void main(){
  float s=modelMatrix[0][0]; vec2 g=position.xz, w=modelMatrix[3].xz+g*s, d=abs(w-uCtr);
  float m=clamp((max(d.x,d.y)/s-${f(half - 2 - band)})/${f(band - .02)},0.,1.); w-=mod(g,2.)*s*m;     // glisse vers la grille du niveau suivant
  vP=vec3(w.x,groundH(w)+liftH(w),w.y); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
// Montagnes : nappe polaire fixe dans le monde, positions cuites au démarrage
export const VERTL = 'uniform highp sampler2D tPol; varying vec3 vP; void main(){ int w=textureSize(tPol,0).x; vP=texelFetch(tPol,ivec2(gl_VertexID%w,gl_VertexID/w),0).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }';

export const QUAD = 'uniform vec2 uStrip; void main(){ gl_Position=vec4(position.x,mix(uStrip.x,uStrip.y,position.y*.5+.5)*2.-1.,0.,1.); }';

// ---------- outils de cuisson : bruit de valeur, B-spline avec sa pente ----------
const BAKE = /* glsl */`
float rn(vec2 p){ uvec2 q=uvec2(ivec2(p)+32768); uint h=q.x*374761393u+q.y*668265263u; h=(h^(h>>13u))*1274126177u; return float((h^(h>>16u))&0xffffffu)/16777215.; }
float vn(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(rn(i),rn(i+vec2(1.,0.)),f.x),mix(rn(i+vec2(0.,1.)),rn(i+1.),f.x),f.y); }
float fb(vec2 p){ float r=0., a=.5; for(int k=0;k<4;k++){ r+=a*vn(p); p=mat2(1.62,1.21,-1.21,1.62)*p+7.3; a*=.5; } return r/.9375; }
vec3 sd(highp sampler2D t, vec2 o, float c, ivec2 n, vec2 p){ vec2 u=(p-o)/c-.5, i=floor(u), q=u-i, q2=q*q, q3=q2*q; ivec2 k=ivec2(i); vec3 r=vec3(0.);
  vec4 wx=vec4(1.-3.*q.x+3.*q2.x-q3.x,4.-6.*q2.x+3.*q3.x,1.+3.*q.x+3.*q2.x-3.*q3.x,q3.x)/6., wz=vec4(1.-3.*q.y+3.*q2.y-q3.y,4.-6.*q2.y+3.*q3.y,1.+3.*q.y+3.*q2.y-3.*q3.y,q3.y)/6.;
  vec4 dx=vec4(-1.+2.*q.x-q2.x,-4.*q.x+3.*q2.x,1.+2.*q.x-3.*q2.x,q2.x)*.5, dz=vec4(-1.+2.*q.y-q2.y,-4.*q.y+3.*q2.y,1.+2.*q.y-3.*q2.y,q2.y)*.5;
  for(int j=0;j<4;j++){ int y=clamp(k.y-1+j,0,n.y-1); vec4 h; for(int m=0;m<4;m++) h[m]=texelFetch(t,ivec2(clamp(k.x-1+m,0,n.x-1),y),0).r; r+=vec3(wz[j]*dot(wx,h),wz[j]*dot(dx,h)/c,dz[j]*dot(wx,h)/c); } return r; }
uniform vec2 uOrg; uniform float uCell, uLoin;
vec3 base(vec2 p){ return uLoin<.5?sd(tMid,MID_O,MID_C,MID_N,p):sd(tFar,FAR_O,FAR_C,FAR_N,p); }
`;
// ---------- pente du relief, trois échelles dans un seul tableau (0 proche, 1 intermédiaire, 2 lointain) ----------
export const GRAD = (glsl) => /* glsl */`
${glsl}${BAKE}
void main(){ if(uLoin>=0.){ gl_FragColor=vec4(base(uOrg+gl_FragCoord.xy*uCell).yz,0.,1.); return; }
  ivec2 k=ivec2(gl_FragCoord.xy), n=NEAR_N-1; float h[9]; for(int j=0;j<3;j++) for(int i=0;i<3;i++) h[j*3+i]=texelFetch(tNear,clamp(k+ivec2(i-1,j-1),ivec2(0),n),0).r;
  gl_FragColor=vec4((h[2]-h[0]+4.*(h[5]-h[3])+h[8]-h[6])/12./NEAR_C,(h[6]-h[0]+4.*(h[7]-h[1])+h[8]-h[2])/12./NEAR_C,0.,1.); }`;

// ---------- montagnes : ce que la grille de 24 m (ou 100 m) ne sait pas, sculpté une fois pour toutes ----------
// Le service de l'IGN a rendu ces deux grilles au plus proche voisin : chaque cote est celle du centre d'un pixel source (latitude, longitude), à une demi-maille près. Prises telles
// quelles, les pentes se couvrent de bosses rondes alignées. SRC donne le rang du pixel source en fonction du noeud (polynôme de degré 3 ajusté sur la projection) ; on remet chaque cote à sa vraie place.
const SRC = [[[1.38522, 1.2272099], [924.746, 28.0109], [-40.2228, 643.988], [-.0808627, .647327], [-1.85556, -.0562154], [.080862, .0023357], [-.00123881, -.0000565], [.00048724, -.00129647], [.0037164, .0000614], [-.00016241, -.00039701]],
  [[.994788, .00593094], [563.85, 18.0267], [-25.8623, 393.018], [-.253641, 1.92703], [-5.51766, -.176611], [.253586, .00582083], [-.0179663, -.00086547], [.00744766, -.0188382], [.0538905, .00093975], [-.00248189, -.00577489]]];
// Plongement des bancs (u), commun à la cuisson et à la matière : ce qu'il faut ajouter à la hauteur pour suivre une même couche
const PENDAGE = 'float pendage(vec2 p){ return dot(p,vec2(.075,-.045))+20.*sin(dot(p,vec2(.0041,.0027)))+11.*sin(dot(p,vec2(-.0063,.0092))+1.7); }';
const SOCLE = /* glsl */`
${PENDAGE}
const vec2 SRC[20]=vec2[20](${SRC.flat().map((v) => `vec2(${v.map(f)})`).join(',')});
vec2 source(vec2 n, vec2 m){ vec2 a=n/m*2.-1.; int k=uLoin<.5?0:10; float u=a.x, v=a.y; return SRC[k]+u*(SRC[k+1]+u*(SRC[k+3]+u*SRC[k+6]+v*SRC[k+7])+v*(SRC[k+4]+v*SRC[k+8]))+v*(SRC[k+2]+v*(SRC[k+5]+v*SRC[k+9])); }
// Plan des moindres carrés sur seize cotes, chacune à sa vraie place, pesées par la B-spline. -> hauteur, pente. Hors de France (autre source, sans doublons) les cotes restent aux noeuds
vec3 socle(vec2 p){ bool F=uLoin>.5; vec2 o=F?FAR_O:MID_O, n=F?vec2(FAR_N):vec2(MID_N); float c=F?FAR_C:MID_C; vec2 u=(p-o)/c-.5, i=floor(u), q=u-i, q2=q*q, q3=q2*q; ivec2 k=ivec2(i), mx=ivec2(n)-1;
  vec4 wx=vec4(1.-3.*q.x+3.*q2.x-q3.x,4.-6.*q2.x+3.*q3.x,1.+3.*q.x+3.*q2.x-3.*q3.x,q3.x)/6., wz=vec4(1.-3.*q.y+3.*q2.y-q3.y,4.-6.*q2.y+3.*q3.y,1.+3.*q.y+3.*q2.y-3.*q3.y,q3.y)/6.;
  vec2 s0=source(i,n), jx=source(i+vec2(1.,0.),n)-s0, jy=source(i+vec2(0.,1.),n)-s0; mat2 J=inverse(mat2(jx,jy)); float h[16]; vec2 d[16], ce[16]; float ok=1.;
  for(int m=0;m<16;m++){ ivec2 r=ivec2(m&3,m>>2)-1; vec2 s=s0+jx*float(r.x)+jy*float(r.y); ce[m]=floor(s); d[m]=J*(ce[m]+.5-s); ivec2 t=clamp(k+r,ivec2(0),mx); h[m]=F?texelFetch(tFar,t,0).r:texelFetch(tMid,t,0).r; if(F&&m>3&&ce[m]==ce[m-4]&&abs(h[m]-h[m-4])>.09) ok=0.; }
  float H=0.; vec2 D=vec2(0.), X=vec2(0.); vec3 M=vec3(0.); for(int m=0;m<16;m++){ float w=wx[m&3]*wz[m>>2]; vec2 e=vec2(m&3,m>>2)-1.-q+ok*d[m]; H+=w*h[m]; D+=w*e; X+=w*h[m]*e; M+=w*vec3(e.x*e.x,e.x*e.y,e.y*e.y); }
  M-=vec3(D.x*D.x,D.x*D.y,D.y*D.y); X-=H*D; vec2 g=vec2(M.z*X.x-M.y*X.y,M.x*X.y-M.y*X.x)/max(M.x*M.z-M.y*M.y,1e-3); return vec3(H-dot(g,D),g/c); }
`;
// 1. hauteur totale (r) et courbure des arêtes (g, 1 sur l'arête, -1 au fond) : ravines qui suivent la pente et se ramifient, puis bancs de calcaire en escalier
export const RELIEF = (glsl) => /* glsl */`
${glsl}${BAKE}${SOCLE}
vec2 rav(vec2 p, vec2 d){ vec2 i=floor(p), f=p-i, r=vec2(0.);
  for(int y=-1;y<3;y++) for(int x=-1;x<3;x++){ vec2 o=vec2(x,y), q=f-o-(vec2(rn(i+o),rn(i+o+vec2(91.,17.)))-.5)*.9; float m=dot(q,d)*6.2831853; r+=vec2(cos(m),sin(m))*exp(-dot(q,q)*2.2); } return r/max(length(r),.25); }
void main(){ vec2 p=uOrg+gl_FragCoord.xy*uCell; vec3 b=socle(p); float S=length(b.yz), alt=b.x/${f(S)}+${f(ALT0)}, k=smoothstep(.28,.85,S)*mix(.5,1.,smoothstep(1100.,1800.,alt)), d=0., L=uLoin<.5?75.:150., a=1., cu=0., cw=0.; vec2 G=b.yz;
  // arête vive entre deux ravines, fond arrondi où la neige s'amasse
  for(int i=0;i<4;i++){ if(L<uCell*2.6) break; vec2 q=vec2(G.y,-G.x); q=q/max(length(q),.3)*(.8+.5*vn(p/L*.4+3.)); vec2 e=rav(p/L+float(i)*17.3,q); float A=.056*a*k*(.55+.75*min(length(G),2.2)), h=1.-2.*sqrt(max(0.,.5-.5*e.x)); float w=i<1?.7:1.; cu+=(h+.27)*w; cw+=w; d+=(h+.27)*A*L; G-=q*sign(e.y)*sqrt(max(0.,.5+.5*e.x))*A*6.2831853; L*=.5; a*=.9; }
  cu*=1.25/max(cw,.45);
  // bancs d'épaisseurs inégales, presque horizontaux : barre raide, puis vire où la neige tient ; les ravines les entaillent
  float z=uLoin<.5?1.:2.3, br=smoothstep(.55,1.15,length(G)), m=smoothstep(.42,.95,S)*(.45+.55*smoothstep(.36,.60,fb(p/420.+3.7)))*smoothstep(-.75,.05,cu);
  for(int i=0;i<3;i++){ float l=(i==0?61.:i==1?23.:8.7)*z, s=(b.x+d*.6+pendage(p))/l+(vn(p/90.)-.5)*.16, n=floor(s), t=s-n, h=rn(vec2(n,float(i)*7.)), e=.16+.52*h; d+=(smoothstep(.02,e,t)-t-.5+.5*e)*l*(i==0?.50:i==1?.72:.62)*m*(.35+.65*rn(vec2(n,5.+float(i)))); }
  d+=((vn(p/8.7)-.5)*2.6+(1.-abs(vn(p/5.3+4.)*2.-1.)-.5)*1.5)*br*(uLoin<.5?.8:1.4)*step(uCell,uLoin<.5?9.:30.);
  gl_FragColor=vec4(b.x+d,clamp(cu,-1.,1.),0.,1.); }`;
// 2. pente ajoutée (racine signée), rocher à nu, forêt
export const MONT = (glsl) => /* glsl */`
${glsl}${BAKE}
uniform highp sampler2D tRel;
void main(){ vec2 p=uOrg+gl_FragCoord.xy*uCell; ivec2 k=ivec2(gl_FragCoord.xy), n=textureSize(tRel,0)-1; vec3 b=base(p); float alt=b.x/${f(S)}+${f(ALT0)};
  #define R(x,y) texelFetch(tRel,clamp(k+ivec2(x,y),ivec2(0),n),0).r
  float c=R(0,0), l=R(-1,0), r=R(1,0), u=R(0,-1), d=R(0,1), l2=R(-3,0), r2=R(3,0), u2=R(0,-3), d2=R(0,3), l3=R(-9,0), r3=R(9,0), u3=R(0,-9), d3=R(0,9), c3=l3+r3+u3+d3; vec2 G=vec2(r-l,d-u)/(2.*uCell), e=G-b.yz; float T=length(G), cr=clamp((l2+r2+u2+d2-4.*c)/(6.*uCell)+(c3-4.*c)/(16.*uCell),-1.,1.);
  // rocher : les barres raides et les arêtes ; la neige garde les couloirs, les vires et tout ce qui se couche. Le bruit n'effrange que la limite
  float cu=texelFetch(tRel,k,0).g, n1=fb(p/19.+5.), n2=fb(p/6.5+9.), bs=length(vec2(r3-l3,d3-u3))/(18.*uCell), T2=mix(T,length(vec2(r2-l2,d2-u2))/(6.*uCell),.45), th=mix(1.22,1.50,smoothstep(2900.,3700.,alt));
  float rk=.5+.5*clamp((1.0*(T2-th)+.55*(bs-.95)+.50*cu*smoothstep(.55,1.1,bs)-.45*max(cr,0.)-.25*min(cr,0.)+.14*(n1-.5)+.20*(n2-.5))*.95,-1.,1.);   // potentiel signé : la limite nette se tranche à la lecture
  // forêt, en part de sol boisé : pleine sur les versants, elle s'éclaircit vers la limite des arbres et s'ouvre en clairières, en couloirs d'avalanche et en prés sur les replats
  float li=1765.+(fb(p/260.+2.)-.5)*300., up=smoothstep(li+45.,li-190.,alt), cl=fb(p/115.+11.)+.10*(n1-.5), pre=fb(p/300.+17.)-.5;
  float dn=up*mix(.92,.06,smoothstep(.545,.585,cl))*smoothstep(.07,.22,bs+.35*pre)*(1.-.9*smoothstep(-.25,-.60,cu)*smoothstep(.45,.85,bs))*smoothstep(1.55,1.15,T2)*(1.-.55*smoothstep(.08,.35,rk-.5));
  gl_FragColor=vec4(.5+.5*sign(e)*sqrt(clamp(abs(e)/2.4,0.,1.)),rk,dn); }`;
// 3. sommets de la nappe polaire : hauteur sculptée, un peu au-dessus des anneaux (qui gardent les cotes brutes), sauf au raccord
export const POLAIRE = (glsl) => /* glsl */`
${glsl}${BAKE}
uniform highp sampler2D tRelM, tRelF; uniform vec4 uPol;   // colonnes, rangs, rayon intérieur, rayon extérieur
float ht(highp sampler2D t, vec2 o, vec2 s, vec2 p){ vec2 n=vec2(textureSize(t,0)), u=clamp((p-o)/s*n-.5,vec2(0.),n-1.001), i=floor(u), q=u-i; ivec2 k=ivec2(i); return mix(mix(texelFetch(t,k,0).r,texelFetch(t,k+ivec2(1,0),0).r,q.x),mix(texelFetch(t,k+ivec2(0,1),0).r,texelFetch(t,k+ivec2(1,1),0).r,q.x),q.y); }
float haut(vec2 p){ float m=midK(p), y=m<1.?ht(tRelF,FAR_O,FAR_S,p):0.; if(m>0.) y=mix(y,ht(tRelM,MID_O,MID_S,p),m); float b=length(p-vec2(10350.,6476.))/2700.;
  y+=.32*exp(-b*b)*max(0.,y-480.);   // la grille de 100 m rabote le mont Blanc : on lui rend l'angle qu'il occupe vraiment depuis le sommet, et sa calotte, large et ronde, plus longue du côté de l'arête des Bosses
  vec2 q=p-vec2(10350.,6476.); q=vec2(dot(q,vec2(.53,-.848)),dot(q,vec2(.848,.53))); q.x*=q.x>0.?.70:.84; float c=1337.-98.*pow(dot(q/vec2(240.,210.),q/vec2(240.,210.)),.90), e=y-c; return b>.5?y:.5*(y+c+sqrt(e*e+900.)); }
vec2 place(vec2 k){ float a=k.x/uPol.x*6.2831853, t=k.y/(uPol.y-1.), r=uPol.z*exp(log(uPol.w/uPol.z)*(.78*t+.22*t*t)); return clamp(vec2(sin(a),-cos(a))*r,FAR_O+16.,FAR_O+FAR_S-16.); }
// Un sommet qui tombe entre deux points de la nappe serait raboté : chaque point glisse, de moins d'une demi-maille, vers le plus haut de ce qu'on voit d'ici (angle depuis le coeur de la carte)
void main(){ vec2 k=floor(gl_FragCoord.xy), p=place(k); float r=length(p), w=smoothstep(880.,1130.,r); if(r>1200.&&k.y<uPol.y-2.){ float m=-1e9; vec2 b=p; for(int i=0;i<35;i++){ vec2 o=vec2(i%5-2,i/5-3)*vec2(.22,.155), q=place(k+o); float h=(haut(q)-190.)/length(q)-.0012*dot(o,o); if(h>m){ m=h; b=q; } } p=b; } gl_FragColor=vec4(p.x,mix(midFar(p),haut(p)+7.,w),p.y,1.); }`;

// ---------- masque d'ombre portée (rgb) et ouverture du ciel (a) ----------
const FAST = /* glsl */`
float lin(highp sampler2D t, vec2 o, float c, ivec2 n, vec2 p){ vec2 u=clamp((p-o)/c-.5,vec2(0.),vec2(n)-1.001), i=floor(u), q=u-i; ivec2 k=ivec2(i);
  return mix(mix(texelFetch(t,k,0).r,texelFetch(t,k+ivec2(1,0),0).r,q.x),mix(texelFetch(t,k+ivec2(0,1),0).r,texelFetch(t,k+ivec2(1,1),0).r,q.x),q.y); }
float fastH(vec2 p){ if(outside(p)<=0.) return lin(tNear,NEAR_O,NEAR_C,NEAR_N,p); vec2 e=abs(p-MID_O-.5*MID_S)/(.5*MID_S); return max(e.x,e.y)<.97?lin(tMid,MID_O,MID_C,MID_N,p):lin(tFar,FAR_O,FAR_C,FAR_N,p); }
uniform vec2 uOrg; uniform float uCell;
`;
export const SHADOW = (glsl) => /* glsl */`
${glsl}${FAST}
uniform vec3 uSun; uniform highp sampler2D tStat;
void main(){
  vec2 p=uOrg+gl_FragCoord.xy*uCell, d=normalize(uSun.xz); float te=uSun.y/length(uSun.xz), y=fastH(p)+.12*uCell, t=uCell*1.3, m=1., tr=1.;
  for(int i=0;i<54;i++){ vec2 q=p+d*t; float r=y+te*t; if(r>1180.) break; float h=fastH(q); m=min(m,(r-h)/t);
    if(uCell<2.&&t<45.&&outside(q)<=0.){ float c=textureLod(tStat,(q-NEAR_O)/NEAR_S,0.).b*25.; if(c>1.2&&r<h+c) tr*=exp(-.055*t*.17*3.); }
    t*=1.17; }
  gl_FragColor=vec4(vec3(smoothstep(-.02,.055,m)*mix(1.,tr,.85)),1.); }`;
export const AO = (glsl) => /* glsl */`
${glsl}${FAST}
void main(){ vec2 p=uOrg+gl_FragCoord.xy*uCell; float y=fastH(p), s=0.;
  for(int a=0;a<12;a++){ float w=float(a)*.5235988; vec2 d=vec2(cos(w),sin(w)); float t=uCell*1.4, h=0.; for(int i=0;i<9;i++){ h=max(h,(fastH(p+d*t)-y)/t); t*=1.6; } s+=1.-h/sqrt(1.+h*h); }
  gl_FragColor=vec4(0.,0.,0.,s/12.); }`;

// ---------- tuiles de micro-relief : (dh/du, dh/dv, h, masque) ----------
// 0 pente d'un modelé doux, hauteur bruitée | 1 sastrugi (u = sens du vent) | 2 langues de neige soufflée (u = sens du vent) | 3 blocs | 4 touffes couchées (u = vers l'aval) | 5 grain | 6 godets de fonte | 7 calcaire vu de face (v = hauteur) | 8 mottes (masque : une valeur par éclat) | 9 pierres rondes (masque : tirage propre à chaque pierre)
export const MATS = 10, TILE = LEGER ? TILE_L : 1024;
// Quatrième à deuxième canal du bruit partagé : bruits larges, lus gratuitement avec lui
export const LARGE = (noise) => /* glsl */`uniform highp sampler2D tDet; ${noise}
float so(vec2 u, float f0, float s){ float r=0., a=.5; vec2 f=vec2(f0); for(int k=0;k<4;k++){ r+=a*gn(u*f,f,s+float(k)*7.); f=f*2.+1.; a*=.46; } return r; }
void main(){ vec2 u=gl_FragCoord.xy/${f(DETAIL_N)}; gl_FragColor=vec4(texelFetch(tDet,ivec2(gl_FragCoord.xy),0).r,so(u,5.,1.),so(u,14.,31.),so(u,45.,61.)); }`;
export const BRUIT = /* glsl */`
uint hu(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v.x^v.y^v.z; }
float h1(vec2 i, vec2 per, float s){ i=mod(i,per); return float(hu(uvec3(uint(i.x),uint(i.y),uint(s)))&0xffffffu)/16777215.; }
vec2 h2(vec2 i, vec2 per, float s){ return vec2(h1(i,per,s),h1(i,per,s+57.)); }
float gn(vec2 p, vec2 per, float s){  vec2 i=floor(p), q=p-i, u=q*q*q*(q*(q*6.-15.)+10.); float r[4];
  for(int k=0;k<4;k++){ vec2 o=vec2(k&1,k>>1); float a=h1(i+o,per,s)*6.2831853; r[k]=dot(vec2(cos(a),sin(a)),q-o); }
  return mix(mix(r[0],r[1],u.x),mix(r[2],r[3],u.x),u.y)*1.5; }
`;
// Tuiles sur 8 bits : pente la plus forte de chaque couche ; hauteur de -0,6 à 1,4
const GM = 'const float GM[10]=float[10](12.,80.,150.,80.,160.,330.,26.,48.,70.,60.);\n';
export const MATTEX = /* glsl */`
${GM}uniform float uLayer; const float RES=${f(TILE)};${BRUIT}
vec3 wor(vec2 p, vec2 per, float s){ vec2 i=floor(p), q=p-i; float a=9., b=9., id=0.;   // F1, F2, identifiant
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), c=o+.12+.76*h2(i+o,per,s)-q; float d=dot(c,c); if(d<a){ b=a; a=d; id=h1(i+o,per,s+9.); } else if(d<b) b=d; }
  return vec3(sqrt(a),sqrt(b),id); }
#define N(u,f,s) gn((u)*(f),f,s)
// Modelé du vent : dos larges et doux, versant court et franc sous le vent (le bruit se décale de sa propre hauteur)
float dune(vec2 u){ const vec2 f=vec2(4.,7.); vec2 w=u+vec2(0.,.022*N(u,vec2(3.,4.),153.)); float q=N(w,f,151.); q=.4*q+.6*N(w+vec2(.075*q,-.018*q),f,151.); w+=vec2(.075*q,-.018*q); return .6*N(w,f,151.)+.20*N(w,vec2(10.,15.),152.); }
float soft(vec2 u){ float r=0., a=.5; vec2 f=vec2(5.); for(int k=0;k<6;k++){ r+=a*gn(u*f,f,float(k)*7.); f=floor(f*2.)+vec2(1.); a*=.46; } return r; }
// Crêtes de vent : face au vent raide, longue pente sous le vent (le bruit se décale lui-même), arêtes franches
float crete(vec2 u, vec2 f, float s, float k){ float q=0.; for(int i=0;i<3;i++) q=N(u+vec2(-k*q/f.x,0.),f,s); return 1.-abs(q)*1.9; }
// Feuillets décapés : une couche s'arrête sur un bord franc et découpé, puis s'amincit vers l'intérieur
float feuil(vec2 u, vec2 f, float s, float th, float w, float l){ float q=N(u,f,s)+.40*N(u,f*vec2(2.,3.),s+1.)+.17*N(u,f*vec2(5.,6.),s+2.)-th; return smoothstep(-w,w,q)*(1.-smoothstep(0.,l,q)); }
// Langues couchées dans le vent (hauteur ; hauteur des seules langues fortes : la neige posée sur la glace) : chacune a un nez franc et arrondi face au vent et une queue qui meurt en pente douce, sans bord ; la plus haute cache les autres, aucune ligne ne fait donc le tour de rien. po : 0 = écaille large, 1 = langue pointue
vec2 langue(vec2 u, vec2 f, float s, float po, float k0){ vec2 p=u*f, i=floor(p), q=p-i, r=vec2(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); float n=h1(i+o,f,s+60.); if(n<k0) continue; vec3 h=vec3(h2(i+o,f,s),h1(i+o,f,s+3.));
  float k=.42+.58*h.z*h.z; vec2 d=q-o-.15-.7*h.xy; d.y+=d.x*(h.x-.5)*.5; d/=vec2(.95,.60)*k; if(abs(d.x)>1.) continue; d.y+=.16*sin(d.x*3.4+h.y*6.28); float t=clamp(d.x*.5+.5,0.,1.), g=fract(n*17.3), e=1.-max(length(vec2(min(d.x,0.),d.y/mix(1.,.24+.80*sqrt(t),po*(.5+g)))),abs(d.x)); g=k*(.45+.55*g); k=g*smoothstep(0.,.13+.75*t*t,e)*(1.-t)*(1.-.35*t); r=max(r,vec2(k,k*step(.40,g))); } return r; }
vec2 sastr(vec2 u){ vec2 w=u+vec2(.014,.024)*vec2(N(u,vec2(7.,11.),3.),N(u,vec2(7.,6.),4.))+.0085*vec2(N(u,vec2(23.),5.),N(u,vec2(27.),6.))+.0022*vec2(N(u,vec2(71.),7.),N(u,vec2(67.),8.)); float z=smoothstep(-.20,.25,N(u,vec2(3.,4.),14.)+.4*N(u,vec2(7.,9.),15.));
  vec2 a=.95*langue(w,vec2(3.,8.),11.,.50,.22), b=.46*langue(w+.31,vec2(7.,19.),12.,.55,.38); b.x*=.25+.75*z; float c=.17*langue(w+.7,vec2(17.,41.),13.,.4,.45).x*(.25+.75*z); return vec2(a.x+b.x+c+.009*N(w,vec2(7.,83.),17.)*(.4+z)+.022*N(u,vec2(13.),18.)+.010*N(u,vec2(37.),19.),max(a.y,b.y*z)); }
// Bancs de sastrugi : un bruit couché dans le vent, cisaillé par sa propre hauteur comme une vague qui se dresse : face au vent raide, arête, dos long et doux. Presque rien entre les bancs
float vague(vec2 u, vec2 f, float s, float k){ float q=0.; for(int i=0;i<6;i++){ vec2 v=u+vec2(1.,-.30*f.x/f.y)*(k*q/f.x); q=.35*q+.65*(N(v,f,s)+.42*N(v,f*2.+1.,s+1.)+.16*N(v,f*4.+1.,s+2.)); } return q; }
float doux(float x){ return .5*(x+sqrt(x*x+.02)); }
vec2 vent(vec2 u){ vec2 w=u+.006*vec2(N(u,vec2(9.,15.),66.),N(u,vec2(9.,21.),67.)); float z=N(u,vec2(2.,3.),68.)+.5*N(u,vec2(5.,7.),69.), a=vague(w,vec2(4.,13.),70.,.34), b=vague(w+.37,vec2(10.,31.),76.,.32), c=vague(w+.71,vec2(23.,67.),82.,.28), ba=smoothstep(-.30,.30,z), bb=smoothstep(-.25,.30,.10-z);
  float h=doux(a+.05)*.95*ba+doux(b)*.42*mix(.35,1.,bb)+doux(c)*.16*mix(.3,1.,bb); return vec2(h,smoothstep(.10,.28,h)); }
// Mottes : boules de neige lourde ou restes de croûte brisée, rondes, de toutes tailles, en tas ; masque : une valeur constante par éclat
float boule(vec2 u, vec2 f, float s, float k0){ vec2 p=u*f, i=floor(p), q=p-i; float r=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), c=i+o; vec4 h=vec4(h2(c,f,s),h2(c,f,s+3.)); if(h.w>k0+1.3*N((c+.5)/f,vec2(4.),s+11.)) continue; float k=.30+.70*h.z*h.z*h.z; vec2 d=(q-o-.2-.6*h.xy)/(.52*k); d.x*=.8+.4*h.y; r=max(r,k*pow(max(0.,1.-dot(d,d)),.8)); } return r; }
vec2 mottes(vec2 u){ vec2 w=u+.0045*vec2(N(u,vec2(29.),131.),N(u,vec2(29.),132.))+.0015*vec2(N(u,vec2(83.),141.),N(u,vec2(83.),142.)); float a=boule(w,vec2(9.),120.,.10), b=boule(w+.4,vec2(23.),124.,.20), c=boule(w+.7,vec2(47.),128.,.26); return vec2(max(a,max(.42*b,.22*c))+.25*soft(u),wor((w+.004*vec2(N(u,vec2(53.),133.),N(u,vec2(53.),134.)))*13.,vec2(13.),135.).z); }
// Blocs anguleux : faces planes inclinées au hasard, arêtes cassées, la moitié des cases reste vide
float bloc(vec2 p, vec2 f, float s, out float id){ p*=f; vec2 i=floor(p), q=p-i, v=vec2(0.); float a=9., b=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), c=o+.08+.84*h2(i+o,f,s)-q; float d=dot(c,c); if(d<a){ b=a; a=d; v=c; id=h1(i+o,f,s+9.); } else if(d<b) b=d; }
  float r=(id-.40)/.60, t=id*57.; return r<0.?0.:smoothstep(.03,.17+.12*r,sqrt(b)-sqrt(a))*(.22+.70*r*r+dot(v,vec2(sin(t),cos(t)))*(.35+.5*r)); }
vec2 blocks(vec2 u){ vec2 w=u+.022*vec2(N(u,vec2(9.),31.),N(u,vec2(9.),32.))+.006*vec2(N(u,vec2(31.),36.),N(u,vec2(31.),37.)); float i, j, k, a=bloc(w,vec2(8.),33.,i), b=.48*bloc(w+.37,vec2(17.),34.,j), c=.22*bloc(w+.61,vec2(37.),35.,k), h=max(a,max(b,c)); return vec2(h*(.92+.16*soft(u*2.))+.05*soft(u),h==a?i:h==b?j:k); }
// Herbe couchée par la neige : gerbes de brins fins, ouvertes en éventail depuis leur pied, qui se recouvrent en quatre couches ; le brin du dessus gagne. h = hauteur, masque = teinte du brin
vec2 grass(vec2 u){ float r=0., m=.35, z0=.88+.18*N(u,vec2(5.,7.),45.)+.42*N(u,vec2(13.,19.),46.); for(int k=0;k<4;k++){ float s=float(k)*11.; vec2 f=k==0?vec2(14.,25.):k==1?vec2(17.,29.):k==2?vec2(19.,34.):vec2(23.,39.), p=u*f, i=floor(p);
  for(int y=-2;y<=2;y++) for(int x=-2;x<=0;x++){ vec2 o=i+vec2(x,y); vec4 h=vec4(h2(o,f,s+41.),h2(o,f,s+43.)); vec2 q=(p-o-h.xy)/f; float l=length(q), L=(1.15+.85*h.w)/f.x; if(l>L||q.x<-.2*l) continue;
    float t=l/L, a=atan(q.y,q.x)-(h.z-.5)*1.7-(fract(h.x*7.3)-.5)*1.3*t, n=13.+floor(6.*h.y), e=a*n/1.25, c=floor(e); if(abs(c+.5)>n*.5) continue; float g=fract(sin(c*12.9+h.x*91.+h.w*57.)*4375.5), j=fract(g*17.3); if(t>.45+.55*j) continue;
    float w=.0011+.0009*j, v=(fract(e)-.5+.5*(g-.5))*1.25/n*l/(w*(1.15-.8*t)); if(abs(v)>=1.) continue;
    float z=(1.-.17*float(k))*z0*(.42+.58*g)*(.50+1.05*t-.75*t*t)*(1.-.40*v*v); if(z>r){ r=z; m=.10+.80*j-.10*v*v; } } } return vec2(r,m); }
vec2 sucre(vec2 u){ float  a=N(u,vec2(37.),89.), b=N(u,vec2(71.),90.), c=N(u,vec2(113.),91.), d=N(u,vec2(167.),92.); return vec2(.05*a+.45*max(b,0.)*max(b,0.)+.40*max(c,-.1)+.17*d,0.); }
float cuv(vec2 p, vec2 f, float s){ vec2 i=floor(p), q=p-i; float r=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), c=o+.1+.8*h2(i+o,f,s)-q; r+=exp(-9.*dot(c,c)/(.55+.9*h1(i+o,f,s+5.))); } return min(1.,-log(max(r,1e-3))*.30); }
vec2 godets(vec2 u){ vec2 w=u+.02*vec2(N(u,vec2(7.),95.),N(u,vec2(7.),96.)); float a=cuv(w*8.,vec2(8.),97.), b=cuv(w*19.,vec2(19.),98.); return vec2(.62*a+.20*b+.12+.35*soft(u)+.03*N(u,vec2(59.),99.),N(u,vec2(6.),94.)+.5); }
// Calcaire vu de face : bancs d'épaisseurs inégales débités par des joints ; chaque bloc avance ou recule d'un cran, penche un peu, et ses arêtes sont cassées. Les voisins de même cran se soudent :
// ni quadrillage, ni trait dessiné, seulement des ressauts. taille : le plus haut de plusieurs pans inclinés au hasard
float taille(vec2 p, vec2 f, float s, out float id){ p*=f; vec2 i=floor(p), q=p-i; float r=-9.; id=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 k=i+vec2(x,y), h=h2(k,f,s), g=h2(k,f,s+3.), c=vec2(x,y)+h-q; float z=.95*g.x-dot(c,(h.yx-.5)*1.5)-1.05*max(abs(c.x+.35*c.y),abs(c.y-.35*c.x)); if(z>r){ r=z; id=g.y; } } return r; }
float assise(vec2 w, vec2 u, vec2 f, float s, out float id){ // f : joints, bancs. -> avancée du bloc, au plus haut au milieu, usée sur les bords
  float y=w.y*f.y+.55*N(u,vec2(2.,3.),s)+.16*N(u,vec2(9.,5.),s+1.), i=floor(y), t=y-i, e=h1(vec2(i,0.),vec2(f.y,1.),s+2.); if(h1(vec2(i,3.),vec2(f.y,7.),s+3.)>.62){ float m=mod(i,2.); i-=m; t=(t+m)*.5; }   // deux bancs soudés
  float x=w.x*f.x+7.*e+.22*N(u,vec2(5.,17.),s+4.)+.10*(t-.5)*(e-.5)*8., j=floor(x), q=x-j; vec2 c=vec2(j,i), per=f; float p=.60*h1(c,per,s+5.)+.40*h1(vec2(floor(j*.5),i),per,s+6.); p=floor(p*4.2)/4.; id=h1(c,per,s+7.);
  float d=min(min(q,1.-q)/f.x*6.,min(t,1.-t)*1.2); vec2 g=h2(c,per,s+8.)-.5; return (p+.34*g.x*(q-.5)+.42*(g.y-.12)*(t-.5))*smoothstep(-.02,.10+.10*id,d+.05*N(u,vec2(31.,37.),s+10.)); }
vec2 strates(vec2 u){ vec2 w=u+.012*vec2(N(u,vec2(4.,5.),120.),N(u,vec2(5.,4.),121.))+.0045*vec2(N(u,vec2(27.),122.),N(u,vec2(29.),123.)); float a, b, c, d, z=smoothstep(-.30,.30,N(u,vec2(3.,4.),131.)), A=assise(w,u,vec2(5.,7.),140.,a), B=assise(w+.37,u,vec2(13.,19.),160.,b), C=taille(w+.3,vec2(17.,23.),127.,c), D=taille(w+.7,vec2(41.,47.),128.,d);
  return vec2(.465*A+mix(.075,.18,z)*B+.064*C+.034*D+.053*soft(u)+.26,clamp(.42*a+.30*b+.28*c,0.,1.)); }
// Pierres du ruisseau, posées une à une. -> hauteur (0 au bord, négative autour), tirage
vec2 pose(vec2 p, vec2 f, float s){ p*=f; vec2 i=floor(p), q=p-i, r=vec2(-1.,.5); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), h=h2(i+o,f,s), g=h2(i+o,f,s+3.), d=q-o-.2-.6*h; float a=g.x*6.28, ca=cos(a), sa=sin(a), l=fract(h.x*7.7); vec2 e=vec2(ca*d.x+sa*d.y,ca*d.y-sa*d.x)/(vec2(.50,.34)*(.35+.65*l*l));
  float z=1.-mix(dot(e,e),max(abs(e.x+.4*e.y),abs(e.y-.3*e.x))*1.15,.62)+.13*sin(e.x*5.+a)*sin(e.y*6.+h.x*9.); if(z>r.x) r=vec2(z,g.y); } return r; }
vec2 pierres(vec2 u){ vec2 a=pose(u,vec2(5.),140.), b=pose(u,vec2(12.),146.); if(b.x*.55>a.x) a=vec2(b.x*.55,b.y); return vec2(clamp(a.x,-.55,1.),a.y); }
vec2 H(vec2 u){ return uLayer<.5?vec2(soft(u),h1(floor(u*512.),vec2(512.),5.)):uLayer<1.5?sastr(u):uLayer<2.5?vent(u):uLayer<3.5?blocks(u):uLayer<4.5?grass(u):uLayer<5.5?sucre(u):uLayer<6.5?godets(u):uLayer<7.5?strates(u):uLayer<8.5?mottes(u):pierres(u); }
#define P(v) (uLayer<.5?dune(v):H(v).x)
void main(){ vec2 u=gl_FragCoord.xy/RES; float e=(uLayer>1.5&&uLayer<2.5?1.5:.75)/RES; vec2 c=H(u), g=vec2(P(u+vec2(e,0.))-P(u-vec2(e,0.)),P(u+vec2(0.,e))-P(u-vec2(0.,e)))/(2.*e);
  vec2 b=vec2(h1(gl_FragCoord.xy,vec2(RES),201.),h1(gl_FragCoord.xy,vec2(RES),202.))-.5; if(uLayer<.5) c.y=P(u)*.5+.5; gl_FragColor=vec4(clamp(g/GM[int(uLayer)],-1.,1.)*127./255.+127./255.+b/255.,c.x*.5+.3,c.y); }`;   // 8 bits, tramés

// ---------- traces : un tronçon de courbe par enregistrement (voir TerrainView._point), quatre texels chacun ----------
// Fenêtre fine, posée par-dessus l'ancienne : R distance au bord du sillon (0,5 au bord, 1 à TBORD u dedans), G neige rejetée, B profondeur, A présence.
// Le bord se retrouve au pixel en seuillant R, comme les lettres d'une police : net de près, émietté par le bruit des tuiles.
// Fenêtres larges : R place en travers (0 à 1 d'un bord du ruban à l'autre), G demi-largeur du ruban / 2, B profondeur, A présence. Le trait est redessiné à la taille du pixel, si loin qu'on soit
export const TBORD = .10;
export const TRACK_VERT = /* glsl */`
uniform highp sampler2D tPts; uniform float uFirst; uniform vec3 uWin; uniform float uTexel;   // uWin : coin x, coin z, taille x ; hauteur via uAsp
uniform float uAsp; flat varying vec2 vK; varying vec4 vQ; varying vec2 vF;                 // vK : type, germe ; vQ : abscisse, en travers, dérapage signé, intensité ; vF : présence, demi-largeur
vec4 pt(int i, int k){ i=i*4+k; return texelFetch(tPts,ivec2(i&511,i>>9),0); }
void main(){ // les tronçons se partagent leurs bouts et leurs tangentes : ruban continu, sans marche ni trou
  int i=int(uFirst)+gl_InstanceID; vec4 a=pt(i,0), b=pt(i,1), c=pt(i,2), e=pt(i,3); float t=position.x, u=1.-t, z=mix(e.z,e.w,t), T=c.x, w;
  if(uTexel>.06) w=T>.5&&T<1.5||T>2.5&&T<3.5?.5+.9*abs(z):.5, w=max(w,uTexel*2.5)*(1.+.5*step(3.5,T)*step(T,4.5)); else w=T<.5?.72:T<1.5?.42+1.35*abs(z):T<2.5?.24:T<3.5?.62+.95*abs(z):T<4.5?1.15:.30;
  vec2 d=normalize(mix(a.zw-a.xy,b.xy-a.zw,t)+1e-7), P=u*u*a.xy+2.*u*t*a.zw+t*t*b.xy+vec2(-d.y,d.x)*position.y*(w+uTexel*1.5), n=(P-uWin.xy)/vec2(uWin.z,uWin.z*uAsp);
  vK=c.xw; vQ=vec4(b.z+t*b.w,position.y*(w+uTexel*1.5),z,mix(c.y,c.z,t)); vF=vec2(mix(e.x,e.y,t),w); gl_Position=vec4(n*2.-1.,0.,1.); }`;
export const TRACK_FRAG = /* glsl */`
uniform float uTexel; flat varying vec2 vK; varying vec4 vQ; varying vec2 vF;
float hs(float n){ return fract(sin(n*127.1)*43758.5453); }
float nz(float x){ float i=floor(x), f=x-i; return mix(hs(i),hs(i+1.),f*f*(3.-2.*f))-.5; }
float bo(float e, float l){ return smoothstep(0.,1.,.5+e/l); }                               // bord doux de largeur l
float cd(float d){ return clamp(.5+d*${f(.5 / TBORD)},0.,1.); }                                       // d : distance au bord, positive dedans
float boite(float x, float h){ float p=uTexel*2.1; return clamp((min(x+p*.5,h)-max(x-p*.5,-h))/p,0.,1.); }
void main(){
  float s=vQ.x, v=vQ.y, T=vK.x, g=mod(vK.y,1000.), np=step(vK.y,999.), a=abs(vQ.z), k=vQ.w, V=abs(v), S=vQ.z<0.?-1.:1., C, K=.42+.58*k; vec3 r=vec3(0.);
  if(uTexel>.06){ // vu de loin : la mesure du trait, pas son dessin
    float W=vF.y, x=v, F=vF.x; C=bo(W-V,uTexel); r=vec3(0.,W*.5,K);
    if(T>1.5&&T<2.5){ x=.135; C=boite(s,.15)*boite(v,.055)*step(uTexel,.3); } else if(T>4.5) x=.135+.55*V; else if(T>3.5){ x=.135; C=bo(.55-length(vec2(s,v)),.4); r.z=.5*K; } else if(T>2.5){ r.z=0.; C*=F; F=1.; }
    r.x=.5+.5*x/W; if(T<2.5) r.z*=F; if(T>3.5) C*=F; gl_FragColor=vec4(r*C,C); return; }
  if(T<1.5){ // deux rails, la crête entre eux ; la neige chassée tombe en paquets le long du bord. e : quel ski
    float sk=T>.5?1.:0., e=sign(v), m=sk*smoothstep(.05,.34,a), q=nz(s*.63+g+e*31.), q2=nz(s*2.3+g+e*17.), q3=nz(s*6.1+g+e*7.), x=v+(1.-sk)*(.026*nz(s*.31+g)+.010*nz(s*1.1+g+e*3.)), X=abs(x)-.130+.008*sk;
    float hw=.050+.012*q+.008*q2+.012*sk*k, d=hw-abs(X), o=X-hw, p=smoothstep(-.02,.42,.75*q2+.8*q3+.35*q+.10*sk)*np, old=(1.-sk)*step(k,.36);   // p : un paquet ici, rien là ; old : trace d'hier, bords fondus
    r=vec3(cd(d*mix(1.,.42,old)),bo(.030+.016*q-abs(o-.040-.018*q2),.055)*p*(.55+.45*k)*(1.-.6*old),K*clamp(.80+.85*q+.45*q2,.22,1.));
    C=max(bo(d+.080,.05),r.y);   // rien entre les rails ni autour : une trace en croise une autre sans l'effacer. La coupure reste à deux texels du bord, sans quoi elle le crante
    if(m>0.){ // dérapage : les deux carres se rejoignent. Taille nette et profonde du côté intérieur, fond raclé qui remonte vers l'extérieur (y > 0), d'où la neige part en éventail et retombe en paquets
      float w=.17+.52*a, y=S*v, u=y/w, db=w*(1.+.10*nz(s*.7+g+e*5.)+.05*nz(s*2.9+g+e*9.))-V, z=y-w+.03, f=nz(s*1.7+g)+.8*nz(s*4.3+g*1.3+y*2.)+.6*nz(s*9.7+g-y*5.), L=.09+.42*a;
      float j=smoothstep(-.05,.04,z)*clamp(exp(-max(z,0.)/(.05+.10*a))*(.75+.5*f)+smoothstep(L*(1.+.8*f),0.,z)*smoothstep(.10,.55,nz(s*8.3+y*6.+g)+nz(y*11.-s*3.7+g)+.32),0.,1.)*np, st=bo(w-.02-V,.06)*clamp(.10+1.6*nz(v*13.+1.6*nz(s*.7+g)+g)+.9*nz(v*31.-s*.5)+1.1*nz(s*1.9+v*3.+g),0.,1.);
      r=mix(r,vec3(cd(db*mix(1.,.35,smoothstep(-.1,.5,u))),max(j,.8*st),K*mix(1.,.42,smoothstep(-1.,.9,u))*(1.+.25*nz(s*1.3+g))),m); C=mix(C,max(bo(w+.03-V,.07),min(1.,j*2.5)),m); }
    if(sk<.5&&np>.5){ // bâtons : une fente inclinée, plus profonde au bout, tirée au sort. Souvent rien : la neige porte, ou il a poussé ailleurs
      float c=floor(s/1.37+g), h=hs(c*1.7+g), h2=hs(c*3.1+g+5.), l=(fract(s/1.37+g)-.5)*1.37-.42*(h2-.5), u=v-(h2<.5?1.:-1.)*(.42+.20*fract(h*9.7)); if(h>.50){ float L=.03+.13*fract(h*23.), t=clamp(l/L,-1.,0.), hp=cd(.020+.012*fract(h*41.)+.012*t-length(vec2(l-t*L,u+.03*(h2-.5)*t))+.006*nz(l*23.+u*31.+c));
        float cr=bo(.016-length(vec2(l-.05,u+.02*(h-.7))),.04)*step(.7,fract(h*13.)); if(hp+cr>.02){ r=vec3(max(r.x,hp),max(r.y,cr),mix(r.z,K*(.45+.50*fract(h*57.))*(1.+.55*t),step(r.x,hp))); C=max(C,max(smoothstep(0.,.35,hp),cr)); } } } }
  else if(T<2.5){ // chaussure : talon enfoncé, avant plus large, la neige poussée devant ; chaque pas a sa taille et sa façon de s'ébouler
    float h=hs(g*1.3), h2=hs(g*2.7+1.), h3=hs(g*4.1+2.), L=.150+.018*(h-.5), x=s/L, y=v-.012*x*x*(h2-.5)*3.; float hw=.043+.012*smoothstep(-.1,.7,x)-.008*smoothstep(.5,0.,abs(x+.15))+.008*(h3-.5), d=hw-length(vec2(max(abs(s)-L+hw,0.),y))+.014*nz(s*21.+g)+.014*nz(y*27.+g*3.+s*9.);
    float dev=smoothstep(L-.01,L+.03,s)*smoothstep(L+.13+.05*h,L+.02,s)*bo(.05+.03*h2-abs(y+.05*(h3-.5)),.05); r=vec3(cd(d+.004),max(dev*clamp(.5+1.6*nz(s*33.+y*19.+g),0.,1.)*(.5+.6*h2),.75*bo(.014-abs(d+.030),.035)*clamp(.35+1.5*nz(atan(y,s)*2.2+g*7.),0.,1.)),K*(.60+.40*smoothstep(.25,-.6,x)-.18*smoothstep(.2,0.,abs(x+.1)))); C=max(bo(d+.045,.05),min(1.,1.6*r.y)); }
  else if(T<3.5) C=bo(.52+.95*a-V,.10);   // rien que de la neige : efface la fin d'une trace
  else if(T<4.5){ // conversion : les skis posés l'un après l'autre en éventail, la neige piétinée autour
    float d=length(vec2(s,v)), ph=atan(v,s), n=nz(ph*1.6+g)+.6*nz(ph*3.7+g), z=nz(s*3.1+g)+nz(v*3.7+g*1.3)+.7*nz((s+v)*6.3), D=-1.; for(int i=0;i<4;i++){ float w=float(i)/3., t=vQ.z*w, ca=cos(t), sa=sin(t); vec2 q=vec2(ca*s+sa*v,ca*v-sa*s); q.y=abs(q.y+.05*sin(w*9.+g))-.13; D=max(D,(i==0||i==3?.050:.030)-length(vec2(max(abs(q.x)-.62,0.),q.y))); }
    float R=.58+.20*n-d, sk=smoothstep(-.02,.02,D); r=vec3(cd(max(D,min(R,.03+.09*z))),bo(.10-abs(d-.76-.18*n),.18)*clamp(.35+1.6*nz(ph*5.+g)+.6*z,0.,1.)*.9,K*mix(.34+.30*z,.85,sk)); C=max(max(r.y,bo(R+.06,.12)),smoothstep(.2,.5,r.x)); }
  else { // pneu : bande tassée au fond plat, pains obliques imprimés, bourrelets inégaux de part et d'autre
    float e=sign(v), q=nz(s*.8+g+e*5.), q2=nz(s*3.1+g+e*9.), d=.088+.008*q+.006*q2-V, c=fract((s+V*.55)/.105+.5*step(0.,v)); r=vec3(cd(d),max(bo(.020+.016*q-abs(d+.042),.05)*clamp(.62+1.0*q+.9*q2,0.,1.),.22*smoothstep(.0,.03,d)*smoothstep(.10,.25,c)*smoothstep(.70,.55,c)*smoothstep(.006,.022,abs(V-.030))),K*(.85+.25*q)); C=bo(.20-V,.09); }
  C*=vF.x; gl_FragColor=vec4(clamp(r,0.,1.)*C,C); }`;

// ---------- matière ----------
const COMMUN = (glsl, atmos) => /* glsl */`
${atmos}${glsl}
${GM}uniform highp sampler2DArray tMat, tShade, tG, tMont; uniform float uFreeze, uElapsed, uDebug; varying vec3 vP;
const vec2 WIND=vec2(.94,.34);           // sens du vent (d'ouest-nord-ouest)
vec2 DX, DY; vec3 PX, PY; float FP, LD;  // dérivées écran de la position, empreinte du pixel et son logarithme (niveau de mipmap)
vec2 VA, VB; float VK;                   // deux décalages de tuile et leur fondu : la même tuile ne se répète jamais
vec4 lire(vec4 t, float l){ return vec4((t.xy*2.007874-1.)*GM[int(l)],t.z*2.-.6,t.w); }
vec4 tuile(vec3 q, float n){ return lire(textureLod(tMat,q,n),q.z); }
// Tuile orientée : r = (cos, sin), Z = taille (u), a = amplitude (u). -> pente (x, z), hauteur, masque
vec4 mt(float l, vec2 p, float Z, vec2 r, float a){ mat2 R=mat2(r.x,-r.y,r.y,r.x)/Z; vec4 t=tuile(vec3(R*p,l),LD-log2(Z)); return vec4((t.xy*R)*a,t.zw); }
vec4 mr(float l, vec2 p, float Z, vec2 r, float a){ mat2 R=mat2(r.x,-r.y,r.y,r.x)/Z; vec2 q=R*p; float n=LD-log2(Z); vec4 t=vec4(0.); if(VK<1.) t=tuile(vec3(q+VA,l),n)*(1.-VK); if(VK>0.) t+=tuile(vec3(q+VB,l),n)*VK; return vec4((t.xy*R)*a,t.zw); }
void variantes(float n){ float i=floor(n), q=n-i; VA=fract(vec2(.7549,.5698)*i); VB=fract(vec2(.7549,.5698)*(i+1.)); VK=smoothstep(.45,.55,q); }
// Façade (u horizontal, v = altitude), une seule lecture : la projection change sur une arête franche (z : face est-ouest). r += perturbation de normale
vec4 fac(float l, vec3 P, float Z, bool z, float a, inout vec3 r){ vec4 t=lire(z?textureGrad(tMat,vec3(P.zy/Z+.37,l),PX.zy/Z,PY.zy/Z):textureGrad(tMat,vec3(P.xy/Z,l),PX.xy/Z,PY.xy/Z),l); vec2 s=t.xy*(-a/Z); r+=z?vec3(0.,s.y,s.x):vec3(s,0.); return t; }
vec3 skyR(vec3 d){ return mix(uHorizon,uZenith,1.-exp(-max(d.y,0.)*4.2)); }                 // ciel réfléchi, sans le disque du soleil
float hsh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 hsh3(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
float baseD(float a){ return a<1040.?mix(.1,.19,clamp((a-950.)/90.,0.,1.)):a<1200.?mix(.19,.46,(a-1040.)/160.):a<1500.?mix(.46,.72,(a-1200.)/300.):mix(.72,1.15,clamp((a-1500.)/380.,0.,1.)); }
vec3 ciel(vec3 N, vec3 N0){ return atmosAmbient(N)*(1.+.5*length(uCote)*(dot(N,N0)-1.)); }     // sous les nuages, une bosse qui s'écarte de la pente voit moins de ciel : le relief reste lisible
// Vu d'en bas, un sommet qui entre dans le plafond garde la brume traversée sous les nuages (atmosApply l'oublie au-dessus de uFogY.x)
vec3 brume(vec3 c, vec3 P, float d){ return uCam.y<uFogY.x&&P.y>=uFogY.x?mix(uHorizon,c,exp(-(uFogB.x-uFogB.z)*d*(uFogY.x-uCam.y)/(P.y-uCam.y))):c; }

// ---------- montagnes : pente et rocher sculptés au démarrage, fonte simplifiée (même loi que Snow._initial) ----------
${PENDAGE}
// Forêt plantée sapin par sapin sans un triangle : on remonte le regard vers l'oeil, rang par rang, et chaque sapin dressé là cache le sol à sa vraie hauteur. k : hauteur gagnée par le regard à chaque unité, W : pixel (u),
// fo : part de sol boisé ici et 24 u plus près de l'oeil, ax : de l'oeil vers le versant, tg : le long du versant. -> part cachée, place dans la largeur (-1 à 1), hauteur dans l'arbre, neige des branches
// Boucle à bornes fixes et sans saut, exprès : une sortie variable fait perdre plusieurs ms par image, même là où elle n'est pas prise
vec4 foret(vec2 p, vec3 V, float k, vec2 fo, float W, vec2 ax, vec2 tg){ const float C=2.75; vec4 r=vec4(0.); vec2 q=vec2(dot(p,tg),-dot(p,ax))/C, v=vec2(dot(V.xz,tg),max(-dot(V.xz,ax),.3)); float j0=floor(q.y), D=W*(.55+.45*smoothstep(.35,.75,W)), HM=4.5*C*k;
  for(int i=0;i<6;i++){ float o=5.-float(i), j=j0+o, s=(j+.5-q.y)/v.y, u=q.x+s*v.x+fract(j*j*.118034); vec2 id=vec2(floor(u),j); vec3 h=hsh3(id); float ok=step(h.y,mix(fo.x,fo.y,s*C/24.)); s+=(h.z-.5)*.8/v.y; ok*=step(0.,s); float H=min(3.2+2.6*h.x+1.6*h.x*h.z,HM), y=s*C*k/H; ok*=step(y,1.); y=clamp(y,0.,1.);
    float x=(u-id.x-.5-.24*(fract(h.z*7.)-.5))*C, e=fract(y*(5.+3.*h.x)+.12*x), w=.15*H*(1.-y)*(1.+.17*y)*(1.10-.34*e*smoothstep(.7,.2,W))+.04, c=ok*(1.-r.x)*smoothstep(-D,D,w-abs(x)); r+=c*vec4(1.,clamp(x/w,-1.,1.),y,mix(smoothstep(.62,.10,e),.4,smoothstep(.15,.50,W))); }
  r.yzw/=max(r.x,1e-3); r.x*=1.-.45*smoothstep(.4,1.,W); return r; }      // un sapin de deux pixels se fond dans son versant : trop noir, il scintillerait
// Les sapins d'un point : appelés tout en tête de loin(), quand presque rien n'est encore en registre (au milieu, leur boucle ralentit tous les pixels). ARB : part des sapins un à un, puis k
vec2 ARB; vec4 arbres(vec3 P, vec3 V, float dist, float W){ ARB=vec2(0.,1.); vec2 p=P.xz; float mk=midK(p), pres=smoothstep(1.5,.55,W)*smoothstep(1600.,1350.,dist)*mk; if(pres<=0.) return vec4(0.);
  vec2 uM=(p-MID_O)/MID_S, o=V.xz/length(V.xz)*24./MID_S, f2=min(vec2(textureLod(tMont,vec3(uM,0.),1.).a,textureLod(tMont,vec3(uM+o,0.),1.5).a),.86); if(max(f2.x,f2.y)<.03) return vec4(0.);
  float k=V.y-dot(textureLod(tG,vec3(uM,1.),3.).xy,V.xz); pres*=smoothstep(.16,.34,k); ARB=vec2(pres,k); if(pres<=0.) return vec4(0.); vec2 ax=sign(p)*.7071; return foret(p,V,k,f2,W,ax,vec2(ax.y,-ax.x)); }
// Bruit à une dimension, le long des bancs ; il s'efface quand un banc (w : pixels par banc, inverse) devient plus fin que le pixel
float ban(float s, float w){ float i=floor(s), q=s-i, j=i+1.; q*=q*(3.-2.*q); return (mix(fract(i*(i*.38197+.2361)),fract(j*(j*.38197+.2361)),q)-.5)*smoothstep(.75,.25,w); }
vec3 loin(vec3 P){
  vec3 V=uCam-P; vec2 p=P.xz; float dist=length(V), nk=nearK(p), mk=midK(p), alt=P.y/${f(S)}+${f(ALT0)}; V/=dist; vec2 uM=(p-MID_O)/MID_S, uF=(p-FAR_O)/FAR_S;
  float W=dist*length(dFdx(V)); vec4 t=arbres(P,V,dist,W); float pres=ARB.x;
  #define TF(t,u,s,l) textureGrad(t,vec3(u,l),DX/s,DY/s)
  vec2 g=vec2(0.); vec4 m=vec4(0.), sh=m; if(mk>0.){ g=TF(tG,uM,MID_S,1.).xy*mk; m=TF(tMont,uM,MID_S,0.)*mk; sh=TF(tShade,uM,MID_S,1.)*mk; } if(mk<1.){ g+=TF(tG,uF,FAR_S,2.).xy*(1.-mk); m+=TF(tMont,uF,FAR_S,1.)*(1.-mk); sh+=TF(tShade,uF,FAR_S,2.)*(1.-mk); }
  vec2 e=m.xy*2.-1.; g+=e*abs(e)*2.4*(1.-.8*nk);
  if(nk>0.){ vec2 q=2.*clamp(p,-LIM,LIM)-p; g+=nk*(1.-2.*step(LIM,abs(p)))*(textureGrad(tG,vec3((q-NEAR_O)/NEAR_S*vec2(1.,.75),0.),DX/NEAR_S.x,DY/NEAR_S.x).xy-TF(tG,(q-MID_O)/MID_S,MID_S,1.).xy); sh=mix(sh,textureGrad(tShade,vec3((p-NEAR_O)/${f(1024 * SNOW.cell)},0.),DX/${f(1024 * SNOW.cell)},DY/${f(1024 * SNOW.cell)}),nk); }
  vec4 b1=mt(0.,p,97.,vec2(.8,.6),1.), b2=vec4(0.); float b2k=smoothstep(1700.,1350.,dist); if(b2k>0.) b2=mt(0.,p,37.,vec2(-.28,.96),1.)*b2k; float sun=sh.r, ao=mix(1.,sh.a,.8), n1=b1.z, n2=mix(b1.w-.5,b2.z,b2k), a=alt, sn=1., am=1., D=9.;
  // fonte : au-dessus de 1650 m tout est blanc, rien à calculer
  if(alt<1650.){ float big=mt(0.,p,613.,vec2(-.28,.96),1.).z*smoothstep(1650.,1500.,alt); a+=big*110.+n1*50.; float sunny=clamp((-g.x*.35-g.y*1.2)/sqrt(1.+dot(g,g))+.25,0.,1.), lo=smoothstep(1330.,1060.,a); D=baseD(a)+(.55*n1+.4*n2)*mix(.35,.75,lo)-smoothstep(960.,620.,a)*.45; D*=1.-.35*sunny*smoothstep(1500.,1100.,a);
  float w=clamp(.62-(a-1040.)/620.+n2*.15,0.,.8), heat=.34*clamp((uFreeze-a)/380.,0.,1.6)+.3*sunny*sun; D-=uElapsed*.00135*heat*(.45+.75*w); am=${f(DETAIL_AMP)}*clamp(1.6-D*2.2,.15,1.); }
  float pr=m.z*2.-1., fo=m.w;
  // Façade : u le long du versant, v vers le haut. Les faces visibles regardent toujours le coeur de la carte : l'axe se choisit d'après la place, pas d'après la pente, sinon il change à chaque ravine
  vec3 N0=normalize(vec3(-g.x,1.,-g.y)); vec2 ax=sign(p+140.*(vec2(n1,n2)-.1))*.7071, tg=vec2(ax.y,-ax.x), q=vec2(dot(p,tg),P.y+.25*dot(p,ax)), qx=vec2(dot(DX,tg),PX.y+.25*dot(DX,ax)), qy=vec2(dot(DY,tg),PY.y+.25*dot(DY,ax));
  // Détail à la taille du pixel quelle que soit la distance, ancré dans le monde : deux octaves fondues. c : hauteur, cs : pente
  float l2=log2(max(W,.05)*110.), l0=floor(l2), lk=smoothstep(.25,.75,l2-l0), Z=exp2(l0), c, cm; vec2 cs;
  { float ld=log2(${TILE}.*max(W,max(length(qx),length(qy)))/Z); vec4 A=vec4(0.); if(lk<1.) A=lire(textureLod(tMat,vec3(q/Z,3.),ld),3.)*(1.-lk); if(lk>0.) A+=lire(textureLod(tMat,vec3(q/(2.*Z)+.37,3.),ld-1.),3.)*lk; c=A.z-.24; cm=A.w-.5; cs=A.xy; } if(alt<1650.) sn=smoothstep(-.42,.42,(D-.04)/am+.8*c+.5*cm);
  // cannelures : le même grain étiré vers l'aval ; bancs : lignes presque horizontales, d'épaisseurs mêlées
  float ze=mix(2.3,1.,mk), rib=0., s=P.y+pendage(p)+5.*n1, fv=abs(PX.y)+abs(PY.y), bc=0.; if(pr>-.8){ vec2 r=vec2(1./64.,1./210.)/ze; rib=lire(textureLod(tMat,vec3(q*r,0.),log2(${TILE}.*max(length(qx*r),length(qy*r))+1e-4)),0.).z;
    bc=.55*ban(s/(9.7*ze),fv/(9.7*ze))+.50*ban(s/(3.9*ze)+7.,fv/(3.9*ze))+.35*ban(s/(1.6*ze)+3.,fv/(1.6*ze)); bc*=.55+.9*clamp(.5+2.*n2,0.,1.); }
  pr=pr*.72+smoothstep(-.80,-.05,pr)*(1.05*bc+1.0*rib+.7*c+.55*cm);
  float rock=smoothstep(-.09,.09,pr), cover=sn*(1.-rock);
  vec3 N=normalize(N0-vec3(b1.x*.006+b2.x*.003,0.,b1.y*.006+b2.y*.003)*(1.-rock)*N0.y+(vec3(tg.x*cs.x,cs.y,tg.y*cs.x)*-.02+vec3(0.,.5*bc,0.))*rock);
  float sk=atmosSun(P);
  vec3 neige=vec3(.865,.885,.92)*(1.-.10*smoothstep(1500.,1000.,a)), pre=mix(vec3(.155,.120,.066),vec3(.29,.225,.125),clamp(.5+n2+.6*c,0.,1.));
  // calcaire : bancs clairs et sombres, coulures ; la neige soufflée reste dans les creux plus fins que le pixel
  vec3 roc=mix(vec3(.045,.048,.055),vec3(.33,.31,.285),clamp(.40+.9*bc+.6*rib+.8*cm,0.,1.)); roc=mix(roc,neige,.62*smoothstep(.55,-.25,pr+.8*cm+.9*bc)*smoothstep(1150.,1650.,alt));
  vec3 alb=mix(mix(pre,roc,smoothstep(.05,.5,rock)),neige,cover);
  // forêt : de près des sapins un à un, plus loin leur grain ; presque noire, un peu de neige sur les branches en altitude
  float fk=0.; fo*=1.-rock; if(fo>.03){ float hp=mix(.55+.8*c,.25+.9*t.z,pres); fk=mix(smoothstep(.30,.62,fo+.75*c+.30*cm)*smoothstep(.04,.34,ARB.y+.10*c+.08*cm),t.x,pres);
    N=normalize(mix(N,normalize(vec3(tg.x,0.,tg.y)*t.y*pres*smoothstep(1.05,.45,W)+vec3(0.,.55,0.)-.45*vec3(ax.x,0.,ax.y)),fk));
    // peuplements : sapins et feuillus nus brun-gris, par parcelles
    float feu=smoothstep(-.16,.20,n2+.7*n1-.42+.85*smoothstep(1260.,860.,alt)); vec3 bois=mix(vec3(.012,.019,.016),vec3(.088,.072,.060),feu*.85)*clamp(.30+1.2*hp,.2,1.7)*(.6+.8*clamp(.5+.5*n2,0.,1.));
    bois=mix(bois,vec3(.62,.66,.72),smoothstep(1330.,1720.,alt)*cover*mix(.20+.5*c,.10+.60*t.w,pres)); alb=mix(alb,bois,fk); ao*=(1.-.45*fk*clamp(1.-hp,0.,1.))*(1.-.42*fo*fo*(1.-fk)); sun*=1.-.75*fo*(1.-fk); }      // entre les troncs, la neige est à l'ombre
  // Côté soleil, le ciel est bien plus lumineux : à l'ombre, une face s'en éclaire et l'autre non, le relief reste lisible
  vec2 Ls=normalize(uSunDir.xz); float cl=1.+smoothstep(uFogY.z,uFogY.w,uCam.y)*(.22*dot(N.xz,Ls)+mix(.45,.80,rock)*dot(N.xz,vec2(-Ls.y,Ls.x)));
  float nl=dot(N,uSunDir), hau=smoothstep(2900.,4300.,alt)*(1.-mk), wr=(.12+.45*hau)*cover*(1.-fk), li=max(0.,(nl+wr)/(1.+wr))*mix(smoothstep(-.10,.06,dot(N0,uSunDir)),smoothstep(-.4,.2,dot(N0,uSunDir)),fk);
  return brume(alb*(ciel(N,N0)*ao*cl+atmosDirect(sk*max(sun,.5*hau)*li)),P,dist);
}
`;
// Couleur de l'herbe couchée. h : hauteur dans la touffe (0..1), b : teinte du brin, sec : paille ou brun, vert, eau : trempée au ras de la neige
export const HERBE = /* glsl */`
vec3 herbe(float h, float b, float sec, float vert, float eau){
  vec3 v=mix(mix(vec3(.208,.172,.118),vec3(.330,.288,.205),smoothstep(.0,.62,sec)),vec3(.490,.425,.290),smoothstep(.50,1.,sec))*(.62+.70*b); v=mix(v,vec3(.232,.228,.125)*(.62+.70*b),vert); return v*mix(.42,1.12,smoothstep(.05,.70,h))*(1.-.42*eau); }`;
const PRES = /* glsl */`
uniform sampler2D tSnowB, tStat, tT0, tT1, tT2; uniform vec3 uWin0, uWin1;
vec4 cubic(sampler2D t, vec2 p){ vec2 u=(p-SN_O)/SN_C-.5, i=floor(u), q=u-i, q2=q*q, q3=q2*q; vec2 w0=(1.-3.*q+3.*q2-q3)/6., w1=(4.-6.*q2+3.*q3)/6., w3=q3/6., g0=w0+w1, g1=1.-g0, a=i-.5+w1/g0, b=i+1.5+w3/g1, s=1./vec2(SN_N);
  return (textureLod(t,vec2(a.x,a.y)*s,0.)*g0.x+textureLod(t,vec2(b.x,a.y)*s,0.)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y)*s,0.)*g0.x+textureLod(t,vec2(b.x,b.y)*s,0.)*g1.x)*g1.y; }
float dl(vec2 uv){ float r=textureLod(tSnowA,uv,0.).r; return r*r*2.5; }
// Relief d'une trace. TK : bords du seuil lu dans R (haut et bas du talus), éboulis au bord ; de deux rayures fines sur la glace à une tranchée dans la poudre
vec3 TK; float rai(float r){ return smoothstep(TK.x,TK.y,r+TK.z); } float rel(vec4 c){ return .36*c.g-c.b*rai(c.r); }
vec4 trk(vec2 uv, float S, out vec2 s){ const float e=1./2048.; vec2 x=DX/S, y=DY/S; vec4 c=textureGrad(tT0,uv,x,y); s=vec2(0.);   // la pente du talus vient de la distance, qui est lisse d'un texel à l'autre : aucune marche d'escalier
  if(c.a>.003){ vec2 a=textureGrad(tT0,uv+vec2(e,0.),x,y).rg-c.rg, b=textureGrad(tT0,uv+vec2(0.,e),x,y).rg-c.rg; float q=clamp((c.r+TK.z-TK.x)/(TK.y-TK.x),0.,1.); s=(.36*vec2(a.g,b.g)-c.b*6.*q*(1.-q)/(TK.y-TK.x)*vec2(a.r,b.r))/(e*S); } return c; }
float boite(float x, float h, float p){ return clamp((min(x+p*.5,h)-max(x-p*.5,-h))/p,0.,1.); }
float orni(float v, float m){ float a=abs(abs(v)-.135); return mix(smoothstep(.070,.036,a),smoothstep(.03,-.03,abs(v)-.2-.42*m),smoothstep(.06,.38,m)); }
// Trace au loin : la place en travers se lit entre deux texels, le trait est dessiné à la taille du pixel. -> creux, part à l'ombre, profondeur, présence ; s : pente pour une profondeur de 1 u. R = ouverture du soleil (direction, tangente)
vec4 trl(sampler2D t, vec2 uv, vec2 S, float T, vec3 R, out vec2 s){ vec2 x=DX/S, y=DY/S, e=T/S; vec4 c=textureGrad(t,uv,x,y); s=vec2(0.); if(c.a<.02||c.b<.004*c.a) return vec4(0.);
  vec4 a=textureGrad(t,uv+vec2(e.x,0.),x,y), b=textureGrad(t,uv+vec2(0.,e.y),x,y); float W=2.*c.g/c.a, v=(c.r/c.a*2.-1.)*W; vec2 g=vec2((a.r/max(a.a,.02)*2.-1.)*W-v,(b.r/max(b.a,.02)*2.-1.)*W-v)/T; float l=length(g); if(a.a<.3||b.a<.3||l<.2) g=vec2(0.); else g/=max(l,1.);
  float p=max(abs(dot(g,DX))+abs(dot(g,DY)),FP*.5+.01), m=T>.3?0.:max(0.,(W-.5)/.9), k=c.b/c.a, q=max(p*.5,.022), h=smoothstep(.06,.38,m), o=dot(g,R.xy), L=min(R.z*k*abs(o),.10), z=sign(o)*(.050-.5*L);
  s=g*(orni(v-q,m)-orni(v+q,m))/(2.*q)*k; return vec4(mix(boite(v-.135,.050,p)+boite(v+.135,.050,p),boite(v,.2+.42*m,p),h),mix(boite(v-.135-z,.5*L,p)+boite(v+.135-z,.5*L,p),boite(v-sign(o)*(.2+.42*m-.5*L),.5*L,p),h),k,min(c.a,1.)); }
// Grain : un relief à la taille du pixel, à toute distance (deux octaves fondues, ancrées dans le monde). -> pente, hauteur
vec3 grain(vec2 p){ float l=log2(max(FP*.80,.00125)/.00125), i=floor(l), k=l-i, Z=1.28*exp2(i); vec4 a=tuile(vec3(p/Z,5.),k), b=tuile(vec3(p.yx/(Z*2.)+.31,5.),0.); return vec3(mix(a.xy,b.yx,k)*.0072,mix(a.z,b.z,k)*2.); }
// Scintillement : une facette au hasard par cellule, cellule calée sur le pixel ; de rares éclats très vifs
float eclats(vec2 p, vec3 N, vec3 H){ float l=log2(max(FP*1.25,.009)/.009), l0=floor(l), fr=l-l0, r=0.;
  for(int k=0;k<2;k++){ float c=.009*exp2(l0+float(k)); vec2 q=p/c, id=floor(q); vec3 h=hsh3(id+(l0+float(k))*17.), n=normalize(N+(vec3(h.x,.5,h.y)-.5)*1.5); float v=fract(h.z*13.7), t=smoothstep(.968,.9995,dot(n,H)); r+=t*step(.58,h.z)*(.35+5.*v*v*v*v)*smoothstep(.42,.05,length(q-id-.5-(h.yx-.5)*.3))*(k==0?1.-fr:fr); } return r; }
// Ombre propre du relief d'une tuile : quatre pas vers le soleil. h = hauteur au point, n0 = sinus du soleil au-dessus du plan moyen, fo = enfoncement des langues
float creux(float l, vec2 p, float Z, vec2 r, float a, float h, float n0, float fo){ vec2 d=normalize(uSunDir.xz); float tl=clamp(n0/sqrt(max(1.-n0*n0,1e-3)),.05,3.); mat2 R=mat2(r.x,-r.y,r.y,r.x)/Z; vec2 o=VK<.5?VA:VB, q=R*p+o; float n=LD-log2(Z), re=min(a*.85/tl,Z*.16), m=1.;
  for(int i=0;i<4;i++){ float t=re*(i==0?.10:i==1?.28:i==2?.58:1.); float z=(textureLod(tMat,vec3(q+R*d*t,l),n).z*2.-.6-fo-h)*a-t*tl; m=min(m,1.-smoothstep(-.10,.55,z/(t*tl*.6+.004))); } return fo>0.?m:mix(1.,m,smoothstep(.12,.42,abs(VK-.5))); }   // pas d'ombre franche là où deux tuiles se fondent

// Herbe : la tuile est couchée dans la pente, selon huit directions fixes (sinon les coordonnées se tordent) ; j brouille la limite entre deux voisines
uniform vec4 uTr0; uniform vec3 uTr1; uniform vec2 uSom;    // trou du sommet : centre, rayon ; plan de sa lèvre ; sommet
vec2 OA, V1;
void couche(vec2 d, float j){ OA=normalize(floor((normalize(d)+j*vec2(.35,-.35))*1.4+.5)); V1=VK>.5?VB:VA; }
vec4 mo(float l, vec2 p, float Z, float a){ return mt(l,p+OA.yx*9.1+V1*Z,Z,OA,a); }
// Touffes couchées, lues avec le filtre allongé de la carte : en vue rasante, le niveau rond de mt laisserait un tiret par ligne
vec4 touffes(vec2 p, float Z, float a){ mat2 R=mat2(OA.x,-OA.y,OA.y,OA.x)/Z; vec4 t=lire(textureGrad(tMat,vec3(R*(p+OA.yx*9.1)+V1,4.),R*DX*.65,R*DY*.65),4.); return vec4((t.xy*R)*a,t.zw); }
// Bruit étiré dans la pente : traînées de fonte. -> hauteur, de -0,5 à 0,5 environ
float trainee(vec2 p, float Z){ return mt(0.,vec2(dot(p,OA),OA.x*p.y-OA.y*p.x)*vec2(.36,1.)+OA*3.7,Z,vec2(1.,0.),1.).z; }
// Lèvre de neige au bord du ruisseau : bourrelet arrondi, en surplomb de quelques centimètres sur l'eau, là où la physique garde encore un peu de neige. e : distance à l'eau ; -> épaisseur ajoutée
float levre(float e, float d, float q){ return (.17*smoothstep(-.11,.0,e)*smoothstep(.95,.22,e)*smoothstep(-.22,.06,q)-.07*smoothstep(-.02,-.25,e))*smoothstep(.0,.035,d)*smoothstep(.30,.12,d); }
// Direction qui s'éloigne de l'eau
vec2 pente_eau(vec2 uv, float w){ vec2 k=1.2/NEAR_S; return (w-vec2(textureLod(tStat,uv+vec2(k.x,0.),0.).g,textureLod(tStat,uv+vec2(0.,k.y),0.).g))*${f(RIVE / 1.2)}; }
// Bruit fin moyenné sur la longueur du pixel : vu en rasant, un seul point par ligne ferait des hachures. D : grand axe du pixel
float etale(vec2 p, vec2 D, float n){ return .4*n+.2*(detailAt(p+D*.22)+detailAt(p-D*.22))+.1*(detailAt(p+D*.45)+detailAt(p-D*.45)); }
${HERBE}
// Falaise de calcaire, lue de face : u le long de la paroi, P.y = hauteur dans les bancs. Le motif glisse de côté à mesure qu'il monte, sans à-coup : il ne s'empile pas, les lits restent droits et les cassures penchent.
// k : 0 paroi nord ou sud, 1 est ou ouest ; entre les deux un fondu, où les lits sont à la même hauteur : pas de couture dans les angles. r += perturbation de normale
// Plancher d'un texel et demi sur l'empreinte : de tout près, sinon, le bord d'un lit monte en marches d'escalier. Une constante, pas FP : un nombre de plus gardé en vie ici coûte 0,4 ms sur toutes les vues, même sans falaise
vec4 paroi(vec3 P, float Z, float k, float a, inout vec3 r){ float v=P.y/Z, o=.23*v+.15*sin(2.4*v+Z); const float e=1.4/${TILE}.; vec4 t=vec4(0.);
  if(k<1.){ vec4 b=lire(textureGrad(tMat,vec3(P.x/Z+o,v,7.),PX.xy/Z+e*sign(PX.xy),PY.xy/Z+e*sign(PY.xy)),7.)*(1.-k); t+=b; r.xy-=b.xy*(a/Z); }
  if(k>0.){ vec4 b=lire(textureGrad(tMat,vec3(P.z/Z+o+.37,v,7.),PX.zy/Z+e*sign(PX.zy),PY.zy/Z+e*sign(PY.zy)),7.)*k; t+=b; r.zy-=b.xy*(a/Z); } return t; }
// Roche : pierres éparses prises dans l'herbe sur les pentes douces (les vrais blocs sont des objets, props.js), calcaire lu en façade sur les raides (cl). -> perturbation de normale ; h = hauteur (> 0 : sur une pierre), teinte, creux ; bc : bancs clairs et sombres, épais (-0,5 à 0,5).
vec3 roche(vec3 P, vec2 p, vec3 Ng, float cl, float n1, float n2, float n3, out vec3 h, out float bc){ vec3 r=vec3(0.); h=vec3(-1.,.5,0.); bc=0.; vec2 o=p-uTr0.xy; if(dot(o,o)<2.9*uTr0.z*uTr0.z){ float a=atan(-o.x-o.y*.3,o.y-o.x*.3)*uTr0.z; P=vec3(a,P.y,a); }   // paroi du trou : déroulée, sans raccord en vue
  if(cl<1.&&FP<.3){ vec4 a=mt(9.,p,3.7,vec2(.8,.6),.15); if(a.w<.72+.9*n3){ h=vec3(a.z,.35+.6*fract(a.w*7.3),smoothstep(.22,.0,a.z)*(1.-cl)); r=vec3(-a.x,0.,-a.y)*(1.-cl); } }
  if(cl>0.){ float k=smoothstep(-.16,.16,abs(Ng.x)-abs(Ng.z)+.30*n2+.16*n3), y=P.y+pendage(p), fv=abs(PX.y)+abs(PY.y); vec3 q=vec3(0.), F=vec3(P.x,y+.9*n1+.24*n2,P.z);
     vec4 a=paroi(F,21.7,k,2.35*mix(1.,.62,smoothstep(.06,.30,FP)),q), b=paroi(F+vec3(3.7),4.3,k,mix(.58,.17,smoothstep(.012,.06,FP)),q); a.zw=mix(vec2(.53,.5),a.zw,.86); r+=cl*q; bc=(.80*ban((F.y+1.6*n1)/7.1,fv/7.1)+.55*ban(F.y/2.3+7.,fv/2.3))*cl;
     h.y=mix(h.y,.6*a.w+.4*b.w,cl); h.z=max(h.z,cl*clamp(.95-.95*a.z-.40*b.z,0.,1.)); } return r; }

// Quatre valeurs de 0 à 1 dans un entier : le sol nu traverse le calcul de la neige sans encombrer les registres
uint tasse(vec4 v){ uvec4 u=uvec4(clamp(v,0.,1.)*255.+.5); return u.x|u.y<<8|u.z<<16|u.w<<24; }
vec4 detasse(uint u){ return vec4(u&255u,(u>>8)&255u,(u>>16)&255u,u>>24)/255.; }

// La neige change de tirage par plages de quelques mètres. Les langues s'enfoncent avant la limite (fo) : aucune n'est coupée au couteau
float VQ;
void varneige(float n, float n3){ float i=floor(n), q=n-i; VQ=abs(q-.5)*(1.+.7*n3); VA=fract(vec2(.7549,.5698)*i+.19); VB=fract(vec2(.7549,.5698)*(i+1.)+.19); VK=smoothstep(.34,.66,q); }
vec4 langues(vec2 p, float Z, out float fo){ mat2 R=mat2(WIND.x,-WIND.y,WIND.y,WIND.x)/Z; vec4 t=tuile(vec3(R*p+(VK<.5?VA:VB),1.),LD-log2(Z)); fo=.95*smoothstep(.31,.03,VQ); float k=mix(1.,smoothstep(.0,.07,t.z-fo),smoothstep(0.,.05,fo)); return vec4((t.xy*R)*k,mix(t.z,max(t.z-fo,0.),smoothstep(0.,.05,fo)),max(t.w-fo,0.)); }

// Bord de la plaque à vent : une lèvre arrondie et sinueuse, une marche de 30 cm, sa face raide et son ombre. -> part de plaque ; pas = pente, pom = lumière qui reste au pied
float bordP(vec2 p, vec2 v, vec3 b, float k){ p+=v; return b.x+dot(b.yz,v)+k*(.26*mt(0.,p,13.,vec2(.8,.6),1.).z+.05*mt(0.,p,4.3,vec2(-.6,.8),1.).z); }
float rive(vec2 p, vec2 uv, out vec2 pas, out float pom, out float ce){ vec3 b=vec3(0.); for(int j=-1;j<2;j++) for(int i=-1;i<2;i++){ vec2 o=vec2(i,j)*1.9; b+=(i==0?.4:.3)*(j==0?.4:.3)*textureLod(tSnowB,uv+o/NEAR_S,0.).r*vec3(1.,o/(.6*1.9*1.9)); }     // moyenne large : les cellules ne font plus d'escalier
  float k=smoothstep(.0,.22,b.x)*smoothstep(1.,.78,b.x), h=max(FP*1.2,.10), c=bordP(p,vec2(0.),b,k), w=.10+FP*.7, a=.32*smoothstep(.35,.12,FP); vec2 d=(vec2(bordP(p,vec2(h,0.),b,k),bordP(p,vec2(0.,h),b,k))-c)/h; float l=max(length(d),.10), e=(c-.5)/l, m=smoothstep(-w,w,e);      // e : distance au bord, positive sur la plaque
  pas=d/l*a*(3.*m*(1.-m)/w+.22*smoothstep(2.2,.0,abs(e))); vec2 L=uSunDir.xz/max(uSunDir.y,.2)*a; float f=dot(L,d)/l; pom=1.-(1.-m)*smoothstep(0.,.12,f)*smoothstep(-f-w,-f*.6,e); ce=.55*(1.-m)*smoothstep(-.55,-.02,e)*smoothstep(.35,.1,FP); return m; }

// Paroi du trou : la roche se lit le long du tour, sans raccord entre deux façades (la couture tombe côté vallée, où l'on ne la voit pas)
vec3 tour(vec3 P){ float a=atan(P.x-uTr0.x,uTr0.y-P.z)*uTr0.z; return vec3(a,P.y,a); }
// Le manteau neigeux en coupe dans la paroi du trou : couches épaisses et claires, minces croûtes grises en saillie, quelques fissures qui descendent de la lèvre
void manteau(vec3 P, vec2 p, float n3, float m, inout vec3 alb, inout vec3 mn, inout float cav, inout float mir, inout float spec){ float y=dot(uTr1,vec3(p-uTr0.xy,1.))-P.y, a=atan(p.y-uTr0.y,p.x-uTr0.x)/6.28319, q=y+.10*n3+.05*mt(0.,vec2(a*18.6,y*.2),3.1,vec2(1.,0.),1.).z, w=max(FP*1.3,.012), cr=0., te=0.;
  for(int i=0;i<4;i++){ float h=i==0?.17:i==1?.41:i==2?.58:.93, e=q-h; cr=max(cr,smoothstep(w+.022,w*.4,abs(e))*(i==1?1.:.65)); te+=step(0.,e)*(i==0?-.05:i==1?.07:i==2?-.09:.04); }
  vec4 f=mt(0.,vec2(a*18.8,y*.30),4.7,vec2(1.,0.),1.); float fi=smoothstep(w*1.2+.012,.0,abs(f.z-.12)/max(abs(f.x),.35))*smoothstep(.95,.1,y+1.6*max(0.,f.w-.45)); alb=mix(alb,vec3(.835,.865,.905)*(1.+te)*(1.-.16*cr),m); mn.y+=m*.35*cr; cav=mix(cav,.10+.30*cr+.55*fi,m); mir*=1.-m; spec*=1.-m; }
${CHAUSSEE}

vec3 pres(vec3 P){
  vec3 V=uCam-P; vec2 p=P.xz, uvN=(p-NEAR_O)/NEAR_S, gd=NEAR_S/vec2(1.,.75); float dist=length(V), alt=P.y/${f(S)}+${f(ALT0)}; V/=dist;
  vec2 g=textureGrad(tG,vec3(uvN*vec2(1.,.75),0.),DX/gd*2.2,DY/gd*2.2).xy; vec4 sh=textureGrad(tShade,vec3((p-NEAR_O)/${f(1024 * SNOW.cell)},0.),DX/${f(1024 * SNOW.cell)},DY/${f(1024 * SNOW.cell)}); float sun=sh.r, ao=sh.a, steep=length(g);
  vec4 dn=detail4(p); float n=dn.x, n1=dn.y, n2=dn.z, n3=dn.w; variantes(n1*4.+n2*5.+n3*1.4+40.);
  // Trou : sous la lèvre, le manteau en coupe (coupe = profondeur sous la surface), puis la roche ; le ciel se referme avec la profondeur, le soleil n'entre que par l'ouverture
  float trou=0., coupe=-1.; { vec2 q=p-uTr0.xy; float r=length(q)/uTr0.z; if(r<1.7){ float y=dot(uTr1,vec3(q,1.))-P.y, k=smoothstep(.02,.26,y+.20*n3+.12*(n-.5))*smoothstep(1.65,1.35,r), th=1.05+.40*n2+.45*n3, b=smoothstep(-.03,.05,y-th);
    sun*=1.-k*smoothstep(-.10,.22,length(q+uSunDir.xz*(max(y,0.)/max(dot(uSunDir,vec3(-uTr1.x,1.,-uTr1.y)),.05)))-uTr0.z*(.88-.11*max(y,0.)+.10*n2)); ao*=1.-k*(.25+.73*smoothstep(.1,2.5,y)); ao*=1.-.6*k*b*smoothstep(.5,.0,y-th); trou=k*smoothstep(.7,1.1,steep)*b; if(b<1.&&k>0.) coupe=y; } }

  // --- état du sol ---
  float d=depthAt(p), eff=effOf(d,n); vec4 st=textureGrad(tStat,uvN,DX/NEAR_S,DY/NEAR_S); float rock=st.r, water=st.g, canopy=st.b*25.;
  vec2 e=1.2/NEAR_S, gl=vec2(dl(uvN+vec2(e.x,0.))-dl(uvN-vec2(e.x,0.)),dl(uvN+vec2(0.,e.y))-dl(uvN-vec2(0.,e.y)))*(.45/2.4);
  float lev=.50*smoothstep(3.2,1.6,dot(p-uTr0.xy,p-uTr0.xy)/(uTr0.z*uTr0.z))+.85*clamp(rock-.12,0.,.45), amp=${f(DETAIL_AMP)}*clamp(1.6-d*2.2,.15,1.), eb=coupe>0.?max(eff-.04,.4*smoothstep(.0,.2,coupe)):eff-.04, fg=0., lg=max(length(DX),length(DY)), tR=max(trou,max(smoothstep(1.05,1.30,steep+.25*n3+lev),smoothstep(.36,.54,rock+n3*.07))*(coupe>0.?1.-smoothstep(.5,.9,steep):1.)), mince=smoothstep(.15,.10,eb), loinc=smoothstep(-.42,.42,(d-.04)/amp), hl=0., cl=0.; vec4 hb=vec4(0.,0.,.43,.55); vec3 rr=vec3(0.), rh=vec3(.4,.5,0.); float rb=0.; bool nu=mince>0.||(FP>.35&&loinc<.999);
  // La neige mince reste entre les touffes et se perd en traînées dans la pente ; les brins la percent. Le bord reste celui de la physique, à quelques centimètres de neige près
  if(nu&&FP<1.4){ if(lg>.12){ float m=smoothstep(.12,.30,lg); eb+=(etale(p,length(DX)>length(DY)?DX:DY,n)-n)*amp*m; }
    couche(steep>.02?-g:vec2(1.,0.),(n-.5)*.7+n3*.4); hb=touffes(p,2.9,.040); hl=trainee(p,5.1); { float sec=1.-smoothstep(.45,.66,water); fg=(.006+(hb.z-.43)*.10*sec+hl*.15*(.2+.8*sec))*mince; }
    if(water>.02) eb+=levre((1.-water)*${f(RIVE)}-.62-.30*n3,d,n2+.6*n1)*mince; }
  // Sur la roche, elle tient sur ce qui regarde le ciel : dessus des blocs, vires des falaises
  if(tR>.001&&(nu||trou>0.)&&FP<4.){ cl=max(trou,smoothstep(.92,1.25,steep+.2*n3+lev)); float hiv=smoothstep(1090.,1230.,alt+90.*n2); vec3 Ng=normalize(vec3(-g.x,1.,-g.y)); rr=roche(P,p,Ng,cl,n1,n2,n3,rh,rb);
    mince=max(mince,trou)*tR; fg=mix(fg,eb+(mix(.87,.735,smoothstep(.85,1.5,steep))-normalize(Ng+rr).y+.10*n3-.10*n2-.16*n1-.18*rb)*.5+(1.-hiv),cl*mince); }
  ao=mix(ao,.42+.58*ao,smoothstep(.85,1.6,steep)*(1.-trou));     // une paroi voit autant de nuages ou de neige éclairés que de ciel
  float eh=eb-fg, w=clamp((abs(dFdx(eh))+abs(dFdy(eh)))*.7,mix(.005,.0025,tR),.5), cover=mix(smoothstep(-w,w,eh)*mix(mix(.55,1.,smoothstep(.0,.055,eh)),1.,max(tR,smoothstep(.45,.66,water))),loinc,smoothstep(.35,1.4,FP));
  // Relief du bord : la neige finit en petite marche arrondie, au ras des touffes. Du côté opposé à la lumière elle fait une fine ombre sur l'herbe
  float el=smoothstep(.5,.12,FP)*smoothstep(.16,.0,eh)*(1.-tR), lis=0.; if(el>0.&&eh>-.06){ float h=max(FP,.05); vec2 de=vec2(detailAt(p+vec2(h,0.))-n,detailAt(p+vec2(0.,h))-n)/h*amp;
    if(eh>0.) gl+=de*(1.4+5.*smoothstep(.05,.0,eh))*el-hb.xy*1.2*el*smoothstep(.06,.01,eh)*smoothstep(.66,.45,water); else lis=el*(.40*smoothstep(-.030,.0,eh)+.60*smoothstep(-.012,.020,eh+dot(de,normalize(uSunDir.xz))*.11)); }

  if(water>.5&&eh>0.&&eh<.08){ float e=(1.-water)*${f(RIVE)}-.62-.30*n3, k=smoothstep(.22,.0,e)*smoothstep(-.26,-.10,e)*smoothstep(.08,.01,eh); if(k>0.) gl+=k*1.5*pente_eau(uvN,water); }   // lèvre arrondie au-dessus de l'eau
  // --- sol nu : calculé avant la neige, tassé dans trois entiers (packSnorm2x16, lui, coûte 0,4 ms sur Metal) ---
  uvec3 sol=uvec3(0u); if(cover<.999){
    vec3 c=vec3(0.); vec2 s=vec2(0.); vec3 m3=vec3(0.); float gr=.85, gsp=0., gm=0., gc=0., ro=0.;
    if(tR>.001){ // calcaire : pierres du pré patinées de lichen, sombres dans les creux ; paroi gris clair en bancs, coulures d'eau, un peu d'ocre sous les surplombs
      vec3 h=rh, Ng=normalize(vec3(-g.x,1.,-g.y)); m3=rr; ro=tR*mix(smoothstep(-FP*2.-.02,FP*2.+.02,h.x),1.,cl);
      c=mix(vec3(.125,.122,.116),vec3(.40,.380,.335),clamp(.16+.62*h.y+.64*n2*cl+.25*(h.x-.4),0.,1.)); c=mix(c,c*vec3(.60,.58,.47),smoothstep(.12,.5,n3+.6*(h.y-.5))*.55);
      if(cl>0.){ float co=mt(0.,vec2(abs(Ng.x)>abs(Ng.z)?P.z:P.x,P.y*.11),6.1,vec2(1.,0.),1.).z; vec3 f=mix(vec3(.283,.294,.312),vec3(.600,.593,.576),clamp(.46+.55*(h.y-.5)+.80*rb+.45*n2+.25*n3,0.,1.));
        f*=mix(vec3(1.),vec3(.50,.52,.55),smoothstep(.10,.42,co+.25*n3)*.65); f=mix(f,f*vec3(1.12,.98,.78),smoothstep(.08,.40,n3-.6*n2-.5*co)*.6); if(FP<.06) f*=1.+.55*smoothstep(.06,.02,FP)*mt(0.,vec2(P.x+P.z,P.y),.93,vec2(1.,0.),1.).z; c=mix(c,f,cl); }
      c*=(1.-(.52-.18*cl)*h.z)*clamp(1.+.85*(normalize(Ng+m3).y-Ng.y)+.40*dot(m3.xz,normalize(uSunDir.xz)),.58,1.5); gc=.5*h.z; if(trou>0.) c*=mix(1.,mix(1.1,.30,smoothstep(.2,3.6,dot(uTr1,vec3(p-uTr0.xy,1.))-P.y+n2)),trou); }   // calcaire lavé sous la lèvre, noir vers le fond
    if(ro<.999){ // herbe couchée par la neige : paille claire, brins bruns, terre dans les vides
      float h=clamp(hb.z*1.15,0.,1.), wt=smoothstep(-.07,.0,eh);
      vec3 v=herbe(h,hb.w,clamp(.54+(1.1*n2+.9*n3+1.1*hl)*mix(1.,.55,smoothstep(.08,.35,lg)),0.,1.),smoothstep(.02,.45,n1-n3*.6+.3*hl)*.7,wt);
      v=mix(v,vec3(.120,.092,.064)*(.55+.9*hb.w),smoothstep(1.2,5.5,canopy+3.*n3)*smoothstep(.75,.25,h)*.7);     // aiguilles tombées dans les creux
      c=mix(v,c,ro); gr=mix(mix(.9,.6,wt),.75,ro); gm=.015*wt; s=hb.xy*(1.-ro); m3*=ro; c*=1.-.45*lis*(1.-ro); gc=mix(.42*(1.-h)*smoothstep(.45,.04,FP)+.30*lis,gc,ro);
    } else gr=.75;
    float e=(1.-water)*${f(RIVE)}-.62-.30*n3-.16*(hb.z-.34)-.14*(n-.5);
    if(water>.02&&e<.80){ // ruisseau : fil d'eau encaissé, berge de terre noire, pierres du lit et des bords
      vec2 gw=pente_eau(uvN,water);
      float lit=smoothstep(max(FP*1.2,.02),-max(FP*1.2,.02),e), bk=smoothstep(.42,.0,e+.35*(hb.z-.43))*(1.-lit); vec4 b=mt(9.,p,3.0,vec2(.8,.6),.075); if(b.w>(.52+.5*n3)*smoothstep(.45,.10,abs(e+.05))) b=vec4(0.,0.,-1.,0.);
      c=mix(c,vec3(.070,.056,.041)*(.35+1.7*hb.z),bk*.85); s=s*(1.-.5*bk)+gw*1.15*bk; gc=max(gc,.60*bk*smoothstep(.55,.05,e)); gm=mix(gm,.05,bk);
      if(lit>.0){ vec4 a=mt(0.,p-OA*uTime*.55,1.9,OA,.075); float fo=smoothstep(.34,.60,1.3*a.z+.30*smoothstep(.2,.7,steep)+.5*smoothstep(-.7,.0,b.z)-.42), ec=trainee(p-OA*uTime*.45+.12*a.xy,2.3);
        c=mix(c,mix(mix(vec3(.010,.013,.013),vec3(.034,.030,.022),smoothstep(-.1,.5,n3)),vec3(.52,.57,.60),fo*.6),lit); s=mix(s,a.xy*1.2,lit); m3*=1.-lit; gr=mix(gr,.08,lit); gsp=.06*lit; gm=mix(gm,(.38+1.25*smoothstep(-.06,.34,ec+.35*a.z))*(1.-.75*smoothstep(-.30,-.02,e))*(1.-fo),lit); gc=mix(gc,.55*smoothstep(-.25,.0,e),lit); }
      gc=max(gc,.5*smoothstep(-.7,.0,b.z)); float pi=smoothstep(-FP*3.-.02,FP*3.+.02,b.z); c=mix(c,mix(vec3(.085,.080,.070),vec3(.29,.275,.245),fract(b.w*7.3))*(.42+.72*smoothstep(.0,.35,b.z)+.5*(n-.5)),pi); { float co=smoothstep(.26,.30+FP,b.z+.25*(n-.5))*smoothstep(.0,.02,d); c=mix(c,vec3(.86,.88,.90),co); gc*=1.-.8*co; } s=mix(s,b.xy,pi); gr=mix(gr,.55,pi); gm=mix(gm,.03,pi); gsp*=1.-pi;
    }
    sol=uvec3(tasse(vec4(sqrt(c),gr)),packHalf2x16(m3.xz-s),tasse(vec4(m3.y*.2+.5,gc,gm*.6,gsp*8.)));
  }
  { float a=textureLod(tSnowB,uvN,0.).a; if(a>.17) chaussee(p,a,d,dn,sol,cover); }      // la route (world/route.js) : lue ici et nulle part avant, un seul nombre de plus gardé en vie coûte 0,3 ms
  // --- état de la neige ---
  float kb=smoothstep(.12,.20,FP); vec4 A=vec4(0.), B=A; if(kb<1.){ A=cubic(tSnowA,p)*(1.-kb); B=cubic(tSnowB,p)*(1.-kb); } if(kb>0.){ A+=textureLod(tSnowA,uvN,0.)*kb; B+=textureLod(tSnowB,uvN,0.)*kb; }
  float wet=A.g, crust=A.b, wind=A.a, slab=B.r, press=B.g, debris=B.b+.24*smoothstep(4.4,2.2,length((p-uSom)*vec2(.85,1.15))+1.9*n3+1.2*n2);   // aux pieds de la Vierge, tout le monde a piétiné
  if(uDebug>.5) return vec3(d,eff,cover);

  // --- types, mêmes seuils que Snow.classify ---
  float j=(n-.5)*.10*smoothstep(.6,.25,FP), sl=slab+j*.6; vec2 s=vec2(0.); float om=1., cav=0.;
  if(slab>.03&&slab<.97&&FP<.35) sl=rive(p,uvN,s,om,cav);
  float tS=smoothstep(.40,.60,sl), r=1.-tS, tI=r*smoothstep(.675,.725,crust+j+.10*n3+.05*n2)*(1.-smoothstep(.46,.54,wet)); r-=tI; float tH=r*smoothstep(.38,.54,wet+j); r-=tH;
  float tW=r*smoothstep(.40,.60,wind+j)*smoothstep(-.08,.08,wind-crust); r-=tW; float tC=r*smoothstep(.27,.45,crust+j), tP=r-tC, db=smoothstep(.12,.45,debris+j);
  if(d>.15){ float k=smoothstep(.15,.6,d)*(1.-trou); g=mix(g,textureLod(tG,vec3(uvN*vec2(1.,.75),0.),2.6).xy,.9*k); gl*=1.-.75*k; }     // épaisse, elle efface les bosses du sol
  vec3 N0=normalize(vec3(-g.x-gl.x,1.,-g.y-gl.y)), mn=vec3(0.), L=uSunDir; float sk=atmosSun(P), n0=dot(N0,L), jour=sk*sun;
  vec3 alb=vec3(0.); float rough=.6, spec=0., mir=0., wrap=0., gli=0., gel=0.; bool ras=jour>.03&&FP<.30&&n0>0.;

  // --- neige ---
  if(cover>0.001){
    float pl=1.-smoothstep(.70,1.15,steep), fp=smoothstep(.20,.06,FP);
    // modelé : dos de neige de 4 à 15 u couchés dans le vent, creux plus sourds. Sous les nuages, rien d'autre ne dessine la pente
    vec4 ho=mt(0.,p,59.,WIND,mix(1.25,.42,jour)); float ep=smoothstep(.08,.45,d)*(1.-.5*tS)*(1.+.9*n1), cx=(ho.w-.5)*1.9; s+=ho.xy*ep; cav+=.15*max(0.,-cx)*ep;
    // reliefs de vent, par bancs : langues (tuile 1) et peau festonnée (tuile 2)
    float ven=smoothstep(1380.,1500.,alt), banc=smoothstep(-.14,.20,n1+.45*n2), ab=.36*tW*(.30+.70*banc)+.22*tI*(.55+.45*banc), ac=.45*tC*(.66+.34*banc)*(.30+.70*ven); vec4 la=vec4(0.), vg=vec4(0.); float fo=0.; varneige(n1*2.4+n2*.55+40.,n3);
    if(ab>.008){ la=langues(p,11.,fo); s+=la.xy*ab*(1.-.70*tI*smoothstep(.10,.0,la.w))*mix(.30,1.,jour); }
    if(ac>.02){ vg=mr(2.,p,13.,WIND,1.); vg.z=max(vg.z,0.); vec2 v=vg.xy*ac*mix(.6,1.,jour); s+=v/(1.+length(v)*mix(4.,.9,smoothstep(.18,.38,ac))); }
    if(ras&&fp>0.){ bool el=ab>ac; float h=el?la.z:vg.z, w=fp*(el?smoothstep(.05,.12,ab):.65*smoothstep(.20,.40,ac))*smoothstep(.44,.26,h); if(w>.02) om=min(om,mix(1.,creux(el?1.:2.,p,el?11.:13.,WIND,el?ab:ac,h,n0,el?fo:0.),w)); }     // ombre propre du plus fort des deux ; les dos ne sont à l'ombre de personne
    // poudre : un velours, rien que le modelé et un grain de sucre
    if(tP>.01){ alb+=vec3(.900,.915,.940)*tP; gli+=tP; }
    // croûte : peau unie, un peu satinée là où elle a regelé, éclats soulevés par endroits
    if(tC>.01){ float re=smoothstep(.16,.02,vg.z); alb+=mix(vec3(.872,.884,.906),vec3(.822,.844,.878),re)*tC; rough=mix(rough,mix(.58,.36,re),tC); spec+=.022*re*tC; mir+=.05*re*tC; gli+=.30*tC; }
    // glace : gris-bleu, polie, piquetée de regel ; la neige soufflée y reste posée en langues blanches et mates
    if(tI>.01){ float v=pl*smoothstep(.03,.22,la.w+.05*n3-.22*(1.-banc)); alb+=mix(vec3(.735,.795,.850),vec3(.895,.910,.935),v)*tI; rough=mix(rough,mix(.17,.60,v),tI); spec+=.09*(1.-.92*v)*tI; mir+=.70*(1.-v)*tI; gli+=.30*v*tI; gel=1.; }
    // neige soufflée : mate, langues serrées par bancs
    if(tW>.01){ alb+=mix(vec3(.868,.884,.912),vec3(.900,.912,.934),la.w)*tW; gli+=.18*tW; }
    // lourde : blanche et mouillée, reflet large, boulettes et mottes rondes par endroits
    if(tH>.01){ float zo=smoothstep(-.02,.22,n2*.7+n3*.5+.25*(wet-.5)), c=0.; if(zo>0.&&FP<.4){ vec4 a=mr(8.,p,13.,vec2(.8,.6),.13); s+=tH*a.xy*zo*smoothstep(.4,.12,FP)*mix(.62,1.,jour); c=max(a.z,0.)*zo; } alb+=mix(vec3(.835,.850,.872),vec3(.785,.805,.835),smoothstep(.45,.85,wet)*(1.-.8*min(c*2.,1.)))*tH; rough=mix(rough,.40,tH); spec+=.022*tH; mir+=.05*tH; gli+=.06*tH; }
    // plaque à vent : craie mate et unie, à peine bombée, aucun éclat
    if(tS>.002){ alb+=vec3(.848,.870,.902)*tS; rough=mix(rough,.95,tS); }
    // débris d'avalanche
    if(db>.002){ vec4 a=mr(3.,p,8.3,vec2(.8,.6),.40), b=mt(3.,p,3.1,vec2(.28,.96),.09); s=mix(s,a.xy+b.xy,db); alb=mix(alb,vec3(.80,.82,.85)*(.80+.22*smoothstep(.02,.42,a.z)),db); cav=mix(cav,.42*smoothstep(.20,.0,a.z),db); rough=mix(rough,.6,db); gli*=1.-db; mir*=1.-db; spec*=1.-db; if(ras&&db>.3) om=min(om,creux(3.,p,8.3,vec2(.8,.6),.40,a.z,n0,0.)); }
    vec3 gr=FP<.045?grain(p):vec3(0.); float ga=.40*tP+.26*tC+.03*tI+.30*tW+.42*tH+.10*tS; ga=mix(ga,.8,db)*smoothstep(.045,.008,FP)*(.35+.65*smoothstep(-.12,.22,n2+.5*n3)); if(gel>0.) gel=mix(.25,2.6*smoothstep(.06,.24,gr.x*gr.y*8.),smoothstep(.045,.020,FP));
    vec2 ld=normalize(L.xz); float tl=clamp(n0/sqrt(max(1.-n0*n0,1e-3)),.05,3.); s*=1.+1.5*(1.-jour); s+=gr.xy*ga; alb*=1.+.05*gr.z*ga;     // sous le gris l'oeil s'accroche aux moindres reliefs
    // tassement par les passages, minces bords gorgés d'eau
    alb*=1.-.05*press*(1.-tI); s*=1.-.35*press; float thin=smoothstep(.06,.0,eh)*smoothstep(1.2,.2,FP)*(1.-tR); alb=mix(alb,vec3(.60,.64,.66),thin*(.10+.55*smoothstep(.05,.40,n3+.4*n2))); mir+=thin*.04;
    // aiguilles et brindilles sous les arbres
    if(canopy>1.5&&FP<.3){ float lit=smoothstep(1.5,5.,canopy)*smoothstep(.55,.95,gr.z*.6+.5+n3*.4); alb=mix(alb,vec3(.22,.17,.12),lit*.14); }
    // traces
    if(FP<3.){
      vec2 q0=(p-uWin0.xy)/uWin0.z, q1=(p-uWin1.xy)/uWin1.z, a0=abs(q0-.5), a1=abs(q1-.5), ts=vec2(0.); float k0=smoothstep(.495,.44,max(a0.x,a0.y))*smoothstep(.090,.045,FP), k1=smoothstep(.495,.44,max(a1.x,a1.y))*smoothstep(1.2,.6,FP);
      float dep=(.150*tP+.085*tW+.075*tC+.016*tI+.115*tH+.080*tS)*(1.-.6*db)*smoothstep(.02,.22,d), c=0., k=0., so=0., ta=0., cr=0.;   // c : fond du sillon, k : profondeur, so : part privée de soleil, ta : présence, cr : ciel caché au pied des talus
      if(k0<1.){ vec3 R=vec3(ld,dep/tl); vec2 e=vec2(0.), o=e; vec4 u=vec4(0.), w=u; if(k1>0.) u=trl(tT1,q1,vec2(uWin1.z),uWin1.z/2048.,R,e); if(k1<1.) w=trl(tT2,uvN,NEAR_S,NEAR_S.x/2048.,R,o); u=mix(w,u,k1)*(1.-k0); ts=mix(o,e,k1)*(1.-k0); c=u.x; so=u.y; k=u.z; ta=u.w; cr=.22*c; }
      if(k0>0.){ vec2 e; vec4 b=mt(8.,p,.93,vec2(.8,.6),.018); float wl=(.036*tP+.016*tC+.024*tW+.012*tI+.030*tH+.014*tS)/max(tP+tC+tI+tW+tH+tS,1e-3), w=sqrt(wl*wl+FP*FP*3.), z=.5+.5*wl*${f(.5 / TBORD)}+.05*tI; TK=vec3(z-.5*w*${f(.5 / TBORD)},z+.5*w*${f(.5 / TBORD)},max(.16-b.z,-.36)*(.16*tP+.22*tC+.20*tW+.20*tH+.22*tS)*(1.-.8*tI)*smoothstep(.045,.012,FP));
        vec4 t=trk(q0,uWin0.z,e); if(t.a>.003){ float r=rai(t.r), g=t.g*(1.-.5*r); ta+=t.a*k0; c+=r*k0; k+=t.b*k0; cr+=r*(.10+.40*exp(-max(t.r-.5,0.)*7.))*k0; ts+=(e+b.xy*(g*2.2+2.*r*(1.-r))*smoothstep(.05,.012,FP)/max(dep,.02))*k0; alb*=1.+.05*g;
          if(ras&&FP<.09){ float h0=rel(t), o=1.; for(int i=0;i<4;i++){ float q=min(dep*1.1/tl,.30)*(i==0?.14:i==1?.36:i==2?.66:1.), h=rel(textureLod(tT0,(p+ld*q-uWin0.xy)/uWin0.z,0.)); o=min(o,1.-smoothstep(.02,.22,h-h0-q*tl/max(dep,.01))); } so+=(1.-o)*k0; } } }
      if(ta>.003){ float m=c*k; s*=1.-.75*max(m,.5*c); ts*=dep; s+=ts/(1.+.28*length(ts)); alb*=1.-vec3(.060,.048,.034)*m; cav+=min(1.,8.*dep)*cr*k*(1.-tI); gli*=1.-.8*m; rough=mix(rough,.42,.5*m); spec+=.012*m; om*=(1.-.80*min(so,1.))*(1.-.24*m); alb=mix(alb,vec3(.33,.27,.19),m*.55*smoothstep(.17,.03,eh)*(1.-tR)); }
    }
    alb/=max(tP+tC+tI+tW+tH+tS,1e-3); wrap=1.-.8*tI-.35*db; mn=vec3(-s.x,0.,-s.y)*pl; om=mix(1.,om,pl);
    // paroi : la projection à plat s'étire, on lit les strates de la neige en façade
    float mur=smoothstep(.85,1.35,steep); if(mur>0.){ bool x=abs(N0.x)>abs(N0.z)*(1.+n2+.4*n3); vec3 q=vec3(0.); float a=mt(0.,vec2(P.y*1.15+.5*n3,dot(p,vec2(.05,.04))),5.3,vec2(1.,0.),1.).z; fac(5.,P,1.6,x,.0022*fp,q); float c=fac(0.,P,7.3,x,.16,q).z; mur*=1.-tR; mn+=mur*q; alb=mix(alb,mix(vec3(.70,.755,.82),vec3(.88,.90,.935),smoothstep(-.35,.35,a+.3*c)),mur); cav+=mur*.22*smoothstep(-.1,-.35,a); gli*=pl; if(mur>0.&&trou<1.&&length(p-uTr0.xy)<uTr0.z*1.35) manteau(P,p,n3,mur*(1.-trou),alb,mn,cav,mir,spec); }
  }

  // --- sol nu, sous la neige mince et dans les trouées ---
  if(cover<.999){ vec4 q=detasse(sol.x), k=detasse(sol.z); vec2 o=unpackHalf2x16(sol.y);
    float ig=1.-cover; alb=mix(q.rgb*q.rgb,alb,cover); mn=mn*cover+vec3(o.x,k.x*5.-2.5,o.y)*ig; rough=mix(q.a,rough,cover); spec=spec*cover+k.a*.125*ig; mir=mir*cover+k.z*1.6667*ig; cav=cav*cover+k.y*ig; wrap*=cover; om=mix(1.,om,cover);
  }

  alb*=1.-.50*trou;      // la roche du trou, humide et sombre
  // --- lumière ---
  vec3 N=normalize(N0+mn), H=normalize(L+V); float nl=dot(N,L), wr=.14*wrap, li=max(0.,(nl+wr)/(1.+wr))*smoothstep(-.10,.06,n0), ca=clamp(1.-cav,0.,1.);
  vec3 S=atmosDirect(jour*(jour>.01?castShadow(P,N0):1.)); ao=mix(1.,ao,.85); om=.12+.88*om;
  float gris=min(1.,1.8*cover)*(1.-jour)*clamp(dot(N.xz-N0.xz,uCote)*2.6,-.12,.15); vec3 amb=ciel(N,N0)*(1.+gris*vec3(1.18,1.,.76))*ao*mix(1.,ca,.8), col=alb*(amb+S*li*om*mix(1.,ca,.5)); col+=alb*alb*wrap*S*vec3(.30,.55,.80)*.10*om*smoothstep(-.35,.25,nl)*(1.-smoothstep(.1,.6,nl));       // diffusion sous la surface, près du terminateur
  float fr=pow(1.-max(dot(N,V),0.),5.), ra=clamp(rough+FP*.12,.06,1.), a2=ra*ra; a2*=a2; float nh=max(dot(N,H),0.), dd=nh*nh*(a2-1.)+1.;
  if(spec>.0005){ float e=spec*(.35+.65*pow(1.-max(dot(V,H),0.),3.)*6.)*a2/(dd*dd+1e-6)*max(nl,0.); if(gel>0.) e=min(e,.05)+min(e,.65)*gel; col+=S*om*min(e,9.); }     // glace : le reflet se brise en paillettes, une par grain, au lieu d'une plaque blanche
  if(mir>.001){ vec3 R=reflect(-V,normalize(mix(N0,N,.75))); R.y=abs(R.y); col=mix(col,skyR(R)*ao,clamp(mir*(.10+.90*fr),0.,1.)); }
  if(gli>.01&&dist<90.&&jour>.02&&n0>0.) col+=S*om*gli*cover*eclats(p,N0,H)*8.*smoothstep(90.,12.,dist);
  return brume(col,P,dist);
}
`;
const FIN = /* glsl */`
void main(){
  PX=dFdx(vP); PY=dFdy(vP); DX=PX.xz; DY=PY.xz; float lx=length(DX), ly=length(DY); FP=sqrt(lx*ly+1e-9); LD=log2(max(FP*.75,max(lx,ly)*.42)*${f(TILE)});
  vec3 col=atmosCloudDepth(uCam,vP)>5.6?vec3(.6):shade(vP);          // noyé dans les nuages (< 0,4 % visible) : inutile de calculer la matière
  if(uDebug>.5){ gl_FragColor=vec4(col,1.); return; }
  gl_FragColor=vec4(atmosApply(max(col,0.),vP),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float h=hsh(gl_FragCoord.xy); gl_FragColor.rgb=atmosTrame(gl_FragColor.rgb,h)+(h-.5)/255.;
}`;
// Anneaux au bord de la grille de neige : fondue sur 28 u avec la loi des montagnes. Anneaux du coeur : neige seule (moins cher). Nappe lointaine : montagnes seules
export const FRAG = (glsl, atmos) => /* glsl */`${COMMUN(glsl, atmos)}${PRES}
vec3 shade(vec3 P){ vec2 p=P.xz; float k=smoothstep(2.,30.,min(-SN_O.x-abs(p.x),-SN_O.y-abs(p.y))); if(uDebug>1.5) return vec3(0.,1.,0.); return k<=0.?loin(P):k>=1.?pres(P):mix(loin(P),pres(P),k); }${FIN}`;
export const FRAGP = (glsl, atmos) => /* glsl */`${COMMUN(glsl, atmos).replace(/vec3 loin\(vec3 P\)\{[\s\S]*$/, '')}${PRES}
vec3 shade(vec3 P){ return uDebug>1.5?vec3(0.,1.,0.):pres(P); }${FIN}`;
export const FRAGL = (glsl, atmos) => /* glsl */`${COMMUN(glsl, atmos)}
vec3 shade(vec3 P){ return uDebug>.5?vec3(0.,1.,0.):loin(P); }${FIN}`;
