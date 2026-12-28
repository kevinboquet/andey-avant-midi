// Forêt : 58 000 arbres LiDAR en trois niveaux (branches réelles, branches allégées, imposteurs cuits au démarrage).
// Les arbres vivent dans une texture de données ; les listes d'instances portent un numéro d'arbre et la date de son
// changement de niveau : chaque passage se fond en un tiers de seconde, puis plus rien n'est tramé. Rien n'est alloué pendant le jeu.
import * as THREE from 'three';
import { atmosUniforms, ATMOS_GLSL, prim } from './atmosphere.js';
import { CLOCK0, SNOW } from '../core/constants.js';
import { freezingLevel, DETAIL_AMP } from '../sim/snow.js';
import { CAST, SIZE } from './shadows.js';
import { LEGER } from '../core/ecran.js';
import { allegerArbres } from './leger.js';
import { mulberry, clamp, lerp, smooth, fbm } from '../core/noise.js';

const white = new THREE.DataArrayTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1); white.needsUpdate = true;
export const DISS = .34;                                     // durée d'un fondu (s)
export const propUniforms = { ...atmosUniforms, uShade: { value: white }, uHours: { value: 0 }, uFrz: { value: new THREE.Vector2(1120, 1120) }, uNow: { value: 1 } };

// Éclairage commun aux arbres et aux objets : lumière d'Atmosphere (atmosLumiere), la même que le sol ; soleil filtré par la couche, ombre portée du relief lue dans le masque du terrain quand il existe.
export const LIT_GLSL = /* glsl */`
const vec3 SNOW_ALB=vec3(.86,.89,.94); const vec2 WIND=vec2(-.94,-.34);
float treeVent(vec3 r){ return .5+.5*dot(r.xz,WIND)/max(length(r.xz),1e-3); } // 1 face au vent, 0 à l'abri
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
// Neige restante sur ce qui est exposé (0 à 1) : altitude, isotherme 0 (celui de Snow), soleil au-dessus de la couche
float snowLeft(float y){ float a=y/.3+1000., q0=max(uFrz.x-a,0.), q=max(uFrz.y-a,0.);
  return mix(.24,1.,smoothstep(1050.,1320.,a))-(q*q-q0*q0)/945000.-smoothstep(1560.,1680.,a)*uHours*.12; }
// Givre : il pousse dans le nuage, sous son plafond, et tient au-dessus jusqu'à ce que le soleil le décroche
float rime(float y){ float a=y/.3+1000.; return smoothstep(1360.,1490.,a)*(1.-.45*smoothstep(1650.,1850.,a))*clamp(1.22-.26*uHours,0.,1.); }
vec3 propLit(vec3 alb, vec3 n, float sun, float ao){ return alb*atmosLumiere(n,clamp(dot(n,uSunDir)*.87+.13,0.,1.),sun,ao); }
float landShade(vec2 p){ return texture(uShade,vec3((p-SHADE_O)/SHADE_S,0.)).r; }
// Ombre des voisins en une lecture : assez pour un sommet
float castSoft(vec3 p){ if(uCastOn<.004) return 1.; for(int c=0;c<3;c++){ vec3 q=(uCastM[c]*vec4(p,1.)).xyz; float b=max(abs(q.x-.5),abs(q.y-.5)); if(b<.47&&q.z<1.) return mix(1.,castTap(q.xy,q.z,float(c)),uCastOn*(c==2?smoothstep(.47,.4,b):1.)); } return 1.; }
// Fondu daté : s > 0 apparaît à l'heure s, s < 0 s'efface à l'heure -s, 0 = stable. Les deux moitiés se recouvrent : jamais de trou
float fadeT(float s){ if(s==0.) return 1.; float t=(uNow-abs(s))*${(1.7 / DISS).toFixed(3)}; return s>0.?clamp(t,0.,1.):clamp(1.7-t,0.,1.); }
// Couverture : la carte n'a que quatre échantillons et trame en damier de 2 x 2 tout ce qui tombe entre deux quarts. On lui donne donc des quarts exacts : cinq tons lisses, aucun point
float couv4(float a){ return floor(clamp(a,0.,1.)*4.+.5)*.25; }
float fadeA(float a, float k, vec2 f){ return couv4(a*k); }
`;
export const HEAD = /* glsl */`precision highp float; precision highp sampler2D;
uniform float uHours, uNow; uniform vec2 uFrz; uniform highp sampler2DArray uShade; const vec2 SHADE_O=vec2(${SNOW.x0},${SNOW.z0}); const float SHADE_S=${1024 * SNOW.cell};
${ATMOS_GLSL}${LIT_GLSL}`;
const TREE_GLSL = /* glsl */`const float BROAD_=10.;
uniform sampler2D uData; attribute vec3 aId;                          // numéro, date du fondu, relèvement de la neige au pied (négatif : herbe)
void treeData(out vec4 A, out vec4 B){ int id=int(aId.x+.5); ivec2 c=ivec2((id&255)*2,id>>8); A=texelFetch(uData,c,0); B=texelFetch(uData,c+ivec2(1,0),0); } // B : angle, gabarit + densité, graine, largeur
vec3 treeTint(vec4 B){ float s=B.z; return B.y<BROAD_?mix(vec3(.88,1.,1.02),vec3(1.12,1.02,.86),fract(s*7.31))*mix(.80,1.20,fract(s*3.77)):mix(vec3(.95,.96,1.03),vec3(1.06,1.,.95),fract(s*7.31))*mix(.86,1.18,fract(s*3.77)); }
vec2 treeLean(float s){ float k=fract(s*13.7); return vec2(sin(s*91.),cos(s*57.))*(.03+.13*k*k*k*k*k*k); }
// Neige, givre, pied à l'ombre des voisins : par arbre
float treeSnow(vec4 A, vec4 B){ return clamp(snowLeft(A.y)*1.04+.06+(B.z-.5)*.16,0.,1.); }
float treeRime(vec4 A, vec4 B){ return clamp(rime(A.y+.4*A.w)*mix(.72,1.12,fract(B.z*5.3)),0.,1.); }
float treeDeep(vec4 B, float h){ float d=fract(B.y); return 1.-.8*d*smoothstep(.95,.05,h); }
// Soleil reçu en p : couche, relief, voisins. Le point est avancé devant la silhouette de l'arbre, qui ne se fait donc pas d'ombre
float treeSun(vec3 p, vec4 A, vec4 B){ vec3 c=A.xyz+vec3(0.,A.w*.5-.1,0.); return atmosSun(p)*mix(.07,1.,landShade(A.xz))*castSoft(p+uSunDir*max(0.,.55+.17*A.w*B.w-dot(p-c,uSunDir))); }
// Le même pour un arbre dont les branches elles-mêmes sont dans la carte d'ombres (deux premières distances) : les étages s'ombrent entre eux
float treeSunNear(vec3 p, vec3 n, float face, vec4 A, vec4 B){ float s=atmosSun(p)*mix(.07,1.,landShade(A.xz)); if(s<.004||uCastOn<.004) return s*face;
  for(int c=0;c<2;c++){ vec3 q=(uCastM[c]*vec4(p+n*(c==0?.05:.11)+uSunDir*(c==0?.05:.14),1.)).xyz; if(max(abs(q.x-.5),abs(q.y-.5))<.47&&q.z<1.) return s*mix(face,castTap(q.xy,q.z,float(c))*(.45+.55*face),uCastOn); }
  return treeSun(p,A,B)*face; }
// Brouillard linéaire en couleur : calculé au sommet, appliqué en une multiplication
void fogTF(vec3 p, out vec3 T, out vec3 F){ F=atmosApply(vec3(0.),p); T=atmosApply(vec3(1.),p)-F; }
float backLit(vec3 p){ return pow(max(dot(normalize(p-uCam),uSunDir),0.),4.); }
`;

