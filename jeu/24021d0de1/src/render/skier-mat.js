// Matières du skieur et du papi : étoffes, cuir, coque, peau, verre, métal. Tout est calculé dans la pose de repos, donc rien ne glisse ni ne se répète.
// Lumière propre au personnage, sur les mêmes unités que le terrain : soleil filtré par les nuages, crêtes (uVis) et ombres portées, ciel, rebond de la neige, reflets.
import * as THREE from 'three';
import { atmosUniforms, ATMOS_GLSL } from './atmosphere.js';
import { FA, J } from './skier-rig.js';

const v3 = (a) => `vec3(${a.map((v) => v.toFixed(4))})`;
const BRUIT = /* glsl */`
float h31(vec3 p){ p=fract(p*vec3(.1031,.11369,.13787)); p+=dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float crete(vec3 p){ float n=1.-abs(2.*n3(p)-1.); return n*n*(3.-2.*n)-.62; }
// Mêmes bruits avec leur pente (xyz) : le relief se lit en une fois au lieu de trois
vec4 n3g(vec3 p){ vec3 i=floor(p), f=fract(p), u=f*f*(3.-2.*f), d=6.*f*(1.-f); float a=h31(i), b=h31(i+vec3(1,0,0)), c=h31(i+vec3(0,1,0)), e=h31(i+vec3(0,0,1)), k1=b-a, k2=c-a, k3=e-a, bc=h31(i+vec3(1,1,0)), be=h31(i+vec3(1,0,1)), ce=h31(i+vec3(0,1,1)), k4=a-b-c+bc, k5=a-c-e+ce, k6=a-b-e+be, k7=b+c-bc+e-be-ce-a+h31(i+vec3(1,1,1));
  return vec4(d*vec3(k1+k4*u.y+k6*u.z+k7*u.y*u.z,k2+k5*u.z+k4*u.x+k7*u.z*u.x,k3+k6*u.x+k5*u.y+k7*u.x*u.y),a+k1*u.x+k2*u.y+k3*u.z+k4*u.x*u.y+k5*u.y*u.z+k6*u.z*u.x+k7*u.x*u.y*u.z); }
float PX;                                                                        // taille du pixel sur l'étoffe : un détail plus fin s'efface
float vu(vec3 S){ return 1.-smoothstep(.35,1.1,PX*max(S.x,max(S.y,S.z))); }
vec4 plis(float a,vec3 q,vec3 S,float o){ a*=vu(S); if(a<=0.) return vec4(0.); vec4 g=n3g(q*S+o); float n=1.-abs(2.*g.w-1.); return a*vec4(-12.*n*(1.-n)*sign(2.*g.w-1.)*g.xyz*S,n*n*(3.-2.*n)-.62); }
vec4 grain(float a,vec3 q,vec3 S){ a*=vu(S); if(a<=0.) return vec4(0.); vec4 g=n3g(q*S); return a*vec4(g.xyz*S,g.w); }
vec4 onde(float a,float x,vec3 S){ a*=vu(S*.35); return a*vec4(cos(x)*S,sin(x)); }
float trait(float d,float w){ float a=fwidth(d)*.7+1e-6; return (1.-smoothstep(w-a,w+a,abs(d)))*min(1.,w/a); }   // ligne qui pâlit au loin au lieu de grossir
float seuil(float d){ float a=fwidth(d)*.7+1e-6; return smoothstep(-a,a,d); }
float bande(float d,float a,float b){ return seuil(d-a)*(1.-seuil(d-b)); }`;
const LUM = /* glsl */`
uniform float uVis; uniform vec2 uNeige; centroid varying vec3 vP, vN;                 // centroid : sans lui, les pixels du bord lisent hors du triangle et piquent en rouge vif
vec3 alb; float rg, f0, metal, vel, sss;                                         // matière du pixel
vec3 cielR(vec3 R, float r, float sb){ float w=.03+.55*r; vec3 up=mix(uHorizon,uZenith,1.-exp(-max(R.y,0.)*4.2)), dn=uAmbDn+atmosDirect(.5*sb*max(uSunDir.y,0.)); return mix(dn,up,smoothstep(-w,w,R.y)); }
vec3 eclaire(vec3 N, vec3 Ng, float ao){
  vec3 V=normalize(uCam-vP), L=uSunDir, H=normalize(L+V); float nv=max(dot(N,V),.03), nl0=dot(N,L), nl=max(nl0,0.), sb=uVis*atmosSun(vP), s=sb; if(s>.01&&nl0>-.4) s*=castShadow(vP,Ng);
  vec3 S=atmosDirect(s), amb=atmosAmbient(N)+atmosDirect(.24*sb*max(L.y,0.)*(1.-N.y));     // le second terme : la neige au soleil éclaire par-dessous
  amb*=ao;
  vec3 F0=mix(vec3(f0),alb,metal); float a=rg*rg, nh=max(dot(N,H),0.), lh=max(dot(L,H),0.), dd=nh*nh*(a*a-1.)+1., D=min(a*a/(dd*dd+1e-6),400.), fr=pow(1.-nv,5.);
  vec3 c=alb*(1.-metal)*(amb+S*nl); c+=alb*S*sss*vec3(.42,.12,.06)*smoothstep(-.4,.3,nl0)*(1.-smoothstep(.0,.7,nl0));
  float so=clamp(ao*1.35-.15,0.,1.); c+=S*min(D*(.25+.25*(1.-rg)),14.)*(F0+(1.-F0)*pow(1.-lh,5.))*nl*so; c+=cielR(reflect(-V,N),rg,sb)*(F0+(max(vec3(1.-rg),F0)-F0)*fr)*so;
  c+=vel*pow(1.-nv,2.6)*(alb*.75+.03)*(amb+S*(nl*.6+.25));
  // Contre-jour : le duvet et l'arrondi des épaules s'allument vers le soleil. L'ombre est lue un peu en avant, sinon le corps se la fait à lui-même
  float cj=smoothstep(.05,.75,-dot(V,L)), li=cj*pow(1.-max(dot(Ng,V),0.),mix(2.6,1.25,smoothstep(.0015,.006,length(fwidth(vP)))))*smoothstep(-.45,.25,dot(Ng,L))*smoothstep(.45,.95,ao)*sb; if(li>.004){ vec3 q=vP+L*.30+Ng*.06; li*=castShadow(q,Ng); c+=atmosDirect(li)*(alb*1.7+.17); }     // plus large de loin, pour tenir au moins un pixel
  return c; }
// Un personnage proche garde ses noirs dans le brouillard : l'air ne compte qu'à demi jusqu'à 8 m, en entier à 26 m
vec3 pres(vec3 p){ return uCam+(p-uCam)*mix(.52,1.,smoothstep(8.,26.,distance(p,uCam))); }
vec3 bosse(vec3 N, float h, float hx, float hy){ vec3 dx=dFdx(vP), dy=dFdy(vP), r1=cross(dy,N), r2=cross(N,dx); float det=dot(dx,r1); return normalize(abs(det)*N-sign(det)*((hx-h)*r1+(hy-h)*r2)); }`;
const FIN = 'gl_FragColor=vec4(atmosApply(max(c,0.),pres(vP)),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

