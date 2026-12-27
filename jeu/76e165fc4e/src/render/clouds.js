// Mer de nuages, plafond et volutes. La couche moyenne d'atmosphere.js est déjà dans l'image (chaque matériau l'applique) :
// on marche le rayon dans la vraie couche, à demi-résolution, puis on remplace l'une par l'autre à pleine résolution.
import * as THREE from 'three';
import { atmosUniforms, ATMOS_GLSL } from './atmosphere.js';
import { depthUniforms, DEPTH_GLSL } from './post.js';
import { smooth } from '../core/noise.js';
import { CLOUD, toY } from '../core/constants.js';
import { LEGER } from '../core/ecran.js';
import { allegerNuages, PAS_NUAGES } from './leger.js';

const N = LEGER ? 512 : 1024, HAUT = 12, BAS = 9, PEND = 66, RIVE = 7200, RN = 400;                        // tuile de relief ; débords (u) du relief au-dessus et au-dessous de la couche moyenne ; hauteur (u) des lambeaux qui pendent du plafond ; carte des rives : côté (u), texels
const H0 = toY(CLOUD.top) - 5;
// ---------- tuile de relief périodique : houle, moutons, petits bourgeons ----------
const RELIEF = /* glsl */`varying vec2 vUv;
float h1(ivec2 c, int s){ uint n=uint(c.x)*1597334677u^uint(c.y)*3812015801u^uint(s)*2798796415u; n=(n^(n>>16))*2246822519u; n=(n^(n>>13))*3266489917u; return float(n^(n>>16))/4294967295.; }
float gr(ivec2 c, vec2 f, int P, int s){ float a=6.2831853*h1(((c%P)+P)%P,s); return dot(vec2(cos(a),sin(a)),f); }
float pn(vec2 u, int P, int s){ vec2 x=u*float(P), i=floor(x), f=x-i, w=f*f*f*(f*(f*6.-15.)+10.); ivec2 c=ivec2(i); return 1.5*mix(mix(gr(c,f,P,s),gr(c+ivec2(1,0),f-vec2(1,0),P,s),w.x),mix(gr(c+ivec2(0,1),f-vec2(0,1),P,s),gr(c+1,f-1.,P,s),w.x),w.y); }
// Dômes serrés les uns contre les autres : 1 au sommet, 0 dans les creux
float bourgeon(vec2 u, int P, int s){ vec2 x=u*float(P), i=floor(x), f=x-i; float r=0.; for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++){ ivec2 o=ivec2(a,b), c=((ivec2(i)+o)%P+P)%P; vec2 d=vec2(o)+vec2(h1(c,s),h1(c,s+1))-f; float k=max(0.,1.-dot(d,d)*(.75+.6*h1(c,s+2))); r+=k*k*k*k*k*k; } return pow(r,1./6.); }
void main(){ vec2 u=vUv; u+=.030*vec2(pn(u,5,1),pn(u,5,2))+.010*vec2(pn(u,17,3),pn(u,17,4));
  float houle=pn(u,3,5)+.55*pn(u,7,6)+.30*pn(u,15,7), m=smoothstep(-.45,.55,pn(u,4,8)+.5*pn(u,9,9));
  float r=.416+.24*houle+mix(.14,.40,m)*(bourgeon(u,12,20)-.62)+mix(.07,.22,m)*(bourgeon(u,29,30)-.62)+mix(.03,.11,m)*(bourgeon(u,67,40)-.62)+.02*pn(u,120,50);
  gl_FragColor=vec4(r,0.,0.,1.); }`;
const PENTE = /* glsl */`uniform sampler2D t; varying vec2 vUv; float f(vec2 o){ return textureLod(t,vUv+o/${N}.,0.).r; }
void main(){ float r=f(vec2(0.)); gl_FragColor=vec4(r,(f(vec2(1.,0.))-f(vec2(-1.,0.)))*${N / 2}.,(f(vec2(0.,1.))-f(vec2(0.,-1.)))*${N / 2}.,1.15*r-.45*textureLod(t,vUv,3.).r-.35*textureLod(t,vUv,4.5).r-.35*textureLod(t,vUv,6.).r); }`;