// ---------------------------------------------------------------- textures (canvas -> données, couleur étalée sous l'alpha)
const rgb = (c, k = 1) => `rgb(${c.map((v) => Math.min(255, v * k) | 0).join()})`;
function needles(g, r, x, y, a, len, nl, pal, k, step = 2.6, lw = 1.7) { // rameau d'épicéa : axe et aiguilles, plus clair au bout
  const buckets = [new Path2D(), new Path2D(), new Path2D()], bend = (r() - .5) * .6; let px = x, py = y, ang = a;
  for (let s = 0; s < len; s += step) {
    const t = s / len, L = nl * (1 - .6 * t * t) * (.65 + .6 * r()); ang = a + bend * t; px += Math.cos(ang) * step; py += Math.sin(ang) * step;
    for (const d of [-1, 1]) { const q = ang + d * (.5 + .55 * r()), b = buckets[Math.min(2, (r() * 2.2 + t * 1.1) | 0)]; b.moveTo(px, py); b.lineTo(px + Math.cos(q) * L, py + Math.sin(q) * L); }
  }
  g.lineWidth = lw; buckets.forEach((b, i) => { g.strokeStyle = rgb(pal[i], k); g.stroke(b); });
}
function finish(cv, avg, post) {
  const W = cv.width, H = cv.height, d = cv.getContext('2d').getImageData(0, 0, W, H).data, o = new Uint8Array(d.length);
  for (let k = 0; k < d.length; k += 4) { const a = d[k + 3], f = a > 24 ? 1 : 0; for (let c = 0; c < 3; c++) o[k + c] = f ? d[k + c] : avg[c]; o[k + 3] = a; }
  post(o, W, H); const t = new THREE.DataTexture(o, W, H, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// Bandes communes : neige posée (alpha : épaisseur, tranchée par la fonte ; r : relief ; gb : pente) et écorce opaque
const enc = (x) => 255 * (x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055);
function blobs(W, H, cells) { // bosses rondes serrées, plusieurs tailles
  const o = new Float32Array(W * H); let s = 0; for (const [n, k] of cells) { const m = Math.ceil(n * H / W) + 2, r = mulberry(n * 7), J = Float32Array.from({ length: (n + 3) * (m + 3) * 3 }, () => r()), S = W / n; s += k;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = i / S + 1, y = j / S + 1, X = x | 0, Y = y | 0; let b = 0; for (let c = Y - 1; c <= Y + 1; c++) for (let a = X - 1; a <= X + 1; a++) { const q = (c * (n + 3) + a) * 3, dx = a + J[q] - x, dy = c + J[q + 1] - y, h = 1 - (dx * dx + dy * dy) / (.7 + .5 * J[q + 2]); if (h > b) b = h; } o[j * W + i] += k * Math.sqrt(b); } }
  return o.map((v) => v / s);
}
// Neige posée sur une branche, vue de dessus : une crête de coussins sur l'axe, des doigts de petits paquets sur les rameaux obliques, le jour entre eux. Au bord, 0 ; dehors, négatif.
// x court du tronc au bout (6 demi-largeurs), y en travers (-1 à 1)
const LB = 6;
function flou(a, W, H, n) { // moyenne glissante en long puis en large, deux fois
  for (const [s, m, t, l] of [[1, W, W, H], [W, H, 1, W], [1, W, W, H], [W, H, 1, W]]) { const b = new Float32Array(a.length); for (let c = 0; c < l; c++) { const o = c * t, g = (i) => a[o + s * (i < 0 ? 0 : i >= m ? m - 1 : i)]; let v = 0; for (let i = -n; i < n; i++) v += g(i); for (let i = 0; i < m; i++) { v += g(i + n); b[o + s * i] = v / (2 * n + 1); v -= g(i - n); } } a = b; }
  return a;
}
function paquets(W, H) {
  const o = new Float32Array(W * H).fill(-1), r = mulberry(61), KX = W / LB, KY = H / 2, un = (x, y, a, b, h) => {
    for (let j = Math.max(0, (y - 1.3 * b + 1) * KY | 0); j < Math.min(H, (y + 1.3 * b + 1) * KY); j++) for (let i = Math.max(0, (x - 1.3 * a) * KX | 0); i < Math.min(W, (x + 1.3 * a) * KX); i++) { const u = (i / KX - x) / a, v = (j / KY - 1 - y) / b, q = 1 - u * u - v * v, s = q > 0 ? h * Math.sqrt(q) : q * .6; if (s > o[j * W + i]) o[j * W + i] = s; } };
  for (let x = -.1; x < LB + .1; x += .30 + .28 * r()) un(x, (r() - .5) * .36, .32 + .26 * r(), .24 + .24 * r(), .86 + .14 * r());
  for (const d of [-1, 1]) for (let x = -.4; x < LB; x += .26 + .36 * r()) { if (r() < .12) continue; const l = .42 + .54 * r() ** .8, k = .5 + .7 * r(), n = 3 + 3 * r() | 0; for (let i = 0; i <= n; i++) { const t = i / n, y = lerp(.14, l, t), R = lerp(.23, .12, t) * (.75 + .55 * r()); un(x + y * k + (r() - .5) * .08, d * y, R * 1.12, R, lerp(.88, .58, t)); } }
  // contours froissés : la tuile est relue à une place qui flotte, et son bord s'effrite
  const p = new Float32Array(W * H), f = (i, j) => o[clamp(j, 0, H - 1) * W + clamp(i, 0, W - 1)];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const u = i / W, v = j / H, x = i + 44 * (fbm(u * 15, v * 7, 2, 91) - .5), y = j + 60 * (fbm(u * 13 + 5, v * 6, 2, 92) - .5), X = Math.floor(x), Y = Math.floor(y); p[j * W + i] = lerp(lerp(f(X, Y), f(X + 1, Y), x - X), lerp(f(X, Y + 1), f(X + 1, Y + 1), x - X), y - Y) + .34 * (fbm(u * 46, v * 22, 2, 93) - .5); }
  return p;
}
let BL = null, PQ = null, PF = null;                        // PF : coussins adoucis, pour la pente
function common(o, W, H, bark) {
  const y0 = H * .75 | 0, BW = W >> 1, BH = H - y0, bl = BL || (BL = blobs(BW, BH, [[23, .30], [58, .40], [128, .30]]).map((h, k) => .52 * h + .60 * fbm((k % BW) / BW * 9 + 40, (k / BW | 0) / BH * 4.5, 5, 77) - .06)), pq = PQ || (PQ = paquets(BW, BH), PF = flou(PQ.map((v) => Math.max(0, v)), BW, BH, 5), PQ), nh = (k) => 1.9 * PF[k] + bl[k];
  for (let j = y0; j < H; j++) for (let i = 0; i < W * .75; i++) {
    const k = (j * W + i) * 4;
    if (i < W * .5) {
      const u = i / BW, l = j - y0, v = l / BH, at = l * BW + i, p = pq[at], h = nh(at), hx = (nh(l * BW + Math.min(BW - 1, i + 1)) - h) * .85, hy = (nh(Math.min(BH - 1, l + 1) * BW + i) - h) * 1.28, n = fbm(u * 7, v * 2.8, 3, 5), q = (2 * v - 1) ** 2, b = (x) => { const d = x - .13 * q - .11 * (fbm(v * 5, x > .5 ? 4 : 9, 3, 94) - .3); return smooth(0, .05, d); };      // b : bouts arrondis et inégaux
      o[k + 3] = 255 * clamp((.20 + p * (p > 0 ? .50 + .60 * n : 1)) * smooth(0, .04, u) * smooth(1, .96, u) * b(u) * b(1 - u)); o[k] = enc(clamp(.42 * Math.max(0, p) + .58 * bl[at])); o[k + 1] = enc(clamp(.5 + hx * 3.8)); o[k + 2] = enc(clamp(.5 + hy * 3.8));
    } else {
      const u = (i - W * .5) / (W * .25), v = (j - y0) / (H * .25), n = bark.scale ? fbm(u * 13, v * 9, 4, 9) : fbm(u * 5, v * 22, 4, 9), c = lerp(.5, 1.45, n) * (n < .36 ? .6 : 1);
      for (let q = 0; q < 3; q++) o[k + q] = bark.col[q] * c; o[k + 3] = 255;
    }
  }
}
// Aiguilles : vert-gris éteint, du coeur sombre aux pousses plus claires
const GREEN = [[57, 64, 48], [83, 92, 67], [115, 119, 91]], PALM = [[.148, .143], [.394, .098]];
// Petites grappes restées sur les rameaux, rangées dans la nuance des aiguilles : bleu / vert va de .34 (rien, et l'ombre du paquet que porte l'axe) à .72 (poudre)
function poudre(o, W, H) {
  const w = W >> 2, h = H * 3 >> 4, g = new Float32Array((w + 1) * (h + 2)), K = Float32Array.from({ length: 256 }, (_, i) => (.34 + .38 * i / 255) ** (1 / 2.4)); for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) g[j * (w + 1) + i] = smooth(.40, .60, fbm(i / w * 24, j / w * 30, 2, 71));
  for (let j = 0; j < H * .75; j++) { const v = j / H, S = 255 * (v < .5 ? 1 - .7 * smooth(.95, .35, v < .292 ? Math.abs(v - .148) / .143 : Math.abs(v - .394) / .098) : 1), J = j >> 2, y = j / 4 - J;
    for (let i = 0; i < W; i++) { const I = i >> 2, k = J * (w + 1) + I, t = i / 4 - I, c = (j * W + i) * 4; o[c + 2] = Math.max(14, (o[c + 1] + 14) * K[S * (.3 + .7 * lerp(lerp(g[k], g[k + 1], t), lerp(g[k + w + 1], g[k + w + 2], t), y)) | 0]) - 14; } }
}
function coniferTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const g = cv.getContext('2d', { willReadFrequently: true }), r = mulberry(11); g.lineCap = 'round';
  // Deux palmes vues de dessus : axe, rameaux obliques inégaux, ramilles ; le jour passe entre les rameaux
  for (const [cy, hv] of PALM) {
    const y0 = cy * 1024, hw = hv * 1024; g.save(); g.beginPath(); g.rect(0, y0 - hw - 2, 1024, hw * 2 + 4); g.clip();
    for (const [k, sh, gap] of [[.62, 0, 46], [1.05, 20, 58]]) for (let x = 4 + sh; x < 985; x += gap * (.6 + .8 * r())) for (const d of [-1, 1]) {
      const t = x / 1024, env = Math.min(1, .3 + t * 3) * Math.pow(1 - t, .5), L = hw * 1.05 * env * (.42 + .68 * r()); if (L < 7 || r() < .08) continue;
      const a = d * (1.0 - .42 * t + (r() - .5) * .36), l = Math.min(L / Math.max(.6, Math.sin(Math.abs(a))), (1016 - x) * 1.05); needles(g, r, x + 14 * r(), y0, a, l, 9, GREEN, k);
      for (let s = 16; s < l * .9; s += 17 + 8 * r()) needles(g, r, x + Math.cos(a) * s, y0 + Math.sin(a) * s, a + (r() < .5 ? -1 : 1) * (.55 + .35 * r()), Math.min(34, (l - s) * .5 + 6), 7, GREEN, k * (.85 + .4 * r()), 2.6, 1.6);
    }
    needles(g, r, 0, y0, 0, 1014, 10, GREEN, 1.05); g.strokeStyle = 'rgb(52,41,32)'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, y0); g.lineTo(720, y0); g.stroke(); g.restore();
  }
  // Rideau de ramilles pendantes, longueurs très inégales
  g.save(); g.beginPath(); g.rect(0, 516, 1024, 246); g.clip();
  for (const k of [.5, .8, 1.15]) for (let x = 4; x < 1018; x += 11 + 15 * r()) { const l = 240 * (.16 + .84 * r() ** 2.4) * (.55 + .45 * Math.sin(x * .021 + k * 9) ** 2) * Math.min(1, 1.2 - x / 1300), a = Math.PI / 2 + (r() - .5) * .55; needles(g, r, x, 512, a, l, 7.5, GREEN, k); for (let s = 30; s < l; s += 26) needles(g, r, x + Math.cos(a) * s, 512 + Math.sin(a) * s, a + (r() < .5 ? -.6 : .6), 22, 6, GREEN, k * 1.05); }
  g.restore();
  // Brindille sèche
  g.strokeStyle = 'rgb(92,82,72)'; const dead = (x, y, a, l, w) => { if (l < 9) return; const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); for (let i = 1; i < 6; i++) { const f = i / 6; dead(x + (X - x) * f, y + (Y - y) * f, a + (i % 2 ? .75 : -.75) * (.8 + .5 * r()), l * .36 * (1.2 - f), w * .55); } };
  dead(772, 896, 0, 244, 5);
  return finish(cv, [38, 53, 37], (o, W, H) => { poudre(o, W, H); common(o, W, H, { col: [86, 72, 62], scale: true }); });
}
function broadTexture() { // ramure nue : gris de hêtre, brindilles mauves plus fines qu'un pixel. L'axe est continu du pied au bout, chaque rameau repart de lui
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const g = cv.getContext('2d', { willReadFrequently: true }), r = mulberry(29); g.lineCap = 'round'; g.lineJoin = 'round';
  const tw = (x, y, a, l, w, lv) => {
    const n = lv > 1 ? 4 : 7, P = [[x, y, a]]; let ang = a; const bend = (r() - .5) * .22; for (let i = 0; i < n; i++) { ang += bend / n + (r() - .5) * .20; x += Math.cos(ang) * l / n; y += Math.sin(ang) * l / n; P.push([x, y, ang]); }
    const k = .88 + .24 * r(), c = [lerp(116, 102, lv / 3) * k, lerp(110, 95, lv / 3) * k, lerp(109, 98, lv / 3) * k]; g.strokeStyle = rgb(c);
    for (let i = 0; i < n; i++) { g.lineWidth = Math.max(2, w * (1 - i / n * .62)); g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[i + 1][0], P[i + 1][1]); g.stroke(); }
    if (lv < 3) for (let i = 1; i < n; i++) { const d = i % 2 ? 1 : -1, f = i / n; tw(P[i][0], P[i][1], P[i][2] + d * (.42 + .38 * r()), l * (.54 - .30 * f) * (.7 + .6 * r()), w * .60, lv + 1); }
  };
  for (const cx of [256, 768]) { g.save(); g.beginPath(); g.rect(cx - 252, 4, 504, 506); g.clip(); tw(cx, 508, -Math.PI / 2, 440, 8.5, 0); tw(cx, 500, -Math.PI / 2 - .5, 320, 5.5, 1); tw(cx, 500, -Math.PI / 2 + .46, 330, 5.5, 1); g.restore(); }
  g.save(); g.beginPath(); g.rect(0, 516, 1024, 246); g.clip(); tw(0, 640, 0, 1000, 8, 1); for (let x = 60; x < 960; x += 62) tw(x, 640, (r() < .5 ? 1 : -1) * (.7 + .4 * r()), 150, 4, 2); g.restore();
  return finish(cv, [106, 99, 101], (o, W, H) => common(o, W, H, { col: [146, 141, 136], scale: false }));
}

