// Effets : neige en volume, grains, mottes, neige rasante, gouttes sur l'objectif. Réserves fixes, rien n'est alloué en route.
//   volutes : jusqu'à 1400 bouffées triées, éclairées par six cartes de lumière cuites au chargement (atlas), ombrées entre elles par
//             une carte d'épaisseur vue du soleil, dessinées en demi-résolution puis remontées en suivant la profondeur (calque FX)
//   grains  : 7000 trajectoires calculées par la carte graphique (cristaux, copeaux, gouttes, terre, étincelles)
//   mottes  : solides, calque 0, elles portent ombre
// breathPhase (0 à .42 : inspire, .42 à 1 : expire) et breathRate (cycles/s) servent aussi à l'audio.
import * as THREE from 'three';
import { atmosUniforms, ATMOS_GLSL } from './atmosphere.js';
import { DEPTH_GLSL, depthUniforms, FX } from './post.js';
import { heightGlsl } from './terrain-glsl.js';
import { freezingLevel } from '../sim/snow.js';
import { CLOUD, SNOW, T, toAlt } from '../core/constants.js';
import { angDiff, clamp, lerp, mulberry, smooth, vnoise } from '../core/noise.js';

let rnd = mulberry(1877); const rs = () => rnd() * 2 - 1, PI2 = Math.PI * 2, IN = .42, WX = .94, WZ = .34, val = (v) => ({ value: v });
const NV = 1400, NG = 7000, NL = 800, ND = 44, NF = 7, NUM = ['nv', 'r', 'vie', 'al', 'nf', 'haut', 'ng', 'rg', 'eclat', 'frein', 'nb', 'b', 'fl', 'lg', 'fond', 'droit'], TILE = 192, SUNMAP = 256;
const uVis = val(1), uT = val(0), uSk = val(new THREE.Vector4()), uSunM = val(new THREE.Matrix4()), uSunR = val(new THREE.Vector4(0, 0, 0, 1)), tSunMap = val(null), uSunN = val(0);

// ---------- atlas : 8 volutes traversées par la lumière. A = épaisseur, lumière venant de +x, -x, +y ; B = -y, +z (la caméra), -z, grain de dissolution ----------
const BAKE = /* glsl */`uniform float uPass; const vec2 GR=vec2(4.,2.); float S;
float h3(vec3 p){ uvec3 v=uvec3(ivec3(p)+4096); v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; return float(v.x&0xffffffu)/16777215.; }
float n3(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); vec2 e=vec2(0.,1.); return mix(mix(mix(h3(i),h3(i+e.yxx),f.x),mix(h3(i+e.xyx),h3(i+e.yyx),f.x),f.y),mix(mix(h3(i+e.xxy),h3(i+e.yxy),f.x),mix(h3(i+e.xyy),h3(i+e.yyy),f.x),f.y),f.z); }
float bil(vec3 p){ float r=0., a=.55; for(int i=0;i<4;i++){ r+=a*abs(2.*n3(p)-1.); p=p*2.07+3.7; a*=.48; } return r; }
float fb(vec3 p){ float r=0., a=.52; for(int i=0;i<4;i++){ r+=a*n3(p); p=p*2.13+1.3; a*=.5; } return r; }
float dens(vec3 p){ float r=length(p); if(r>.98) return 0.;
  if(S<3.5){ float m=-1.; for(int j=0;j<11;j++){ vec3 o=vec3(j,S,3.), c=vec3(h3(o),h3(o+7.),h3(o+13.))*2.-1.; c*=.55/max(1.,length(c)); m=max(m,.27+.17*h3(o+21.)-length(p-c)); }      // volute : grappe de bourgeons
    return smoothstep(-.02,.17,m+.42*(fb(p*3.6+S*7.3)-.5)-.13*bil(p*2.3+S*3.1)+.05)*(.5+.8*fb(p*6.5+S*3.)); }
  float R=length(p); p*=.84; vec3 w=vec3(n3(p*1.9+S*5.1),n3(p*1.9+S*5.1+7.3),n3(p*1.9+S*5.1+15.7))-.5, q=p+.62*w; r=length(p+.38*w); float n=fb(q*2.9+S*9.17), f=fb(q*8.3+S*4.7);
  return smoothstep(.56,1.12,1.75*n+.50*(1.-r)-.42)*(.25+1.5*f*f)*smoothstep(.98,.62,R)*1.27; }   // poudre : poussière déchirée, sans bourgeon ni direction
float lit(vec3 p, vec3 d){ float a=0., t=.05, s=.07; for(int j=0;j<6;j++){ a+=dens(p+d*t)*s; t+=s; s*=1.45; } return .66*exp(-7.5*a)+.34*exp(-1.9*a); }
void main(){ vec2 g=gl_FragCoord.xy/${TILE.toFixed(1)}, id=floor(g), q=(g-id)*2.-1.; S=id.x+id.y*GR.x; float T=1., w=0., th=0.; vec3 L=vec3(0.); vec3 p=vec3(q,0.); const int N=44; float jt=h3(vec3(gl_FragCoord.xy,3.));
  for(int i=0;i<N;i++){ p.z=.96-1.92*(float(i)+jt)/float(N); float d=dens(p); if(d<.003) continue; float k=T*(1.-exp(-5.*d*1.92/float(N))); T-=k; w+=k; th+=d*1.92/float(N);
    L+=k*(uPass<.5?vec3(lit(p,vec3(1.,0.,0.)),lit(p,vec3(-1.,0.,0.)),lit(p,vec3(0.,1.,0.))):vec3(lit(p,vec3(0.,-1.,0.)),lit(p,vec3(0.,0.,1.)),lit(p,vec3(0.,0.,-1.)))); }
  vec3 n=vec3(q,.5), e=uPass<.5?vec3(q.x,-q.x,q.y)*.3+.65:vec3(.65-.3*q.y,.8,.9); L=mix(e,L/max(w,1e-3),smoothstep(0.,.06,w));
  gl_FragColor=uPass<.5?vec4(th*smoothstep(1.,.92,length(q)),L):vec4(L,fb(vec3(q*3.1,S*11.))); }`;

// ---------- volutes ----------
const COMV = `${ATMOS_GLSL}\nuniform float uVis, uT, uSunN; uniform vec4 uSk, uSunR; uniform mat4 uSunM; uniform sampler2D tSunMap;`, COM = `${COMV}\n${DEPTH_GLSL}`;
const SPLAT_IN = /* glsl */`attribute vec4 iA, iB, iC, iD; varying vec2 vUv;   // iA position, rayon | iB axe, étirement | iC épaisseur, angle, âge, case | iD clarté, dissolution, fondu au sol, effacement devant le skieur
void base(vec3 R, vec3 U, out vec3 X, out vec3 Y, out float k){ float c=cos(iC.y), s=sin(iC.y); X=R*c+U*s; Y=U*c-R*s; k=1.; if(iB.w>1.01){ vec2 d=vec2(dot(iB.xyz,R),dot(iB.xyz,U)); float l=length(d); if(l>1e-3){ d/=l; X=R*d.x+U*d.y; Y=U*d.x-R*d.y; } k=mix(1.,iB.w,smoothstep(.05,.7,l)); } if(fract(iC.y*7.7)>.5) Y=-Y; }
vec2 tuile(vec2 p){ return (vec2(mod(iC.w,4.),floor(iC.w*.25))+clamp(p*.5+.5,.004,.996))/vec2(4.,2.); }`;
const SPLAT_V = /* glsl */`${COMV}\n${SPLAT_IN}
varying float vZ; varying vec2 vW; flat varying vec3 vS, vU, vD, vF, wA, wB, uA, uB; flat varying vec4 vK; flat varying float vFin;
void main(){ vFin=step(3.5,iC.w); vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]), X, Y, P=iA.xyz; float k; base(R,U,X,Y,k); vec3 Z=normalize(uCam-P);
  vec4 v=viewMatrix*vec4(P+(X*position.x*k+Y*position.y)*iA.w,1.); vZ=-v.z; vUv=tuile(position.xy); vW=position.xy*vec2(k,1.)*pow(iA.w,.75)*.33+vec2(iC.w*.37+iB.w,floor(iC.y)*.113+iC.w*.61); gl_Position=projectionMatrix*v; vK=vec4(iC.x*smoothstep(.02,.4,exp(-atmosCloudDepth(uCam,P))),iD.y,iD.z*iA.w,iD.w);
  vec3 s=vec3(dot(uSunDir,X),dot(uSunDir,Y),dot(uSunDir,Z)), p=max(s,0.), n=max(-s,0.); p*=p; n*=n; float q=p.x+p.y+p.z+n.x+n.y+n.z; wA=vec3(p.x,n.x,p.y)/q; wB=vec3(n.y,p.z,n.z)/q;
  s=vec3(X.y,Y.y,Z.y); p=max(s,0.); n=max(-s,0.); p*=p; n*=n; q=p.x+p.y+p.z+n.x+n.y+n.z; uA=vec3(p.x,n.x,p.y)/q; uB=vec3(n.y,p.z,n.z)/q;
  // Soleil : couche de nuages, relief (près du skieur), objets, puis les autres volutes devant celle-ci
  float sun=atmosSun(P)*mix(1.,uVis,smoothstep(70.,40.,distance(P,uSunR.xyz))); if(sun>.01) sun*=castShadow(P,vec3(0.)); 
  if(uSunN>.5&&sun>.01){ vec3 m=(uSunM*vec4(P,1.)).xyz; if(max(abs(m.x-.5),abs(m.y-.5))<.5){ vec2 t=textureLod(tSunMap,m.xy,0.).rg; float f=smoothstep(-1.,1.,(m.z-t.g/max(t.r,1e-3))*uSunR.w/max(iA.w*1.5,.3)); t.r=max(0.,t.r*f-iC.x*.25); sun*=vFin>.5?.62*exp(-1.9*t.r)+.28*exp(-.42*t.r)+.10:.70*exp(-.62*t.r)+.30*exp(-.13*t.r); } }
  float c=max(dot(-Z,uSunDir),0.), ph=mix(.82,1.36,vFin)+mix(1.35,1.5,vFin)*c*c*c+.6*pow(c,24.);
  vec3 F0=atmosApply(vec3(0.),P), F1=atmosApply(vec3(1.),P)-F0; F1*=.94*iD.x; vS=atmosDirect(mix(1.75,.75,vFin)*sun*ph)*F1;  vU=mix(1.7,1.12,vFin)*uAmbUp*F1; vD=mix(1.7,1.12,vFin)*mix(uAmbDn,uAmbUp,.55)*F1; vF=F0; { const vec3 G=vec3(.3,.6,.1); vS=mix(vS,vec3(dot(vS,G)),.7*vFin); } }`;
const SPLAT_F = /* glsl */`uniform sampler2D tA, tB, tN; ${DEPTH_GLSL} uniform vec4 uSk; varying vec2 vUv, vW; varying float vZ; flat varying vec3 vS, vU, vD, vF, wA, wB, uA, uB; flat varying vec4 vK; flat varying float vFin;
void main(){ vec4 A=texture2D(tA,vUv), B=texture2D(tB,vUv); if(A.r<.002) discard; float g2=texture2D(tN,vW*3.3).g, g=texture2D(tN,vW).r*.55+g2*.45, d=clamp(A.r-vK.y*(1.25-B.a)*.55-(1.-g)*(.16+.20*vK.y)+.05,0.,A.r*1.2); d*=mix(1.,smoothstep(.34,.60,g2+d*.9),vFin*.75); if(d<.002) discard;
  float a=1.-exp(-d*vK.x); a*=clamp((linZ(texelFetch(tDepth,ivec2(gl_FragCoord.xy*2.),0).r)-vZ)/vK.z,0.,1.);
  if(vZ<uSk.z+.35) a*=mix(1.,smoothstep(.35,1.25,length((gl_FragCoord.xy-uSk.xy)*vec2(1.,.74)/uSk.w))*.92+.08,vK.w);     // on lit toujours le skieur à travers
  float l=dot(A.gba,wA)+dot(B.rgb,wB), u=dot(A.gba,uA)+dot(B.rgb,uB); l*=(.62+.55*l)*(.80+.42*g); l=mix(l,mix(1.45,.10+.80*l+.25*g,smoothstep(0.,.55,a)),vFin); u=mix(u,.45+.4*u,vFin); gl_FragColor=vec4((vS*(l*1.16+.03)+mix(vD,vU,u)*(.52+.42*u)+vF)*a,a); }`;