// ---------- commun aux deux passes : rayon du pixel, épaisseur moyenne déjà dans l'image ----------
const RAYON = /* glsl */`precision highp float; varying vec2 vUv;
${ATMOS_GLSL}${DEPTH_GLSL}
uniform vec3 uRx, uRy, uRz; uniform vec2 uY;                  // axes de la caméra (à l'échelle de l'image), bornes de la couche
vec3 rayon(ivec2 f){ vec2 n=(vec2(f)+.5)*uRes.zw*2.-1.; return uRz+n.x*uRx+n.y*uRy; }
float loin(float z, vec3 r){ return z>=1.?4e6:linZ(z)*length(r); }
float dejaLa(float z, vec3 v, float d){ return z>=1.&&uCam.y>uFogY.w?0.:min(atmosCloudDepth(uCam,uCam+v*d),14.); }   // le ciel se dessine sans nuages quand on est au-dessus`;
// ---------- relief et lumière du dessus, communs aux deux marches ----------
const CORPS = (bord) => /* glsl */`${RAYON}
uniform sampler2D tN, tRive; uniform float uLam; uniform vec4 uDer; uniform vec3 uPix;     // uPix : angle d'un pixel, nombre de pas, 1 = oeil dans le nuage (lumière plus chaude)
const float LA=640., LB=2370., LC=128., AA=24., AB=30., AC=3.2;      // tailles (u) et hauteurs (u) des trois lectures de la tuile
const mat2 RA=mat2(.94,-.34,.34,.94), RB=mat2(.60,.62,-.80,.46), RC=mat2(.28,.96,-.96,.28);
vec4 A, B, C; float kc; vec3 S; vec2 Lh;
float BORD=${bord};      // épaisseur (u) du bord de la nappe, du vide au plein
float rampe(float s){ return s<=0.?0.:s<BORD?s*s/(2.*BORD):s-.5*BORD; }
float couvert(float sp, float so){ float d=so-sp; return abs(d)<.02?clamp(so/BORD,0.,1.):(rampe(so)-rampe(sp))/d; }      // part du pas prise dans la couche, bord compris : intégrale exacte, donc pas de marches
vec4 lire(vec2 p, float L, mat2 R, float e){ vec4 n=textureLod(tN,R*p/L,log2(e*${N}./L)); n.yz=(n.yz*R)/L; return n; }
// Couleur à la profondeur dep sous le dessus. g : pente du relief, cv : creux ou bosse, o : part du soleil qui arrive jusque-là
vec3 teinte(float dep, vec3 v, float dans, vec2 g, float cv, float o){
  float mu=max(dot(v,uSunDir),0.), m2=mu*mu, m8=m2*m2*m2*m2, nl=uSunDir.y+1.6*(dot(normalize(vec3(-g.x,1.,-g.y)),uSunDir)-uSunDir.y), lit=max(nl*.45+.12,.02)*clamp(1.+1.5*cv,.4,1.5)*o, ao=clamp(1.+1.2*cv,.55,1.3);
  vec3 c=S*(lit+.10*dans)*exp(-.045*dep)+(uCielH*.42+uCielZ*.5)*ao*exp(-mix(.02,.10,dans)*dep)*(1.-.30*dans)+S*o*(m8*.34+m2*.05)*exp(-.10*dep);
  vec3 gr=uGris*(1.+.50*(A.x-.5)+.80*(B.x-.5)+.55*A.w+.40*C.w*kc+(.55+.9*uDans)*(C.x-.5)*kc+(.12-.08*uDans)*dot(v.xz,normalize(uSunDir.xz)))+S*.035*m8;
  return mix(gr*atmosDans(v),c,exp(-.075*dep)); }
float trou(vec2 q){ return uTrou.x>0.?smoothstep(1.02-uTrou.x,1.24-uTrou.x,atmosTrouee(q)):0.; }
// Trouée vue à travers la couche : bords effilochés, et l'épaisseur la referme quand le regard rase
float trouVue(vec2 q, float vy, float e){ if(uTrou.x<=0.) return 0.; float k=smoothstep(.10,.50,abs(vy)); if(k<=0.) return 0.; vec4 a=lire(q+uDer.xy,210.,RC,e), b=lire(q+uDer.zw,57.,RA,e); return k*smoothstep(1.04-uTrou.x,1.42-uTrou.x,atmosTrouee(q)+1.1*(a.x-.5)+.7*(b.x-.5)); }
// Paquets de brume : n, puis pente vers le soleil. Chaque lecture est tendue dans une direction différente : à trois elles font des paquets, pas des rayures
vec2 paquets(vec3 p, float e){ vec2 q=p.xz; vec4 a=lire(q+vec2(.67,-.43)*p.y-uDer.xy*2.1,205.,RC,e), b=lire(vec2(.6*q.x-.8*q.y,(.8*q.x+.6*q.y)*.62+p.y*1.5)-uDer.yx*3.4,83.,RA,e), g=lire(vec2(.8*q.x+.6*q.y,(.8*q.y-.6*q.x)*.6-p.y*1.7)+uDer.xy,31.,RB,max(e,.2));
  return vec2(.66*(a.x-.5)+.80*(b.x-.5)+.58*(g.x-.5)*smoothstep(7.,2.,e),dot(a.yz+.5*b.yz,normalize(uSunDir.xz))); }
float solY(vec2 p){ float z=textureLod(tRive,p/${RIVE}.+.5,0.).z; return z<.01?-999.:z*256.-140.+${H0.toFixed(2)}; }      // tout en bas de la carte : pas de versant
// Lambeaux restés accrochés à la pente au sortir des nuages : densité et part de soleil. Ils montent de la nappe et rampent au ras du sol ; au large, sans pente où s'accrocher, ils restent couchés sur la nappe (H : hauteur permise)
vec2 lambeau(vec3 p, float e){ float w=p.y-uFogY.w; if(w>16.) return vec2(0.); float y=solY(p.xz), H=mix(3.,16.,smoothstep(-26.,-4.,y-uFogY.w)), h=p.y-max(y,uFogY.w-5.), k=smoothstep(H,H*.3,w)*smoothstep(-9.,-2.,h)*smoothstep(15.,7.,h)*smoothstep(-16.,-3.,y-uFogY.w); if(k<.02) return vec2(0.); vec2 n=paquets(p,e);
  return vec2(smoothstep(.0,.22,n.x+.09-h*.011)*k,clamp(.62-9.*n.y+h*.02,.12,1.25)); }
// Traversée des lambeaux : couleur et part cachée, devant tout le reste
vec4 lambeaux(vec3 v, float ds, vec3 s){
  float R=min(ds,230.), k=pow((R+12.)/22.,1./4.), z=22., x=10., m=max(dot(v,uSunDir),0.), T=1.; m*=m; vec3 c0=uCielH*.46+uCielZ*.5, c1=s*(.30+.10*m+.75*m*m*m*m), L=vec3(0.);
  if(R>12.) for(int i=0;i<4;i++){ z*=k; float y=z-12., d=y-x, t=.5*(x+y); vec2 l=lambeau(uCam+v*t,max(d*.05,.3)); float dT=1.-exp(-.07*uLam*l.x*d*smoothstep(30.,70.,t)); L+=T*dT*(c0+c1*l.y); T*=1.-dT; x=y; } return vec4(L,1.-T); }`;