// Un arbre du monde dessiné en feuillu. Même tirage que scene.js : les petits, en altitude, laissent la place à de jeunes épicéas
const feuillu = (t) => (t.conifer || t.h < 2.9 && (t.seed * 977) % 1 < .4 * smooth(1300, 1420, t.y / .3 + 1000) ? 0 : 1);
// La couverture (alpha) ne doit pas trouer le canvas, que le navigateur compose sur la page : on garde l'alpha du tampon
export const COVER = { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
// ---------------------------------------------------------------- géométrie
const PIED = .25;                                            // un arbre proche se dessine en deux fois : au-dessus de ce quart, avant le sol qu'il cache ; le pied après l'ombre de sa cuvette, qui sinon le noircirait
export class Geo { // accumulateur de sommets : aX = (occlusion, genre 0 bois / 0,5 feuillage / 1 neige, souplesse, phase)
  constructor() { this.P = []; this.N = []; this.U = []; this.X = []; this.I = []; this.S = []; }
  v(x, y, z, nx, ny, nz, u, v, ao, kind, flex, ph) { const l = 1 / (Math.hypot(nx, ny, nz) || 1); this.P.push(x, y, z); this.N.push(nx * l, ny * l, nz * l); this.U.push(u, v); this.X.push(clamp(ao), kind, clamp(flex), ph); return this.P.length / 3 - 1; }
  // sj, si : pas en largeur et en longueur dans la version qui porte l'ombre (le contour y suffit), 0 = n'en porte pas
  grid(b, nu, nv, sj = 1, si = 1) { const w = nv + 1; for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * w + j; this.I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); if (sj && !this.sourd && j % sj === 0 && i % si === 0) { const c = a + w * si; this.S.push(a, c, a + sj, a + sj, c, c + sj); } } }
  // Part de ciel vue par chaque sommet : la matière est semée dans une grille, puis sondée vers le haut et vers l'extérieur
  occlude(H, R, k = 1) {
    const c = H / 44, nx = Math.ceil(R * 2.6 / c) + 4, ny = 52, o = nx * c / 2, y0 = -c * 3, G = new Float32Array(nx * nx * ny), P = this.P, X = this.X, I = this.I, at = (x, y, z) => { const i = (x + o) / c | 0, j = (y - y0) / c | 0, l = (z + o) / c | 0; return i < 0 || j < 0 || l < 0 || i >= nx || j >= ny || l >= nx ? -1 : (j * nx + l) * nx + i; };
    for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2], q = at((P[a] + P[b] + P[d]) / 3, (P[a + 1] + P[b + 1] + P[d + 1]) / 3, (P[a + 2] + P[b + 2] + P[d + 2]) / 3); if (q >= 0) G[q] += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * .5 / (c * c) * (X[I[t] * 4 + 1] === .5 ? .35 : .8); }
    const T = new Float32Array(G.length); for (const s of [1, nx, nx * nx]) { for (let q = s; q < G.length - s; q++) T[q] = .25 * (G[q - s] + 2 * G[q] + G[q + s]); G.set(T); }
    const D = [[0, 1, .34], [.75, .66, .3], [-.35, .94, .16], [1, .1, .2]], S = [1.3, 2.6, 4.6, 7.5];
    for (let i = 0, n = P.length / 3; i < n; i++) { if (X[i * 4 + 1] < .25) continue; const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], l = Math.hypot(x, z) || 1, rx = x / l, rz = z / l, px = x + this.N[i * 3] * c * .7, py = y + this.N[i * 3 + 1] * c * .7, pz = z + this.N[i * 3 + 2] * c * .7; let v = 0;
      for (const [h, u, w] of D) { let m = 0; for (let q = 0; q < 4; q++) { const d = S[q] * c, e = at(px + rx * h * d, py + u * d, pz + rz * h * d); if (e >= 0) m += Math.min(1.5, G[e]) * [.5, .8, .8, .7][q]; } v += w * Math.exp(-m * k); }
      X[i * 4] *= X[i * 4 + 1] > .75 ? .34 + .74 * v : .54 + .52 * v; }
    return this;
  }
  // hauteur ramenée à 1 ; R = demi-largeur réelle. bas : hauteur sous laquelle un triangle attend le sol pour se dessiner, g.haut : où ils commencent dans l'index
  build(H = 0, bas = 0) {
    const g = new THREE.InstancedBufferGeometry(), P = new Float32Array(this.P.length); let top = 0, R = 0; for (let i = 1; i < P.length; i += 3) top = Math.max(top, this.P[i]); const scale = H ? 1 / top : 1;
    for (let i = 0; i < P.length; i++) P[i] = this.P[i] * scale; for (let i = 0; i < P.length; i += 3) R = Math.max(R, Math.hypot(P[i], P[i + 2])); g.R = R;
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.N, (v) => v * 127), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(this.U), 2)); g.setAttribute('aX', new THREE.BufferAttribute(Uint8Array.from(this.X, (v) => clamp(v) * 255), 4, true));
    // Les paquets de neige et le bois d'abord : ils cachent des aiguilles, que la carte ne dessine alors plus (0,2 ms près d'un grand sapin). Dans chaque lot, une branche après l'autre, de la cime au pied
    const I = [], J = []; for (const vert of [0, 1]) for (let i = this.I.length - 3; i >= 0; i -= 3) { const a = this.I[i], b = this.I[i + 1], c = this.I[i + 2]; if ((this.X[a * 4 + 1] === .5) === !vert) continue; (!bas || Math.min(P[a * 3 + 1], P[b * 3 + 1], P[c * 3 + 1]) > bas ? I : J).push(a, b, c); } g.haut = bas ? I.length : 0; const ix = I.concat(J);
    g.ombre = this.S; g.setIndex(this.P.length / 3 > 65535 ? new THREE.BufferAttribute(Uint32Array.from(ix), 1) : new THREE.BufferAttribute(Uint16Array.from(ix), 1)); return g;
  }
}
// Tube le long de points [x, y, z, rayon] ; écorce en v miroir pour ne jamais étirer
function tube(g, pts, sides, ao, flex, ph, rough = 0, r = Math.random) {
  const b = g.P.length / 3, n = pts.length, rr = Array.from({ length: sides }, () => 1 + (r() - .5) * rough);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[Math.min(n - 1, i + 1)], o = pts[Math.max(0, i - 1)]; let tx = q[0] - o[0], ty = q[1] - o[1], tz = q[2] - o[2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
    let ax = Math.abs(ty) > .95 ? 1 : 0, ay = Math.abs(ty) > .95 ? 0 : 1, az = 0, d = ax * tx + ay * ty; ax -= d * tx; ay -= d * ty; az -= d * tz; d = Math.hypot(ax, ay, az); ax /= d; ay /= d; az /= d;
    const bx = ty * az - tz * ay, by = tz * ax - tx * az, bz = tx * ay - ty * ax;
    for (let k = 0; k <= sides; k++) { const a = k / sides * 6.28318, c = Math.cos(a), s = Math.sin(a), R = p[3] * rr[k % sides], nx = ax * c + bx * s, ny = ay * c + by * s, nz = az * c + bz * s; g.v(p[0] + nx * R, p[1] + ny * R, p[2] + nz * R, nx, ny, nz, .505 + .24 * Math.abs(2 * k / sides - 1), .757 + .236 * (i & 1), typeof ao === 'function' ? ao(p) : ao, 0, flex * i / n, ph); }
  }
  g.grid(b, n - 1, sides);
}
// Branche d'épicéa : une charpente arquée, des palmes qui partent en éventail de chaque côté, ramilles pendantes, paquets de neige dessus
export function frond(g, bx, by, bz, az, len, wid, e0, droop, up, lod, ao0, r, snowK = 1, hangK = 1) {
  const ca = Math.cos(az), sa = Math.sin(az), ns = lod ? 2 : 5, ph = r(), sg = r() * 9, hv = snowK > 1.4, X = [0], Y = [0], T = [], FX = [0], FY = [0]; let x = 0, y = 0; const sub = 3;
  for (let s = 0; s <= ns; s++) { const t = s / ns, el = e0 - droop * t + up * t * t; T.push(el); if (s < ns) { for (let q = 0; q < sub; q++) { const tt = (s + q / sub) / ns, e = e0 - droop * tt + up * tt * tt; x += Math.cos(e) * len / ns / sub; y += Math.sin(e) * len / ns / sub; FX.push(x); FY.push(y); } X.push(x); Y.push(y); } }
  const at = (t) => { const k = Math.min(ns - 1e-3, t * ns), i = Math.floor(k), f = k - i; return [lerp(X[i], X[i + 1], f), lerp(Y[i], Y[i + 1], f), lerp(T[i], T[i + 1], f)]; }, aoT = (t) => ao0 + (1 - ao0) * Math.min(1, t * 1.2);
  // Une palme : nu x nv mailles, section tombante, roulis propre
  const spray = (t, off, l, w, el, dr, roll, nu, nv) => { const [ox, oy] = at(t), a = az + off, c1 = Math.cos(a), s1 = Math.sin(a), [pc, ph2] = PALM[r() < .6 ? 0 : 1], fl = r() < .5 ? -1 : 1, b = g.P.length / 3; let px = 0, py = 0;
    for (let i = 0; i <= nu; i++) { const f = i / nu, e = el - dr * f, se = Math.sin(e), ce = Math.cos(e); if (i) { px += Math.cos(e + dr / nu * .5) * l / nu; py += Math.sin(e + dr / nu * .5) * l / nu; }
      for (let j = 0; j <= nv; j++) { const v = j / nv * 2 - 1, lat = v * w * .5, dy = lat * roll - Math.abs(v) * w * .13 * hangK, k = v * .55 - roll; g.v(bx + ca * ox + c1 * px - s1 * lat, by + oy + py + dy, bz + sa * ox + s1 * px + c1 * lat, -se * c1 - s1 * k + c1 * .3, ce, -se * s1 + c1 * k + s1 * .3, .008 + f * .984, pc + fl * v * ph2, aoT(t + .35 * f) - Math.abs(v) * .06, .5, .15 + .85 * (t + (1 - t) * f) * len, ph); } }
    g.grid(b, nu, nv, nv);
    if (off && snowK > .5 && r() < .7 && !(lod && (!hv || len < .8))) { const m = 6, px2 = [0], py2 = [0]; for (let i = 0; i < m; i++) { const e = el - dr * (i + .5) / m; px2.push(px2[i] + Math.cos(e) * l / m); py2.push(py2[i] + Math.sin(e) * l / m); } const ax = (q) => { const u = clamp(q, 0, .9999) * m, i = u | 0; return [lerp(px2[i], px2[i + 1], u - i), lerp(py2[i], py2[i + 1], u - i)]; }, W = w * (hv ? .50 + .24 * r() : .30 + .17 * r()); cushion(g, bx + ca * ox, by + oy, bz + sa * ox, a, ax, .10, hv ? 1.04 : .92, W, W * (hv ? .38 : .28), W * .21, lod ? 3 : 4, 3, sg + t * 5.3, (q) => aoT(t + .35 * q), len, ph, 0); } };
  const n = lod ? 3 : 8; for (let k = 0; k < n; k++) { const t = lod ? [.1, .3, .42][k] : .1 + .6 * (k / (n - 1)) ** .9, sd = k % 2 ? 1 : -1, last = k === n - 1, l = last ? len * (1 - t) * 1.04 : len * (.58 - .4 * t) * (.7 + .5 * r()) * (lod ? 1.15 : 1), [, , el] = at(t); spray(t, last ? 0 : sd * (.95 - .45 * t) * (.75 + .5 * r()), l, last ? Math.min(wid, l * .8) : l * (.62 + .2 * r()), el - .12 - .3 * r() - (hv ? .16 : 0), .25 + .5 * r() + (hv ? .4 : 0), (r() - .5) * .7, lod ? 1 : len > .9 ? 2 : 1, 2); }
  // Ramilles pendantes sous l'axe
  for (const off of lod ? [0] : [-.12, .16]) { const b = g.P.length / 3, h = wid * (.16 + .26 * r()) * hangK; for (let s = 0; s <= ns; s++) for (let c = 0; c < 2; c++) { const t = s / ns, l = off * wid * (1 + c * .9); g.v(bx + ca * X[s] - sa * l, by + Y[s] - (c ? h * (1 - .75 * t * t) : 0), bz + sa * X[s] + ca * l, ca * .8 - sa * off * 2, .35, sa * .8 + ca * off * 2, .008 + t * .984, .506 + c * .238, aoT(t) * (c ? .95 : .7), .5, .15 + .85 * t * len, ph); } g.grid(b, ns, 1, 0); }
  if (snowK <= 0) return;
  const NF = ns * sub, axe = (t) => { const k = clamp(t, 0, .9999) * NF, i = k | 0; return [lerp(FX[i], FX[i + 1], k - i), lerp(FY[i], FY[i + 1], k - i)]; };
  const W = wid * (hv ? .48 + .10 * snowK : .31 + .24 * snowK); cushion(g, bx, by, bz, az, axe, .05, hv ? 1.05 : .97, W, W * (hv ? .38 : .30), W * .25 * hangK, lod ? hv ? len < .8 ? 4 : 6 : 4 : hv ? len < .8 ? 7 : 11 : 7, lod ? hv ? 4 : 3 : hv ? len < .8 ? 5 : 6 : 5, sg, aoT, len, ph);
}
// Manchon de neige moulé sur un rameau : section ronde qui enveloppe la branche et se referme dessous, renflée et pincée dans la longueur, plus lourde vers le bout.
// ax(t) -> [x, y] : l'axe, dans le plan vertical de la branche ; w, th, hg : largeur, épaisseur, retombée ; sd : tirage
function cushion(g, ox, oy, oz, az, ax, t0, t1, w, th, hg, nl, nc, sd, aoT, len, ph, sj = nc) {
  const ca = Math.cos(az), sa = Math.sin(az), b = g.P.length / 3, k = 1.6 + 2.2 * ((sd * 7.31) % 1), fl = (sd * 3.7) % 1 < .5 ? -1 : 1, F = 2.05, bi = nc % 2 ? fl * nc / (nc * nc - 1) * (nc > 3 ? 1 : .45) : 0;      // bi : nombre impair de facettes, on en amène une arête vers le sommet ; sinon le dessus est un plateau et le paquet un trapèze (à trois facettes, à mi-chemin seulement : au sommet, il ferait une tente)
  const S = (u, v) => { const f = Math.abs(2 * u - 1), e = Math.max(0, 1 - f ** 2.3) ** .62 * (.74 + .42 * u), q = Math.sin(v * F), c = Math.cos(v * F), n1 = fbm(u * 5.2 + sd, v * 1.1 + sd * 3, 2, 7), n2 = fbm(u * 4.8 + sd * 2, v > 0 ? 3.1 : 9.7, 2, 9), lob = .82 + .26 * Math.sin(6.283 * (u * k + sd)) * (1 - .5 * f), dv = (fbm(u * 3.1 + sd * 5, 1.7, 2, 15) - .5) * w * (nl > 6 ? .5 : .9), [x, y] = ax(lerp(t0, t1, u)),
    lat = q * w * .5 * e * lob * (.50 + 1.0 * n2) + dv * e, h = (c + .30) * th * e * lob * (.45 + 1.1 * n1) - hg * q * q * e * (.3 + 1.4 * n2); return [ox + ca * x - sa * lat, oy + y + h, oz + sa * x + ca * lat]; };
  for (let i = 0; i <= nl; i++) for (let j = 0; j <= nc; j++) { const u = lerp(i / nl, .5 - .5 * Math.cos(i / nl * Math.PI), .6), w0 = j / nc * 2 - 1, v = w0 + bi * (1 - w0 * w0), p = S(u, v), A = S(Math.min(1, u + .05), v), B = S(Math.max(0, u - .05), v), C = S(u, Math.min(1, v + .16)), D = S(u, Math.max(-1, v - .16)), ux = A[0] - B[0], uy = A[1] - B[1], uz = A[2] - B[2], wx = C[0] - D[0], wy = C[1] - D[1], wz = C[2] - D[2]; let nx = wy * uz - wz * uy, ny = wz * ux - wx * uz, nz = wx * uy - wy * ux; const m = 1 / (Math.hypot(nx, ny, nz) || 1), t = lerp(t0, t1, u);
    nx = nx * m + (u - .5) * .5 * ca; nz = nz * m + (u - .5) * .5 * sa; ny = ny * m + .10;    // les bouts s'arrondissent
    g.v(p[0], p[1], p[2], nx, ny, nz, .004 + u * .49, .752 + (.5 + .5 * fl * v) * .245, Math.min(1, aoT(clamp(t)) + .1) * (1 - .45 * v * v), 1, .15 + .85 * clamp(t) * len, ph); }
  g.grid(b, nl, nc, sj, nl % 2 ? 1 : 2);
}
// Épicéa. load : charge de neige, gap : clairières dans le houppier, cut : hauteur où la cime a cassé, bare : branches mortes seules
function conifer(o, lod) {
  const g = new Geo(), H = o.H, r0 = mulberry(o.seed), L = o.load || 0, cut = o.cut || 1, bA = r0() * 6.28, bK = (o.bend || .12) * (.6 + .8 * r0()), axis = (y) => { const q = bK * Math.sin(y / H * 3) + (o.arc || 0) * (y / H) ** 3; return [Math.cos(bA) * q, Math.sin(bA) * q]; };
  const prof = (t) => Math.pow(1 - t, o.pow) * (.62 + .38 * smooth(0, .16, t)) + .025 + (cut < 1 ? .16 * smooth(.3, cut, t) : 0), sx = o.seed * 3.7;
  const tp = [], nt = lod ? 5 : 11; for (let i = 0; i <= nt; i++) { const t = i / nt, y = -H * .11 + t * H * (Math.min(.97, cut) + .11), h = clamp(y / H), a = axis(y); tp.push([a[0], y, a[1], H * o.tr * (Math.pow(1 - h, .85) + .05 + (t < .08 ? .4 * (1 - t / .08) : 0))]); }
  tube(g, tp, lod ? 5 : 9, (p) => (o.bare ? .95 : p[1] < H * o.c0 ? .75 : .32), 0, 0, .18, r0);
  if (!o.bare) {
    // Étages : cinq ou six branches par année de pousse, serrés vers la cime ; les plus basses partent de sous la neige
    const bas = o.c0 < .1 ? -.07 : o.c0, nw = o.w; let i = 0; for (let e = 0; e < nw; e++) { const nb = e > nw * .82 ? 4 : e % 3 ? 5 : 6, a0 = e * 2.4 + r0() * 1.2; for (let j = 0; j < nb; j++) {
      const r = mulberry(o.seed * 977 + ++i * 31), u = (e + .5 + (r() - .5) * .75) / nw; if (lod && i % 4 === 1 && u < .8) continue;
      const t = 1 - Math.pow(1 - u, 1.18); if (t > cut - .03) continue; const y = H * lerp(bas, .985, t), az = a0 + j / nb * 6.28318 + (r() - .5) * .75, ca = Math.cos(az), sa = Math.sin(az), lump = fbm(ca * 1.3 + sx, sa * 1.3 + t * 5, 2, 3), gp = fbm(ca * 1.6 + sx + 7, sa * 1.6 + t * 9, 2, 13);
      if (o.gap && gp < o.gap) continue;
      const hz = r(), len = o.R * prof(t) * (.56 + .34 * r() + .55 * lump) * (1 + (o.side || 0) * ca) * (hz < .07 ? .5 : hz > .92 ? 1.16 : 1), w = L ? Math.min(len * .66, o.R * .50) * (lod ? 1.1 : 1) : Math.min(len * lerp(.72, 1, t), o.R * .56) * (lod ? 1.25 : 1.1), p = axis(y), old = o.c0 > .1 && t < .16 && !L && r() < .4;
      const e0 = lerp(-.16, .66, t ** 1.5) + (r() - .5) * .26 - L * .40 * (1 - .8 * t), dr = lerp(.95, .42, t) * (.7 + .6 * r()) + L * .34, sk = (L ? 1.2 + L * .9 : 1.05) * (.62 + .75 * fbm(ca * 1.9 + sx + 3, sa * 1.9 + t * 7, 2, 21)) * (r() < .06 ? .35 : 1);
      if (!L && j < (lod ? 2 : 3) && t < .9) { g.sourd = true; const a1 = az + .6 + r(), y1 = y + H * .5 / nw * (.6 + .8 * r()), p1 = axis(y1); frond(g, p1[0], y1, p1[1], a1, len * (.34 + .22 * r()), w * .62, e0 + .12, dr, .1, 1, .5, r, 0, .8); g.sourd = false; } // rameaux de l'entre-noeud : ils cachent le tronc
      if (old) { twigCard(g, p[0], y, p[1], az, len * .8, e0 - .25, .5, r()); continue; }
      frond(g, p[0], y, p[1], az, len, w, e0, dr, dr * (.66 - .34 * L), lod, lerp(.40, .74, t), r, sk, (o.hang || 1) * (1 - .35 * L));
    } }
  }
  const spire = (x, y, z, h, w) => { for (let k = 0; k < 2; k++) { const b = g.P.length / 3, ca = Math.cos(k * 1.57 + sx), sa = Math.sin(k * 1.57 + sx); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = (j - .5) * w; g.v(x + ca * v, y + i * h, z + sa * v, -sa * .8 + ca * (j - .5), .5, ca * .8 + sa * (j - .5), .3 + i * .69, PALM[1][0] + (j * 2 - 1) * PALM[1][1], .85, .5, .2, 0); } g.grid(b, 1, 1); } };
  if (cut === 1 && !o.bare) { const p = axis(H * .95); spire(p[0], H * .945, p[1], H * .062, H * .02); for (let k = 0; k < 5; k++) frond(g, p[0], H * (.935 + .008 * k), p[1], k * 2.4 + .4, H * .03, H * .018, .75, .3, .1, 1, .8, r0, .5 + L); } // flèche
  if (cut < 1 && !o.bare) { const y0 = H * (cut - .1), p = axis(y0), a = r0() * 6.28, R = o.R * .3, h = H * (1 - cut) * 1.1; tube(g, [[p[0], y0, p[1], H * .004], [p[0] + Math.cos(a) * R, y0 + h * .35, p[1] + Math.sin(a) * R, H * .003], [p[0] + Math.cos(a) * R * 1.15, y0 + h, p[1] + Math.sin(a) * R * 1.15, H * .001]], 4, .6, .1, 0); // une branche a pris la relève
    for (let k = 0; k < (lod ? 9 : 16); k++) { const f = k / (lod ? 9 : 16), q = lerp(.5, 1.15, f); frond(g, p[0] + Math.cos(a) * R * q, y0 + h * lerp(.3, .98, f), p[1] + Math.sin(a) * R * q, k * 2.4, o.R * .34 * (1.05 - f), o.R * .2 * (1.1 - f * .7), .5, .5, .2, lod, .6, r0, .7 + L); } }
  if (o.bare) for (let i = 0; i < (lod ? 9 : 26); i++) { const y = H * lerp(.24, cut * .95, (i + r0() * .8) / (lod ? 9 : 26)), p = axis(y), a = i * 2.4 + r0(), l = o.R * (.12 + .6 * r0() ** 2), ca = Math.cos(a), sa = Math.sin(a), R = H * .0032 * (1.3 - y / H); tube(g, [[p[0], y, p[1], R], [p[0] + ca * l * .6, y - l * .12, p[1] + sa * l * .6, R * .7], [p[0] + ca * l, y - l * .05, p[1] + sa * l, R * .35]], 3, .95, .05, 0); } // moignons
  // Branches mortes : sous le houppier, ou sur toute la hauteur d'une chandelle
  const nd = o.bare ? (lod ? 16 : 44) : o.c0 < .1 ? 0 : lod ? 4 : 12; for (let i = 0; i < nd; i++) { const f = i / nd, y = H * (o.bare ? lerp(.1, cut * .96, f) : lerp(.05, o.c0 + .07, f)), p = axis(y); twigCard(g, p[0], y, p[1], i * 2.4 + r0(), o.R * (o.bare ? (.35 + .75 * r0()) * prof(f * .9) : .3 + .5 * r0()), .1 - .5 * r0(), .6, r0()); }
  if (!o.bare) g.occlude(H, o.R, .85);
  collet(g, !o.bare && o.c0 < .12 ? o.R * (L ? .74 : .66) : H * (.07 + o.tr * 2), H * (o.bare || o.c0 >= .12 ? .007 : (.022 + .022 * L) * (H < 5 ? 1.5 : 1)), o.bare || o.c0 >= .12, sx, lod);
  return g.build(H, H < 5 ? PIED * 1.8 : PIED);
}
// La neige du sol au pied : elle remonte dans les branches basses, ou se creuse en entonnoir autour d'un tronc nu, avec un bourrelet
function collet(g, R, h, creux, sx, lod) {
  const b = g.P.length / 3, n = lod ? 12 : 22, m = lod ? 4 : 7, pr = creux ? (f) => (.1 + smooth(.08, .42, f)) * (1 - f) ** 1.3 * 1.8 : (f) => (1 - f * f) ** 1.5;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = -i / n * 6.28318, f = j / m, c = Math.cos(a), s = Math.sin(a), q = R * f * (.75 + .38 * fbm(c * 1.4 + sx, s * 1.4, 2, 31)), am = .5 + fbm(c * f * 2 + sx, s * f * 2, 2, 33), sl = -(pr(Math.min(1, f + .04)) - pr(Math.max(0, f - .04))) / .08 * h / R * am; g.v(c * q, h * pr(f) * am, s * q, c * sl, 1, s * sl, .03 + .43 * i / n, .875 + .045 * f, lerp(creux ? .3 : .42, 1, smooth(.1, creux ? .6 : 1, f)), .9, 0, f); }
  g.grid(b, n, m, 0);
}
function twigCard(g, x, y, z, a, l, el, ao, ph) { const ca = Math.cos(a), sa = Math.sin(a), b = g.P.length / 3, w = l * .42, tw = ph * 2 - 1; for (let s = 0; s < 2; s++) for (let c = 0; c < 2; c++) { const q = (c - .5) * w; g.v(x + ca * l * s - sa * q * tw, y + s * l * el + q * .85, z + sa * l * s + ca * q * tw, ca, .6, sa, .757 + s * .236, .757 + c * .236, ao, .5, s * .3, ph); } g.grid(b, 1, 1); }
function broad(o, lod) { // feuillu nu : charpente en tubes, ramure fine en éventails de brindilles, liseré de neige
  const g = new Geo(), H = o.H, r = mulberry(o.seed), J = () => (r() - .5);
  const limb = (p, d, len, rad, lv) => {
    const n = lod ? (lv ? 2 : 4) : [8, 5, 3][lv] || 2, pts = [[...p, rad]], D = [...d]; let q = [...p];
    for (let i = 1; i <= n; i++) { const w = lv ? .4 : o.wob; D[0] += J() * w; D[1] += J() * w * .5 + (lv ? (o.lift ?? .16) : .05); D[2] += J() * w; const l = Math.hypot(...D); D.forEach((v, k) => (D[k] = v / l)); q = q.map((v, k) => v + D[k] * len / n); pts.push([...q, rad * lerp(1, lv ? .35 : .10, i / n)]); }
    if (!(lod && lv > 1)) tube(g, pts, lod ? (lv ? 3 : 5) : [9, 6, 4][lv] || 3, lerp(.8, .95, lv / 2), clamp(q[1] / H) * .25, 0, .2, r);
    if (lv && lv < 3 && !lod) { const b = g.P.length / 3, ds = r() * 5; pts.forEach((s, i) => { for (let c = 0; c < 3; c++) { const v = c - 1, w = s[3] * 1.05, L = Math.hypot(D[0], D[2]) || 1; g.v(s[0] - D[2] / L * v * w, s[1] + s[3] * (v ? .35 : 1.5 + .5 * Math.sin(i * 2 + ds)), s[2] + D[0] / L * v * w, -D[2] / L * v, 1, D[0] / L * v, .05 + .4 * i / n, .755 + .24 * c / 2, .9, 1, .1, 0); } }); g.grid(b, n, 2); }
    return { pts, D };
  };
  const fan = (p, d, s) => { // éventail plié en deux dans la longueur, orienté comme la branche
    const a = r() * 6.28, l = Math.hypot(d[0], d[2]) || 1; let sx = -d[2] / l * Math.cos(a) , sy = Math.sin(a) * .8, sz = d[0] / l * Math.cos(a); const m = Math.hypot(sx, sy, sz) || 1; sx /= m; sy /= m; sz /= m;
    const nx = d[1] * sz - d[2] * sy, ny = d[2] * sx - d[0] * sz, nz = d[0] * sy - d[1] * sx, b = g.P.length / 3, w = s * .5, uo = r() < .5 ? 0 : .5, ph = r(), nc = lod ? 1 : 2;
    for (let i = 0; i < 2; i++) for (let c = 0; c <= nc; c++) { const v = c / nc * 2 - 1, f = lod ? 0 : (1 - Math.abs(v)) * s * .14; g.v(p[0] + d[0] * s * i + sx * v * w + nx * f, p[1] + d[1] * s * i + sy * v * w + ny * f, p[2] + d[2] * s * i + sz * v * w + nz * f, d[0] + nx * v * .4, d[1] * .5 + .55, d[2] + nz * v * .4, uo + .25 + v * .243, .494 - i * .486, .92, .5, .25 + i * .35, ph); }
    g.grid(b, 1, nc);
  };
  const twigs = (br, len, n) => { for (let i = 0; i < n; i++) { const f = lerp(.3, 1, (i + .6) / n), k = Math.min(br.pts.length - 1, Math.round(f * (br.pts.length - 1))), p = br.pts[k], e = i === n - 1 ? .25 : 1.5, d = [br.D[0] + J() * e, br.D[1] + J() * e * .7 + (o.lift ?? .25), br.D[2] + J() * e], l = Math.hypot(...d); fan(p, d.map((v) => v / l), len * (.8 + .5 * r())); } };
  if (o.shrub) { for (let i = 0; i < o.n; i++) { const a = i * 2.4 + r(), s = o.shrub * (.4 + .8 * r()), b = limb([Math.cos(a) * .06 * H, -.15, Math.sin(a) * .06 * H], [Math.cos(a) * s, 1, Math.sin(a) * s], H * (.45 + .45 * r()), H * .012, 1); twigs(b, H * .36, lod ? 3 : 5); } collet(g, H * .3, H * .035, true, o.seed, lod); return g.build(H, 9); }
  for (let st = 0; st < (o.stems || 1); st++) { // plusieurs brins par cépée ; le tronc file jusqu'à la cime, les branches l'habillent tôt et raccourcissent en montant
    const sa = st * 2.4 + r(), sp0 = o.stems > 1 ? .05 + .08 * r() : 0, hk = o.stems > 1 ? .70 + .30 * r() : 1, T = limb([Math.cos(sa) * sp0, -.4, Math.sin(sa) * sp0], [J() * .12 + Math.cos(sa) * sp0 * 1.4, 1, J() * .12 + Math.sin(sa) * sp0 * 1.4], H * .90 * hk, H * o.tr * hk, 0); twigs(T, H * .15, 3);
    for (let i = 0; i < o.n; i++) {
      const u = (i + r() * .8) / o.n, f = lerp(o.c0, .97, u), k = f * (T.pts.length - 1), a = Math.floor(k), w = k - a, P = T.pts[a], Q = T.pts[Math.min(T.pts.length - 1, a + 1)], p = [0, 1, 2].map((c) => lerp(P[c], Q[c], w)), az = i * 2.39996 + J() * 1.1, sp = lerp(1.25, .5, u), len = H * o.R * hk * (.62 + .55 * Math.sin(3.14 * Math.min(1, u * .75 + .22))) * lerp(1, .42, u) * (.55 + .8 * r());
      const L = limb(p, [Math.cos(az) * sp, .60, Math.sin(az) * sp], len, H * o.tr * hk * lerp(.36, .16, u), 1); twigs(L, H * .13, 2);
      for (let j = 0; j < o.m; j++) { const q = L.pts[Math.min(L.pts.length - 1, 1 + Math.floor((j + .5) / o.m * (L.pts.length - 1)))], a2 = az + (j % 2 ? 1 : -1) * (.55 + .5 * r()), S = limb(q.slice(0, 3), [Math.cos(a2), .5 + .45 * r(), Math.sin(a2)], len * (.38 + .25 * r()), H * o.tr * .10, 2); twigs(S, H * .125, 3); }
    }
  }
  collet(g, H * (o.stems ? .085 : .070), H * .009, true, o.seed, lod);
  return g.build(H, PIED);
}
// Gabarits : [fabrique, réglages, texture, teinte du bois]
const VARIANTS = [
  [conifer, { seed: 3, H: 10, R: 2.35, w: 25, c0: .04, pow: .72, tr: .0125 }, 0],                        // 0 épicéa adulte, garni jusqu'au sol
  [conifer, { seed: 8, H: 10.5, R: 1.85, w: 21, c0: .26, pow: .56, tr: .0125, hang: 1.2 }, 0],            // 1 de futaie, fût dégagé : seulement en peuplement serré
  [conifer, { seed: 14, H: 10.5, R: 1.62, w: 27, c0: .05, pow: .62, tr: .0115 }, 0],                      // 2 colonne étroite
  [conifer, { seed: 27, H: 10, R: 2.35, w: 23, c0: .09, pow: .62, tr: .0125, gap: .44, side: .3, bend: .35 }, 0], // 3 clairsemé, à demi dégarni
  [conifer, { seed: 33, H: 10.5, R: 2.15, w: 24, c0: .06, pow: .56, tr: .015, cut: .78, gap: .3 }, 0],     // 4 étêté, une branche a pris la relève
  [conifer, { seed: 41, H: 9, R: 1.15, w: 0, c0: .5, pow: .5, tr: .0145, cut: .86, bare: true, bend: .5 }, 0, [1.25, 1.32, 1.4]], // 5 chandelle, bois gris
  [conifer, { seed: 21, H: 4.2, R: 1.42, w: 15, c0: .02, pow: .76, tr: .013 }, 0],                        // 6 jeune, large et garni
  [conifer, { seed: 52, H: 9, R: 2.15, w: 25, c0: .03, pow: .74, tr: .0135, load: .8 }, 0],               // 7 chargé
  [conifer, { seed: 58, H: 9.5, R: 1.75, w: 26, c0: .03, pow: .64, tr: .0125, load: 1, arc: .5, gap: .27 }, 0], // 8 chargé, cime courbée
  [conifer, { seed: 63, H: 3.6, R: 1.30, w: 19, c0: .02, pow: .70, tr: .015, load: 1, arc: .55 }, 0],     // 9 jeune enseveli
  [broad, { seed: 5, H: 10, n: 15, m: 3, c0: .24, R: .27, tr: .0125, wob: .13 }, 1, [1.04, 1.03, 1.02]],   // 10 hêtre
  [broad, { seed: 19, H: 10, n: 17, m: 2, c0: .28, R: .17, tr: .0095, wob: .17, lift: .10 }, 1, [1.26, 1.25, 1.24]], // 11 bouleau élancé, tronc pâle
  [broad, { seed: 24, H: 10, n: 9, m: 2, c0: .30, R: .19, tr: .0085, wob: .16, stems: 3, lift: .06 }, 1, [1.14, 1.12, 1.10]], // 12 cépée
  [broad, { seed: 31, H: 2.4, n: 11, shrub: .5 }, 1, [.86, .84, .84]],                                                     // 13 noisetier
  [broad, { seed: 37, H: 1.5, n: 15, shrub: 1.15 }, 1, [.70, .66, .66]],                                   // 14 vernes basses, à demi prises dans la neige
];
const NV = VARIANTS.length, BROAD = 10, SHRUB = 13, AZ = 8, EL = [0, .46, .98], TW = LEGER ? 96 : 128, TH = LEGER ? 192 : 256, BAS = .10, COLS = 2, ROWS = Math.ceil(NV / COLS) * 3, CH = 32;
const RA = LEGER ? 10 : 18, RC = LEGER ? 8 : 15, RB = LEGER ? 24 : 39, RMAX = RB + 3, NUE = LEGER ? .62 : 1, RP = LEGER ? RMAX / NUE : RMAX * 1.12, RO = LEGER ? 26 : 50, RF = LEGER ? 48 : 80;   // limites entre niveaux (distance ramenée à un arbre de 9 u ; RC : vraies branches des chargés, deux fois plus lourds) ; RO : ombre portée par les vraies branches. Téléphone : deux fois moins de pixels en hauteur, chaque niveau commence donc plus tôt, à la même taille à l'écran ; NUE : sauf les feuillus, dont l'image cuite floute les branches nues. RP : pavés à trier arbre par arbre