// ---------------------------------------------------------------- corps
const CORPS_V = /* glsl */`#include <common>
#include <skinning_pars_vertex>
attribute vec2 aPart; attribute vec4 aLimb; uniform float uFlex[5]; centroid varying vec3 vP, vN, vQ; centroid varying vec2 vPart; centroid varying vec4 vL;
void main(){
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 w=modelMatrix*vec4(transformed,1.); vP=w.xyz; vN=mat3(modelMatrix)*objectNormal; vQ=position; vPart=aPart; int j=(aLimb.z>.5?0:position.y<.86&&aPart.x!=1.?2:4)+(aLimb.z>.5||position.y<.86?(position.x>0.?1:0):0); vL=vec4(aLimb.xyz,uFlex[min(j,4)]*aLimb.w); gl_Position=projectionMatrix*viewMatrix*w; }`;
const CORPS_F = /* glsl */`${ATMOS_GLSL}\n${BRUIT}\n${LUM}
centroid varying vec3 vQ; centroid varying vec2 vPart; centroid varying vec4 vL; float FI;                   // FI : finesse visible, 1 de tout près
// Relief fin de l'étoffe, en mètres, avec sa pente. Les plis des articulations (l) se creusent quand le membre se ferme ; m : part sans pente connue
vec4 rel(float k, vec3 q, vec4 l, out float m){
  vec4 r=vec4(0.); m=0.; float j=0.; if(l.w>.004&&(k==1.||k==2.||k==13.)){ bool tr=l.z<.5&&k!=2.&&q.y>.86; j=l.w*sin((tr?q.y:l.x)*235.+5.*n3(q*15.)+l.y*1.4)*(tr?smoothstep(.05,-.10,q.z):smoothstep(-.35,.6,l.y)); }
  if(k==1.){ r=plis(.0050,q,vec3(8.,15.,8.),2.)+plis(.0036,q,vec3(16.,29.,16.),0.)+plis(.0016,q,vec3(37.,55.,37.),4.)+grain(.0008,q,vec3(120.,150.,120.)); m=.0044*j; }
  else if(k==2.){ r=plis(.0040,q,vec3(8.,14.,8.),5.)+plis(.0036,q,vec3(15.,26.,15.),0.)+plis(.0019,q,vec3(33.,48.,33.),7.)+grain(.0008,q,vec3(150.)); m=.0052*j; }
  else if(k==13.){ r=plis(.0016*(.5+l.w),q,vec3(24.,40.,24.),0.)+onde(.00006,q.y*2100.,vec3(0.,2100.,0.)); m=.0030*j; }
  else if(k==3.) r=grain(.0003,q,vec3(260.));
  else if(k==4.) r=plis(.0014,q,vec3(52.),0.)+grain(.0007,q,vec3(230.));
  else if(k==5.){ float a=atan(q.x,q.z-.012), rb=sin(a*52.); m=.0016*rb+FI*.0007*sin(q.y*1050.+2.6*abs(rb)); }
  else if(k==7.) r=onde(.0004,(q.y+q.x)*1900.,vec3(1900.,1900.,0.))+plis(.0008,q,vec3(50.),0.);
  else if(k==8.) r=plis(.0018,q,vec3(28.,62.,28.),0.)+grain(.0004,q,vec3(400.));
  else if(k==9.) r=plis(.0032,q,vec3(17.,21.,17.),0.)+plis(.0013,q,vec3(47.),0.)+grain(.0005,q,vec3(200.));
  else if(k==10.) r=plis(.0009,q,vec3(170.,40.,70.),0.)+grain(.0005,q,vec3(900.,120.,300.));
  else if(k==14.) r=grain(.0022,q,vec3(300.));
  else if(k==15.) r=plis(.0016,q,vec3(36.,48.,36.),0.);
  else if(k==0.) r=grain(.00035,q,vec3(620.))+plis(.0006*smoothstep(1.695,1.72,q.y),q,vec3(60.,120.,60.),0.);
  r.w+=m; return r; }
// Barbe de trois semaines (joueur) : joues, moustache, menton, lèvres dégagées
float barbe(vec3 q, float ax){ float h=1.648-.30*max(0.,.052-ax)+.35*max(0.,ax-.055), m=smoothstep(h+.006,h-.008,q.y)*smoothstep(1.555,1.572,q.y); m=max(m*smoothstep(.016,.030,ax+max(0.,1.606-q.y)*3.),smoothstep(.0,.006,q.y-1.6262+.10*ax)*smoothstep(.0,.007,1.6440-.32*ax-q.y)*smoothstep(.034,.020,ax)*(.55+.45*smoothstep(.0,.006,ax))*step(q.z,-.05)); return m*(.55+.45*n3(q*vec3(700.,260.,700.))); }
void matiere(float k, vec3 q, float h){
  float ax=abs(q.x), front=step(q.z,0.), pc=length(fwidth(q)); rg=.8; f0=.035; metal=0.; vel=0.; sss=0.; alb=vec3(.03);
  if(k==1.){ // veste : membrane souple, empiècement, zips étanches, renfort au coude
    bool ma=vL.z>.5; alb=vec3(.50,.064,.026); rg=.60; f0=.042; vel=.35; float y=q.y+.10*ax;
    if(q.y>1.462&&!ma){ alb=mix(alb,vec3(.030,.034,.044),seuil(vL.y-3.)); }
    else if(ma){ alb=mix(alb,vec3(.34,.040,.022),seuil(-.16-vL.x+.03*vL.y)); float co=length(vec2(vL.x/.085,(vL.y+1.)/.75)); alb=mix(alb,vec3(.036,.040,.050),seuil(1.-co)*.92); alb*=1.-.5*trait(co-1.,.03); float tab=bande(vL.x,.196,.224)*step(.2,vL.y); alb=mix(alb,vec3(.03),tab*.9); alb*=1.-.4*trait(vL.x-.232,.0012); }
    else { alb*=1.-.45*trait(vL.z-.47,.05); alb=mix(alb,vec3(.34,.040,.022),seuil(y-1.352)); alb*=1.-.45*trait(y-1.352,.0014); float cot=max(seuil(ax-.142+.10*(q.y-1.05))*seuil(1.29-q.y),seuil(.850+.45*max(0.,ax-.11)-q.y)*step(.0,q.z)); alb=mix(alb,vec3(.040,.046,.060),cot); alb*=1.-.4*trait(ax-.142+.10*(q.y-1.05),.0014)*step(q.y,1.29);
      float zip=trait(q.x,.0050)*front; alb=mix(alb,vec3(.018),zip); alb=mix(alb,vec3(.30),trait(q.x,.0011)*front*step(.45,fract(q.y*260.))*(1.-smoothstep(.001,.004,pc))); float pz=trait(ax-.106+.30*(q.y-1.24),.0040)*front*bande(q.y,1.165,1.285)+trait(ax-.120+.38*(q.y-.91),.0040)*front*bande(q.y,.850,.985); alb=mix(alb,vec3(.018),clamp(pz,0.,1.)); alb*=1.-.4*trait(q.y-.822,.0012); }
    float us=n3(q*vec3(9.,13.,9.))*.6+n3(q*41.)*.4; alb*=.86+.24*us; alb*=1.+.35*clamp(h*170.,-1.,1.)*.5; }
  else if(k==2.){ // pantalon : toile ardoise, genoux renforcés, zip d'aération, renfort de carre à la cheville
    alb=vec3(.050,.060,.082); rg=.74; vel=.45; float ge=length(vec2((vL.x-.01)/.115,(vL.y-1.)/1.05+1.9)); float gn=seuil(1.-length(vec2(vL.x/.115,(1.+vL.y)/.62))); alb=mix(alb,vec3(.024,.027,.034),gn*.9); alb*=1.-.5*trait(length(vec2(vL.x/.115,(1.+vL.y)/.62))-1.,.02);
    float zc=trait(q.z-.020,.0034)*seuil(ax-.13)*bande(q.y,.60,.80); alb=mix(alb,vec3(.42,.10,.02),zc); alb*=1.-.45*trait(q.z-.020,.0012)*seuil(ax-.10); float ke=seuil(.112-ax+.0*ge)*seuil(.29-q.y-.25*q.z); alb=mix(alb,vec3(.016,.017,.020),ke); rg=mix(rg,.62,ke);
    alb*=.80+.36*(n3(q*vec3(8.,11.,8.))*.6+n3(q*37.)*.4); alb*=1.+.4*clamp(h*150.,-1.,1.)*.5; }
  else if(k==3.){ // coque : bas gris clair, collier sombre, boucles, semelle de caoutchouc
    float rk=.30*pow(max(0.,-q.z-.115),1.5), y=q.y-rk, cu=seuil(q.y+q.z*.25-.119); alb=mix(vec3(.40,.42,.43),vec3(.040,.043,.050),cu); alb=mix(alb,vec3(.62,.17,.02),seuil(.0045-abs(q.y-.098-.35*(q.z+.10)))*seuil(-.02-q.z)*(1.-cu)*.0);
    float la=seuil(.021-abs(ax-.1))*seuil(-.045-q.z)*seuil(q.y-.085); alb=mix(alb,vec3(.045,.048,.055),la); float bo=0.; vec4 B=vec4(.092,.128,.215,.285); for(int i=0;i<4;i++) bo=max(bo,seuil(.0092-abs(q.y-B[i]))*seuil(-q.z-.012)); alb=mix(alb,vec3(.60,.17,.022),bo); rg=mix(.30,.36,cu); f0=.05; alb*=1.-.55*trait(q.y+q.z*.25-.119,.0016);
    float se=seuil(.030-y); alb=mix(alb,vec3(.020),se); rg=mix(rg,.85,se); alb*=.82+.3*n3(q*46.)+.0*n3(q*200.); float ray=smoothstep(.72,.80,n3(q*vec3(60.,190.,34.))); alb*=1.+.25*ray*(1.-se); }
  else if(k==4.){ // gants : cuir et néoprène
    float t=dot(vec3(ax,q.yz)-${v3(J.wrist[1])},${v3(FA)}); alb=mix(vec3(.030,.031,.034),vec3(.20,.105,.045),seuil(t-.052)*.85); alb=mix(alb,vec3(.045,.048,.055),seuil(-t+.004)); alb=mix(alb,vec3(.50,.064,.026),trait(t+.030,.004)); rg=.62; vel=.2; alb*=.75+.45*n3(q*60.);
    #ifdef PAPI
    if(q.x<0.){ vec3 r=q-${v3(J.wrist[0])}, a=${v3([-FA[0], FA[1], FA[2]])}; float u=dot(r,a)+.052; r-=a*(u-.052); float cd=dot(normalize(r),normalize(vec3(-.75,.45,-.50))), br=seuil(.0125-abs(u)), ca=seuil(.021-length(vec2(u,(1.-cd)*.055))); alb=mix(alb,vec3(.80,.42,.012),br); alb=mix(alb,vec3(.86),ca); alb=mix(alb,vec3(.02),ca*(1.-seuil(.0165-length(vec2(u,(1.-cd)*.055))))*.9); rg=mix(rg,.22,max(br*.6,ca)); }   // sa montre, portée par-dessus le gant
    #endif
  }
  else if(k==5.){ // bonnet à côtes
    float a=atan(q.x,q.z-.012), rb=sin(a*52.), y=q.y+q.z*.10; alb=vec3(.56,.235,.030); float re=1.-seuil(q.y-1.7105+q.z*.50); alb=mix(alb,vec3(.60,.50,.36),bande(y,1.744,1.752)*(1.-re)); alb=mix(alb,vec3(.040,.085,.105),bande(y,1.756,1.768)*(1.-re)); alb*=(.70+.30*rb)*(.85+.3*n3(q*90.)); rg=.95; f0=.02; vel=.9; }
  else if(k==6.){
    #ifdef PAPI
    vec2 u=vec2(ax-.0335,q.y-1.6765+(ax-.0335)*.12); float ve=seuil(1.-length(u/vec2(.0262,.0195)))*step(q.z,-.03); alb=mix(vec3(.70,.66,.56),vec3(.030,.018,.010),ve); rg=mix(.30,.05,ve); f0=mix(.05,.10,ve);
    #else
    vec2 u=abs(vec2(q.x,q.y-1.6860))-vec2(.0735,.0235)+.017; float n=.0205-length(vec2(ax*.85,q.y-1.6485)), dl=max(length(max(u,0.))+min(max(u.x,u.y),0.)-.017,n), ve=seuil(-dl)*step(q.z,-.03); float nv=max(dot(normalize(vN),normalize(uCam-vP)),0.); alb=mix(vec3(.030,.032,.036),mix(vec3(.95,.50,.16),vec3(.28,.40,.72),clamp((1.-nv)*1.25+(q.y-1.685)*7.,0.,1.)),ve); metal=.62*ve; rg=mix(.55,.045,ve); f0=.05; alb*=1.-.6*trait(dl,.0014);
    #endif
  }
  else if(k==7.){ // sangles, élastique du masque, boucles en plastique
    alb=vec3(.032,.035,.042); rg=.78; vel=.4; if(q.y<1.6&&q.z<.0){ float b=max(seuil(.0195-abs(q.y-1.033))*seuil(.028-ax),seuil(.012-abs(q.y-1.325))*seuil(.014-ax)); alb=mix(alb,vec3(.018),b); rg=mix(rg,.35,b); float px=.098+.03*smoothstep(1.2,1.05,q.y)-.02*smoothstep(1.38,1.5,q.y); alb*=1.-.5*trait(abs(ax-px)-.019,.0011)*step(1.12,q.y); } if(q.y>1.6) alb=mix(alb,vec3(.55,.17,.03),bande(q.y+q.z*.06,1.6865,1.6935)); alb*=.8+.4*n3(q*70.); }
  else if(k==8.){ alb=vec3(.050,.105,.125); alb=mix(alb,vec3(.42,.40,.35),trait(fract(q.y*34.+.16*n3(q*30.))-.5,.10)*.55); rg=.92; vel=.8; alb*=.8+.4*n3(q*80.); }
  else if(k==9.){ // sac : cordura, fond enduit, sangles, zips
    alb=vec3(.026,.088,.108); rg=.70; f0=.04; vel=.25; float li=seuil(q.y+(q.z-.25)*.12-1.4525), fo=seuil(1.075-q.y); alb=mix(alb,vec3(.018,.050,.062),li); alb=mix(alb,vec3(.026,.028,.033),fo); rg=mix(rg,.5,fo);
    float po=max(ax-.098,abs(q.y-1.155)-.128); alb=mix(alb,vec3(.020,.066,.082),seuil(-po)*step(.33,q.z)); alb=mix(alb,vec3(.016),trait(po+.010,.0030)*step(.345,q.z)*step(1.2,q.y));
    float w=trait(ax-.080,.0095)*step(.325,q.z)*(1.-li)*(1.-seuil(-po)*.0); alb=mix(alb,vec3(.020),w); float s=max(trait(q.y-1.115,.0085),trait(q.y-1.335,.0085))*(1.-seuil(-po-.004)*step(.33,q.z)); alb=mix(alb,vec3(.020),s); alb=mix(alb,vec3(.55,.16,.025),seuil(.010-abs(q.y-1.262))*seuil(.030-ax)*step(.35,q.z)); alb=mix(alb,vec3(.018),trait(q.y+(q.z-.25)*.12-1.478,.0026)*li);
    alb*=.82+.34*(n3(q*vec3(10.,12.,10.))*.55+n3(q*52.)*.45); alb*=1.-.08*step(.88,fract(q.y*190.))*(1.-smoothstep(.001,.003,pc)); alb*=1.+.4*clamp(h*150.,-1.,1.)*.5; }
  else if(k==10.){ alb=vec3(.66,.65,.62)*(.55+.55*n3(q*vec3(380.,60.,90.))); rg=.62; vel=.7; f0=.045; }
  else if(k==11.){ bool tt=q.y<1.05; alb=tt?vec3(.34,.35,.37):vec3(.50,.52,.55); metal=.85; rg=.34; float gr=bande(q.y,1.215,1.385); alb=mix(alb,vec3(.025),gr); metal*=1.-gr; rg=mix(rg,.8,gr); alb=mix(alb,vec3(.55,.09,.02),bande(q.y,1.05,1.075)); alb*=.8+.35*n3(q*vec3(70.,20.,70.)); }
  else if(k==12.){ float an=atan(q.z-.262,ax>.125?ax-.152:q.y-1.458), br=an*4.+(ax+q.y)*9., cr=abs(sin(br)); alb=mix(vec3(.42,.46,.10),vec3(.05,.07,.09),step(.70,fract((ax+q.y)*36.+floor(br/3.1416)*.37+.35*sin(br*2.)))*.8); alb*=(.30+.75*cr)*(.75+.4*n3(q*260.)); rg=.8; vel=.4; }
  else if(k==13.){ // combinaison 1984 : turquoise, chevrons fuchsia, blanc et jaune, empiècement nuit
    vec3 T=vec3(.006,.215,.265), F=vec3(.56,.012,.150), J=vec3(.80,.42,.012), Bl=vec3(.74,.74,.70), Nu=vec3(.018,.018,.085); rg=.56; f0=.040; vel=.75; float c=q.y-.55*min(ax,.20), d=1.215-c, cz=abs(q.z-.012)*seuil(ax-.075), o=seuil(ax-.085-.02*smoothstep(.6,.95,q.y))*seuil(1.10-q.y), g=q.y+.35*q.z; vec3 K=mix(T,Nu,seuil(-d)); K=mix(K,J,bande(d,-.004,.020)); K=mix(K,Bl,bande(d,.020,.040)); K=mix(K,F,bande(d,.040,.080)); K=mix(K,vec3(.55),trait(q.x,.0036)*front); K=mix(K,Bl,o*seuil(.027-cz)); K=mix(K,F,o*seuil(.017-cz)); K=mix(K,Nu,seuil(.485-g)); K=mix(K,J,bande(g,.485,.503)); K=mix(K,Bl,bande(g,.503,.517));
    float s=vL.x+.285, e=vL.x+.035*vL.y; vec3 M=mix(Nu,T,seuil(s-.150)); M=mix(M,J,bande(s,.128,.150)); M=mix(M,Bl,bande(s,.106,.128)); M=mix(M,F,bande(s,.072,.106)); M=mix(M,F,bande(e,.090,.116)); M=mix(M,Bl,bande(e,.116,.128)); M=mix(M,Nu,seuil(vL.x-.170)); alb=mix(K,M,step(.5,vL.z));
    alb*=.88+.2*n3(q*vec3(14.,18.,14.)); alb*=1.+.4*clamp(h*260.,-1.,1.)*.5; }
  else if(k==14.){ float y=q.y-1.731+q.z*.14; alb=vec3(.76,.75,.70); alb=mix(alb,vec3(.62,.020,.030),bande(y,.0045,.0105)); alb=mix(alb,vec3(.020,.060,.42),bande(y,-.0105,-.0045)); alb*=.72+.36*n3(q*330.); rg=1.; f0=.015; vel=1.; }
  else if(k==15.){ alb=vec3(.86,.40,.010); alb=mix(alb,vec3(.52,.012,.16),seuil(.985-q.y)*step(.08,q.z)); alb=mix(alb,vec3(.03),trait(q.y-1.032,.0028)*step(.10,q.z)); alb=mix(alb,vec3(.03),1.-seuil(q.z-.085-.0*ax)); rg=.52; vel=.3; alb*=.85+.25*n3(q*40.); }
  else { // peau : joues et nez rougis par le froid, lèvres, barbe
    alb=vec3(.56,.315,.215); sss=1.; rg=.52; f0=.03; float jo=smoothstep(.034,.0,length(vec2(ax-.044,q.y-1.652)))+1.1*smoothstep(.024,.006,length(vec2(ax,q.y-1.655)))*step(q.z,-.08); alb=mix(alb,vec3(.62,.215,.150),clamp(jo,0.,1.)*.62); alb*=.90+.16*n3(q*130.)+.06*n3(q*34.);
    float le=1.-smoothstep(.75,1.05,length(vec2(q.x/.0235,(q.y-1.6180)/.0085))); alb=mix(alb,vec3(.44,.155,.120),le*.75*step(q.z,-.05)); alb*=1.-.72*(1.-smoothstep(.4,1.,length(vec2(q.x/.0215,(q.y-1.6186-1.5*q.x*q.x)/.0016))))*step(q.z,-.05); alb*=1.-.6*smoothstep(.0042,.0022,length(vec2(ax-.0068,q.y-1.6462)))*step(q.z,-.09);
    #ifdef PAPI
    alb=mix(alb,vec3(.50,.235,.150),.35); float ri=.6*trait(length(vec2(ax-.022,q.y-1.640))-.018,.0016)*step(ax,.040)*smoothstep(1.649,1.644,q.y)*smoothstep(1.630,1.636,q.y)+trait((ax-.058)*.5+(q.y-1.6750),.0008)*bande(ax,.060,.072)+trait((ax-.058)*-.4+(q.y-1.6740),.0008)*bande(ax,.060,.072); alb*=1.-.34*clamp(ri,0.,1.)*step(q.z,-.015); alb=mix(alb,vec3(.56,.54,.52),.10*smoothstep(1.64,1.61,q.y)*smoothstep(1.56,1.58,q.y));
    #else
    float b=barbe(q,ax); alb=mix(alb,vec3(.105,.052,.026),clamp(b*1.05,0.,.93)); rg=mix(rg,.85,b); sss*=1.-b;
    #endif
  }
  #ifdef PAPI
  if(k==3.){ float cu=seuil(q.y+q.z*.25-.119), bo=0.; vec4 B=vec4(.092,.128,.215,.285); for(int i=0;i<4;i++) bo=max(bo,seuil(.0092-abs(q.y-B[i]))*seuil(-q.z-.012)); if(q.y>.034){ vec3 c=mix(vec3(.66,.64,.57),vec3(.50,.022,.020),cu); c=mix(c,vec3(.66,.64,.57),bande(q.y,.236,.252)*cu); alb=mix(c,vec3(.72,.40,.02),bo)*(.88+.2*n3(q*46.)); } }
  #endif
}
void main(){
  float k=floor(vPart.x+.5); vec3 q=vQ, Ng=normalize(vN), qx=dFdx(q), qy=dFdy(q), N=Ng; float px=length(qx)+length(qy), fd=1.-smoothstep(.012,.045,px), h=0.; FI=1.-smoothstep(.0012,.0045,px);
  PX=px; float mm; vec4 re=rel(k,q,vL,mm); h=re.w; N=bosse(Ng,0.,fd*(dot(re.xyz,qx)+dFdx(mm)),fd*(dot(re.xyz,qy)+dFdy(mm)));
  matiere(k,q,h);
  // Neige collée : chaussures et bas de pantalon en poudreuse, tout le corps après une chute
  if(uNeige.x+uNeige.y>.01){ float b=k==3.?.85:k==2.||k==13.?smoothstep(.36,.15,q.y):0., g=n3(q*21.)*.5+n3(q*83.)*.5+.16*Ng.y, w=.05+px*2.2, t=1.02-.40*b*uNeige.x, t2=1.04-.60*uNeige.y; float m=max(b>0.?smoothstep(t-w,t+w,g+.22*b*smoothstep(.10,.0,abs(q.y-.075))):0.,smoothstep(t2-w,t2+w,g+.12*n3(q*7.)))*step(.001,b*uNeige.x+uNeige.y); if(k==6.) m*=.3; alb=mix(alb,vec3(.78,.81,.86),m*.94); rg=mix(rg,.9,m); metal*=1.-m; vel*=1.-m; }
  vec3 c=eclaire(N,Ng,vPart.y*(1.+.5*clamp(h*160.,-1.,.3))); ${FIN}
}`;