// ---------- de dedans et de dessous : marche à pas réguliers. Sortie : couleur propre du nuage, épaisseur optique en plus (ou en moins) de la couche moyenne ----------
const MARCHE = /* glsl */`${CORPS('4.5')}
// Relief au point p (e : finesse). Rend l'altitude du dessus ; la lumière arrive de biais, on lit le dessus là où passe le rayon de soleil
float relief(vec3 p, float t, float e){
  vec2 s=p.xz+Lh*max(uFogY.w-14.-p.y,0.); A=lire(s+uDer.xy,LA,RA,e); B=lire(s+uDer.zw,LB,RB,e); kc=smoothstep(mix(1100.,420.,uPix.z*step(uFogY.x,uCam.y)),60.,t); C=kc>0.?lire(p.xz+p.y*vec2(.55,-.4)+uDer.xy*1.6,LC,RC,max(e,.25)):vec4(.5,0.,0.,0.);
  float h=uFogY.w-3.+AB*(B.x-.5)+AA*(A.x-.5)+AC*kc*(C.x-.5); return h-max(h-uFogY.w+1.,0.)*uTrou.y*smoothstep(130.,40.,t); }      // sorti des nuages, aucune vague ne recouvre le skieur
float toit(float t){ return uFogY.w-1.+27.*(1.-uTrou.y*smoothstep(130.,40.,t)); }      // plafond sûr de relief() : les trois lectures à leur maximum
vec3 peau(float dep, vec3 v){ return teinte(dep,v,uPix.z,AB*B.yz+AA*A.yz+AC*kc*C.yz,B.w*1.4+A.w*1.3+C.w*.3*kc,1.); }
void main(){
  ivec2 f=ivec2(gl_FragCoord.xy)*2; vec3 r=rayon(f), v=normalize(r); float z=texelFetch(tDepth,f,0).r, ds=loin(z,r), y0=uCam.y; float l0=dot(uSunCol,vec3(.2126,.7152,.0722)); S=mix(uSunCol,vec3(l0),.42); Lh=uSunDir.xz/max(uSunDir.y,.12);
  // portion du rayon dans la couche, arrêtée à son coeur : au-delà, soit c'est opaque, soit une trouée laisse voir l'autre côté
  float iy=1./(abs(v.y)<1e-5?1e-5:v.y), pend=y0<uFogY.x?26.:0., bas=y0>uFogY.z-4.?uFogY.z-8.:uFogY.x-${BAS}., haut=y0<uFogY.y?uFogY.y+4.:uY.y; if(pend>0.&&v.y>0.) bas-=pend*smoothstep(500.,2000.,min((bas-y0)*iy,ds)); float a=(bas-y0)*iy, b=(haut-y0)*iy, t0=max(min(a,b),0.), t1=min(max(a,b),ds), T=1., moy=0., w=0.; vec3 L=vec3(0.);
  // sous une couche déchirée, l'air humide montre les rayons
  if(uTrou.x>0.&&y0<uFogY.y){ float R=min(min(ds,v.y>0.?(uFogY.y-y0)*iy:ds),min(420.,2./max(atmosBeta(y0),1e-4))), s=0.; for(float i=.5;i<7.;i+=1.){ vec3 p=uCam+v*(R*i/7.); s+=trou(p.xz+Lh*(uFogY.z-p.y)); } float m=max(dot(v,uSunDir),0.), k=1.-exp(-R*.0011*s/7.); L=k*S*(.55+1.3*m*m*m); T-=k; }
  if(uLam>0.){ vec4 l=lambeaux(v,ds,S); L=l.rgb; T=1.-l.a; moy=l.a*40.; }
  // sous le plafond, des lambeaux pendent de la couche et s'accrochent aux versants
  if(y0<uFogY.x){ float a=(uFogY.x-${PEND}.-y0)*iy, b=(uFogY.x+4.-y0)*iy, c=max(min(a,b),34.); b=min(min(max(a,b),ds),1900.); a=max(c,z<1.?b-130.:0.); if(b>a){ float k=sqrt(b/a), x=a, f=smoothstep(0.,-14.,y0-uFogY.x);
    for(float i=0.;i<2.&&T>.03;i+=1.){ float y=x*k, t=.5*(x+y); vec3 p=uCam+v*t; float w=uFogY.x-p.y, g=f*smoothstep(${PEND}.,${PEND - 26}.,w)*smoothstep(34.,110.,t)*smoothstep(1900.,1300.,t), h=g>.03?p.y-solY(p.xz):99.; g*=smoothstep(-10.,2.,h)*smoothstep(64.,24.,h); if(g>.03){ vec2 n=paquets(p,max((y-x)*.09,.5));
      float dT=1.-exp(-.075*g*(y-x)*smoothstep(.0,.26,n.x+.10-w*.0040-h*.0030)); L+=T*dT*atmosVoile(uGris*clamp(.97-4.*n.y-w*.0015,.80,1.10),v,t,p.y); T*=1.-dT; } x=y; } moy=(1.-T)*.5*(a+b); w=1.-T; } }
  if(t1<=t0){ gl_FragColor=T<1.?vec4(L/(1.-T),-log(T)):vec4(y0>uFogY.w?atmosVoile(uCloudCol,v,ds,y0):uCloudCol,0.); return; }
  float ta=dejaLa(z,v,ds), ts=t1; if(y0<uFogY.w&&y0>uFogY.x) t1=min(t1,max(60.,9./max(atmosBeta(y0),.004)));       // dedans : rien à voir au-delà de quelques longueurs de brouillard
  float n=uPix.y, q=pow((t1+7.)/(t0+7.),1./n), tp=t0, t=t0, sp=0., mp=0., td=max((uFogY.z-y0)*iy,0.), tr=1.-.98*trouVue(uCam.xz+v.xz*td,v.y,td*uPix.x*1.5), pas=t0; vec3 cd=uCloudCol;
  for(float i=0.;i<=n;i+=1.){
    t=pas; pas=(t0+7.)*pow(q,i+1.)-7.; vec3 p=uCam+v*t;
    if(sp<=0.&&p.y>toit(t)&&(i>=n||uCam.y+v.y*pas>toit(pas))){ sp=-1.; mp=0.; tp=t; continue; }      // ce pas et le suivant passent au-dessus de toute vague : rien à y lire
    float dt=t-tp, so=relief(p,t,max(t*uPix.x*1.2,max(dt,.3)*.24))-p.y, hb=uFogY.x+9.*(.5-B.x)+6.*(.5-A.x)-pend*smoothstep(500.,2000.,t)*smoothstep(.42,.72,.55*B.x+.45*A.x), lo=clamp((p.y-hb)/(uFogY.y-uFogY.x),0.,1.);
    float dm=uFogB.y*lo*clamp(1.+(2.6+.8*uDans)*(C.x-.5)*kc+1.2*(A.x-.5),.12,2.4)*tr;
    float dT=i<.5?0.:1.-exp(-.5*(dm+mp)*couvert(sp,so)*(t*atmosPres(t)-tp*atmosPres(tp))), tq=tp; vec3 cp=cd; if(so>0.){ cd=peau(max(so-1.,0.),v); if(i<.5||sp<=0.) cp=cd; } sp=so; mp=dm; tp=t;
    if(dT>0.){ L+=T*dT*.5*(cp+cd); moy+=T*dT*.5*(tq+t); w+=T*dT; T*=1.-dT; if(T<.01) break; }
  }
  if(ts>=max(a,b)&&(b>a?y0<uFogY.y:y0>uFogY.z-4.)){ float o=T*tr; L+=o*cd; moy+=o*t1; w+=o; T-=o; }
  float op=1.-T; vec3 c=op>1e-4?L/op:uCloudCol;
  if(w>1e-4){ moy/=w; if(uPix.z<.99){ vec3 p=uCam+v*moy; float so=relief(p,moy,max(moy*uPix.x*1.6*inversesqrt(max(abs(v.y),.02)),.6))-p.y; c=mix(c,peau(max(so-1.,0.),v),.38*(1.-uPix.z)); }   // un peu de la forme nette, au point moyen d'arrêt du regard
    if(y0>uFogY.y) c=atmosVoile(c,v,moy,uCam.y+v.y*moy); }
  gl_FragColor=vec4(c,min(-log(max(T,1e-6)),14.)-ta); }`;