const NEAR_VS = /* glsl */`${HEAD}${TREE_GLSL}
attribute vec4 aX; uniform vec3 uTone; uniform float uJupe; uniform sampler2D uSlope; varying float vH;
varying vec2 vUv; varying vec3 vN, vT, vF, vTint, vW; varying vec4 vC, vE; // vC : occlusion, genre, neige, soleil ; vE : fondu, givre, contre-jour, bas mouillé
void main(){
  vec4 A=vec4(0.,0.,0.,1.), B=vec4(0.,0.,.5,1.); float snow=1.; vE=vec4(1.,0.,0.,0.);
#ifndef BAKE
  vE.x=fadeT(aId.y); if(vE.x<=0.){ gl_Position=vec4(0.,0.,-2.,1.); return; }
  treeData(A,B); snow=treeSnow(A,B);
#endif
  
#ifdef BAKE
  if(aX.y>.85&&aX.y<.95){ gl_Position=vec4(0.,0.,-2.,1.); return; }
#endif
  float cy=cos(B.x), sy=sin(B.x), f2=aX.z*aX.z; vec3 q=position;
  q.y+=f2*(1.-snow)*.022;                                    // la branche se redresse quand la neige tombe
#ifndef BAKE
  float w=uTime*1.25+aX.w*6.28+A.x*.21; q+=vec3(sin(w),.5*sin(w*1.31),cos(w*.83))*f2*.0028; // souffle d'air
#endif
  vec3 r=vec3(cy*q.x+sy*q.z,q.y,cy*q.z-sy*q.x)*vec3(B.w,1.,B.w)*A.w;
  vN=normalize(vec3(cy*normal.x+sy*normal.z,normal.y,cy*normal.z-sy*normal.x)); vUv=uv; vC=vec4(aX.x,aX.y,snow,1.); vTint=aX.y<.25||(aX.y<.75&&uTone.x<1.)?uTone:vec3(1.); vT=vec3(1.); vF=vec3(0.); vH=9.; vW=vec3(0.);
#ifdef BAKE
  vH=fract(aX.w*7.3+aX.z*3.1);
#endif
#ifndef BAKE
  r.xz+=treeLean(B.z)*r.y;
  vec4 g=texelFetch(uSlope,ivec2(int(aId.x+.5)&255,int(aId.x+.5)>>8),0); vec3 P=A.xyz+r; P.y-=.1; P.y+=uJupe*step(.25,aX.y)*(1.-smoothstep(.02,.34,q.y))*clamp(dot(g.xy,r.xz)*.7,-.06*A.w,.06*A.w); g.z+=abs(aId.z); // les branches basses suivent la pente
  float col=step(.85,aX.y)*step(aX.y,.95); if(col>.5){ if(aId.z<=0.||uCastOn>.35){ gl_Position=vec4(0.,0.,-2.,1.); return; } P.y=A.y+g.z+dot(g.xy,r.xz)+q.y*A.w-.05*aX.w; } // collet : il épouse la pente, et n'existe que sur la neige, hors du plein soleil où son ombre propre le trahirait
#ifdef OMBRE
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); return;
#endif
  vW=uCam-P; vH=col>.5?9.+aX.w:P.y-A.y-g.z-dot(g.xy,r.xz); if(col>.5) vN=normalize(vN-vec3(g.x,0.,g.y)); vTint*=treeTint(B); float hy=clamp(q.y,0.,1.); vC.x*=treeDeep(B,hy); vE.y=treeRime(A,B); vE.z=backLit(P); vE.w=(1.-snow)*smoothstep(1420.,1250.,A.y/.3+1000.)*mix(1.,.55,hy);
  vec3 rn=normalize(vec3(r.x,.001+.25*length(r.xz),r.z)); vC.w=treeSunNear(P,vN,smoothstep(-.55,.45,dot(rn,uSunDir)),A,B); // face éclairée du houppier
  fogTF(P,vT,vF); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
#else
  gl_Position=projectionMatrix*viewMatrix*vec4(r,1.);
#endif
}`;
// Matière d'un arbre, la même de près et cuite : k neige posée, b vert ou bois, gv givre
const LEAF_GLSL = /* glsl */`
vec3 treeLit(vec3 alb, vec3 n, float sun, float ao, float back){ return propLit(alb,n,sun,ao)+alb*atmosDirect(sun*back*.55*smoothstep(.45,1.,ao)); }
// Dans la brume, l'arbre cache la lumière qui vient de derrière : sa silhouette reste plus sombre que le fond, puis se perd. Vu par-dessous ou au ras du plafond, jamais plus sombre que la couche moyenne (F) :
// clouds.js la retire de l'image, et un arbre passé sous zéro y restait en découpe grise et plate. y : altitude au milieu du trajet, qui dit si ce trajet est vraiment dans le nuage
vec3 treeFog(vec3 c, vec3 T, vec3 F, float y){ c*=T; vec3 v=c-F*.75*T.g*(1.-T.g); return F+max(v,mix(c*.35,v,smoothstep(mix(uFogY.x,uFogY.y,.46),mix(uFogY.x,uFogY.y,.64),y)*smoothstep(.25,.55,uDans))); }
`;
const NEAR_FS = /* glsl */`${HEAD}${LEAF_GLSL}
uniform sampler2D uMap; uniform float uTwig; varying float vH; varying vec2 vUv; varying vec3 vN, vT, vF, vTint, vW; varying vec4 vC, vE;
float bayer(vec2 p){ ivec2 q=ivec2(p)&3; int a=q.x^q.y; return (float(((a&1)<<3)|((q.y&1)<<2)|((a&2))|((q.y&2)>>1))+.5)/16.; }
#ifdef BAKE
#define POUDRE .45
#else
#define POUDRE (.14+.86*po)
#endif
void main(){
  vec4 t=texture2D(uMap,vUv); float kS=step(.75,vC.y), kF=step(.25,vC.y)*(1.-kS), kW=1.-kS-kF, pose=0.; if(kS>.5&&gl_FrontFacing) discard; // bourrelet : vu de dessus seulement
  vec2 gx=dFdx(vUv), gy=dFdy(vUv), dx=gx*1024., dy=gy*1024.; float ly=length(dy), lod=max(0.,.5*log2(max(dot(dx,dx),ly*ly)+1e-6)), thr=mix(1.08,.20,smoothstep(.22,.82,vC.z));
  // Ramure nue : la neige tient en trait sur le dessus de chaque brindille. Dessus = là où la branche se trouve juste en dessous, à l'écran
  if(uTwig*kF>.5){ float bas=texture2D(uMap,vUv-gy/max(ly,1e-4)*max(ly,3.6)).a*smoothstep(.24,.80,vC.z); pose=clamp(bas-t.a*.65,0.,1.)/max(max(bas,t.a),.05); t.a=max(t.a,bas); }
  vec3 n=normalize(vN);
#ifndef BAKE
  vec3 px=-dFdx(vW), py=-dFdy(vW);
  if(kS>.5) t.a*=smoothstep(-.03,.38,dot(n,normalize(vW))+.7*(t.r-.70));  // bord vu de profil : la neige s'effrite. Au-delà de l'horizon du paquet, plus rien : une valeur absolue y laissait une bande blanche derrière une fente noire
#endif
  // Bord net de près ; dès qu'un pixel couvre plusieurs brins, la part couverte elle-même : les brins fins se fondent, ils ne se cassent pas en points
  float th=mix(mix(.24,.4,uTwig),thr,kS), net=(t.a-th)/max(fwidth(t.a),.04)+.5, a=kS+kF>.5?clamp(mix(net,t.a*mix(2.1,1.6,uTwig)-.10,(1.-kS)*smoothstep(.5,1.7,lod)),0.,1.):1.;
#ifdef OMBRE
  if(a<.5) discard; gl_FragColor=vec4(1.); return;
#endif
#ifdef BAKE
  if(a<=(kS>.5?.5:fract(bayer(gl_FragCoord.xy)+vH))) discard;    // seize pas par point cuit, décalés d'un rameau à l'autre : la moyenne est la vraie couverture, sans grain
#else
  if(kS>.5&&vC.y<.95){ a=smoothstep(.72,.42,vH-9.+.5*(t.r-.62)); } // collet : il se perd dans la neige du sol
  a=fadeA(a,vE.x,gl_FragCoord.xy); if(a<.03) discard;
#endif
  float kN=kF*(1.-uTwig), po=clamp(t.b/t.g*2.63-.895,0.,1.), ao=vC.x, dust=kN*smoothstep(.2,.95,n.y)*smoothstep(.02,.10,t.g)*POUDRE+kF*uTwig*pose+kW*smoothstep(.35,.8,n.y)*step(.1,vC.z); // po : poudre()
#ifdef BAKE
  #if BAKE==1
  gl_FragColor=vec4(sqrt(mix(dot(t.rgb*vTint,vec3(.3,.6,.1)),.062,kS)*2.),max(kS*(.45+.55*t.a),dust),ao,1.);
  #else
  n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.y>=0.?n.xz:(1.-abs(n.zx))*sign(n.xz); gl_FragColor=vec4(e*.5+.5,kW,1.);
  #endif
#else
  // Givre : il blanchit le bout des aiguilles et la face au vent des troncs ; neige fondue : aiguilles et écorce mouillées, plus sombres
  float gv=vE.y*(kF*(.6+.55*treeVent(n))*smoothstep(.25,.85,ao)*(.35+.65*smoothstep(.0,.10,t.g))+kW*smoothstep(.0,.7,dot(n.xz,WIND)+(t.r-.1)*1.5)); vec3 b=t.rgb*vTint*(1.-mix(.28,.14,uTwig)*vE.w);
  vec3 alb=mix(mix(b,SNOW_ALB,clamp(max(gv,dust*mix(smoothstep(.12,.62,vC.z)*mix(1.,1.45,kF),1.,uTwig*kF)),0.,1.)),SNOW_ALB*(.8+.2*(vC.y<.95?1.:t.r)),kS); if(kS>.5){ vec3 r1=cross(py,n), r2=cross(n,px), tu=r1*gx.x+r2*gy.x, tv=r1*gx.y+r2*gy.y; vec2 e=(t.gb-.5)*(vC.y<.95?.35:1.9)*sign(dot(px,r1))*inversesqrt(vec2(dot(tu,tu),dot(tv,tv))+1e-18); // bosses de neige : la pente cuite, dans le vrai sens de la branche
    n=normalize(n-tu*e.x-tv*e.y); ao*=vC.y<.95?1.:.48+.58*t.r; }
  ao*=1.-.32*kN*(1.-po)*clamp(vC.z*2.-.4,0.,1.); // aiguilles à l'ombre du paquet qu'elles portent
  // Pied du tronc : occlusion, et la neige qui remonte contre l'écorce tant qu'il en reste assez
  float ap=kW*smoothstep(.16,-.02,vH-t.r*.5+.05)*smoothstep(.55,.8,vC.z); alb=mix(alb,SNOW_ALB,ap); n=normalize(mix(n,vec3(0.,1.,0.),ap*.6)); ao*=mix(.45,1.,smoothstep(-.05,.5,vH));
  gl_FragColor=vec4(treeFog(treeLit(alb,n,vC.w,ao,vE.z),vT,vF,uCam.y-.5*vW.y),a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
#endif
}`;
// Imposteurs : quatre étages de sommets, pour l'ombre des voisins et la profondeur de la lisière
const VIEW_GLSL = /* glsl */`uniform float uVar[${NV}], uPx;
vec3 treeView(vec3 D, float el, float ang, float v){ return vec3(fract((atan(D.x,D.z)-ang)/6.2831853+2.)*${AZ}.,el<=0.?0.:el<${EL[1]}?el/${EL[1]}:min(2.,1.+(el-${EL[1]})/${(EL[2] - EL[1]).toFixed(2)}),v); }
`;
const ATLAS_GLSL = /* glsl */`
vec2 cell(vec2 cr, float v, vec2 q){ return (vec2(mod(v,${COLS}.)*${AZ}.+mod(cr.x,${AZ}.),floor(v/${COLS}.)*3.+min(cr.y,2.))+q)/vec2(${AZ * COLS}.,${ROWS}.); }
`;
const FAR_VS = /* glsl */`${HEAD}${TREE_GLSL}${VIEW_GLSL}
uniform vec4 uEnv[${NV * 3}]; uniform float uJupe[${NV}]; uniform sampler2D uSlope; varying vec3 vH; varying vec2 vQ, vR; varying vec3 vT, vF, vTint, vFr; varying vec4 vS, vE;
void main(){
  vE.x=fadeT(aId.y); if(vE.x<=0.){ gl_Position=vec4(0.,0.,-2.,1.); return; }
  vec4 A,B; treeData(A,B); float v=floor(B.y), W=uVar[int(v)]*A.w*B.w; vec3 c=A.xyz+vec3(0.,A.w*${(.5 - BAS / 2).toFixed(3)}-.1,0.), D=uCam-c; float L=length(D); D/=L; float el=asin(clamp(D.y,-1.,1.));
  vec3 R=normalize(vec3(D.z,0.,-D.x)), U=cross(D,R); float hh=${(.5 + BAS / 2).toFixed(3)}*A.w*cos(max(el,0.))+W*sin(max(el,0.)), h=position.y*.5+.5; vFr=treeView(D,el,B.x,v); int e=int(v)*3+int(min(vFr.y,1.)), j=int(h*3.+.5); float X=position.x*max(uEnv[e][j],uEnv[e+1][j]);
  vec3 ax=c+U*(position.y*hh), P=ax+R*(X*W); vQ=vec2(X*.5+.5,h); h=max(0.,h*${(1 + BAS).toFixed(2)}-${BAS.toFixed(2)}); P.xz+=treeLean(B.z)*(h*A.w);
  int id=int(aId.x+.5); vec4 g=texelFetch(uSlope,ivec2(id&255,id>>8),0); g.z+=abs(aId.z);
  // vH : hauteur au-dessus de la pente dans le plan de l'image, ce qu'y gagne le devant de l'arbre, et l'altitude pour treeFog. Ses branches basses sont av rayons plus près de l'oeil, où la pente est plus basse :
  // les juger au tronc coupait le pied de l'arbre, qui flottait au-dessus de son ombre. .3 : le pied tombe où tombe celui de l'arbre proche. Elles passent aussi devant la neige qui monte vers le tronc ; si l'image cuite s'arrête plus haut, son bas s'étire jusqu'au sol
  float av=uJupe[int(v)]*.3*W*(1.-h); vH=vec3(P.y-A.y-g.z-dot(g.xy,P.xz-A.xz),av*max(0.,D.y-dot(g.xy,D.xz)),.5*(P.y+uCam.y)); if(position.y<-.9&&av>0.){ float s=clamp(vH.x+vH.y+.05*A.w,0.,.1*A.w); P-=U*s; vH.x-=s; }
  // Tiré vers l'oeil sans bouger à l'écran : le bas passe devant la neige qui monte vers le tronc et devant l'ombre de sa cuvette (FOOT_VS), qui y traçaient une coupe droite. De moins en moins vers la cime : plus haut, le rocher ou le voisin placé devant doit rester devant
  float snow=treeSnow(A,B), px=2.*hh/L*uPx; vS=vec4(treeDeep(B,h)*(v<${BROAD - .5}?mix(1.-.22*snow,1.,smoothstep(40.,110.,L/clamp(A.w/9.,.65,1.1))):1.),max(0.,log2(${TH}./max(px,1.))),snow,treeSun(ax,A,B)); vR=vec2(cos(B.x),sin(B.x));
  vE.y=treeRime(A,B); vE.z=backLit(P); vE.w=(1.-snow)*smoothstep(1420.,1250.,A.y/.3+1000.)*mix(1.,.55,h);
  vTint=treeTint(B); fogTF(P,vT,vF); P+=normalize(uCam-P)*uJupe[int(v)]*(.8*W+1.2)*(1.-h)*(1.-h); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
const FAR_FS = /* glsl */`${HEAD}${LEAF_GLSL}${ATLAS_GLSL}
uniform sampler2D uA, uB; varying vec3 vH; varying vec2 vQ, vR; varying vec3 vT, vF, vTint, vFr; varying vec4 vS, vE;
void main(){
#ifdef RAMURE
  const float br=1.;
#else
  const float br=0.;
#endif
  vec2 q=clamp(vQ,.012,.988), fr=clamp((fract(vFr.xy)-.5)*mix(4.5,7.,br)+.5,0.,1.), c0=floor(vFr.xy); float la=max(0.,vS.y-(.35+br*(vFr.z>12.5?1.0:.55))), lb=max(0.,vS.y-1.), v=floor(vFr.z+.5);
  // Fondu entre les vues voisines (azimut, hauteur) : une lecture pour la plupart des arbres, jamais de trame
  vec4 a=vec4(0.), b=vec4(0.); for(int i=0;i<4;i++){ vec2 s=vec2(i&1,i>>1), g=mix(1.-fr,fr,s); float w=g.x*g.y; if(w<.02) continue; vec2 uv=cell(c0+s,v,q); vec4 e=textureLod(uA,uv,la); e.a*=w; if(e.a<.004+.04*br) continue; a+=vec4(e.rgb*e.a,e.a); b+=textureLod(uB,uv,lb)*e.a; }
  if(a.a<.02+.03*br) discard; a.rgb/=a.a; b/=a.a;
#ifdef RAMURE
  // Feuillus nus : vraie transparence (mélange, rangés du fond vers l'oeil). La couverture cuite est la bonne à toute distance ; sans neige, la part qu'elle occupait redevient du jour
  float pose=smoothstep(.24,.80,vS.z), k=clamp(a.a*(1.-a.g*(1.-pose)*.9)*1.18,0.,1.); if(v>12.5) k=clamp(k*1.35-.22,0.,1.)*smoothstep(.0,.26,vH.x+.30*(a.a-.45)); k*=vE.x; if(k<.055) discard;
#else
  float thr=mix(1.05,.42,smoothstep(.22,.82,vS.z)), s=max(mix(smoothstep(thr-.14,thr+.14,a.g),clamp(a.g*1.15,0.,1.)*smoothstep(1.0,.5,thr),clamp(vS.y*.7,0.,1.)),min(a.g,.24)*1.25*smoothstep(.12,.62,vS.z));
  float nu=0., ha=0.; if(vS.y<1.&&a.g*1.2>s+.05){ nu=clamp(a.g*1.2-s,0.,1.)*smoothstep(1.,.1,vS.y); ha=.5+.5*sin(vQ.x*210.+4.*sin(vQ.y*47.+vR.x*9.))*sin(vQ.y*330.+3.*sin(vQ.x*39.)); a.a-=.42*nu*(1.-ha); } // hachures d'aiguilles là où le manchon a fondu
  float q2=(vQ.x*2.-1.)*(vQ.x*2.-1.), on=sin(vQ.x*31.+vR.x*9.), k=fadeA(clamp((a.a*(1.+vS.y*.12)-.5)*1.35+.52,0.,1.)*smoothstep(.0,.30,vH.x+vH.y*(1.-q2)+.55*(a.g-.62)-.08*on)
    *smoothstep(.0,.03,vQ.y-.012-.07*q2-.018*on),vE.x,gl_FragCoord.xy); if(k<.06) discard; // le bas de l'image cuite est droit : on l'arrondit et on l'effrange
#endif
  vec2 e=b.xy*2.-1.; vec3 n=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y); if(n.y<0.) n.xz=(1.-abs(n.zx))*sign(n.xz); n=normalize(n); n=vec3(vR.x*n.x+vR.y*n.z,n.y,vR.x*n.z-vR.y*n.x);
  // Neige : elle se défait par paquets de près, en moyenne de loin
  float ao=a.b*vS.x, sh=vS.w*smoothstep(-.55,.45,dot(normalize(vec3(n.x,.25,n.z)),uSunDir)), l=a.r*a.r*.5;