// Vue du soleil : épaisseur traversée et profondeur moyenne
const SUN_V = /* glsl */`${SPLAT_IN} varying float vT; void main(){ vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]), X, Y; float k; base(R,U,X,Y,k); vUv=tuile(position.xy); vT=iC.x; gl_Position=projectionMatrix*viewMatrix*vec4(iA.xyz+(X*position.x*k+Y*position.y)*iA.w,1.); }`;
const SUN_F = 'uniform sampler2D tA; varying vec2 vUv; varying float vT; void main(){ float t=texture2D(tA,vUv).r*vT; gl_FragColor=vec4(t,t*gl_FragCoord.z,0.,0.); }';
const PLEIN = 'varying vec3 vR; uniform mat4 uIP; void main(){ vec4 a=uIP*vec4(position.xy,-1.,1.), b=uIP*vec4(position.xy,1.,1.); vec3 p=a.xyz/a.w; vR=(b.xyz/b.w-p); gl_Position=vec4(position.xy,0.,1.); }';
// Remontée en pleine résolution : quatre voisins, pondérés par l'écart de profondeur
const COMPOSE = /* glsl */`${DEPTH_GLSL} uniform sampler2D tV; void main(){ vec2 uv=gl_FragCoord.xy*uRes.zw; if(texture2D(tV,uv).a<.0025) discard;
  float z=sceneZ(gl_FragCoord.xy), w=0.; ivec2 n=textureSize(tV,0)-1; vec2 p=uv*vec2(n+1)-.5, i=floor(p), f=p-i; vec4 s=vec4(0.);
  for(int k=0;k<4;k++){ ivec2 o=ivec2(k&1,k>>1), q=clamp(ivec2(i)+o,ivec2(0),n); vec2 g=mix(1.-f,f,vec2(o)); float b=(g.x*g.y+.004)/(.015+abs(z-linZ(texelFetch(tDepth,q*2+1,0).r))/z); s+=b*texelFetch(tV,q,0); w+=b; } gl_FragColor=s/w; }`;
// Ombre des volutes sur la neige : multiplie l'image
const OMBRE = /* glsl */`${COM} uniform vec3 uFw; uniform float uOmb; varying vec3 vR; void main(){ float zb=texelFetch(tDepth,ivec2(gl_FragCoord.xy),0).r; if(zb>=1.) discard; float z=linZ(zb); vec3 r=normalize(vR), P=uCam+r*z/dot(r,uFw), m=(uSunM*vec4(P,1.)).xyz; float b=max(abs(m.x-.5),abs(m.y-.5)); if(b>.5) discard;
  float e=.8/uSunR.w; vec2 t=.28*texture2D(tSunMap,m.xy).rg+.18*(texture2D(tSunMap,m.xy+vec2(e,.4*e)).rg+texture2D(tSunMap,m.xy+vec2(-.4*e,e)).rg+texture2D(tSunMap,m.xy+vec2(-e,-.4*e)).rg+texture2D(tSunMap,m.xy+vec2(.4*e,-e)).rg); if(t.r<.012) discard; t.r*=smoothstep(-.25,.5,(m.z-t.g/t.r)*uSunR.w); float k=uOmb*(1.-exp(-.55*t.r)); k*=uVis*castShadow(P,vec3(0.,1.,0.))*exp(-atmosCloudDepth(uCam,P))*smoothstep(.5,.42,b);
  vec3 n=cross(dFdx(P),dFdy(P)); n*=(dot(n,r)>0.?-1.:1.)/max(length(n),1e-9); vec3 a=atmosAmbient(n), s=atmosDirect(max(dot(n,uSunDir),.02)*atmosSun(P)); gl_FragColor=vec4((a+s*(1.-k))/(a+s),1.); }`;

// ---------- neige rasante : trois nappes posées sur le relief, dans la demi-résolution ----------
const NAPPE_V = (h) => /* glsl */`${h}\nuniform vec2 uG; uniform vec3 uCam; varying vec3 vP; varying float vZ, vA; flat varying float vL;
float bosse(ivec2 k){ return texelFetch(tNear,k,0).r-.5*(texelFetch(tNear,k-ivec2(5,2),0).r+texelFetch(tNear,k+ivec2(5,2),0).r); }   // le terrain bascule-t-il dans le sens du vent ?
void main(){ vec2 p=uG+position.xy; vL=float(gl_InstanceID); float h=groundH(p); ivec2 k=clamp(ivec2((p-NEAR_O)/NEAR_C),ivec2(10),NEAR_N-11);
  float a=smoothstep(.10,.55,bosse(k)), b=smoothstep(.14,.60,bosse(k-ivec2(5,2))); vA=max(a,b);   // a : sur l'arête ; b : juste sous le vent, où le filet file droit avant de retomber
  vP=vec3(p.x,h+liftH(p)+.03+(.13*vL+.09*vL*vL)*(1.+.8*vA)+vL*.27*b*max(0.,texelFetch(tNear,k-ivec2(5,2),0).r-texelFetch(tNear,k,0).r),p.y); vec4 v=viewMatrix*vec4(vP,1.); vZ=-v.z; gl_Position=projectionMatrix*v; }`;
const NAPPE_F = /* glsl */`${COM}\nuniform sampler2D tN; uniform sampler2D tSnowA; uniform vec4 uNap; uniform vec3 uTrN; uniform vec2 uSoN; uniform vec4 uOS; uniform vec2 uG; varying vec3 vP; varying float vZ, vA; flat varying float vL;
void main(){ vec4 S=texture2D(tSnowA,(vP.xz-uOS.xy)/uOS.zw); float ex=mix(.38,1.,smoothstep(.12,.55,S.a))*smoothstep(.05,.16,S.r)*smoothstep(.62,.40,S.g); if(ex<.01) discard;
  vec2 q=vec2(dot(vP.xz,vec2(${WX},${WZ})),dot(vP.xz,vec2(-${WZ},${WX}))); float t=uNap.y, v=1.+.35*vL;
  float g=texture2D(tN,q*vec2(.0061,.017)-vec2(t*.055,0.)+vL*.13).r, k=texture2D(tN,q.yx*vec2(.031,.011)+vec2(0.,-t*.05)).g; vec2 w=vec2(0.,(k-.5)*.16);
  float a=texture2D(tN,q*vec2(.021,.27)+w-vec2(t*.21*v,.31*vL)).r, b=texture2D(tN,q*vec2(.058,.83)+w*2.-vec2(t*.60*v,-.17*vL)).g;
  float cr=smoothstep(.05,.7,vA), ga=mix(.32*smoothstep(.44,.70,g+uNap.z),smoothstep(.30,.60,g+uNap.z),cr), s=ga*smoothstep(.46,.84,a*.62+b*.50+.05*cr)*mix(1.,.45,vL*.5); float d=distance(vP,uCam); vec2 e=abs(vP.xz-uG-50.)/50.;
  vec3 nn=cross(dFdx(vP),dFdy(vP)); float raide=smoothstep(1.05,.72,length(nn.xz)/max(abs(nn.y),1e-9))*smoothstep(7.,20.,distance(vP.xz,uSoN));      // sur une pente très raide ou autour de la Vierge, elle ferait des rayures
  s*=raide*smoothstep(.95,1.5,distance(vP.xz,uTrN.xy)/uTrN.z)*ex*uNap.x*smoothstep(1.6,5.,d)*smoothstep(1.,.8,max(e.x,e.y))*clamp((linZ(texelFetch(tDepth,ivec2(gl_FragCoord.xy*2.),0).r)-vZ)/(.25+.012*d)+.15,0.,1.); if(vZ<uSk.z+.9) s*=mix(.18,1.,smoothstep(1.15,2.1,length((gl_FragCoord.xy-uSk.xy)/uSk.w))); s=1.-exp(-s*1.6); { vec3 n=cross(dFdx(vP),dFdy(vP)); s*=smoothstep(.03,.20,abs(dot(n,vP-uCam))/max(length(n)*d,1e-9)); }   // vue par la tranche, une nappe ferait un trait
  float sun=atmosSun(vP)*uVis, sh=0.;
  if(vL<.5&&sun>.05){ vec2 o=uSunDir.xz/max(uSunDir.y,.25)*.16; o=vec2(dot(o,vec2(.94,.34)),dot(o,vec2(-.34,.94))); vec2 r=q+o; float A=texture2D(tN,r*vec2(.021,.27)+w-vec2(t*.21*1.35,.31)).r, B=texture2D(tN,r*vec2(.058,.83)+w*2.-vec2(t*.60*1.35,-.17)).g; sh=.30*raide*sun*ex*uNap.x*ga*smoothstep(.46,.84,A*.62+B*.50)*smoothstep(1.6,5.,d)*smoothstep(1.,.8,max(e.x,e.y)); }   // ombre de la nappe du milieu sur la neige
  if(s+sh<.004) discard; vec3 V=normalize(vP-uCam); float c=max(dot(V,uSunDir),0.); if(sun>.01) sun*=castShadow(vP,vec3(0.,1.,0.));
  gl_FragColor=vec4(atmosApply(.94*(atmosAmbient(vec3(0.,1.,0.))+atmosDirect(sun*(.56+1.45*pow(c,6.)))),vP)*s,1.-(1.-s)*(1.-sh)); }`;

// ---------- grains : trajectoire exacte avec frottement de l'air, aucun calcul par image côté processeur ----------
const GRAIN_V = /* glsl */`${COMV}\nuniform vec4 uRes; attribute vec4 a0, a1, a2, a3; uniform vec3 uWind, uVc; varying vec2 vQ; varying float vZ; flat varying vec4 vC; flat varying vec3 vN;   // a0 position, naissance | a1 vitesse, durée | a2 rayon, frottement, pesanteur, graine | a3 couleur, genre (0 neige, 1 glace, 2 étincelle, 3 brin, 4 goutte)
void main(){ gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.); vZ=0.; vC=vec4(0.); vN=vec3(1.); float t=uT-a0.w, u=t/a1.w; if(u<0.||u>=1.) return;
  float k=a2.y, x=exp(-k*t), e=(1.-x)/k; vec3 w=uWind*min(1.,k*.35), v=w+(a1.xyz-w)*x, P=a0.xyz+w*t+(a1.xyz-w)*e; v.y-=a2.z*e; P.y-=a2.z*(t-e)/k;
  vec4 c=viewMatrix*vec4(P,1.); float z=-c.z; if(z<.35) return; float m=2.*z/(projectionMatrix[1][1]*uRes.y), r=a2.x, rr=max(r,m*.62);       // m : taille d'un pixel à cette distance
  vec3 rel=(viewMatrix*vec4(v-uVc,0.)).xyz; vec2 d=rel.xy-c.xy/c.z*rel.z; float l=length(d), s=min(l*.0028,.10); d=l>1e-4?d/l:vec2(1.,0.); if(a3.w>2.5&&a3.w<3.5){ float an=a2.w*6.283+t*9.; d=vec2(cos(an),sin(an)); s=r*5.; }
  vec2 q=d*position.x*(rr+s)*2.+vec2(-d.y,d.x)*position.y*rr*2.; gl_Position=projectionMatrix*vec4(c.xy+q,c.zw); vZ=z; vQ=position.xy*2.; vN=vec3(rr/m,a2.w,(rr+s)/rr);
  float a=min(1.,r*r/(rr*rr)*1.5)*sqrt(rr/(rr+s))*smoothstep(1.,.72,u)*smoothstep(.35,1.1,z); if(a2.z<.3) a*=smoothstep(4.,9.,z)*smoothstep(.05,-.01,(P.y-uCam.y)/z);      // neige rasante : collée à l'objectif ou plus haute que l'oeil, elle ferait des traits blancs dans le ciel
  float an=a2.w*40.+t*(3.+9.*fract(a2.w*17.)); vec3 n=normalize(vec3(cos(an),sin(an*.7+a2.w*9.),sin(an))); float c1=max(dot(normalize(P-uCam),uSunDir),0.), sun=atmosSun(P)*uVis; if(sun>.01) sun*=.70+.30*castShadow(P,vec3(0.));   // à l'ombre du skieur, le panache autour éclaire encore le grain
  vec3 col=a3.rgb; if(a3.w<1.5||a3.w>2.5) col*=atmosAmbient(vec3(n.x*.5,.6+.4*n.y,n.z*.5))+atmosDirect(sun*(.46+.60*max(dot(n,uSunDir),0.)+1.4*pow(c1,6.))); if(a3.w>.5&&a3.w<1.5) col+=atmosDirect(sun*8.5)*pow(max(dot(n,normalize(uSunDir+normalize(uCam-P))),0.),26.); if(a3.w>1.5&&a3.w<2.5) col*=1.-u*.8;
  vC=vec4(atmosApply(col,P),a*smoothstep(.02,.4,exp(-atmosCloudDepth(uCam,P)))); if(a3.w>3.5) vC.a*=.62; }`;