// ---------- de dessus : on cherche où le regard entre dans la nappe, on resserre ce point, puis on traverse le bord à pas courts ----------
const DESSUS = /* glsl */`${CORPS('8.')}
vec4 Rv; float fond, ras, AD;                    // AD : hauteur des petits bourgeons, plus gonflés une fois sorti ; Rv.x : soleil que les montagnes laissent passer, Rv.y : rive (1 où le sol affleure)
// Près d'une pente la houle s'éteint et le nuage remonte un peu en lambeaux : le bord ne creuse jamais sous ce que l'image a gardé du sol
float forme(float hv, float c){ return mix(hv,max(hv,-4.)*.5+8.*(c-.5)+1.,Rv.y); }
void rive(vec3 p, float t){ Rv=textureLod(tRive,p.xz/${RIVE}.+.5,0.); Rv.y=max(Rv.y,smoothstep(60.,6.,fond-t)); kc=max(smoothstep(420.,60.,t),smoothstep(1800.,900.,t)*Rv.y); }
// au loin, au ras de l'horizon, les vagues ne se lisent plus que par leur lumière : leur découpe, plus fine que le pixel, scintillerait. t*ras : longueur du pixel couché sur la nappe
float nappe(vec3 p, float t, float e){
  A=lire(p.xz+uDer.xy,LA,RA,e); B=lire(p.xz+uDer.zw,LB,RB,e); rive(p,t); C=kc>0.?lire(p.xz+uDer.xy*1.6,LC,RC,max(e,.25)):vec4(.5,0.,0.,0.);
  float h=uFogY.w-3.+forme((AB*(B.x-.5)+AA*(A.x-.5))*mix(1.,.2,smoothstep(7.,45.,t*ras))+AD*kc*(C.x-.5),mix(.5,C.x,kc)); return h-max(h-uFogY.w+1.,0.)*uTrou.y*smoothstep(130.,40.,t); }
float fin1(float t){ return max(t*uPix.x*1.5,min(2.+t*.03,7.)); }      // finesse du relief cherché : les tout petits bourgeons ne se lisent que dans la lumière, sinon les crêtes se découpent en escalier
// Couleur de la peau du nuage au point p. L'empreinte du pixel, longue et étroite, est lue telle quelle : ni stries, ni flou inutile
vec3 peau(vec3 p, vec3 v, float t, float l){
  float e=t*uPix.x*1.1+l*.012, k=length(v.xz)+1e-4; vec2 u=v.xz/k, gv=u*(e/max(abs(v.y),.05)+l*.05), gu=vec2(-u.y,u.x)*max(e,.4); rive(p,t); float k0=kc; kc=max(kc,smoothstep(900.,200.,t));      // k0 : part des petits bourgeons dans la forme ; au-delà ils ne se lisent plus que dans la lumière
  A=textureGrad(tN,RA*(p.xz+uDer.xy)/LA,RA*gu/LA,RA*gv/LA); B=textureGrad(tN,RB*(p.xz+uDer.zw)/LB,RB*gu/LB,RB*gv/LB); A.yz=(A.yz*RA)/LA; B.yz=(B.yz*RB)/LB; if(kc>0.){ C=textureGrad(tN,RC*(p.xz+uDer.xy*1.6)/LC,RC*gu/LC,RC*gv/LC); C.yz=(C.yz*RC)/LC; }
  float hv=AB*(B.x-.5)+AA*(A.x-.5), h=uFogY.w-3.+forme(hv+AD*k0*(C.x-.5),mix(.5,C.x,k0)), te=uSunDir.y/length(uSunDir.xz), m=1.;
  // une vague fait de l'ombre à la suivante : trois regards vers le soleil
  vec2 d=normalize(uSunDir.xz); float x=16.; for(int i=0;i<3;i++,x*=3.1){ vec2 s=p.xz+d*x; float hs=AB*(lire(s+uDer.zw,LB,RB,max(e,x*.2)).x-.5)+AA*(lire(s+uDer.xy,LA,RA,max(e,x*.2)).x-.5); m=min(m,te-(hs-hv)/x); }
  float o=mix(smoothstep(-.16,.20,m),1.,.22)*mix(1.,Rv.x,.86), a=1.-.6*Rv.y;
  return teinte(max(h-p.y-1.,0.),v,0.,(AB*B.yz+AA*A.yz+AD*kc*C.yz)*a,(B.w*1.4+A.w*1.1)*a+C.w*.75*kc,o); }
void main(){
  ivec2 f=ivec2(gl_FragCoord.xy)*2; vec3 r=rayon(f), v=normalize(r); float z=texelFetch(tDepth,f,0).r, ds=loin(z,r), y0=uCam.y; float l0=dot(uSunCol,vec3(.2126,.7152,.0722)); S=mix(uSunCol,vec3(l0),.42); Lh=vec2(0.); kc=0.; AD=AC+3.4*uTrou.y; C=vec4(.5,0.,0.,0.); fond=z<1.?ds:1e6; ras=uPix.x/max(abs(v.y),.001);
  float iy=1./(abs(v.y)<1e-5?1e-5:v.y), a=(uFogY.z-14.-y0)*iy, b=(uFogY.w+${HAUT}.-y0)*iy, fin=max(a,b), t0=max(min(a,b),0.), t1=min(fin,ds), T=1., moy=0., w=0.; vec3 L=vec3(0.);
  if(uLam>0.){ vec4 l=lambeaux(v,ds,S); L=l.rgb; w=l.a; T=1.-w; moy=w*40.; }
  if(t1<=t0){ gl_FragColor=w>1e-4?vec4(L/w,-log(T)):vec4(atmosVoile(uNappe,v,min(ds,5000.),y0),0.); return; }      // la couleur sert aux pixels voisins, au ras de l'horizon
  float ta=dejaLa(z,v,ds), td=max((uFogY.z-y0)*iy,0.), tr=1.-.98*trouVue(uCam.xz+v.xz*td,v.y,td*uPix.x*1.5), be=uFogB.y*tr, t=t0, tp=t0, so=0., sp=-1., i=0., pas=0., tm=v.y<0.?(y0-uFogY.w)/-v.y:1e9; bool rase=false;      // tm : où le regard croise le dessus de la couche moyenne
  vec3 cd=vec3(0.);
  for(int s=0;s<3;s++){
    // chaque pas dépend de la hauteur au-dessus des vagues, sans descendre sous ce qu'une crête a d'épaisseur pour voiler quelque chose
    bool touche=false; for(;i<uPix.y;i+=1.){ so=nappe(uCam+v*t,t,fin1(t))-(y0+v.y*t); if(so>0.){ touche=true; break; } if(t>=t1) break; tp=t; sp=so; pas=max(-1.35*so/(mix(.36,.08,smoothstep(150.,2600.,t))-v.y),min(2.+t*.04,7.)+t*.005); if(i==uPix.y-2.){ if(tm<t1){ touche=rase=true; t=tp=max(t,tm); so=.1; break; } t=t1; } else t=min(t+pas,t1); }      // à bout de pas, le regard rase la nappe : il s'arrête où il croise son niveau moyen, ou finit contre la pente toute proche
    if(!touche) break;
    if(t>tp+.05) for(int k=0;k<3;k++){ float tm=mix(tp,t,clamp(sp/(sp-so),.1,.9)), sm=nappe(uCam+v*tm,tm,fin1(tm))-(y0+v.y*tm); if(sm>0.){ t=tm; so=sm; } else { tp=tm; sp=sm; } }
    BORD=mix(8.,3.,Rv.y); vec2 g=(AB*B.yz+AA*A.yz)*(1.-.6*Rv.y); float l=sqrt(2.*BORD/(uFogB.y*clamp(dot(g,v.xz)-v.y,.03,1.))), ms=0., ws=0., pm=0., T0=T; pas=min(l*.35,6.+t*.012); tp=t; sp=min(so,0.);
    for(int k=0;k<6;k++){ t=min(tp+pas,t1); pas*=1.3; so=nappe(uCam+v*t,t,max(fin1(t),(t-tp)*.2))-(y0+v.y*t); float dT=1.-exp(-be*clamp(1.+1.6*(C.x-.5)*kc,.3,2.)*couvert(sp,so)*(t-tp)); ms+=T*dT*.5*(tp+t); ws+=T*dT; T*=1.-dT; tp=t; sp=so; pm=max(pm,so/(t*uPix.x+.02)); if((T<.012&&pm>1.6)||t>=t1) break; }
    // pm : de combien de pixels le regard s'enfonce sous la crête ou la rive. À moins d'un et demi elle ne couvre qu'une part du pixel : la découpe est lissée
    if(ws>1e-5){ ms/=ws; ws*=clamp(pm/1.6,0.,1.); T=T0-ws; cd=peau(uCam+v*ms,v,ms,l); L+=ws*cd; moy+=ws*ms; w+=ws; }
    if(s==2&&so<=0.&&tm<t1) rase=true;      // trois crêtes effleurées et l'horizon encore loin : la nappe finit par l'arrêter
    if(rase||s==2&&so>0.&&tp<t1){ if(ws<=1e-5) cd=peau(uCam+v*tp,v,tp,l); ws=T*(rase?tr*clamp((t1-tm)*-v.y/(t1*uPix.x*1.6),0.,1.):1.-exp(-be*(t1-tp))); L+=ws*cd; moy+=ws*tp; w+=ws; T-=ws; break; }      // toujours dedans : le reste du chemin est plein
    if(T<.012||tp>=t1) break; pas=0.;
  }
  if(ds>=fin&&v.y<0.){ float o=T*tr; if(w<=1e-3) cd=peau(uCam+v*t1,v,t1,30.); L+=o*cd; moy+=o*t1; w+=o; T-=o; }
  float op=1.-T; vec3 c=op>1e-4?L/op:uCloudCol; if(w>1e-4){ moy/=w; c=atmosVoile(c,v,moy,y0+v.y*moy); }
  gl_FragColor=vec4(c,min(-log(max(T,1e-6)),14.)-ta); }`;