#ifdef RAMURE
  float bu=v>12.5?.65:1., s=min(1.,a.g*1.05*pose*bu), gv=vE.y*(.6+.55*treeVent(n))*smoothstep(.25,.85,a.b)*.62*bu; vec3 c=l*(v>12.5?vec3(.86,.76,.70):vec3(1.04,.985,1.0));
#else
  l*=1.+nu*(ha*.75-.38); float gv=vE.y*(.6+.55*treeVent(n))*smoothstep(.25,.85,a.b)*(.12+.6*(1.-b.z)); vec3 c=l*mix(vec3(.94,1.05,.78),vec3(1.42,.90,.62),b.z);
#endif
  vec3 alb=mix(c*vTint*(1.-.32*vE.w),SNOW_ALB,clamp(max(s,gv),0.,1.)); gl_FragColor=vec4(treeFog(treeLit(alb,n,sh,ao,vE.z),vT,vF,vH.z),k);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// Cuvette et ombre au pied des arbres proches : le ciel est caché par le houppier, la neige se creuse autour du tronc. Multiplie le sol
const FOOT_VS = /* glsl */`${HEAD}${TREE_GLSL}
uniform sampler2D uSlope; varying vec2 vQ; varying vec4 vK; varying vec3 vG, vM; varying float vSu;
void main(){ vec4 A,B; treeData(A,B); int id=int(aId.x+.5); vec4 g=texelFetch(uSlope,ivec2(id&255,id>>8),0); g.z+=abs(aId.z); float v=floor(B.y), con=step(v,${BROAD - .5}), R=A.w*B.w*(con>.5?.24:.13)+.35*min(1.,A.w*.2); vQ=position.xy; vec2 o=position.xy*R;
  vec3 P=vec3(A.x+o.x,A.y+g.z+dot(g.xy,o)+.09,A.z+o.y); vec3 T,F; fogTF(P,T,F); float f=(1.-smoothstep(${(RF * .6).toFixed(1)},${RF.toFixed(1)},distance(A.xz,uCam.xz)))*fadeT(aId.y); vG=normalize(vec3(-g.x,1.,-g.y));
  vK=vec4(f*mix(.2,.5,con)*(v>${SHRUB - .5}?.5:1.),f*smoothstep(.1,.5,treeSnow(A,B))*(v>${SHRUB - .5}?.3:smoothstep(.5,6.,A.w)),B.z*40.,f*con*(1.-smoothstep(.55,.95,treeSnow(A,B)))*step(0.,aId.z)*smoothstep(.75,.35,length(g.xy))); if(aId.z<=0.) vK.xy*=vec2(.7,0.); // sur l'herbe : ni cuvette ni litière
  vSu=atmosSun(P)*landShade(A.xz)*.6; vM=propLit(SNOW_ALB,vG,vSu,1.)*T; vM/=vM+F+1e-4;
  P+=normalize(uCam-P)*min(.9,.12*distance(uCam,P)); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); }`; // tirée vers l'oeil : les bosses du sol ne la percent pas