// ---------------------------------------------------------------- skis, peaux, fixations, bâtons (un seul programme). iSkin = part de peau encore collée
const MAT_V = /* glsl */`attribute vec4 aSki; attribute float iSkin; centroid varying vec3 vP, vN; centroid varying vec4 vS; varying float vK;
void main(){
  #ifdef USE_INSTANCING
  mat4 M=modelMatrix*instanceMatrix;
  #else
  mat4 M=modelMatrix;
  #endif
  vec4 w=M*vec4(position,1.); vP=w.xyz; vN=mat3(M)*normal; vS=aSki; vK=iSkin; gl_Position=projectionMatrix*viewMatrix*w; }`;
const MAT_F = /* glsl */`${ATMOS_GLSL}\n${BRUIT}\n${LUM}
centroid varying vec4 vS; varying float vK;
void main(){
  float k=floor(vS.z+.5), s=vS.x, t=vS.y, at=abs(t); vec3 N=normalize(vN)*(gl_FrontFacing?1.:-1.), q=vec3(s*1.8,t*.05,k); rg=.4; f0=.045; metal=0.; vel=0.; sss=0.; alb=vec3(.03);
  if(k==0.){ // dessus : film brillant, rayé
    #ifdef PAPI
    alb=vec3(.56,.018,.016); alb=mix(alb,vec3(.78,.77,.72),bande(t,-.42,-.10)); alb=mix(alb,vec3(.018,.045,.30),bande(t,.06,.38)); alb=mix(alb,vec3(.78,.77,.72),bande(s,.700,.712)+bande(s,.232,.244)); alb=mix(alb,vec3(.56,.018,.016),seuil(s-.90));
    #else
    float d=s+.030*t, e=s-.030*t; alb=vec3(.66,.265,.028); alb=mix(alb,vec3(.026,.030,.038),bande(e,.285,.660)); alb=mix(alb,vec3(.028,.095,.115),bande(d,.845,1.2)+bande(e,-.2,.115)); alb=mix(alb,vec3(.70,.66,.56),bande(d,.832,.845)+bande(e,.115,.124)+bande(e,.660,.668)+bande(e,.277,.285)); alb=mix(alb,vec3(.42,.055,.022),bande(at,.0,.13)*bande(s,.690,.815)); alb=mix(alb,vec3(.42,.055,.022),bande(at,.0,.13)*bande(s,.140,.262));
    #endif
    float ra=n3(vec3(s*46.,t*34.,2.)); alb*=.90+.16*ra; rg=.20+.25*smoothstep(.45,.8,n3(vec3(s*9.,t*2.,5.))); f0=.05; }
  else if(k==1.){ float ca=1.-seuil(t-.42); alb=mix(vec3(.030),vec3(.42,.43,.45),ca); metal=.8*ca; rg=.34; }
  else if(k==2.){ alb=vec3(.024,.026,.032); rg=.26; alb*=.8+.4*n3(vec3(s*30.,t*60.,1.)); }
  else if(k==3.){ if(s>vK) discard; alb=vec3(.215,.042,.078)*(.72+.5*n3(vec3(s*160.,t*24.,3.))); rg=.97; f0=.02; vel=.9; }
  else if(k==4.){ float m=floor(vS.w+.5); alb=m==1.?vec3(.46,.47,.49):m==2.?vec3(.56,.13,.02):vec3(.026,.027,.031); metal=m==1.?.8:0.; rg=m==1.?.32:.42; }
  else if(vS.w>.5){ alb=vec3(.035); rg=.85; vel=.3; }
  else { // bâton : pointe acier, rondelle, brins d'alu, mousse
    #ifdef PAPI
    alb=s>1.026?vec3(.60,.58,.52):vec3(.030,.080,.42); metal=s>1.026?0.:.55; rg=s>1.026?.55:.30; if(s<.1&&s>.07){ alb=vec3(.60,.58,.52); metal=0.; } alb=mix(alb,vec3(.70),bande(s,.90,.915)+bande(s,.93,.945));
    #else
    bool mo=s>.849; alb=mo?vec3(.028,.029,.032):s>.62&&s<.673?vec3(.035):s<.62?vec3(.50,.51,.53):vec3(.62,.24,.026); metal=mo||s>.62?0.:.75; rg=mo?.86:.30; if(s<.1&&s>.07){ alb=vec3(.030); metal=0.; rg=.5; } alb=mix(alb,vec3(.70,.66,.56),bande(s,.70,.708)+bande(s,.80,.808)); if(mo) alb*=.8+.4*n3(vec3(s*300.,t*9.,1.));
    #endif
    if(s<.05){ alb=vec3(.45); metal=.9; rg=.3; } }
  if((k==0.||k==4.)&&uNeige.x>.01&&N.y>.1){ float px=length(fwidth(vP)), g=n3(vec3(s*24.,t*1.3,vK*3.+1.))*.65+n3(vec3(s*120.,t*6.,8.))*.35+.10*at-(k==4.?.12:0.)-.16*smoothstep(.10,.0,abs(s-.46)), w=.04+px*4., m=smoothstep(.98-.36*uNeige.x-w,.98-.36*uNeige.x+w,g)*(.90-.55*smoothstep(.008,.022,px)); alb=mix(alb,vec3(.78,.81,.86),m); rg=mix(rg,.92,m); metal*=1.-m; }
  vec3 c=eclaire(N,N,k==2.||k==3.?.55:1.); ${FIN}
}`;