// ---------- ce que le relief fait à la nappe, vu d'en haut : ombre des montagnes (r), rive (g), hauteur du sol (b). Une bande par image ----------
const RIVAGE = (glsl) => /* glsl */`${glsl}
uniform vec3 uS; uniform float uH; varying vec2 vUv;
float lin(highp sampler2D t, vec2 o, float c, ivec2 n, vec2 p){ vec2 u=clamp((p-o)/c-.5,vec2(0.),vec2(n)-1.001), i=floor(u), q=u-i; ivec2 k=ivec2(i); return mix(mix(texelFetch(t,k,0).r,texelFetch(t,k+ivec2(1,0),0).r,q.x),mix(texelFetch(t,k+ivec2(0,1),0).r,texelFetch(t,k+ivec2(1,1),0).r,q.x),q.y); }
float sol(vec2 p){ vec2 e=abs(p-MID_O-.5*MID_S)/(.5*MID_S); return max(e.x,e.y)<.97?lin(tMid,MID_O,MID_C,MID_N,p):lin(tFar,FAR_O,FAR_C,FAR_N,p); }
void main(){ vec2 p=(vUv-.5)*${RIVE}., d=normalize(uS.xz); float te=uS.y/length(uS.xz), t=26., m=1., h=0.; for(int i=0;i<34;i++){ m=min(m,(uH+te*t-sol(p+d*t))/t); t*=1.15; }
  for(int i=0;i<9;i++) h+=sol(p+vec2(i%3-1,i/3-1)*9.); gl_FragColor=vec4(smoothstep(-.03,.10,m),smoothstep(-34.,-7.,h/9.-uH),(sol(p)-uH+140.)/256.,1.); }`;