const FOOT_FS = /* glsl */`${HEAD} varying vec2 vQ; varying vec4 vK; varying vec3 vG, vM; varying float vSu;
void main(){ float r=length(vQ); if(r>1.) discard; float a=atan(vQ.y,vQ.x), k=1.-smoothstep(.04,1.,r), u=r/(.36+.07*sin(a*2.+vK.z*9.)+.04*sin(a*5.+vK.z*31.)), sl=.85*smoothstep(.15,.5,u)*smoothstep(1.35,.75,u)-.22*smoothstep(1.,1.4,u)*smoothstep(2.1,1.5,u); // paroi de la cuvette, puis bourrelet
  vec3 n=normalize(vG-vec3(vQ.x,0.,vQ.y)/max(r,1e-3)*sl*vK.y), q=propLit(vec3(1.),n,vSu,1.-.35*vK.y*smoothstep(1.1,.2,u))/propLit(vec3(1.),vG,vSu,1.);
  float li=vK.w*smoothstep(1.7,.1,u+.22*sin(a*2.+vK.z*3.)+.16*sin(a*7.+vK.z)*sin(a*3.+1.7*vK.z)); // aiguilles tombées, neige sale
  gl_FragColor=vec4(atmosTrameMul(mix(vec3(1.),q*(1.-vK.x*k)*mix(mix(vec3(1.),vec3(.97,1.,1.03),k),vec3(.74,.66,.56),li),vM),ign(gl_FragCoord.xy)),1.); }`;
// Ombre portée : un imposteur tourné vers le soleil, vu seulement par la carte d'ombres (shadows.js)
const CAST_VS = /* glsl */`${HEAD}${TREE_GLSL}${VIEW_GLSL} uniform float uSkirt[${NV}]; varying vec2 vQ, vB; varying vec4 vFr;
void main(){ vec4 A,B; treeData(A,B); float v=floor(B.y), W=uVar[int(v)]*A.w*B.w, el=asin(clamp(uSunDir.y,-1.,1.)); vec3 c=A.xyz+vec3(0.,A.w*${(.5 - BAS / 2).toFixed(3)}-.1,0.), D=uSunDir, R=normalize(vec3(D.z,0.,-D.x)), U=cross(D,R);
  float hh=${(.5 + BAS / 2).toFixed(3)}*A.w*cos(el)+W*sin(el), h=position.y*.5+.5; vec3 P=c+R*(position.x*W)+U*(position.y*hh); P.xz+=treeLean(B.z)*(h*A.w); vQ=vec2(position.x*.5+.5,h); vec3 f=treeView(D,el,B.x,v); vFr=vec4(floor(f.xy+.5),v,max(0.,log2(${TH}./max(2.*hh*uPx,1.))));
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); vB=vec2(v<${BROAD - .5}?-.5*projectionMatrix[2][2]*W:0.,uSkirt[int(v)]); }`;
const CAST_FS = /* glsl */`precision highp float; precision highp sampler2D; ${ATLAS_GLSL} uniform sampler2D uA; varying vec2 vQ, vB; varying vec4 vFr; void main(){ float x=vQ.x*2.-1.; /* bombé vers le soleil : au sol l'ombre commence par un arrondi, pas par une droite */ gl_FragDepth=clamp(gl_FragCoord.z-vB.x*sqrt(max(0.,1.-x*x*1.2))*mix(vB.y,1.,smoothstep(.0,.25,vQ.y))*pow(1.-vQ.y,.7),0.,1.); if(textureLod(uA,cell(vFr.xy,floor(vFr.z+.5),clamp(vQ,.012,.988)),vFr.w).a<(vFr.z>${BROAD - .5}?.24:.36)) discard; gl_FragColor=vec4(1.); }`;