const GRAIN_F = /* glsl */`${DEPTH_GLSL} varying vec2 vQ; varying float vZ; flat varying vec4 vC; flat varying vec3 vN;
void main(){ vec2 q=vQ; q.x=sign(q.x)*max(0.,abs(q.x)*vN.z-(vN.z-1.)); float r=length(q), an=atan(q.y,q.x), big=smoothstep(1.6,4.,vN.x); r*=1.+big*(.20*sin(an*3.+vN.y*50.)+.13*sin(an*5.-vN.y*90.)+.08*sin(an*9.+vN.y*31.)+.1); float e=clamp(1.1/vN.x,.12,1.); float a=vC.a*smoothstep(1.,1.-e,r)*mix(1.,1.-smoothstep(.1,1.,abs(vQ.x)),clamp(vN.z-1.15,0.,1.))*clamp((sceneZ(gl_FragCoord.xy)-vZ)/.05,0.,1.); if(a<.004) discard;
  gl_FragColor=vec4(vC.rgb*(1.+big*.16*(q.y-q.x)),a); }`;

// ---------- mottes ----------
const LUMP_IN = /* glsl */`attribute vec4 iA, iB, iC; vec3 rot(vec3 v){ vec3 k=iB.xyz; float c=cos(iB.w), s=sin(iB.w); return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c); }   // iA position, taille | iB axe, angle | iC aplatissement, allongement, graine, couleur
vec3 forme(vec3 p){ float g=iC.z*40., m=1.2566, a=atan(p.z,p.x)+g+.35*sin(p.x*2.+g)+.25*sin(p.z*3.-g); vec3 q=vec3(iC.y,iC.x,1.); q.xz*=mix(1.,.80/cos(mod(a,m)-.5*m)*(1.+.22*sin(a*2.+g)),smoothstep(.45,.25,iC.x)*smoothstep(.15,.5,length(p.xz)));   // une plaque de croûte casse en éclat anguleux
  return q*p*(1.+.26*sin(p.y*4.1+p.z*3.3+g)*sin(p.x*4.7+g*1.3)+.12*sin(p.z*9.7+p.x*5.+g*2.1)*sin(p.y*8.3-g)+.05*sin(p.x*19.+p.y*13.+g)*sin(p.z*17.-g*3.)); }`;