// ---------- pleine résolution : retire la couche moyenne, pose la vraie. Remontée guidée par la profondeur ----------
const POSE = /* glsl */`${RAYON}
uniform sampler2D t, tV; uniform vec2 uH;
void main(){
  ivec2 f=ivec2(gl_FragCoord.xy); vec3 img=texelFetch(t,f,0).rgb, r=rayon(f), v=normalize(r); float z=texelFetch(tDepth,f,0).r, ds=loin(z,r); vec3 P=uCam+v*ds; img+=.5*pasHdr(img); gl_FragColor=vec4(img,1.);
  if(min(uCam.y,P.y)>uY.y||(max(uCam.y,P.y)<uY.x&&uTrou.x<=0.)) return;
  // tol : au loin, une pente rasante change vite de profondeur sans être une découpe ; trop stricte, la remontée rendrait les demi-pixels en escalier. Au-delà de 30 %, c'est une vraie découpe
  float ta=dejaLa(z,v,ds), Z=linZ(z), sw=0., so=0., tol=smoothstep(150.,700.,Z); ivec2 b=f/2; vec2 q=vec2(f&1)*.5; vec4 V=vec4(0.);
  if(ta<1e-4&&uCam.y<uFogY.x&&max(texelFetch(tV,b,0).a,texelFetch(tV,min(b+1,ivec2(uH)-1),0).a)<.002) return;      // sous le plafond, l'essentiel du décor est net
  for(int i=0;i<4;i++){ ivec2 o=ivec2(i&1,i>>1), k=min(b+o,ivec2(uH)-1); vec2 w2=mix(1.-q,q,vec2(o)); float w=w2.x*w2.y; if(w<=0.) continue;
    float zi=texelFetch(tDepth,k*2,0).r, Zi=linZ(zi); float dz=min(abs(Zi-Z)/min(Z,Zi),4.); w*=1./(.002+dz*mix(1.,smoothstep(.05,.30,dz),tol)); vec4 s=texelFetch(tV,k,0);
    if(Zi>Z*1.05){ float ti=dejaLa(zi,v,loin(zi,r)); float a0=s.a; s.a*=min(1.,(ta+.02)/(ti+.02)); if(uCam.y<uFogY.x) s.a=max(s.a,min(a0,.9*smoothstep(120.,420.,Z))); }      // cime lointaine plus fine qu'un texel : elle garde une part du voile de ses voisins
    else if(z>=1.&&zi<1.&&uCam.y>uFogY.w) s.a+=dejaLa(zi,v,loin(zi,r));      // le voisin voit plus loin : on ne garde que sa part devant p
    float op=w*(1.0002-exp(-max(ta+s.a,0.))); V+=vec4(s.rgb*op,s.a*w); so+=op; sw+=w; }           // une couleur presque transparente ne déteint pas sur ses voisines ; au bord d'une crête on moyenne ce qui passe, pas l'épaisseur, sinon la découpe est en escalier
  // u : le décor se devine encore dans l'image. De près on n'éclaircit jamais de plus de moitié : le reste serait du bruit. Les montagnes, loin, supportent plus
  V=vec4(V.rgb/so,V.a/sw); float Ta=exp(-ta), x=max(ta+V.a,0.), Tn=mix(exp(-x),clamp(1.0002-so/sw,0.,1.),smoothstep(.1,.7,x)), far=smoothstep(700.,1200.,ds), u=smoothstep(mix(.002,.03,far),mix(.04,.22,far),Ta); if(z<1.) Tn=min(Tn,mix(1.5,8.,far)*Ta+(1.-u)*max(step(1e-4,uTrou.x),far)); float k=mix(smoothstep(12000.,5000.,ds),Tn/max(Ta,1e-5),u);
  vec3 S=vec3(0.); if(u<1.&&Tn>.002) S=z>=1.?mix(atmosCiel(v),uCielH,.22):atmosVoile(P.y>uFogY.z?vec3(.36,.40,.48):vec3(.12,.15,.19),v,ds,P.y);
  vec3 bm=atmosBrume(v), nu=img-bm*(1.-Ta); float faux=smoothstep(.006,.03,-min(nu.r,min(nu.g,nu.b)))*smoothstep(90.,50.,ds); if(ds>600.) nu=max(nu,vec3(0.));      // au loin, un pixel à cheval sur l'horizon passerait en négatif
  { float mn=min(nu.g,nu.b); if(mn<0.&&nu.r>0.&&Ta<.6) nu=mix(nu,vec3(max(dot(nu,vec3(.333)),0.)),min(1.,-3.*mn/nu.r)); }      // une manche rouge devant la mer de nuages : son bord virait au rouge vif
  if(nu.r<0.&&nu.b>0.) nu=mix(nu,vec3(max(dot(nu,vec3(.333)),0.)),min(1.,-3.*nu.r/nu.b));      // un piquet, volontairement moins noyé (FOGK), passe sous zéro : son ombre serait bleu vif, on la garde grise ; son rouge reste rouge
  // faux : tout près, plus sombre que le voile qu'il est censé avoir reçu : bord d'arbre ou piquet, que la profondeur situe mal ; ou skieur, volontairement moins noyé, dont la veste rouge se tacherait de gris. On garde l'image, ramenée à la clarté du nuage qui l'entoure : dans un paquet sombre, le skieur ferait un fantôme pâle
  gl_FragColor.rgb=mix(max(k*nu+V.rgb*(1.-Tn)+(1.-u)*Tn*S,0.),img*mix(vec3(1.),clamp(V.rgb/max(bm,vec3(1e-3)),.4,1.15),1.-Ta),faux); }`;