// Bosquets et clairières. Les arbres que le joueur peut toucher (moins de 80 u de l'itinéraire) restent où la simulation les met. Plus loin, les isolés se
// resserrent vers les maxima d'un bruit lent, les creux se vident ; la taille suit le même bruit, donc les grands sont ensemble et les petits en lisière
function groupes(w) {
  const out = [], N = (x, z) => fbm(x / 15 + 3, z / 15, 2, 41), e = 1.5;
  for (const t of w.trees) {
    let { x, z } = t, dens = 0; for (let a = 0; a < 6; a++) dens += clamp(w.canopy(x + Math.cos(a * 1.047) * 3.4, z + Math.sin(a * 1.047) * 3.4) * .44 / t.h - .15, 0, 1) / 6;
    const loin = smooth(80, 110, w.nearRoute(x, z).d), k = loin * (1 - smooth(.45, .9, dens)); let y = t.y, n = N(x, z);
    if (k > .02) { if (((t.seed * 613) % 1) < k * .85 * smooth(.47, .33, n)) continue; for (let i = 0; i < 4; i++) { const gx = N(x + e, z) - N(x - e, z), gz = N(x, z + e) - N(x, z - e), l = Math.hypot(gx, gz) + 1e-4, m = k * Math.min(1.7, l * 26) / l; x += gx * m; z += gz * m; } x += k * (((t.seed * 97) % 1) - .5) * 1.4; z += k * (((t.seed * 57) % 1) - .5) * 1.4; y = w.hf.height(x, z); n = N(x, z); }
    if (k > .02 && w.chaussee.sur(x, z, .9)) continue; out.push({ x, y, z, th: t.h, conifer: t.conifer, seed: t.seed, h: t.h * lerp(1, .55 + 1.0 * smooth(.3, .72, n), .35 + .65 * loin) });
  }
  return out;
}
export class Forest {
  constructor(ctx) {
    this.renderer = ctx.renderer; this.snow = ctx.snow; const w = ctx.world, T = groupes(w), n = this.n = T.length, X0 = -640, Z0 = -480, cw = 40, ch = 30;
    // Tri par pavés de 32 u ; dans un pavé, ordre quelconque
    const cell = Int32Array.from(T, (t) => clamp(Math.floor((t.z - Z0) / CH), 0, ch - 1) * cw + clamp(Math.floor((t.x - X0) / CH), 0, cw - 1)), nu = Uint8Array.from(T, feuillu), ord = Uint32Array.from(T, (_, i) => i).sort((a, b) => cell[a] - cell[b] || nu[a] - nu[b]);   // dans un pavé, les feuillus en dernier
    const rows = Math.ceil(n / 256), D = this.D = new Float32Array(512 * rows * 4); this.x = new Float32Array(n); this.z = new Float32Array(n); this.k = new Float32Array(n); this.v = new Uint8Array(n); const C = [];
    for (let i = 0; i < n; i++) {
      const t = T[ord[i]], s = t.seed, c = cell[ord[i]], q = (s * 977) % 1, q2 = (s * 389) % 1, p = i * 8, alt = t.y / .3 + 1000, high = q2 < smooth(1400, 1560, alt); let v, h = t.h * (.74 + .56 * ((s * 311) % 1) ** 1.4), ws = .8 + .44 * ((s * 53) % 1);
      const e = 3.4; let dens = 0; for (let a = 0; a < 8; a++) dens += clamp(w.canopy(t.x + Math.cos(a * .785) * e, t.z + Math.sin(a * .785) * e) * .4 / t.h * 1.1 - .15, 0, 1) / 8; // serré ou isolé
      // Peuplements : vieux bois varié en bas, arbres chargés de neige au-dessus du plafond, buissons remplacés par de petits épicéas en altitude. Un isolé s'étale jusqu'au sol, un fût nu ne pousse qu'au milieu des autres
      const serre = smooth(.30, .62, dens); if (!nu[ord[i]]) ws *= lerp(1.16, .88, serre) * lerp(1.12, .94, smooth(4, 12, h));
      if (t.conifer) v = t.h < 4.2 ? (high ? 9 : 6) : high ? (h < 5 ? 9 : q < .46 ? 7 : q < .72 ? 8 : q < .82 ? 2 : q < .90 ? 3 : q < .985 ? 4 : 5) : h < 5.2 ? 6 : q < .22 * serre ? 1 : q < .56 ? 0 : q < .78 ? 2 : q < .91 ? 3 : q < .978 ? 4 : q < .986 ? 5 : 0;
      else if (!nu[ord[i]]) { v = high ? 9 : 6; h *= 1.05; }
      else if (t.h < 2.9) { v = alt > 1330 || q2 < .35 ? 14 : 13; if (v === 14) h *= .62; }
      else v = q < .42 ? 10 : q < .68 ? 11 : 12;
      D[p] = t.x; D[p + 1] = t.y; D[p + 2] = t.z; D[p + 3] = h; D[p + 4] = s * 6.28318 * 7 % 6.28318; D[p + 5] = v + clamp(dens, 0, .98); D[p + 6] = s; D[p + 7] = ws;
      this.x[i] = t.x; this.z[i] = t.z; this.k[i] = (v > 6 && v < 10 ? 1.08 : 1) / clamp(h / 9, .65, 1.1) * (v >= BROAD ? NUE : 1); this.v[i] = v;
      if (!C.length || C[C.length - 1].c !== c) C.push({ c, a: i, n: 0, f: 0, y0: 1e9, y1: -1e9 }); const q0 = C[C.length - 1]; q0.n++; q0.f += nu[ord[i]]; q0.y0 = Math.min(q0.y0, t.y); q0.y1 = Math.max(q0.y1, t.y + h);
    }
    this.chunks = C; for (const c of C) { c.x = X0 + (c.c % cw + .5) * CH; c.z = Z0 + ((c.c / cw | 0) + .5) * CH; c.y = (c.y0 + c.y1) / 2; c.r = Math.hypot(CH * .72, (c.y1 - c.y0) / 2) + 2; }
    this._ranger();
    const tex = this.data = new THREE.DataTexture(D, 512, rows, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
    // Pente du sol sous chaque arbre, pour poser la cuvette
    const SL = new Float32Array(256 * rows * 4); for (let i = 0; i < n; i++) { const X = this.x[i], Z = this.z[i], e = 1.1, G = (a, b) => w.hf.height(a, b), a = G(X + e, Z), b = G(X - e, Z), c = G(X, Z + e), d = G(X, Z - e); SL[i * 4] = (a - b) / 2 / e; SL[i * 4 + 1] = (c - d) / 2 / e; SL[i * 4 + 2] = (a + b + c + d) / 4 - D[i * 8 + 1]; }
    const sl = new THREE.DataTexture(SL, 256, rows, THREE.RGBAFormat, THREE.FloatType); sl.needsUpdate = true;
    const maps = this.maps = [coniferTexture(), broadTexture()], U = { ...propUniforms, uData: { value: tex } };
    this.group = new THREE.Group(); this.group.name = 'forêt'; this.near = [[], []]; const geos = [[], []], jupe = VARIANTS.map(([, o], v) => (v < BROAD && !o.bare ? smooth(.17, .06, o.c0) : 0)),   // jupe : 1, garni jusqu'au sol ; 0, tronc nu
      tone = (t) => ({ value: new THREE.Vector3(...(t || [1, 1, 1])) });
    const list = (g, cap, k = 3) => { const at = new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aId', at); g.instanceCount = 0; return { g, at, cap, k, n: 0, mesh: null }; };
    const add = (g, m, name, order) => { const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = order; me.name = name; me.visible = false; this.group.add(me); return me; };
    VARIANTS.forEach(([mk, o, tx, tn], v) => { for (const lod of [0, 1]) {
      const g = geos[lod][v] = mk(o, lod), e = list(g, lod ? 1200 : 220), n = g.index.count; this.near[lod].push(e);
      const m = new THREE.ShaderMaterial({ uniforms: { ...U, uMap: { value: maps[tx] }, uTone: tone(tn), uTwig: { value: tx }, uSlope: { value: sl }, uJupe: { value: jupe[v] } }, vertexShader: NEAR_VS, fragmentShader: NEAR_FS, side: THREE.DoubleSide, ...COVER });
      e.parts = [[0, g.haut, -206 + lod, 'haut'], [g.haut, n - g.haut, 2 + lod, 'pied']].filter((p) => p[1]).map(([a, b, o, nom]) => { const q = new THREE.InstancedBufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(g.index); q.setDrawRange(a, b); return add(q, m, `arbre ${v} niveau ${lod} ${nom}`, o); });
    } });
    this.W = VARIANTS.map((_, v) => Math.max(geos[0][v].R, geos[1][v].R) * 1.015);
    // Enveloppe des silhouettes à quatre étages, pour chaque hauteur de vue : l'imposteur épouse l'arbre, moins de pixels vides
    const env = new Float32Array(NV * 12); geos[0].forEach((g, v) => { const P = g.attributes.position.array, W = this.W[v]; EL.forEach((el, e) => { const c = Math.cos(el), s = Math.sin(el), hh = (.5 + BAS / 2) * c + W * s; for (let i = 0; i < P.length; i += 3) { const q = Math.hypot(P[i], P[i + 2]); for (let k = el ? -2 : 0; k <= (el ? 2 : 0); k++) { const h = (((P[i + 1] - .5 + BAS / 2) * c + q * s * Math.sin(k * .785)) / hh * .5 + .5) * 3, j = (v * 3 + e) * 4 + clamp(Math.floor(h), 0, 2), X = Math.min(1, q * Math.cos(k * .785) / W + .06); if (X > env[j]) env[j] = X; if (X > env[j + 1]) env[j + 1] = X; } } }); });
    const fg = new THREE.InstancedBufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); fg.setIndex([0, 2, 1, 0, 3, 2]); this.foot = list(fg, 4000);
    this.foot.mesh = add(fg, new THREE.ShaderMaterial({ uniforms: { ...U, uSlope: { value: sl } }, vertexShader: FOOT_VS, fragmentShader: FOOT_FS, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true }), 'pieds', .5);
    this._bake(maps, geos[0]);
    // Imposteurs : l'anneau (dates de fondu, trié) et le lointain partagent une matière. Dessinés avant le sol, dont la matière coûte dix fois plus et qu'ils cachent
    const quad = (rows) => { const g = new THREE.InstancedBufferGeometry(), P = [], I = []; for (let j = 0; j <= rows; j++) { P.push(-1, j / rows * 2 - 1, 0, 1, j / rows * 2 - 1, 0); if (j < rows) { const a = j * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); } } g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); return g; };
    const fm = this.farMat = new THREE.ShaderMaterial({ uniforms: { ...U, uA: { value: this.rt[0].texture }, uB: { value: this.rt[1].texture }, uVar: { value: this.W }, uEnv: { value: env }, uPx: { value: 1000 }, uSlope: { value: sl }, uJupe: { value: jupe } }, vertexShader: FAR_VS, fragmentShader: allegerArbres(FAR_FS), ...COVER });
    // Feuillus nus : mélangés à ce qui est derrière, donc après tout ce qui est opaque et du plus lointain au plus proche
    const fb = this.boisMat = new THREE.ShaderMaterial({ defines: { RAMURE: 1 }, uniforms: fm.uniforms, vertexShader: FAR_VS, fragmentShader: allegerArbres(FAR_FS), blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.ring = list(quad(3), 6000); this.ring.mesh = add(this.ring.g, fm, 'imposteurs proches', -202); this.far = list(quad(3), n, 2); this.far.mesh = add(this.far.g, fm, 'imposteurs', -201);
    this.bois = list(quad(3), this.nf + 1, 2); this.bois.mesh = add(this.bois.g, fb, 'feuillus', 4); this.taillis = list(quad(3), 5000, 2); this.taillis.mesh = add(this.taillis.g, fb, 'feuillus proches', 5); this.tq = new Uint32Array(5000); this.tt = new Float32Array(5000); this.nt = 0;
    if (ctx.shadows) { // arbres proches : leurs branches allégées portent l'ombre, dans les deux premières distances
      this.real = VARIANTS.map(([, , tx, tn], v) => { const g = geos[1][v].clone(); g.setIndex(geos[1][v].ombre); const e = list(g, 500), sm = new THREE.ShaderMaterial({ defines: { OMBRE: 1 }, uniforms: { ...U, uMap: { value: maps[tx] }, uTone: tone(tn), uSlope: { value: sl }, uTwig: { value: tx }, uJupe: { value: jupe[v] } }, vertexShader: NEAR_VS, fragmentShader: NEAR_FS, side: THREE.DoubleSide, colorWrite: false }); e.mesh = add(g, sm, `ombre ${v}`, 0); e.mesh.layers.set(CAST); ctx.shadows.add(e.mesh, sm); return e; });
      // liste refaite pour chaque distance d'ombre : pavés vus par le soleil
      const e = list(quad(1), 26000, 2), sm = new THREE.ShaderMaterial({ uniforms: { ...fm.uniforms, uPx: { value: 1 }, uSkirt: { value: jupe.map((k) => .16 * k) } }, vertexShader: CAST_VS, fragmentShader: CAST_FS, side: THREE.DoubleSide, colorWrite: false }), F = new THREE.Frustum(), M4 = new THREE.Matrix4(); e.mesh = add(e.g, sm, "ombres d'arbres", 0); e.mesh.layers.set(CAST);
      ctx.shadows.add(e.mesh, sm, (cam, i) => { const P = F.setFromProjectionMatrix(M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).planes, a = e.at.array, { x, z, k, D, real } = this, px = this.lp.x, pz = this.lp.z; const fort = i < 2 && atmosUniforms.uCastOn.value > .35; let n = 0; for (const o of real) o.n = 0; sm.uniforms.uPx.value = SIZE / 2 / cam.top;
        for (const c of C) { let ok = true; for (let q = 0; q < 4 && ok; q++) { const N = P[q].normal; ok = N.x * c.x + N.y * c.y + N.z * c.z + P[q].constant > -c.r - 4; } if (!ok) continue; const vrai = fort && Math.hypot(c.x - px, c.z - pz) < c.r + RO * 1.7;
          for (let q = c.a, end = Math.min(c.a + c.n, c.a + e.cap - n); q < end; q++) {
            if (vrai && Math.hypot(x[q] - px, z[q] - pz) * k[q] < RO) { const l = real[this.v[q]], h = D[q * 8 + 3]; if (l.n < l.cap) { let vu = true; for (let f = 0; f < 4 && vu; f++) { const N = P[f].normal; vu = N.x * x[q] + N.y * (D[q * 8 + 1] + h * .5) + N.z * z[q] + P[f].constant > -h * .62; } if (vu) { l.at.array[l.n * 3] = q; l.at.array[l.n++ * 3 + 2] = this._sol(q); } continue; } }
            a[n * 2] = q; n++; } }
        e.n = n; this._push(e); for (const o of real) this._push(o); });
    }
    // Tris par casiers de distance, listes chaînées préallouées ; état de chaque arbre : niveau (3 = effacé), niveau d'avant, date, passage
    this.hc = new Int32Array(300); this.nc = new Int32Array(C.length); this.hn = new Int32Array(256); this.nn = new Int32Array(9000); this.ni = new Uint32Array(9000); this.nd = new Float32Array(9000);
    this.lv = new Uint8Array(n); this.pv = new Uint8Array(n); this.t0 = new Float32Array(n); this.tk = new Uint32Array(n); this.tick = 9; this.now = 1;
    this.M = new THREE.Matrix4(); this.F = new THREE.Frustum(); this.lp = new THREE.Vector3(1e9, 0, 0); this.lq = new THREE.Quaternion(); this.lf = this.la = this.lw = this.lb = 0; this.size = new THREE.Vector2(); this.fo = new THREE.Vector3();
  }
  // Cuisson des imposteurs : 8 azimuts x 3 hauteurs par gabarit, couleur d'un côté, normale + neige + occlusion de l'autre (demi-taille)
  _bake(maps, geos) {
    const R = this.renderer, S = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10), id = new THREE.InstancedBufferAttribute(new Float32Array(2), 2);
    const old = R.getRenderTarget(), cc = R.getClearColor(new THREE.Color()).clone(), ca = R.getClearAlpha(), ac = R.autoClear; R.autoClear = false;
    // Chaque gabarit est rendu 4 fois trop grand puis réduit, couleur pondérée par la couverture : silhouettes propres à toute distance
    const SS = 4, big = new THREE.WebGLRenderTarget(AZ * TW * SS, 3 * TH * SS, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { t: { value: big.texture }, o: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false,
      vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `precision highp float; uniform sampler2D t; uniform vec2 o; void main(){ ivec2 k=ivec2(gl_FragCoord.xy-o)*N; vec4 s=vec4(0.); float w=1e-3; for(int j=0;j<N;j++) for(int i=0;i<N;i++){ vec4 c=texelFetch(t,k+ivec2(i,j),0); float a=c.a; s+=vec4(PASS==1?vec3(c.r*c.r,c.gb)*a:c.rgb*a,c.a); w+=a; } s.rgb/=max(w,1e-3); if(PASS==1) s.r=sqrt(s.r); gl_FragColor=vec4(w<.5?BG:s.rgb,s.a/float(N*N)); }` })); quad.frustumCulled = false; const S2 = new THREE.Scene(); S2.add(quad);
    this.rt = [1, 2].map((pass) => {
      const tw = TW / pass, th = TH / pass, rt = new THREE.WebGLRenderTarget(AZ * COLS * tw, ROWS * th, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }); rt.texture.generateMipmaps = false; R.setClearColor(0, 0);
      quad.material.defines = { PASS: pass, N: SS * pass, BG: pass === 1 ? 'vec3(.3,.3,.6)' : 'vec3(.5,.5,.0)' }; quad.material.needsUpdate = true;
      const ms = maps.map((t, i) => new THREE.ShaderMaterial({ defines: { BAKE: pass }, uniforms: { ...propUniforms, uData: { value: null }, uSlope: { value: null }, uMap: { value: t }, uTwig: { value: i }, uTone: { value: new THREE.Vector3() }, uJupe: { value: 0 } }, vertexShader: NEAR_VS, fragmentShader: NEAR_FS, side: THREE.DoubleSide }));
      VARIANTS.forEach(([, , tx, tn], v) => {
        const g = geos[v].clone(), W = this.W[v]; g.setAttribute('aId', id); g.instanceCount = 1; const mesh = new THREE.Mesh(g, ms[tx]); ms[tx].uniforms.uTone.value.set(...(tn || [1, 1, 1])); ms[tx].uniformsNeedUpdate = true; mesh.frustumCulled = false; S.add(mesh); big.viewport.set(0, 0, big.width, big.height); R.setRenderTarget(big); R.clear();
        for (let e = 0; e < 3; e++) for (let a = 0; a < AZ; a++) {
          const el = EL[e], az = a / AZ * Math.PI * 2, hh = (.5 + BAS / 2) * Math.cos(el) + W * Math.sin(el); cam.left = -W; cam.right = W; cam.top = hh; cam.bottom = -hh; cam.updateProjectionMatrix();
          cam.position.set(Math.sin(az) * Math.cos(el) * 4, .5 - BAS / 2 + Math.sin(el) * 4, Math.cos(az) * Math.cos(el) * 4); cam.lookAt(0, .5 - BAS / 2, 0); cam.updateMatrixWorld();
          big.viewport.set(a * TW * SS, e * TH * SS, TW * SS, TH * SS); R.setRenderTarget(big); R.render(S, cam); if (a % 2) R.getContext().flush();   // deux vues par commande : jamais plus de quelques millisecondes d'un coup
        }
        S.remove(mesh); g.dispose(); const ox = (v % COLS) * AZ * tw, oy = (v / COLS | 0) * 3 * th; quad.material.uniforms.o.value.set(ox, oy); rt.viewport.set(ox, oy, AZ * tw, 3 * th); if (v === NV - 1) rt.texture.generateMipmaps = true; R.setRenderTarget(rt); R.render(S2, cam); R.getContext().flush();   // une commande par gabarit
      });
      ms.forEach((m) => m.dispose()); return rt;
    });
    big.dispose(); quad.geometry.dispose(); quad.material.dispose();
    R.setRenderTarget(old); R.setClearColor(cc, ca); R.autoClear = ac;
  }
  // Contexte WebGL perdu : les gabarits sont toujours en mémoire, seuls les imposteurs sont à refaire
  recuire(renderer) { this.renderer = renderer; propUniforms.uShade.value = white; this._bake(this.maps, this.near[0].map((e) => e.g)); const u = this.farMat.uniforms; u.uA.value = this.rt[0].texture; u.uB.value = this.rt[1].texture; this.reset(); }
  reset() { this.lp.x = 1e9; }
  // now : heure de l'image (s) ; focus : ce qui doit rester visible (le skieur)
  update(cam, now, focus) {
    const p = cam.position, d = p.distanceToSquared(this.lp); this.now = propUniforms.uNow.value = now + 1; this.renderer.getDrawingBufferSize(this.size); this.farMat.uniforms.uPx.value = this.size.y / (2 * Math.tan(cam.fov * Math.PI / 360)); this.fo.copy(focus);
    const f = atmosUniforms.uFogY.value.w, b = atmosUniforms.uFogB.value.y, same = Math.abs(f - this.lw) < .5 && Math.abs(b - this.lb) < .02 * this.lb;   // la couche bouge : d'autres arbres sortent des nuages
    if (same && d < .1 && Math.abs(this.lq.dot(cam.quaternion)) > .9996 && Math.abs(cam.fov - this.lf) < 2 && cam.aspect === this.la) return;
    if (d > 64) this.tick += 2;                              // coupe ou reprise : tout prend sa place sans fondu
    this.lp.copy(p); this.lq.copy(cam.quaternion); this.lf = cam.fov; this.la = cam.aspect; this.lw = f; this.lb = b; this._lists(cam);
  }
  // Arbre à effacer : il cache le skieur, ou l'objectif entre dans son houppier. m : marge d'hystérésis
  _hide(q, d, px, py, pz, m) {
    const D = this.D, p = q * 8, h = D[p + 3], v = this.v[q], W = this.W[v] * h * D[p + 7], f = this.fo, y0 = D[p + 1], crown = (t) => (v >= SHRUB ? W : v >= BROAD ? (t < .25 ? .3 : W * .75) : W * Math.pow(clamp(1 - t), .7) + .1);
    const hc = (py - y0) / h; if (hc < 1.15 && d < crown(clamp(hc)) + (v < SHRUB ? 2.6 : .9) + m) return true;
    const cx = f.x - px, cz = f.z - pz, L = Math.hypot(cx, cz) || 1, rx = this.x[q] - px, rz = this.z[q] - pz, t = (rx * cx + rz * cz) / (L * L); if (t < 0 || t > 1 - .5 / L) return false;
    const hy = (py + (f.y - py) * t - y0) / h; return hy < 1.08 && Math.abs(rx * cz - rz * cx) / L < crown(clamp(hy)) * (v >= BROAD ? .6 : .85) + .2 + .4 * t + m;
  }
  // Pavé noyé dans les nuages : épaisseur optique d'au moins 7 (0,1 % visible) jusqu'à son arbre le plus proche du bord. Vaut pour les trois quarts de la forêt vue du sommet
  _noye(c, d, py) {
    const f = atmosUniforms.uFogY.value, F = prim(f, py), e = Math.max(d - c.r, 0), k = py > c.y1 ? (F - prim(f, c.y1)) * Math.max(1, e / (py - c.y0)) : py < c.y0 ? (prim(f, c.y0) - F) * Math.max(1, e / (c.y1 - py)) : 0; return k * atmosUniforms.uFogB.value.y > 7;
  }
  // Neige au pied de l'arbre q : relèvement du sol, négatif là où l'herbe se voit (même bord de plaque que le terrain)
  _sol(q) { const S = this.snow, x = this.x[q], z = this.z[q], f = S.surface(x, z), d = f / .45; return d > .4 || d + (S.detailAt(x, z) - .5) * DETAIL_AMP * clamp(1.6 - d * 2.2, .15, 1) > .07 ? f + 1e-3 : -f; }
  // Feuillus de chaque pavé, rangés du plus lointain au plus proche pour huit directions de regard
  _ranger() {
    let m = 0; for (const c of this.chunks) { c.o = m; m += c.f; } this.nf = m; const O = this.ordre = new Uint32Array(m * 8), { x, z } = this, l = [];
    for (let d = 0; d < 8; d++) { const sx = Math.sin(d * Math.PI / 4), sz = Math.cos(d * Math.PI / 4); for (const c of this.chunks) { l.length = 0; for (let q = c.a + c.n - c.f; q < c.a + c.n; q++) l.push(q); l.sort((a, b) => (x[b] - x[a]) * sx + (z[b] - z[a]) * sz); O.set(l, d * m + c.o); } }
  }
  // Arbre proche dans le champ, avec la marge que demande la rotation tolérée entre deux tris
  _vu(q, d) {
    const p = q * 8, D = this.D, h = D[p + 3], y = D[p + 1], w = (this.W[this.v[q]] * D[p + 7] + .17) * h + .6 + .09 * d, P = this.F.planes; for (let i = 0; i < 4; i++) { const N = P[i].normal; if (N.x * this.x[q] + N.y * (N.y > 0 ? y + h : y - .5) + N.z * this.z[q] + P[i].constant < -w) return false; } return true;
  }
  _pied(q, t) { const f = this.foot; if (f.n >= f.cap) return; const a = f.at.array, o = f.n++ * 3; a[o] = q; a[o + 1] = t; a[o + 2] = this._sol(q); }
  _emit(l, q, t) { if (l === 2 && this.v[q] >= BROAD) { if (this.nt < 5000) { this.tq[this.nt] = q; this.tt[this.nt++] = t; } return; } const e = l === 2 ? this.ring : this.near[l][this.v[q]]; if (e.n < e.cap) { const a = e.at.array, o = e.n++ * e.k; a[o] = q; a[o + 1] = t; a[o + 2] = this._sol(q); } }
  _lists(cam) {
    const P = this.F.setFromProjectionMatrix(this.M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).planes, px = cam.position.x, py = cam.position.y, pz = cam.position.z, C = this.chunks, { hc, nc, hn, nn, ni, nd, x, z, k, lv, pv, t0, tk, now } = this, tick = ++this.tick;
    hc.fill(-1); hn.fill(-1); this.foot.n = 0; let m = 0, nf = 0, nb = 0; this.nt = 0; const fa = this.far.at.array, reach = Math.hypot(this.fo.x - px, this.fo.z - pz) + 6;
    for (let i = 0; i < C.length; i++) { // pavés visibles, marge pour la rotation entre deux tris
      const c = C[i], d = Math.sqrt((c.x - px) ** 2 + (c.y - py) ** 2 + (c.z - pz) ** 2), r = c.r + 2 + d * .07; let ok = true; for (let q = 0; q < 6 && ok; q++) { const n = P[q].normal; ok = n.x * c.x + n.y * c.y + n.z * c.z + P[q].constant > -r; }
      if (ok && !this._noye(c, d, py)) { const b = Math.min(299, d / 5 | 0); nc[i] = hc[b]; hc[b] = i; }
    }
    for (let b = 0; b < 300; b++) for (let i = hc[b]; i >= 0; i = nc[i]) {
      const c = C[i], dx = Math.max(0, Math.abs(c.x - px) - CH / 2), dz = Math.max(0, Math.abs(c.z - pz) - CH / 2), off = Math.hypot(dx, dz) > RP, nu = c.a + c.n - c.f, end = off ? nu : c.a + c.n;
      for (let q = c.a; q < end; q++) { const d = off ? 1e9 : Math.hypot(x[q] - px, z[q] - pz) * k[q]; if (d > RMAX || m >= 9000) { if (off ? b < RF / 5 : m < 9000) this._pied(q, 0); if (q < nu) { fa[nf * 2] = q; nf++; } } else { ni[m] = q; nd[m] = d; const h = Math.min(255, d * 2 | 0); nn[m] = hn[h]; hn[h] = m++; } }
    }
    const fb = this.bois.at.array, O = this.ordre; for (let b = 299; b >= 0; b--) for (let i = hc[b]; i >= 0; i = nc[i]) { // ramures lointaines, du fond vers l'oeil
      const c = C[i]; if (!c.f) continue; const off = Math.hypot(Math.max(0, Math.abs(c.x - px) - CH / 2), Math.max(0, Math.abs(c.z - pz) - CH / 2)) > RP, a = (Math.round(Math.atan2(c.x - px, c.z - pz) / (Math.PI / 4)) + 8 & 7) * this.nf + c.o;
      for (let j = a; j < a + c.f; j++) { const q = O[j]; if (off || Math.hypot(x[q] - px, z[q] - pz) * k[q] > RMAX) { fb[nb * 2] = q; nb++; } }
    }
    for (const l of this.near) for (const e of l) e.n = 0; this.ring.n = 0;
    for (let b = 0; b < 256; b++) for (let i = hn[b]; i >= 0; i = nn[i]) {
      const q = ni[i], d = nd[i], seen = tk[q] === tick - 1, c = seen ? lv[q] : 9, r = d / k[q], ra = this.v[q] > 6 && this.v[q] < 10 ? RC : RA; let l = d < ra ? 0 : d < RB ? 1 : 2;
      if (seen && Math.abs(l - c) === 1 && Math.abs(d - (l + c === 1 ? ra : RB)) < (l + c === 1 ? .8 : 2)) l = c;     // hystérésis
      if (r < reach && this._hide(q, r, px, py, pz, c === 3 ? .5 : 0)) l = 3;
      if (!seen) { lv[q] = l; t0[q] = 0; } else if (l !== c) { pv[q] = c; lv[q] = l; t0[q] = now; } tk[q] = tick;
      const run = t0[q] > 0 && now - t0[q] < DISS, vu = this._vu(q, r); if (l < 3 && vu) this._emit(l, q, run ? t0[q] : 0); if (run && pv[q] < 3 && vu) this._emit(pv[q], q, -t0[q]);
      if (l < 3 || run) this._pied(q, l === 3 ? -t0[q] : run && pv[q] === 3 ? t0[q] : 0);
    }
    this.far.n = nf; this._push(this.far); this.bois.n = nb; this._push(this.bois);
    const ta = this.taillis; ta.n = this.nt; for (let i = 0, j = this.nt - 1; j >= 0; i += 2, j--) { ta.at.array[i] = this.tq[j]; ta.at.array[i + 1] = this.tt[j]; } this._push(ta);
    this._push(this.ring); this._push(this.foot); for (const l of this.near) for (const e of l) this._push(e);
  }
  _push(e) { const vu = e.n > 0; if (e.parts) for (const m of e.parts) { m.geometry.instanceCount = e.n; m.visible = vu; } else { e.g.instanceCount = e.n; e.mesh.visible = vu; } if (!vu) return; e.at.clearUpdateRanges(); e.at.addUpdateRange(0, e.n * e.k); e.at.needsUpdate = true; }
}
export function propClock(clock) {
  if (propUniforms.uShade.value === white) { const t = globalThis.andey?.mods?.terrain?.shade?.texture; if (t) propUniforms.uShade.value = t; } // masque d'ombre du terrain, facultatif
  propUniforms.uHours.value = (clock - CLOCK0) / 3600; propUniforms.uFrz.value.set(freezingLevel(CLOCK0), freezingLevel(clock)); }