// ---------------------------------------------------------------- occlusion de contact : la neige s'assombrit là où le corps lui cache le ciel. Multiplie, juste après le terrain, jamais par-dessus les skis
export const NCAP = 9;
const SOL_F = /* glsl */`varying vec3 vP, vN; varying vec2 vE; uniform vec4 uA[${NCAP}]; uniform vec3 uB[${NCAP}]; uniform float uVis;\n${ATMOS_GLSL}
// fin : ski ou pointe de bâton, un trait sombre et serré le long du bord. Il s'éteint en quelques centimètres (lg), sans jamais descendre sous trois pixels : de loin, c'est lui qui pose le personnage
// Le reste du corps ne cache presque rien d'un ciel gris : une ombre à peine lisible, collée aux chaussures. Un halo large ferait flotter le skieur
float ciel(vec3 p, vec3 n, vec3 a, vec3 b, float r, float fin, float lg){ vec3 ba=b-a, pa=p-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); vec3 d=pa-ba*h; float l=length(d), q=r/l, o=1.-clamp(max(0.,dot(-d/l,n)*.7+.3)*q*q*(fin>0.?1.5:.95),0.,fin>0.?.62:.30); return fin>0.?o*(1.-fin*exp(-max(l-r*1.35,0.)/max(r*.9,lg))):o; }
void main(){ vec3 n=normalize(vN), m=normalize(n-vec3(uCote.x,0.,uCote.y)*.5); float o=1., lg=min(length(fwidth(vP))*1.7,.060); for(int i=0;i<${NCAP};i++) o*=ciel(vP,i==2||i==5||i>6?n:m,uA[i].xyz,uB[i],uA[i].w*(i==6?.6:1.),i==2||i==5?.74:i>6?.30:0.,i>6?lg*.35:lg); o=mix(1.,o,1.-smoothstep(.45,1.,length(vE)));   // m : le ciel est plus clair du côté du soleil, l'ombre s'allonge un peu à l'opposé
  float s=atmosSun(vP)*uVis; if(s>.01) s*=castShadow(vP,n); vec3 amb=atmosAmbient(n), sun=atmosDirect(s*max(dot(n,uSunDir),0.)), k=(amb*o+sun)/(amb+sun+1e-4); float dd=distance(vP,uCam); k=mix(vec3(1.),k,exp(-(atmosCloudDepth(uCam,vP)+uFogB.x*dd)*mix(.80,1.,smoothstep(8.,26.,dd)))); if(k.g>.992) discard; gl_FragColor=vec4(atmosTrameMul(k,fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))),1.); }`;   // neutre : la neige garde sa teinte, comme au fond d'un creux
const mat = (papi, vertexShader, fragmentShader, uniforms, o) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...atmosUniforms, ...uniforms }, defines: papi ? { PAPI: 1 } : {}, ...o });
export const bodyMaterial = (papi, u) => mat(papi, CORPS_V, CORPS_F, { uVis: u.uVis, uNeige: u.uNeige, uFlex: u.uFlex });
export const gearMaterial = (papi, u) => mat(papi, MAT_V, MAT_F, { uVis: u.uVis, uNeige: u.uNeige }, { side: THREE.DoubleSide });
export const contactMaterial = (u) => mat(false, 'attribute vec3 aN; attribute vec2 aE; varying vec3 vP, vN; varying vec2 vE; void main(){ vP=position; vN=aN; vE=aE; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', SOL_F, { uVis: u.uVis, uA: u.uA, uB: u.uB }, { side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendEquation: THREE.AddEquation, toneMapped: false });