export class CloudsView {
  constructor(ctx) {
    this.ctx = ctx; const v = (x) => ({ value: x }), P = ctx.post, W = THREE.RepeatWrapping;
    const mat = (fragmentShader, uniforms, vertexShader = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }') => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const tuile = () => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: W, wrapT: W, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    const a = tuile(), m0 = mat(RELIEF, {}), m1 = mat(PENTE, { t: v(a.texture) }), old = ctx.renderer.getRenderTarget(); this.tuile = tuile(); this.tuile.texture.anisotropy = 8; P.draw(m0, a, LEGER ? 6 : 2); P.draw(m1, this.tuile, LEGER ? 4 : 1); ctx.renderer.setRenderTarget(old); a.dispose(); m0.dispose(); m1.dispose();
    this.u = { ...atmosUniforms, ...depthUniforms, tN: v(this.tuile.texture), tRive: v(null), uLam: v(0), t: v(null), tV: v(null), uH: v(new THREE.Vector2()), uDer: v(new THREE.Vector4()), uPix: v(new THREE.Vector3()), uY: v(new THREE.Vector2()), uRx: v(new THREE.Vector3()), uRy: v(new THREE.Vector3()), uRz: v(new THREE.Vector3()) };
    this.marche = mat(allegerNuages(MARCHE), this.u); this.dessus = mat(allegerNuages(DESSUS), this.u); this.pose = mat(POSE, this.u); this.demi = null;
    const T = ctx.terrain, H = T?.H; this.rive = new THREE.WebGLRenderTarget(RN, RN, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); this.u.tRive.value = this.rive.texture; this.ligne = 0; this.vuSoleil = -9;
    this.rivage = H?.tFar ? mat(RIVAGE(T.glsl), { ...H, uS: v(new THREE.Vector3()), uH: v(H0) }) : null;
  }
  // Ombres et rives : tout d'un coup si le soleil a sauté, sinon une bande de temps en temps
  _rives() {
    const r = this.ctx.renderer, L = atmosUniforms.uSunDir.value, m = this.rivage, t = this.rive; if (!m) return; const h = Math.atan2(L.y, Math.hypot(L.x, L.z)), saut = Math.abs(h - this.vuSoleil) > .02;
    if (saut) { this.ligne = 0; this.vuSoleil = h; m.uniforms.uS.value.copy(L); } else if (this.ligne >= RN) { if (Math.abs(h - this.vuSoleil) < .003) return; this.ligne = 0; this.vuSoleil = h; m.uniforms.uS.value.copy(L); }
    const n = saut ? RN : 10; t.scissorTest = true; t.scissor.set(0, this.ligne, RN, n); this.ctx.post.draw(m, t); this.ligne += n;
  }
  update(dt, game, camera, time) {
    const u = this.u, f = atmosUniforms.uFogY.value, e = camera.matrixWorld.elements, h = Math.tan(camera.fov * Math.PI / 360), w = h * camera.aspect; u.uRx.value.set(e[0], e[1], e[2]).multiplyScalar(w); u.uRy.value.set(e[4], e[5], e[6]).multiplyScalar(h); u.uRz.value.set(-e[8], -e[9], -e[10]);
    u.uLam.value = atmosUniforms.uTrou.value.y * (1 - smooth(f.w + 16, f.w + 34, camera.position.y)); u.uY.value.set(f.x - (camera.position.y < f.x ? PEND : BAS), f.w + (u.uLam.value > 0 ? 16 : HAUT)); u.uDer.value.set(time * 1.15, time * .42, time * -.7, time * .9); this.fov = h; this.y = camera.position.y;
  }
  // Appelé par post.js : image -> cible, avec les nuages
  pass(image, cible) {
    const u = this.u, y = this.y, f = atmosUniforms.uFogY.value, P = this.ctx.post, w = P.w >> 1, h = P.h >> 1; if (!this.demi || this.demi.width !== w || this.demi.height !== h) { this.demi?.dispose(); this.demi = P._rt(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }
    u.uH.value.set(w, h); u.uPix.value.set(4 * this.fov / P.h, y < f.x - BAS ? 10 : y < f.z - 1 ? 8 : y < f.w + 3 ? 15 : 26, 1 - smooth(f.w - 1, f.w + 9, y)); this.P = P; const haut = y > f.w + 2; if (this.vuSoleil < -8 || y > f.y) this._rives(); if (haut) u.uPix.value.y = 24; if (LEGER) u.uPix.value.y = Math.round(u.uPix.value.y * PAS_NUAGES); P.draw(haut ? this.dessus : this.marche, this.demi); u.t.value = image; u.tV.value = this.demi.texture; P.draw(this.pose, cible); return true;
  }
  reset(game) {}
}