const LUMP_V = /* glsl */`${LUMP_IN} varying vec3 vP, vN, vO; flat varying vec4 vK, vB;
void main(){ vec3 p=forme(position), n=normal, t=normalize(cross(n,abs(n.y)<.8?vec3(0.,1.,0.):vec3(1.,0.,0.))), u=cross(n,t); n=normalize(cross(forme(position+t*.05)-forme(position-t*.05),forme(position+u*.05)-forme(position-u*.05))); if(dot(n,normal/vec3(iC.y,iC.x,1.))<0.) n=-n;
  vP=iA.xyz+rot(p)*iA.w; vN=n; vO=p*max(iA.w,.05); vB=iB; vK=vec4(iC.w,iA.w,iC.z*19.,distance(vP,cameraPosition)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
// Cassures : bruit en trois plans dans le repère du bloc, strates sur les tranches
const LUMP_F = /* glsl */`${ATMOS_GLSL} uniform float uVis; uniform sampler2D tN; varying vec3 vP, vN, vO; flat varying vec4 vK, vB; vec3 rot(vec3 v){ vec3 k=vB.xyz; float c=cos(vB.w), s=sin(vB.w); return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c); }
vec3 bos(vec2 p){ const vec2 e=vec2(.006,0.); float h=texture2D(tN,p).g; return vec3(texture2D(tN,p+e).g-h,texture2D(tN,p+e.yx).g-h,h); }
void main(){ vec3 n=normalize(vN), a=n*n; float g=.5, k=smoothstep(14.,4.,vK.w/max(vK.y,.02)*.2);
  if(k>.01){ for(int i=0;i<2;i++){ float f=i==0?.42:1.55; vec3 p=vO*f+vK.z, X=bos(p.yz), Y=bos(p.zx), Z=bos(p.xy); n-=k*(i==0?6.5:4.)*(a.x*vec3(0.,X.xy)+a.y*vec3(Y.y,0.,Y.x)+a.z*vec3(Z.xy,0.)); g+=(i==0?.6:.4)*(a.x*X.z+a.y*Y.z+a.z*Z.z-.5); } g+=k*.35*(1.-a.y)*(texture2D(tN,vec2(vK.z,vO.y*1.7)).g-.5); n=normalize(n); }
  n=rot(n); vec3 alb=vK.x<.5?vec3(.93):vK.x<1.5?vec3(.72,.82,.90):vK.x<2.5?vec3(.15,.105,.07):vec3(.19,.18,.17); float s=atmosSun(vP)*uVis, d=dot(n,uSunDir), t=vK.x<1.5?smoothstep(.14,.02,vK.y):0.; if(s>.01) s*=mix(castShadow(vP,rot(normalize(vN))),1.,.7*t);   // t : une petite motte laisse passer la lumière, son ombre propre comprise
  gl_FragColor=vec4(atmosApply(alb*mix(.70+.46*g,.86+.22*g,t)*(atmosAmbient(n)*(.8+.2*n.y+.35*t)+atmosDirect(s*clamp((d+mix(.12,1.30,t))/mix(1.12,2.2,t),0.,1.))),vP),1.); }`;

// ---------- objectif : flocons collés puis gouttes. rg décalage, b blanc laiteux, a = 1 ----------
const LENS_V = 'attribute vec4 iA, iB; uniform float uAsp; varying vec2 vQ; flat varying vec4 vK; flat varying float vR; void main(){ vQ=position.xy*2.; vK=iB; vR=iA.z; vec2 p=position.xy*2.*iA.z*vec2(1.,iA.w); gl_Position=vec4((iA.xy+p*vec2(1./uAsp,1.)*2.)-0.,0.,1.); }';   // iA x, y, rayon, allongement | iB fonte, présence, graine, voile
const LENS_F = /* glsl */`varying vec2 vQ; flat varying vec4 vK; flat varying float vR; void main(){ float r=length(vQ), an=atan(vQ.y,vQ.x), f=1.-vK.x; if(vK.w>.5){ float a=exp(-r*r*3.2)*vK.y; gl_FragColor=vec4(.5,.5,1.,a); return; }
  float k=vK.z*50.; r*=1.+f*(.20*sin(an*2.+k)+.17*sin(an*3.-k*1.6)+.12*sin(an*5.+k*.7)+.08*sin(an*9.-k*2.3))+.10*sin(an*2.+vK.z*9.)+.06*sin(an*3.-vK.z*31.); float h=max(0.,1.-r*r), a=h*h*(mix(1.6,2.2,vK.x)-mix(.6,1.2,vK.x)*h)*vK.y; if(a<.004) discard; vec2 n=vQ*h*(1.+.4*vQ.y);
  // Collé sur la lentille, donc jamais au point : un flocon n'est qu'une tache laiteuse au bord fondu, une goutte une petite lentille qui resserre l'image derrière elle
  gl_FragColor=vec4(.5-.5*n*vec2(.56,1.)*vR*mix(3.,48.,vK.x),mix(1.7,.30+.55*h*smoothstep(-.3,.9,vQ.y),vK.x),a*mix(.86,.80,vK.x)); }`;

// Réserve : état en tableaux séparés, instances vivantes toujours en tête (échange avec la dernière à la mort)
class Pool {
  constructor(cap, fields, attrs) { this.cap = cap; this.n = 0; this.f = {}; for (const k of fields) this.f[k] = new Float32Array(cap); this.l = fields.map((k) => this.f[k]); this.a = attrs.map(() => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage)); this.names = attrs; }
  add() { return this.n >= this.cap ? -1 : this.n++; }
  kill(i) { const m = --this.n; if (i !== m) for (let k = 0; k < this.l.length; k++) this.l[k][i] = this.l[k][m]; }
  geo(g0) { const g = this.g = new THREE.InstancedBufferGeometry(); g.index = g0.index; for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]); this.names.forEach((k, i) => g.setAttribute(k, this.a[i])); g.instanceCount = 0; return g; }
  flush(n = this.n) { this.g.instanceCount = n; if (n) for (const a of this.a) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; } }
}
const fixe = (m, order, layer = 0) => { m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order; m.layers.set(layer); return m; };

// Bruit de valeur périodique, deux finesses (r, g)
function noiseTexture(n = 256) {
  const d = new Uint8Array(n * n * 4), r = mulberry(99), g = [5, 11, 23, 47].map((f) => ({ f, v: Float32Array.from({ length: f * f }, r) }));
  const at = (G, x, y) => { const u = x * G.f, v = y * G.f, i = Math.floor(u), j = Math.floor(v); let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const V = (a, b) => G.v[((b + G.f) % G.f) * G.f + (a + G.f) % G.f]; return lerp(lerp(V(i, j), V(i + 1, j), p), lerp(V(i, j + 1), V(i + 1, j + 1), p), q); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i / n, y = j / n, k = (j * n + i) * 4; d[k] = (at(g[0], x, y) * .5 + at(g[1], x, y) * .28 + at(g[2], x, y) * .15 + at(g[3], x, y) * .07) * 255; d[k + 1] = (at(g[2], x, y) * .6 + at(g[3], x, y) * .4) * 255; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export class FxView {
  constructor(ctx) {
    const { scene } = ctx; this.ctx = ctx; this.world = ctx.world; this.snow = ctx.snow; this.o = {}; this.q = {}; const H = THREE.HalfFloatType, tN = val(noiseTexture());
    const rt = (w, h, o) => new THREE.WebGLRenderTarget(w, h, { type: H, depthBuffer: false, generateMipmaps: false, ...o }), sm = (vertexShader, fragmentShader, uniforms, o) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, transparent: true, ...o });
    const over = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }, U = { ...atmosUniforms, ...depthUniforms, uVis, uT, uSk, uSunM, uSunR, uSunN, tSunMap };
    // Atlas cuit une fois pour toutes
    const bake = sm('void main(){ gl_Position=vec4(position.xy,0.,1.); }', BAKE, { uPass: val(0) }, { blending: THREE.NoBlending }), at = () => rt(TILE * 4, TILE * 2, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.atA = at(); this.atB = at(); const old = ctx.renderer.getRenderTarget(); ctx.post.draw(bake, this.atA); bake.uniforms.uPass.value = 1; ctx.post.draw(bake, this.atB); ctx.renderer.setRenderTarget(old); bake.dispose(); const tA = val(this.atA.texture), tB = val(this.atB.texture);
    // Volutes : octogone (moins de vide qu'un carré), même tampon pour la vue de la caméra et pour celle du soleil
    const oct = new THREE.BufferGeometry(), op = [], ox = []; for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * PI2, r = 1 / Math.cos(Math.PI / 8); op.push(Math.cos(a) * r, Math.sin(a) * r, 0); if (i > 1) ox.push(0, i - 1, i); } oct.setAttribute('position', new THREE.Float32BufferAttribute(op, 3)); oct.setIndex(ox);
    const V = this.vol = new Pool(NV, ['x', 'y', 'z', 'vx', 'vy', 'vz', 'r0', 'r1', 'life', 'age', 'al', 'rot', 'w', 'st', 'sh', 'drag', 'gr', 'hug', 'soft', 'tile', 'see', 'dis', 'seed', 'pow', 'mc'], ['iA', 'iB', 'iC', 'iD']); const vg = V.geo(oct);
    this.half = rt(2, 2); this.sunRT = rt(SUNMAP, SUNMAP, { format: THREE.RGFormat }); tSunMap.value = this.sunRT.texture; this.vScene = new THREE.Scene(); this.sScene = new THREE.Scene(); this.vScene.matrixWorldAutoUpdate = this.sScene.matrixWorldAutoUpdate = false;
    this.vMesh = fixe(new THREE.Mesh(vg, sm(SPLAT_V, SPLAT_F, { ...U, tA, tB, tN }, over)), 2, FX); this.vScene.add(this.vMesh); this.sScene.add(fixe(new THREE.Mesh(vg, sm(SUN_V, SUN_F, { tA }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor })), 0));
    this.sCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.ord = new Uint16Array(NV); this.key = new Uint16Array(NV); this.cnt = new Uint16Array(1025); this.sc = new THREE.Vector4(0, 0, 0, 12); this.B = new THREE.Matrix4(); this.X = new THREE.Vector3(); this.Y = new THREE.Vector3(); this.C = new THREE.Color();
    // Remontée et ombre au sol : premiers objets du calque FX, ils déclenchent les passes en demi-résolution
    const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), hook = (r, s, c) => this.passes(r, c); this.uIP = val(new THREE.Matrix4()); this.uFw = val(new THREE.Vector3());
    this.ombre = fixe(new THREE.Mesh(tri, sm(PLEIN, OMBRE, { ...U, uIP: this.uIP, uFw: this.uFw, uOmb: (this.uOmb = val(0)) }, { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor })), -20, FX);
    this.comp = fixe(new THREE.Mesh(tri, sm(PLEIN, COMPOSE, { ...depthUniforms, uIP: this.uIP, tV: val(this.half.texture) }, over)), -10, FX); for (const m of [this.ombre, this.comp]) { m.onBeforeRender = hook; m.visible = false; scene.add(m); }
    // Grains : un seul tampon entrelacé, on n'envoie que les nouveaux
    const quad = new THREE.PlaneGeometry(1, 1), gg = new THREE.InstancedBufferGeometry(); gg.index = quad.index; gg.setAttribute('position', quad.attributes.position); this.gd = new Float32Array(NG * 16); this.gb = new THREE.InstancedInterleavedBuffer(this.gd, 16, 1).setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 4; i++) gg.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.gb, 4, i * 4)); gg.instanceCount = NG;
    this.uWind = val(new THREE.Vector3()); this.uVc = val(new THREE.Vector3()); this.grains = fixe(new THREE.Mesh(gg, sm(GRAIN_V, GRAIN_F, { ...U, uWind: this.uWind, uVc: this.uVc }, { side: THREE.DoubleSide })), 13, FX); scene.add(this.grains);
    // Mottes
    const box = new THREE.BoxGeometry(1, 1, 1, 5, 5, 5), bp = box.attributes.position; for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), k = lerp(1, .58 / Math.hypot(x, y, z), .42) * (.84 + .32 * vnoise(x * 2.7 + 5, y * 2.7 + z * 3.1, 12)); bp.setXYZ(i, x * k, y * k, z * k); } this._weld(box);
    this.lumps = new Pool(NL, ['x', 'y', 'z', 'vx', 'vy', 'vz', 's', 'life', 'age', 'ax', 'ay', 'az', 'an', 'w', 'fl', 'el', 'seed', 'col', 'mu'], ['iA', 'iB', 'iC']); const lm = this.mottes = fixe(new THREE.Mesh(this.lumps.geo(box), new THREE.ShaderMaterial({ vertexShader: LUMP_V, fragmentShader: LUMP_F, uniforms: { ...atmosUniforms, uVis, tN } })), 0); scene.add(lm);
    const dm = new THREE.ShaderMaterial({ vertexShader: `${LUMP_IN} void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(iA.xyz+rot(forme(position))*iA.w,1.); }`, fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }', side: THREE.DoubleSide }); dm.colorWrite = false; ctx.shadows?.add(lm, dm);
    // Neige rasante : lit les hauteurs du terrain (s'il manque, pas de nappe)
    this.uNap = val(new THREE.Vector4()); this.uG = val(new THREE.Vector2()); const G = ctx.terrain?.H; if (G?.tNear && G.tSnowA) { const pg = new THREE.PlaneGeometry(100, 100, 80, 80), ng = new THREE.InstancedBufferGeometry(); ng.index = pg.index; ng.setAttribute('position', pg.attributes.position); ng.instanceCount = 3;
      this.nappe = fixe(new THREE.Mesh(ng, sm(NAPPE_V(heightGlsl(ctx.world.hf)), NAPPE_F, { ...U, ...G, tN, uNap: this.uNap, uTrN: val(new THREE.Vector3(ctx.world.hole.x, ctx.world.hole.z, ctx.world.hole.r)), uSoN: val(new THREE.Vector2(ctx.world.summit.x, ctx.world.summit.z)), uG: this.uG, uOS: val(new THREE.Vector4(SNOW.x0, SNOW.z0, SNOW.w * SNOW.cell, SNOW.h * SNOW.cell)) }, { ...over, side: THREE.DoubleSide })), 1, FX); this.nappe.visible = false; this.vScene.add(this.nappe); }
    // Objectif
    this.drops = new Pool(ND, ['x', 'y', 'r', 'vy', 'life', 'age', 'seed', 'melt', 'el', 'k'], ['iA', 'iB']); this.lens = rt(512, 288); this.lScene = new THREE.Scene(); this.lScene.matrixWorldAutoUpdate = false; this.lScene.add(fixe(new THREE.Mesh(this.drops.geo(quad), sm(LENS_V, LENS_F, { uAsp: ctx.post.u.uAsp }, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide })), 0)); this.noLens = ctx.post.u.tLens.value; this.LC = new THREE.Color(.5, .5, 0);
    const perso = (s) => ({ x: NaN, y: 0, z: 0, pas: 0, acc: new Float32Array(24), R: { ...S0 }, neuf: true, choc: 0, s }); this.moi = this.qui = perso(0); this.lui = perso(90); this.fil = new Float32Array(NF * 3); this.breathPhase = 0; this.breathRate = .45; this.acc = new Float32Array(24); this.wind = new THREE.Vector3(1, 0, .3); this.t1 = new THREE.Vector3(); this.cv = new THREE.Vector3(); this.chutes = Array.from({ length: 5 }, () => ({ on: 0, x: 0, y: 0, z: 0, vy: 0, s: 1, t: 0 })); this.near = new Int32Array(64); this.lobes = Array.from({ length: 14 }, () => ({ q: null, t: 0 })); this.reset(ctx.game);
  }
  _weld(g) { // normales lisses : moyenne aux sommets confondus
    g.computeVertexNormals(); const p = g.attributes.position, n = g.attributes.normal, m = new Map(), key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; for (let i = 0; i < p.count; i++) { const k = key(i), e = m.get(k) || [0, 0, 0]; e[0] += n.getX(i); e[1] += n.getY(i); e[2] += n.getZ(i); m.set(k, e); } for (let i = 0; i < p.count; i++) { const e = m.get(key(i)), l = 1 / Math.hypot(...e); n.setXYZ(i, e[0] * l, e[1] * l, e[2] * l); }
  }
  reset(game) {
    rnd = mulberry(1877); this.vol.n = this.lumps.n = this.drops.n = 0; this.acc.fill(0); this.landed = false; this.lastStep = 0; const p = game.player; this.moi.x = p.x; this.moi.y = p.y; this.moi.z = p.z; this.lui.x = NaN; this.lui.acc.fill(0); this.moi.neuf = this.lui.neuf = true; this.moi.choc = this.lui.choc = 0; this.moi.s = 0; this.lui.s = 90; this.pvx = this.pvy = this.pvz = 0; this.T = 0; this.gh = 0; this.gn = 0; this.gAll = true; this.camOK = false; this.lensIn = 0; this.jet = 0; this.nearT = 0; this.nearN = 0; this.gLast = -99; this.lim = 3e6;
    for (let i = 0; i < NG; i++) this.gd[i * 16 + 3] = -1e3; for (const c of this.chutes) c.on = 0; for (const c of this.lobes) { c.q = null; c.t = 0; } this.ctx.post.u.tLens.value = this.noLens;
  }
  info() { return { vol: this.vol.n, mottes: this.lumps.n, gouttes: this.drops.n, grains: this.gn, aire: +(this.area || 0).toFixed(2) }; }
  // Nombre d'émissions dues pour un débit (par seconde) sur le canal k
  due(k, rate, dt) { if (!(rate > 0)) return 0; this.acc[k] = Math.min(this.acc[k] + rate * dt, 120); const n = this.acc[k] | 0; this.acc[k] -= n; return n; }
  gy(x, z) { return this.world.hf.sample(x, z, this.o).y + this.snow.surface(x, z); }

  volute(x, y, z, vx, vy, vz, r0, r1, life, al, K) {
    const P = this.vol, i = P.add(); if (i < 0) return; const f = P.f; f.x[i] = x; f.y[i] = y; f.z[i] = z; f.vx[i] = vx; f.vy[i] = vy; f.vz[i] = vz; f.r0[i] = r0; f.r1[i] = r1; f.life[i] = life; f.age[i] = 0; f.al[i] = al; f.rot[i] = rnd() * PI2; f.w[i] = rs() * (K.w ?? .5); const c = K.voile > rnd() ? 4 : 0; if (c) { f.r0[i] *= .84; f.r1[i] *= .84; }   // la poudre remplit mieux sa tuile
    f.st[i] = K.st ?? 1; f.sh[i] = (K.sh ?? 1) * (1.03 - .10 * rnd()); f.drag[i] = K.drag ?? 2; f.gr[i] = K.gr ?? 0; f.hug[i] = K.hug ?? 0; f.soft[i] = K.soft ?? .7; f.tile[i] = c + ((rnd() * 4) | 0); f.see[i] = K.see ?? 1; f.dis[i] = K.dis ?? .5; f.seed[i] = rnd(); f.pow[i] = K.pow ?? 1.3; f.mc[i] = K.mc ?? 0;
  }
  lump(x, y, z, vx, vy, vz, s, life, fl = .7, el = 1, col = 0, mu = .5) { const P = this.lumps, i = P.add(); if (i < 0) return; const f = P.f; f.x[i] = x; f.y[i] = y; f.z[i] = z; f.vx[i] = vx; f.vy[i] = vy; f.vz[i] = vz; f.s[i] = s; f.life[i] = life; f.age[i] = 0; const a = rnd() * PI2, h = rs(), k = Math.sqrt(1 - h * h); f.ax[i] = Math.cos(a) * k; f.ay[i] = h; f.az[i] = Math.sin(a) * k; f.an[i] = rnd() * 6; f.w[i] = rs() * 11 / (1 + s * 6); f.fl[i] = fl; f.el[i] = el; f.seed[i] = rnd(); f.col[i] = col; f.mu[i] = mu; }
  // K : genre et couleur (voir FxView.G)
  grain(x, y, z, vx, vy, vz, r, life, drag, gr, K) { const d = this.gd, i = this.gh * 16; this.gh = (this.gh + 1) % NG; this.gn++; d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = this.T; d[i + 4] = vx; d[i + 5] = vy; d[i + 6] = vz; d[i + 7] = life; d[i + 8] = r; d[i + 9] = drag; d[i + 10] = gr; d[i + 11] = rnd(); const c = .82 + .18 * rnd(); d[i + 12] = K[1] * c; d[i + 13] = K[2] * c; d[i + 14] = K[3] * c; d[i + 15] = K[0]; this.gLast = Math.max(this.gLast, this.T + life); }

  update(dt, game, camera, time) {
    const p = game.player, sk = this.ctx.skierView, A = atmosUniforms; uVis.value = sk ? sk.vis : 1; this.cam = camera; this.gn = 0; this.g = game;
    const alt = toAlt(p.y), gust = .7 + .6 * vnoise(this.T * .35, 1.7, 3), W = this.wind.set(WX, 0, WZ).multiplyScalar((.5 + 1.4 * smooth(1300, 1500, alt)) * gust); this.uWind.value.copy(W); this.sun = this.ctx.atmos.sunAt(p.y) * uVis.value * smooth(-.02, .06, A.uSunDir.value.y);
    if (dt > 0) {
      const iv = 1 / dt, g0 = this.gh; this.T += dt; if (this.T > 1500) this._epoque(); uT.value = this.T; this.elan(this.moi, p, iv);
      const c = camera.position; if (this.camOK) this.uVc.value.set(clamp((c.x - this.cv.x) * iv, -30, 30), clamp((c.y - this.cv.y) * iv, -30, 30), clamp((c.z - this.cv.z) * iv, -30, 30)); this.cv.copy(c); this.camOK = true;
      this.breathe(dt, p, sk, W, game); this.skis(dt, p, sk, game); this.actions(dt, p, sk, game); this.release(dt, p); this.ambient(dt, p, camera, alt, gust, game); this.arbres(dt, p, camera, alt, game);
      for (let i = 0; i < game.events.length; i++) this.event(game.events[i], p, sk); this.second(dt, iv, game, W);
      this.move(dt, W); this.objectif(dt, p, alt, game); this._envoi(g0);
    } else { uT.value = this.T; if (sk) { this.breathPhase = sk.breathPhase; this.breathRate = sk.breathRate; } if (this.gAll) this._envoi(0); }
    this.grains.visible = this.T < this.gLast; this.write(p, camera); this._nappe(alt, gust, camera);
    const on = this.vol.n > 0 || this.nappe?.visible; this.done = false; this.comp.visible = on; const om = smooth(.05, .9, this.dense); this.ombre.visible = this.vol.n > 0 && this.sun > .04 && om > 0; this.uOmb.value = .66 * om; uSunN.value = this.ombre.visible ? 1 : 0;
  }
  _epoque() { const d = this.gd, k = this.T - 10; for (let i = 0; i < NG; i++) d[i * 16 + 3] -= k; this.T -= k; this.gLast -= k; for (const c of this.lobes) c.t = 0; this.gAll = true; }   // l'heure des grains reste petite, donc précise
  _envoi(g0) { const b = this.gb; b.clearUpdateRanges(); if (this.gAll || this.gn >= NG) this.gAll = false; else if (!this.gn) return; else if (this.gh > g0) b.addUpdateRange(g0 * 16, (this.gh - g0) * 16); else { b.addUpdateRange(g0 * 16, (NG - g0) * 16); if (this.gh) b.addUpdateRange(0, this.gh * 16); } b.needsUpdate = true; }

  // Demi-résolution : carte d'épaisseur vue du soleil, puis nappes et volutes. Appelé juste avant le premier objet du calque FX (la profondeur de l'image est prête)
  passes(r, cam) {
    if (this.done) return; this.done = true; const R = depthUniforms.uRes.value, w = Math.max(2, R.x >> 1), h = Math.max(2, R.y >> 1); if (this.half.width !== w || this.half.height !== h) this.half.setSize(w, h);
    const t = r.getRenderTarget(), ac = r.autoClear, a = r.getClearAlpha(); r.getClearColor(this.C); r.setClearColor(0, 0); r.autoClear = false; this.uIP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); cam.getWorldDirection(this.uFw.value);
    if (uSunN.value) { r.setRenderTarget(this.sunRT); r.clear(true, false, false); r.render(this.sScene, this.sCam); }
    r.setRenderTarget(this.half); r.clear(true, false, false); r.render(this.vScene, cam); r.setRenderTarget(t); r.setClearColor(this.C, a); r.autoClear = ac;
  }

  // Élan d'un personnage d'après ses positions ; un saut (mise en place) ne compte pas
  elan(m, p, iv) { let x = (p.x - m.x) * iv, y = (p.y - m.y) * iv, z = (p.z - m.z) * iv; if (!(x * x + y * y + z * z < 1600)) x = y = z = 0; m.x = p.x; m.y = p.y; m.z = p.z; this.pvx = x; this.pvy = y; this.pvz = z; }
  // Le papi : même neige sous les skis, même buée, avec ses propres compteurs
  second(dt, iv, game, W) {
    const p = game.papi, sk = p && this.ctx.mods?.papi?.vue, m = this.lui; if (!sk?.ski || !sk.vis || !(Math.hypot(p.x - this.cv.x, p.z - this.cv.z) < 90)) { m.x = NaN; return; }
    const vx = this.pvx, vy = this.pvy, vz = this.pvz, acc = this.acc, st = this.lastStep, r = this.breathRate, f = this.breathPhase; this.acc = m.acc; this.qui = m; this.lastStep = m.pas; this.elan(m, p, iv); this.breathe(dt, p, sk, W, game); this.skis(dt, p, sk, game); m.pas = this.lastStep; this.acc = acc; this.qui = this.moi; this.lastStep = st; this.breathRate = r; this.breathPhase = f; this.pvx = vx; this.pvy = vy; this.pvz = vz;
  }

  // Buée : un panache par expiration, plus dense et plus rapproché à bout de souffle, plus épais dans l'air froid ; à la descente le vent relatif la défait aussitôt (vif)
  breathe(dt, p, sk, W, game) {
    if (sk) { this.breathPhase = sk.breathPhase; this.breathRate = sk.breathRate; } else { const e = clamp((1 - p.breath) * .85 + Math.max(0, p.pace - .4) * .45); this.breathRate = lerp(.45, 1.3, smooth(.05, .95, e)); this.breathPhase = (this.breathPhase + dt * this.breathRate) % 1; }
    const f = this.breathPhase; if (f < IN || p.action === 'avalanche' && p.actionT < .5) return; const u = (f - IN) / (1 - IN), ef = smooth(.5, 1.2, this.breathRate), env = Math.sin(Math.PI * Math.min(1, u * 1.25)); if (env <= 0) return;
    const cold = lerp(.5, 1, smooth(-160, 260, toAlt(p.y) - freezingLevel(game.clock))) * (1 - .85 * smooth(3, 10, p.mode === 'ski' ? p.speed : 0)), vif = 1 - .6 * smooth(2, 8, p.mode === 'ski' ? p.speed : 0), n = this.due(0, lerp(20, 34, ef) * env, dt), M = sk ? sk.mouth : this.t1.set(p.x, p.y + 1.62, p.z), F = sk ? sk.face : this._f || (this._f = new THREE.Vector3()), sp = lerp(.35, 1.0, ef) * (.6 + .4 * env);
    for (let i = 0; i < n; i++) { const j = rnd() * dt; this.volute(M.x + F.x * .07 - this.pvx * j, M.y + F.y * .07 - this.pvy * j, M.z + F.z * .07 - this.pvz * j, F.x * sp + this.pvx * .97 + rs() * .10, F.y * sp - .10 + this.pvy * .9 + rs() * .08, F.z * sp + this.pvz * .97 + rs() * .10, .04, lerp(.24, .52, ef) * (.7 + .6 * rnd()), lerp(1.0, 1.7, ef) * (.7 + .5 * rnd()) * vif, lerp(1.3, 1.8, ef) * cold, FxView.BUEE); }
  }

  // Neige projetée par les skis. Un seul panache : le nombre de volutes suit la distance parcourue et c'est l'épaisseur qui dit la force,
  // donc jamais de bouffée isolée. Il est fait de filets : chacun garde un moment son angle et son élan, puis se défait ; volutes et grains suivent les mêmes.
  // Le type de neige est lissé (m.R) : passer d'une poche de croûte à une poche de poudre ne hache pas la gerbe
  melange(m, ty, dt) { const B = FxView.TYPE[ty] || FxView.TYPE[2], R = m.R, k = m.neuf ? 1 : 1 - Math.exp(-dt * 3.2); m.neuf = false; m.choc *= Math.exp(-dt * 5.5); for (let i = 0; i < NUM.length; i++) R[NUM[i]] += (B[NUM[i]] - R[NUM[i]]) * k; R.G = B.G; R.K = B.K; R.col = B.col; return R; }
  skis(dt, p, sk, game) {
    if (!sk || p.action === 'swap' || p.action === 'peel') return; const vx = this.pvx, vz = this.pvz, sp = Math.hypot(vx, vz), ty = p.type;
    if (p.mode === 'ski' && !p.airborne && !p.action && sp > .8) {
      const m = this.qui, R = this.melange(m, ty, dt), L = Math.abs(p.lean), dx = vx / sp, dz = vz / sp, v = smooth(1, 11, sp), carve = L * smooth(2, 10, sp), sl = Math.min(1, Math.abs(Math.sin(angDiff(Math.atan2(vx, -vz), p.heading))) * 1.5) * smooth(1, 7, sp), br = p.brake * smooth(.8, 6, sp);
      const deep = lerp(1, smooth(.04, .38, p.depth), R.fond), choc = m.choc * R.droit * 2.4, force = clamp((R.droit * v + .85 * carve + .55 * sl + .55 * br) * (.3 + .7 * v) + choc, 0, 1.3), turn = smooth(.05, .4, L), side = p.lean > 0 ? -1 : 1, bx = -dz * side, bz = dx * side, el = lerp(.32, .74, clamp(sl + br + .45 * carve)), hop = 1 - .45 * clamp(br + sl * .5), F = this.fil;
      for (let i = 0; i < NF; i++) { const t = this.T, w = i * 7.7 + m.s; F[i * 3] = clamp((i + .5) / NF + 1.1 * (vnoise(t * 2.6, w, 5) - .5)); F[i * 3 + 1] = vnoise(t * 3.3, w, 6); F[i * 3 + 2] = vnoise(t * 5.2, w, 7); }
      const dense = R.nv * deep * (.45 + .55 * v), nv = this.due(1, dense * (.55 + .45 * force), dt), nf = this.due(2, R.nf * force * deep, dt), ng = this.due(3, R.ng * force * (.4 + .6 * v), dt), nb = this.due(4, R.nb * force * force * v, dt), tot = nv + nf + ng + nb, al = R.al * smooth(0, .5, force) * (.35 + .65 * force); if (m === this.moi) this.jet = R.al * force * v * deep * .5;   // ce qui vole assez loin pour toucher l'objectif
      for (let i = 0; i < tot; i++) {
        let q = (rnd() * NF) | 0; if (rnd() > .25 + 1.3 * F[q * 3 + 2]) q = (rnd() * NF) | 0; const h = clamp(F[q * 3] + rs() * .10), la = .30 + 1.05 * F[q * 3 + 1] + rs() * .10;
        const s = sk.ski[rnd() < .5 - .40 * p.lean ? 1 : 0], u = i < nv ? .15 + .85 * rnd() : rnd(), a = .38 - 1.18 * u, j = rnd() * dt, sg = rnd() < .5 + .5 * turn ? 1 : -1, ox = bx * sg, oz = bz * sg, off = .03 + .06 * rnd(), x = s.pos.x + s.dir.x * a + ox * off - vx * j, z = s.pos.z + s.dir.z * a + oz * off - vz * j, y = this.gy(x, z) + .02;
        const lat = (.35 + sp * .20 * (.22 + carve)) * la * (1 - .75 * br), up = (.30 + R.haut * force * (.12 + .88 * h * h)) * hop, kx = vx * el + ox * lat + rs() * .22, kz = vz * el + oz * lat + rs() * .22, ky = this.pvy * .55 + up;
        if (i < nv) this.volute(x, y + .04, z, kx, ky * .85, kz, (.07 + .07 * rnd()) * (1 + force), R.r * (.74 + .46 * rnd()) * (.58 + .52 * force) * (.78 + .40 * h), R.vie * (.55 + .6 * rnd()), al * (.7 + .5 * rnd()), R.K);
        else if (i < nv + nf) this.volute(x - s.dir.x * .3, y + .10 + .2 * rnd(), z - s.dir.z * .3, kx * .8, ky * .6, kz * .8, .14, R.r * (1.1 + .8 * rnd()) * (.6 + .4 * force), R.vie * (1.3 + 1.2 * rnd()), al * .45, FxView.VOILE);
        else if (i < nv + nf + ng) { const g = R.G[(rnd() * R.G.length) | 0], c = rnd() * rnd() * rnd(), f = 1.0 + .25 * rnd(); this.grain(x, y, z, kx * f + rs() * R.eclat, ky * (1.05 + .30 * rnd()) + rnd() * .4, kz * f + rs() * R.eclat, R.rg * (.40 + .35 * rnd() + 2.2 * c), .30 + (.35 + .55 * force) * rnd(), lerp(2.6, .5, c) * R.frein, g[4] ?? 9.8, g); }
        else this.lump(x, y + .03, z, kx * 1.05 + rs() * .6, ky * (.35 + .45 * rnd()), kz * 1.05 + rs() * .6, R.b * (.45 + 1.1 * rnd() * rnd()), 1.2 + rnd(), R.fl, 1 + rnd() * R.lg, R.col, .8);
      }
    } else if (!p.action && sp > .2) { // à chaque pas : un peu de neige soulevée par le ski ou la chaussure qui avance
      const st = Math.floor(p.stride * 2); if (st !== this.lastStep) { this.lastStep = st; const s = sk.ski[st & 1 ? 0 : 1], foot = p.mode === 'foot', soft = ty === T.POWDER || ty === T.HEAVY || ty === T.WIND || ty === T.SLAB ? 1 : ty >= T.CRUST ? .4 : 0, n = Math.round((foot ? 6 : 5) * soft); for (let i = 0; i < n; i++) { const a = foot ? .1 : .82, x = s.pos.x + s.dir.x * a + rs() * .07, z = s.pos.z + s.dir.z * a + rs() * .07, y = this.gy(x, z), kx = vx * .9 + s.dir.x * .5 + rs() * .3, kz = vz * .9 + s.dir.z * .5 + rs() * .3; this.volute(x, y + .03, z, kx * .8, .35 + .35 * rnd(), kz * .8, .05, .15 + .14 * rnd(), .5 + .35 * rnd(), ty === T.HEAVY ? .7 : 1.5, FxView.POUDRE); if (i < 3) this.lump(x, y + .02, z, kx, .6 + rnd() * .6, kz, .016 + .024 * rnd(), .9, .7); for (let q = 0; q < 7; q++) this.grain(x, y + .02, z, kx * (.8 + .6 * rnd()) + rs() * .4, .5 + 1.1 * rnd(), kz * (.8 + .6 * rnd()) + rs() * .4, .004 + .008 * rnd() * rnd(), .3 + .35 * rnd(), 1.4, 9.8, FxView.G.neige); } }
    }
  }

  // Bouffée radiale au sol : n volutes, rayon r, vitesse v, montée up, taille s
  burst(x0, z0, n, r, v, up, s, al, K = FxView.POUDRE, ng = 0) {
    for (let i = 0; i < n; i++) { const a = (i + rnd()) / n * PI2, c = Math.cos(a), d = Math.sin(a), q = v * (.35 + .85 * rnd()), x = x0 + c * r * (.4 + .8 * rnd()), z = z0 + d * r * (.4 + .8 * rnd()), y = this.gy(x, z); this.volute(x, y + .06, z, c * q + this.pvx * .45, up * (.2 + rnd()), d * q + this.pvz * .45, .10, s * (.55 + .8 * rnd()), .7 + .9 * rnd(), al * (.6 + .7 * rnd()), K); }
    for (let i = 0; i < ng; i++) { const a = rnd() * PI2, q = v * (.5 + 1.2 * rnd()), c = Math.cos(a), d = Math.sin(a), x = x0 + c * r * rnd(), z = z0 + d * r * rnd(), k = rnd() * rnd(); this.grain(x, this.gy(x, z) + .04, z, c * q + this.pvx * .5, up * (.5 + 1.3 * rnd()), d * q + this.pvz * .5, .004 + .018 * k * k, .4 + .7 * rnd(), lerp(2.2, .6, k), 9.8, FxView.G.neige); }
  }
  shed(x0, z0, n, v, up, s, fl = .7) { for (let i = 0; i < n; i++) { const a = rnd() * PI2, q = v * (.4 + rnd()), x = x0 + Math.cos(a) * .3, z = z0 + Math.sin(a) * .3; this.lump(x, this.gy(x, z) + .05, z, Math.cos(a) * q + this.pvx * .5, up * (.5 + rnd()), Math.sin(a) * q + this.pvz * .5, s * (.4 + rnd()), 1.3 + rnd(), fl); } }

  // Actions continues et repère de conversion
  actions(dt, p, sk, game) {
    const a = p.action, vx = this.pvx, vz = this.pvz, NE = FxView.G.neige; if (sk && sk.kickLanded && !this.landed && a === 'kick') { // le ski claque à plat : nuage bas tout le long du ski
      const s = sk.ski[(p.kickSide || 1) > 0 ? 1 : 0], ice = p.type === T.ICE; for (let i = 0; i < 40; i++) { const u = -.8 + 1.7 * (i + rnd()) / 40, g = i & 1 ? 1 : -1, x = s.pos.x + s.dir.x * u, z = s.pos.z + s.dir.z * u, ox = -s.dir.z * g, oz = s.dir.x * g, v = 1.0 + 1.3 * rnd(), y = this.gy(x + ox * .06, z + oz * .06); this.volute(x + ox * .06, y + .05, z + oz * .06, ox * v, .45 + .8 * rnd(), oz * v, .07, .30 + .28 * rnd(), .55 + .5 * rnd(), ice ? 1.2 : 2.6, FxView.CLAC); if (i % 3 === 0) this.lump(x + ox * .06, y + .03, z + oz * .06, ox * v * 1.3, 1.1 + rnd() * .9, oz * v * 1.3, .022 + .028 * rnd(), 1, .6); for (let q = 0; q < 6; q++) this.grain(x, y + .02, z, ox * v * (.8 + rnd()) + rs() * .3, .7 + rnd() * 1.6, oz * v * (.8 + rnd()) + rs() * .3, .004 + .010 * rnd() * rnd(), .35 + .4 * rnd(), 1.4, 9.8, ice ? FxView.G.glace : NE); }
    } this.landed = !!(sk && sk.kickLanded);
    if (a === 'fall' && p.actionT < .62) { const mol = FxView.MOL[p.type] ?? 0, nu = !mol, k = (1 - p.actionT / .62) * smooth(.5, 5, p.speed + 2), n = nu ? 0 : this.due(6, 130 * k * mol, dt), m = this.due(7, (nu ? 420 : 1100) * k, dt), GS = FxView.TYPE[p.type].G; if (nu) for (let i = this.due(6, 26 * k, dt); i > 0; i--) { const x = p.x + rs() * .6, z = p.z + rs() * .6; this.lump(x, this.gy(x, z) + .1, z, vx * .8 + rs() * 2, 1 + 2 * rnd(), vz * .8 + rs() * 2, .015 + .03 * rnd(), 1.4 + rnd(), .7, 1, p.type === T.ROCK ? 3 : 2); } for (let i = 0; i < n; i++) { const x = p.x + rs() * .6, z = p.z + rs() * .6, y = this.gy(x, z); this.volute(x, y + .08, z, vx * .55 + rs() * 1.5, .4 + 2.2 * rnd() * rnd(), vz * .55 + rs() * 1.5, .14, .45 + .6 * rnd(), .7 + .8 * rnd(), 2.0, FxView.POUDRE); if (rnd() < .4) this.lump(x, y + .1, z, vx * .8 + rs() * 2, 1.4 + 2.2 * rnd(), vz * .8 + rs() * 2, .03 + .08 * rnd() * rnd(), 1.4 + rnd(), .7); } for (let i = 0; i < m; i++) { const x = p.x + rs() * .6, z = p.z + rs() * .6, k = rnd() * rnd(); this.grain(x, this.gy(x, z) + .1, z, vx * (.5 + .6 * rnd()) + rs() * 2.4, .6 + 3 * rnd(), vz * (.5 + .6 * rnd()) + rs() * 2.4, .004 + .018 * k * k, .5 + .6 * rnd(), lerp(2.2, .6, k), 9.8, GS[(rnd() * GS.length) | 0]); } }
    if (a === 'avalanche') { const run = 1 - smooth(.42, .52, p.actionT), sp = Math.hypot(vx, vz), n = this.due(6, 60 * run * smooth(.5, 5, sp), dt); for (let i = 0; i < n; i++) { const an = rnd() * PI2, r = .7 + 2.6 * Math.sqrt(rnd()), x = p.x + Math.cos(an) * r, z = p.z + Math.sin(an) * r, y = this.gy(x, z); if (i % 5 < 3) this.volute(x, y + .1, z, vx * .8 + rs(), .3 + 1.6 * rnd(), vz * .8 + rs(), .25, .8 + .9 * rnd(), 1.0 + rnd(), 1.4, FxView.AVAL); else this.lump(x, y + .06, z, vx * (.8 + .4 * rnd()), .5 + 1.6 * rnd(), vz * (.8 + .4 * rnd()), .07 + .26 * rnd() * rnd(), 2.4 + 2 * rnd(), .55, 1.2 + .5 * rnd(), 0, .4); } }
    if (a === 'slip' && p.speed > .4 && sk) { const k = smooth(.3, 2, p.speed) * (p.type === T.ICE ? .4 : 1), n = this.due(6, 40 * k, dt), m = this.due(7, 420 * k, dt); for (let i = 0; i < n + m; i++) { const s = sk.ski[rnd() < .5 ? 0 : 1], u = -.8 + rnd() * 1.4, x = s.pos.x + s.dir.x * u + rs() * .08, z = s.pos.z + s.dir.z * u + rs() * .08, y = this.gy(x, z); if (i < n) this.volute(x, y + .04, z, vx * .8 + rs() * .5, .25 + .6 * rnd(), vz * .8 + rs() * .5, .06, .22 + .25 * rnd(), .5 + .4 * rnd(), 1.6, FxView.POUDRE); else this.grain(x, y + .03, z, vx * 1.2 + rs() * .9, .5 + 1.2 * rnd(), vz * 1.2 + rs() * .9, .004 + .010 * rnd() * rnd(), .4 + .3 * rnd(), 1.4, 9.8, p.type === T.ICE ? FxView.G.glace : NE); } }
  }

  event(e, p, sk) {
    const G = FxView.G, mol = FxView.MOL[p.type] ?? 0; switch (e.type) {
      case 'land': { const k = clamp(.12 + e.v / 6), soft = mol; if (mol) { this.moi.choc = Math.max(this.moi.choc, .35 + .9 * k); this.burst(e.x, e.z, Math.round((30 + 60 * k) * (.4 + .6 * soft)), .30, 1.2 + 3.0 * k, .6 + 2.6 * k, (.55 + .85 * k) * lerp(.6, 1, soft), .9 + 1.4 * k * soft, FxView.POUDRE, Math.round((120 + 560 * k) * soft)); this.shed(e.x, e.z, Math.round(4 + 14 * k), 1.5 + 2 * k, 1.5 + 2 * k, .045, soft < 1 ? .35 : .7); this.lensIn += k * soft * 2.5; } break; }
      case 'fall': if (mol) { this.burst(e.x, e.z, Math.round(12 + 36 * mol), .6, 3.4, 1.4 + 1.2 * mol, .4 + .55 * mol, 3.2 * (.4 + .6 * mol), FxView.POUDRE, 700); this.shed(e.x, e.z, 26, 2.4, 3, .08); this.lensIn += 5; } break;
      case 'jump': if (mol) this.burst(e.x, e.z, 10, .3, 1.0, .9, .35, 1.6, FxView.POUDRE, 90); break;
      case 'touch': { // étincelles discrètes : carres contre caillou
        const s = sk ? sk.ski[rnd() < .5 ? 0 : 1] : null, x = s ? s.pos.x : e.x, z = s ? s.pos.z : e.z, y = this.gy(x, z) + .04; for (let i = 0; i < 26; i++) this.grain(x + rs() * .1, y, z + rs() * .1, this.pvx * .75 + rs() * 1.7, .5 + 2.2 * rnd(), this.pvz * .75 + rs() * 1.7, .0035 + .002 * rnd(), .12 + .26 * rnd(), 1, 9.8, G.feu); for (let i = 0; i < 5; i++) this.lump(x, y, z, this.pvx * .5 + rs(), 1 + rnd(), this.pvz * .5 + rs(), .014 + .016 * rnd(), .8, .6, 1.2, 3); break; }
      case 'slip': case 'kickFail': this.burst(e.x, e.z, 14, .35, 1.4, .8, .36, 1.8, FxView.POUDRE, 120); this.shed(e.x, e.z, 8, 1.2, 1.4, .035); break;
      case 'tree': { const t = this.world.treeNear(e.x, e.z, 1.2); if (t) { this.chute(t, 1.5, this.cam.position); this.chute(t, 1.1, this.cam.position); } break; }
      case 'slab': for (let i = 0; i < 40; i++) { const x = e.x + rs() * 5, z = e.z + rs() * 5, y = this.gy(x, z); this.volute(x, y + .1, z, rs() * .7, .3 + rnd(), rs() * .7, .15, .6 + .7 * rnd(), 1.0 + rnd(), 1.6, FxView.POUDRE); } break;
    }
  }

  // Plaque en mouvement : blocs au décrochement, puis front de poudre qui enfle et traîne derrière les cellules qui glissent
  release(dt, p) {
    const r = this.snow.release; if (!r || r.done || !r.move.length) { this.nMove = 0; return; } const m = r.move, c = this.cam.position, N = m.length, K = FxView;
    // Les cellules parties depuis la dernière image sont à la fin de la liste : chacune casse en plaques et souffle le long de la fissure
    for (let i = this.nMove && N > this.nMove ? this.nMove : this.nMove ? N : 0; i < N; i++) { const q = m[i]; if (q.v > .5 || (q.x - c.x) ** 2 + (q.z - c.z) ** 2 > 16900) continue; const n = this.lumps.n < NL - 260 ? 1 + (rnd() < .6 ? 1 : 0) : this.lumps.n < NL - 130 ? 1 : 0; for (let j = 0; j < n; j++) { const x = q.x + rs() * .6, z = q.z + rs() * .6, y = this.gy(x, z), o = this.o, big = rnd(); this.lump(x, y + .2, z, -o.gx * 1.2 + rs() * .5, .4 + 1.0 * rnd(), -o.gz * 1.2 + rs() * .5, .16 + .62 * big * big * big, 6 + 5 * rnd(), .42 + .30 * rnd(), 1 + .6 * rnd(), 0, .24 + .16 * rnd()); }
      this.volute(q.x + rs() * .7, this.gy(q.x, q.z) + .1, q.z + rs() * .7, -this.o.gx * 1.6 + rs() * .8, .3 + .9 * rnd(), -this.o.gz * 1.6 + rs() * .8, .45, 1.3 + 1.5 * rnd(), 1.4 + 1.2 * rnd(), .75, K.SOUFFLE); }
    this.nMove = N; let vm = 0; for (let i = 0; i < N; i += 7) vm = Math.max(vm, m[i].v); const n = this.due(8, Math.min(420, 30 + N * 1.6) * smooth(.8, 6, vm), dt), ng = this.due(9, Math.min(1900, N * 8) * smooth(1, 7, vm), dt);
    for (let i = 0; i < n + ng; i++) {
      const front = i < n && rnd() < .66, q = front ? this.lobe(m) : m[(rnd() * N) | 0], x = q.x + rs() * (front ? 1.5 : .9), z = q.z + rs() * (front ? 1.5 : .9); if ((x - c.x) ** 2 + (z - c.z) ** 2 > 28900 || q.v < .5) continue;
      const y = this.gy(x, z), o = this.o, g = Math.hypot(o.gx, o.gz) || 1, ux = -o.gx / g, uz = -o.gz / g, v = q.v, sy = -g * v, big = smooth(1.5, 9, v);
      if (i < n) { if (front) this.volute(x + ux * 1.5, y + .4, z + uz * 1.5, ux * v * 1.15 + rs() * 1.2, sy * .8 + (1.0 + 3.6 * rnd()) * big, uz * v * 1.15 + rs() * 1.2, .6, (1.6 + 3.0 * rnd()) * (.45 + .75 * big), 2.0 + 2.2 * rnd(), 1.5, K.FRONT); else this.volute(x, y + .2, z, ux * v * .75 + rs(), sy * .65 + .3 + 1.8 * rnd() * big, uz * v * .75 + rs(), .5, (1.8 + 2.4 * rnd()) * (.5 + .6 * big), 2.4 + 2.6 * rnd(), .85, K.TRAINE); }
      else { const k = rnd() * rnd() * rnd(); this.grain(x, y + .1, z, ux * v * (.9 + .5 * rnd()) + rs() * 1.5, sy * .8 + 1 + 3.5 * rnd(), uz * v * (.9 + .5 * rnd()) + rs() * 1.5, .007 + .05 * k, .6 + .9 * rnd(), lerp(1.8, .4, k), 9.8, K.G.neige); }
    }
    if (this.lumps.n < NL - 60) for (let i = this.due(10, 90 * smooth(2, 8, vm), dt); i > 0; i--) { const q = m[(rnd() * N) | 0], y = this.gy(q.x, q.z), o = this.o, g = Math.hypot(o.gx, o.gz) || 1; this.lump(q.x, y + .15, q.z, -o.gx / g * q.v * 1.1, -g * q.v * .7 + 1 + 2.5 * rnd(), -o.gz / g * q.v * 1.1, .05 + .28 * rnd() * rnd(), 3 + 3 * rnd(), .6 + .3 * rnd(), 1 + .4 * rnd(), 0, .3); }
  }

  // Le front avance par lobes : chacun suit une cellule basse une à deux secondes et y souffle sans arrêt
  lobe(m) {
    const L = this.lobes[(rnd() * this.lobes.length) | 0], H = this.world.hf; if (this.T > L.t || !L.q || L.q.v < .5) { L.t = this.T + 1 + 1.4 * rnd(); L.q = null; let b = 1e9; for (let j = 0; j < 5; j++) { const w = m[(rnd() * m.length) | 0], y = H.bilinear(H.near, w.x, w.z); if (y < b) { b = y; L.q = w; } } } return L.q;
  }
  // Plateau et crêtes : grains rasants près de la caméra (les filets qui partent des arêtes sont dans la nappe)
  ambient(dt, p, cam, alt, gust, game) {
    const c = cam.position, plat = smooth(1455, 1500, alt) * (1 - smooth(1590, 1625, alt)), hi = smooth(CLOUD.top - 5, CLOUD.top + 60, alt), e = cam.matrixWorld.elements, fa = Math.atan2(-e[8], e[10]), st = this.world.stat, k = Math.max(plat * .8, hi), g = smooth(.72, 1.25, gust); if (k < .02) return;
    for (let n = this.due(11, 520 * k * (.2 + g), dt); n > 0; n--) { const a = fa + rs() * .8, d = 2.5 + 26 * rnd() * rnd(), x = c.x + Math.sin(a) * d - 3, z = c.z - Math.cos(a) * d, q = this.world.statAt(x, z); if (q < 0 || st[q * 4 + 2] / 255 < .30 * rnd() - .04 || this.snow.depth[q] < .03 || this.snow.wet[q] > .6) continue; const y = this.gy(x, z), o = this.o, v = (5 + 4.5 * rnd()) * (.55 + .6 * gust), h = .02 + .22 * rnd() * rnd(); this.grain(x, y + h, z, v * WX, v * (o.gx * WX + o.gz * WZ) + .25 * rnd(), v * WZ + rs() * .4, .0028 + .003 * rnd(), .5 + .6 * rnd(), .05, .25, FxView.G.neige); }
  }
  // Redoux en forêt : paquets de neige qui lâchent des branches, gouttes de fonte
  arbres(dt, p, cam, alt, game) {
    const F = freezingLevel(game.clock), warm = smooth(-40, 180, F - alt), c = cam.position; if ((this.nearT -= dt) < 0) { this.nearT = .7; this.nearN = 0; const e = cam.matrixWorld.elements; for (let i = 0; i < this.world.trees.length && this.nearN < 64; i++) { const t = this.world.trees[i], x = t.x - c.x, z = t.z - c.z, d = x * x + z * z; if (d < 1500 && t.h > 2 && -(x * e[8] + z * e[10]) > .5 * Math.sqrt(d)) this.near[this.nearN++] = i; } }
    if (this.nearN && warm > .01) {
      const dens = Math.min(1, this.nearN / 12); if (rnd() < dt * .42 * warm * dens) { const t = this.world.trees[this.near[(rnd() * this.nearN) | 0]]; if (t.conifer) this.chute(t, .6 + .8 * rnd(), c); }
      for (let n = this.due(13, 110 * warm * dens, dt); n > 0; n--) { const t = this.world.trees[this.near[(rnd() * this.nearN) | 0]], a = rnd() * PI2, r = t.h * (t.conifer ? .17 : .12) * Math.sqrt(rnd()), x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r, y = this.gy(x, z), h = Math.min(t.h * .45, .8 + 3.2 * rnd()); this.grain(x, y + h, z, 0, 0, 0, .0045 + .003 * rnd(), Math.sqrt(h / 4.9) + .02, .05, 9.8, FxView.G.goutte); }
    }
    for (const q of this.chutes) if (q.on) { // le paquet tombe en se défaisant, puis souffle au sol
      q.t += dt; q.vy = Math.max(-9, q.vy - 8.5 * dt); q.y += q.vy * dt; const y = this.gy(q.x, q.z), n = this.due(14, 46 * q.s, dt); for (let i = 0; i < n; i++) this.volute(q.x + rs() * .22 * q.s, q.y + rs() * .2, q.z + rs() * .22 * q.s, rs() * .25, q.vy * (.35 + .5 * rnd()), rs() * .25, .12 * q.s, (.30 + .35 * rnd()) * q.s, .8 + 1.0 * rnd(), .95, FxView.RIDEAU);
      for (let i = this.due(15, 420 * q.s, dt); i > 0; i--) { const k = rnd() * rnd(); this.grain(q.x + rs() * .3 * q.s, q.y + rs() * .3, q.z + rs() * .3 * q.s, rs() * .5, q.vy * (.6 + .5 * rnd()), rs() * .5, .004 + .022 * k * k, .5 + .5 * rnd(), lerp(3, .6, k), 9.8, FxView.G.neige); }
      if (q.y < y + .1) { q.on = 0; this.burst(q.x, q.z, Math.round(16 * q.s), .3, 1.5, .8, .42 * q.s, 1.7, FxView.POUDRE, Math.round(130 * q.s)); this.shed(q.x, q.z, 5, .9, 1.1, .05 * q.s); }
    }
  }
  chute(t, s, c) { const q = this.chutes.find((q) => !q.on); if (!q) return; const a = Math.atan2(c.z - t.z, c.x - t.x) + rs() * 1.5, f = .30 + .35 * rnd(), r = t.h * .20 * (1.1 - f); q.on = 1; q.x = t.x + Math.cos(a) * r; q.z = t.z + Math.sin(a) * r; q.y = t.y + t.h * f; q.vy = 0; q.s = s; q.t = 0; for (let i = 0; i < 7; i++) this.lump(q.x + rs() * .25 * s, q.y + rs() * .2, q.z + rs() * .25 * s, rs() * .5, -rnd(), rs() * .5, (.05 + .10 * rnd()) * s, 1.8, .7); }

  move(dt, W) {
    let P = this.vol, f = P.f; for (let i = 0; i < P.n; i++) {
      if ((f.age[i] += dt / f.life[i]) >= 1) { P.kill(i--); continue; } const k = Math.exp(-f.drag[i] * dt), s = f.seed[i] * 60, a = f.age[i] * f.life[i], tb = .5 * dt * f.r1[i]; f.vx[i] = W.x + (f.vx[i] - W.x) * k + Math.sin(a * 2.3 + s) * tb; f.vz[i] = W.z + (f.vz[i] - W.z) * k + Math.cos(a * 1.9 + s * 1.7) * tb; f.vy[i] = f.vy[i] * k - f.gr[i] * dt; f.x[i] += f.vx[i] * dt; f.y[i] += f.vy[i] * dt; f.z[i] += f.vz[i] * dt; f.rot[i] += f.w[i] * dt;
      if (f.hug[i] > 0) { const y = this.gy(f.x[i], f.z[i]) + f.hug[i] * (f.r0[i] + (f.r1[i] - f.r0[i]) * f.age[i]); if (f.y[i] < y) { f.y[i] += (y - f.y[i]) * Math.min(1, dt * 9); f.vy[i] = Math.max(f.vy[i], this.o.gx * f.vx[i] + this.o.gz * f.vz[i]); } }
    }
    P = this.lumps; f = P.f; for (let i = 0; i < P.n; i++) {
      if ((f.age[i] += dt / f.life[i]) >= 1) { P.kill(i--); continue; } f.vy[i] -= 9.8 * dt; f.x[i] += f.vx[i] * dt; f.y[i] += f.vy[i] * dt; f.z[i] += f.vz[i] * dt; f.an[i] += f.w[i] * dt;
      if (f.vy[i] < 1.5) { const y = this.gy(f.x[i], f.z[i]) + f.s[i] * f.fl[i] * .30, o = this.o; if (f.y[i] < y) { // choc, puis glissade freinée par le poids : les gros blocs filent, les mottes s'arrêtent
        const l = 1 / Math.hypot(o.gx, 1, o.gz), nx = -o.gx * l, nz = -o.gz * l, vn = f.vx[i] * nx + f.vy[i] * l + f.vz[i] * nz, b = vn < 0 ? vn * 1.18 : 0; f.y[i] = y; f.vx[i] -= nx * b; f.vy[i] -= l * b; f.vz[i] -= nz * b; const v = Math.hypot(f.vx[i], f.vy[i], f.vz[i]), fr = Math.max(0, 1 - f.mu[i] * 9.8 * l * dt * (f.s[i] > .12 ? 1 : 2.2) / (v + .01)); f.vx[i] *= fr; f.vy[i] *= fr; f.vz[i] *= fr; f.w[i] = lerp(f.w[i], Math.sign(f.w[i]) * Math.min(6, v / (f.s[i] + .15)) * .5, Math.min(1, dt * 6)); } }
    }
  }
  // Tri du plus loin au plus près, puis écriture des volutes ; écriture des mottes
  write(p, cam) {
    const P = this.vol, f = P.f, n = P.n, cp = cam.position, e = cam.matrixWorld.elements, zx = -e[8], zy = -e[9], zz = -e[10], K = this.key, O = this.ord, N = this.cnt, fy = depthUniforms.uRes.value.y * .5 * cam.projectionMatrix.elements[5] * .5; N.fill(0); const lim = this.lim, full = depthUniforms.uRes.value.x * depthUniforms.uRes.value.y * .25; let area = 0, sx = 0, sy = 0, sz = 0, sw = 0, near = 0, dense = 0;
    for (let i = 0; i < n; i++) { const d = (f.x[i] - cp.x) * zx + (f.y[i] - cp.y) * zy + (f.z[i] - cp.z) * zz, k = K[i] = 1023 - clamp((Math.log(Math.max(d, .5)) + .7) * 160, 0, 1023) | 0; N[k + 1]++; } for (let k = 0; k < 1024; k++) N[k + 1] += N[k]; for (let i = 0; i < n; i++) O[N[K[i]]++] = i;
    const a = P.a[0].array, b = P.a[1].array, c = P.a[2].array, d = P.a[3].array; let q = 0;
    for (let j = 0; j < n; j++) {
      const i = O[j], t = f.age[i], m1 = 1 - t, g = 1 - m1 * m1 * Math.sqrt(m1), r = f.r0[i] + (f.r1[i] - f.r0[i]) * g, dx = f.x[i] - cp.x, dy = f.y[i] - cp.y, dz = f.z[i] - cp.z, D = Math.sqrt(dx * dx + dy * dy + dz * dz), w = dx * zx + dy * zy + dz * zz; if (w < -r) continue; const mc = f.mc[i], dn = f.r1[i] * .6 / r, on = Math.min(1, t * (mc ? 40 : f.life[i] > 3 ? 6 : 16)) * m1 ** f.pow[i] * (mc ? Math.min(6, mc > 1.2 ? dn * Math.sqrt(dn) : dn) : 1), cl = smooth(1.0 + r * .7, 2.8 + r * 2.2, D), al = Math.max(0, f.al[i] * on - .05); if (f.see[i] > .5 && D < 3.2) near += al * (1 - D / 3.2); if (al * cl < .004) continue;   // le seuil retiré laisse mourir sans saut les volutes trop minces, qui coûtent autant que les autres
     
      const px = r * fy / Math.max(w, .6), ap = px * px * 3.3 * f.st[i]; if (ap > lim) continue; const dim = smooth(lim, lim * .5, ap); area += Math.min(ap, full); const l = 1 / (Math.hypot(f.vx[i], f.vy[i], f.vz[i]) || 1); a[q] = f.x[i]; a[q + 1] = f.y[i]; a[q + 2] = f.z[i]; a[q + 3] = r; b[q] = f.vx[i] * l; b[q + 1] = f.vy[i] * l; b[q + 2] = f.vz[i] * l; b[q + 3] = f.st[i]; c[q] = al * cl * dim; c[q + 1] = f.rot[i]; c[q + 2] = t; c[q + 3] = f.tile[i]; d[q] = f.sh[i]; d[q + 1] = f.dis[i] * t; d[q + 2] = f.soft[i]; d[q + 3] = f.see[i]; q += 4;
      const m = al * r * r / (1 + D * .05); if (f.see[i] > .5) { dense += m; sx += f.x[i] * m; sy += f.y[i] * m; sz += f.z[i] * m; sw += m; }
    } P.flush(q / 4); this.area = area / 1e6; this.lim = clamp(lim * (area > 62 * full ? .93 : 1.04), 2e4, 3e6);   // plafond de surface : les plus grandes volutes s'effacent d'abord
    this.nearCam = near; this.dense = dense;
    // Carte vue du soleil : cadrée sur l'essentiel de la neige en l'air, taille par paliers
    if (sw > 0) { const S = this.sc, L = atmosUniforms.uSunDir.value; sx /= sw; sy /= sw; sz /= sw; let v = 0; for (let j = 0; j < q; j += 4) v += c[j] * a[j + 3] ** 2 * Math.min(900, (a[j] - sx) ** 2 + (a[j + 1] - sy) ** 2 + (a[j + 2] - sz) ** 2); const E = 1.35 ** Math.ceil(Math.log(clamp(2.6 * Math.sqrt(v / sw) + 3, 5, 48)) / Math.log(1.35)); S.w = E; const X = this.X.set(L.z, 0, -L.x).normalize(), Y = this.Y.crossVectors(L, X), t = 2 * E / SUNMAP, u = this.t1.set(sx, sy, sz), A = Math.round(u.dot(X) / t) * t, B = Math.round(u.dot(Y) / t) * t, C = Math.round(u.dot(L)) + E * 2, m = this.sCam; m.left = m.bottom = -E; m.right = m.top = E; m.near = 0; m.far = E * 4; m.updateProjectionMatrix(); m.position.set(0, 0, 0).addScaledVector(X, A).addScaledVector(Y, B).addScaledVector(L, C); m.quaternion.setFromRotationMatrix(this.B.makeBasis(X, Y, L)); m.updateMatrixWorld(); uSunR.value.set(p.x, p.y, p.z, E * 4); uSunM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse); }
    { const u = this.t1.set(p.x, p.y + .92, p.z).project(cam), R = depthUniforms.uRes.value, w = (p.x - cp.x) * zx + (p.y + .9 - cp.y) * zy + (p.z - cp.z) * zz; uSk.value.set((u.x * .5 + .5) * R.x * .5, (u.y * .5 + .5) * R.y * .5, w > 0 ? w : 0, Math.max(4, 1.0 * fy / Math.max(w, 1))); }
    const Q = this.lumps, h = Q.f, A = Q.a[0].array, B = Q.a[1].array, C = Q.a[2].array; for (let i = 0, k = 0; i < Q.n; i++, k += 4) { A[k] = h.x[i]; A[k + 1] = h.y[i]; A[k + 2] = h.z[i]; A[k + 3] = h.s[i] * smooth(1, .8, h.age[i]); B[k] = h.ax[i]; B[k + 1] = h.ay[i]; B[k + 2] = h.az[i]; B[k + 3] = h.an[i]; C[k] = h.fl[i]; C[k + 1] = h.el[i]; C[k + 2] = h.seed[i]; C[k + 3] = h.col[i]; } Q.flush();
  }
  _nappe(alt, gust, cam) {
    if (!this.nappe) return; const k = Math.max(smooth(1455, 1500, alt) * (1 - smooth(1590, 1625, alt)) * .8, smooth(CLOUD.top - 5, CLOUD.top + 60, alt)), v = k * (.45 + .75 * smooth(.7, 1.3, gust)); this.nappe.visible = v > .03; if (!this.nappe.visible) return;
    const c = cam.position, e = cam.matrixWorld.elements, l = 38 / (Math.hypot(e[8], e[10]) || 1), g = 1.25 * 2; this.uG.value.set(Math.round((c.x - e[8] * l) / g) * g, Math.round((c.z - e[10] * l) / g) * g); this.uNap.value.set(v, this.T, .12 * smooth(.8, 1.3, gust) - .02, 0);
  }

  // tLens vaut (.5, .5, 0, 1) là où il n'y a rien : opaque, sinon la couleur d'effacement serait multipliée par zéro et chaque goutte tirerait l'image vers un coin ; en flottant, pour que .5 soit exact
  // Objectif : la gerbe qui passe tout près laisse des flocons ; ils fondent en gouttes, glissent et sèchent
  objectif(dt, p, alt, game) {
    const D = this.drops, f = D.f, fog = smooth(CLOUD.base + 30, CLOUD.dense0, alt) * (1 - smooth(CLOUD.dense1, CLOUD.top, alt)), vite = Math.hypot(this.uVc.value.x, this.uVc.value.y, this.uVc.value.z);
    this.lensIn = Math.min(6, this.lensIn + dt * (Math.min(1.2, this.nearCam || 0) * (.6 + vite * .32) + this.jet * 5 * smooth(17, 9, this.cv.distanceTo(p)))); this.jet = 0; let n = 0; while (this.lensIn >= 1 && n < 4) { this.lensIn -= 1; n++; const g = rnd(); let x = rs() * .98, y = rs() * .98; const q = Math.hypot(x, y + .1); if (q < .42) { x *= .42 / q; y = (y + .1) * .42 / q - .1; } this.goutte(x, y, .009 + .046 * g * g * g, 1.2 + 2.0 * rnd(), 0, 0); } if (this.lensIn < 1) this.lensIn *= Math.exp(-dt * .25);
    if (rnd() < dt * .9 * fog) this.goutte(rs(), rs(), .006 + .011 * rnd() * rnd(), 5 + 5 * rnd(), .85, 0);   // bruine
    for (let i = 0; i < D.n; i++) { if ((f.age[i] += dt / f.life[i]) >= 1) { D.kill(i--); continue; } const t = f.age[i], r = f.r[i]; f.melt[i] = Math.max(f.melt[i], smooth(.12, .55, t)); const go = r > .011 ? smooth(.35, .7, f.melt[i]) * (r - .008) * 26 * (.4 + .9 * vnoise(f.seed[i] * 90 + t * 9, 3.1, 5)) : 0; f.vy[i] += (go - f.vy[i]) * Math.min(1, dt * 5); f.y[i] -= f.vy[i] * dt; f.x[i] += Math.sin(f.y[i] * 24 + f.seed[i] * 40) * f.vy[i] * dt * .18; f.el[i] += (1 + Math.min(.55, f.vy[i] * 2.5) - f.el[i]) * Math.min(1, dt * 6); }
    if (!D.n) { this.ctx.post.u.tLens.value = this.noLens; return; } const a = D.a[0].array, b = D.a[1].array; for (let i = 0, k = 0; i < D.n; i++, k += 4) { const t = f.age[i]; a[k] = f.x[i]; a[k + 1] = f.y[i]; a[k + 2] = f.r[i] * (1 - .55 * f.melt[i]) * (1 - .35 * smooth(.5, 1, t));   // un flocon ne laisse qu'une petite goutte
      a[k + 3] = f.el[i]; b[k] = f.melt[i]; b[k + 1] = Math.min(1, t * f.life[i] * 14) * smooth(1, .72, t); b[k + 2] = f.seed[i]; b[k + 3] = f.k[i]; } D.flush();
    const r = this.ctx.renderer, o = r.getRenderTarget(), ac = r.autoClear, al = r.getClearAlpha(); r.getClearColor(this.C); r.autoClear = false; r.setRenderTarget(this.lens); r.setClearColor(this.LC, 1); r.clear(true, false, false); r.render(this.lScene, this.ctx.post.cam); r.setRenderTarget(o); r.setClearColor(this.C, al); r.autoClear = ac; this.ctx.post.u.tLens.value = this.lens.texture;
  }
  goutte(x, y, r, life, melt, k) { const D = this.drops, i = D.add(); if (i < 0) return; const f = D.f; f.x[i] = x; f.y[i] = y; f.r[i] = r; f.vy[i] = 0; f.life[i] = life; f.age[i] = 0; f.seed[i] = rnd(); f.melt[i] = melt; f.el[i] = 1; f.k[i] = k; }
}
// Comportement des volutes : frottement, pesanteur, part de voile effiloché, étirement, dissolution, sol
FxView.BUEE = { drag: .95, gr: -.12, voile: 1, soft: .5, dis: .8, see: 0, pow: 1.7 }; FxView.POUDRE = { drag: 2.8, gr: 1.8, voile: 1, dis: .95, mc: 1.5 }; FxView.CLAC = { drag: 3.6, gr: .9, voile: 1, dis: .85 }; FxView.RIDEAU = { drag: 1.4, gr: 2.2, voile: 1, st: 1.3, dis: .8 };
FxView.VOILE = { drag: 2.2, gr: .35, voile: 1, dis: .8, soft: 1, w: .25, mc: 1 };
FxView.AVAL = { drag: 1.3, gr: .8, hug: .25, dis: .7, voile: .8 }; FxView.FRONT = { drag: .8, gr: .9, hug: .42, dis: .75, voile: .1, soft: .9, w: .5, pow: 1.0 }; FxView.SOUFFLE = { drag: 1.6, gr: .5, voile: 1, soft: .8, dis: .9, pow: 1.2, st: 1.25 };
FxView.TRAINE = { drag: 1.5, gr: .30, hug: .30, voile: 1, st: 1.2, dis: .8, soft: 1, w: .3 };
// Neige qui se soulève au choc, par type
FxView.MOL = [0, 0, 1, .55, .22, .9, .6, .9, 0];
// Grains : genre, couleur, pesanteur
const G = FxView.G = { neige: [0, .95, .95, .95, 9.8], fine: [0, .95, .95, .95, 3], glace: [1, .80, .88, .95, 9.8], feu: [2, 9, 3.6, .8, 9.8], terre: [0, .115, .075, .045, 9.8], brin: [3, .30, .27, .11, 7], gris: [0, .20, .19, .18, 9.8], eau: [4, .55, .62, .68, 9.8], goutte: [4, .75, .82, .90, 9.8] };
// Par type de neige : nv volutes/s, r rayon, vie, al épaisseur, K comportement, nf voiles/s, haut vitesse de montée, ng grains/s, rg rayon, eclat dispersion, frein, G genres, nb mottes/s, b taille, fl aplatissement, lg allongement, col couleur, fond part qui dépend de l'épaisseur
const S0 = { nv: 0, r: .5, vie: 1, al: 1, K: FxView.POUDRE, nf: 0, haut: 2, ng: 0, rg: .009, eclat: .5, frein: 1, G: [G.neige], nb: 0, b: .03, fl: .7, lg: .8, col: 0, fond: 0, droit: .1 }, GERBE = { drag: 2.8, gr: 2.2, voile: 1, dis: .9, pow: 1.35, mc: 1.5, w: .7 };
FxView.TYPE = [
  { ...S0, haut: 1.4, ng: 260, rg: .007, G: [G.terre, G.terre, G.brin], nb: 16, b: .026, col: 2, droit: .3 }, { ...S0, haut: 1.6, ng: 150, rg: .005, G: [G.gris, G.gris, G.feu], nb: 26, b: .022, col: 3, droit: .3 },
  { ...S0, nv: 300, r: 1.02, vie: 1.65, al: 2.4, K: GERBE, nf: 34, haut: 4.6, ng: 5200, rg: .0095, nb: 14, b: .030, fond: .8, droit: .66 },
  { ...S0, nv: 270, r: .86, vie: 1.45, al: 2.5, K: GERBE, nf: 20, haut: 3.4, ng: 3400, rg: .0085, nb: 40, b: .046, fl: .22, lg: 1.2, fond: .7, droit: .58 },
  { ...S0, nv: 60, r: .28, vie: .45, al: .55, K: GERBE, haut: 1.6, ng: 1700, rg: .0055, eclat: .9, G: [G.glace], nb: 14, b: .018, fl: .25, col: 1, droit: .05 },
  { ...S0, nv: 240, r: .80, vie: 1.5, al: 1.25, K: { ...GERBE, gr: .9 }, nf: 60, haut: 3.2, ng: 2800, rg: .0055, frein: 1.8, G: [G.neige, G.fine], nb: 14, b: .045, fl: .35, droit: .34 },
  { ...S0, nv: 120, r: .42, vie: .65, al: 1.2, K: { ...GERBE, gr: 5 }, haut: 2.3, ng: 1900, rg: .013, frein: .6, G: [G.neige, G.neige, G.eau], nb: 150, b: .060, fl: .75, lg: .5, droit: .24 },
  { ...S0, nv: 230, r: .74, vie: 1.3, al: 1.3, K: GERBE, nf: 45, haut: 3.2, ng: 2400, rg: .007, G: [G.neige, G.fine], nb: 70, b: .070, fl: .28, droit: .32 },
  { ...S0, nv: 60, r: .4, vie: .55, al: .5, K: GERBE, haut: 2.4, ng: 1100, rg: .009, eclat: .8, G: [G.eau], droit: .3 }];
