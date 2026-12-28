// Les vraies routes près de la trace : axes de la BD TOPO® de l'IGN (couche troncon_de_route, relevé du 27/12/2026, Licence Ouverte Etalab 2.0), simplifiés à moins d'un mètre.
// La D186A, route de Solaison, dans tout le relief proche : la trace la coupe trois fois aux Nants. La route des Chavannes passe au parking.
// Le relief est réduit à 0,3 mais le skieur est en vraie grandeur : une chaussée de 4 m y fait 4 u, pas 1,2. Elle est donc taillée dans le versant (hf.near), une seule fois, avant que tout le reste ne le lise :
// skieur, arbres, chalets, ombres et image voient le même sol. La neige (enneiger), la pose des maisons (chalets.js) et le dessin (CHAUSSEE, terrain-glsl.js) suivent.
import { E0, N0, NEAR, S, SNOW, toAlt } from '../core/constants.js';
import { clamp, fbm, lerp, smooth } from '../core/noise.js';

const O = [963000, 6553000];   // origine des coordonnées ci-dessous (Lambert-93, m)
// demi : demi-largeur (u)
const ROUTES = [
  { nom: 'D186A', demi: 1.95, L93: [2021, 914, 2017, 900, 2013, 893, 1994, 872, 1989, 863, 1986, 854, 1984, 829, 1982, 821, 1966, 783, 1959, 754, 1958, 731, 1954, 703, 1962, 660, 1958, 621, 1953, 603, 1947, 590, 1937, 574, 1934, 565, 1937, 557, 1942, 553, 1948, 552, 1955,
    553, 1961, 556, 1974, 566, 1978, 572, 1985, 589, 1988, 601, 1992, 608, 2010, 630, 2022, 640, 2036, 648, 2063, 659, 2096, 677, 2101, 681, 2113, 702, 2119, 707, 2129, 713, 2154, 724, 2176, 732, 2209, 738, 2237, 741, 2244, 744, 2249, 747,
    2274, 774, 2324, 806, 2346, 832, 2362, 847, 2372, 854, 2381, 863, 2398, 884, 2418, 902, 2434, 920, 2462, 944, 2480, 966, 2506, 986, 2529, 1024, 2557, 1058, 2566, 1072, 2570, 1079, 2575, 1100, 2579, 1110, 2591, 1128, 2594, 1131, 2601,
    1134, 2624, 1134, 2637, 1142, 2654, 1157, 2684, 1194, 2694, 1204, 2700, 1216, 2702, 1226, 2708, 1236, 2711, 1238, 2715, 1239, 2724, 1238, 2727, 1234, 2727, 1227, 2709, 1155, 2696, 1131, 2681, 1084, 2688, 1056, 2693, 1018, 2696, 1009,
    2699, 1004, 2705, 1001, 2712, 1002, 2715, 1004, 2719, 1009, 2728, 1045, 2745, 1091, 2755, 1105, 2772, 1122, 2791, 1147, 2808, 1185, 2811, 1189, 2821, 1197, 2830, 1201, 2854, 1206, 2868, 1211, 2874, 1214, 2884, 1222, 2889, 1228, 2901,
    1250, 2969, 1323, 2998, 1348, 3055, 1421, 3090, 1456, 3103, 1479, 3127, 1506, 3133, 1515, 3137, 1531, 3148, 1562, 3157, 1581, 3173, 1608, 3182, 1620, 3216, 1657, 3219, 1664, 3219, 1669, 3217, 1674, 3212, 1680, 3189, 1697, 3158, 1728,
    3148, 1736, 3128, 1741, 3103, 1740, 3074, 1745, 3034, 1743, 3009, 1744, 2979, 1748, 2917, 1749, 2882, 1746, 2860, 1742, 2832, 1739, 2815, 1746, 2731, 1770, 2703, 1785, 2630, 1812, 2627, 1815, 2624, 1822, 2622, 1850, 2622, 1869, 2624,
    1880, 2628, 1887, 2636, 1888, 2639, 1886, 2641, 1882, 2646, 1857, 2653, 1848, 2659, 1843, 2667, 1840, 2686, 1840, 2698, 1838, 2718, 1829, 2756, 1808, 2762, 1807, 2767, 1812, 2765, 1818, 2741, 1833, 2723, 1849, 2701, 1858, 2696, 1862,
    2693, 1870, 2694, 1888, 2698, 1907, 2706, 1934, 2734, 2004, 2747, 2044, 2754, 2061, 2777, 2100, 2795, 2150, 2804, 2165, 2836, 2209, 2844, 2225, 2846, 2239, 2847, 2276, 2850, 2304, 2856, 2332, 2871, 2388, 2889, 2476, 2886, 2491, 2871,
    2515, 2856, 2535, 2851, 2600, 2855, 2619, 2874, 2661, 2893, 2697, 2896, 2706, 2895, 2714, 2889, 2724, 2880, 2746, 2878, 2762, 2879, 2774, 2883, 2792, 2896, 2826, 2932, 2886, 2945, 2915, 2968, 2978, 2979, 3018, 2985, 3034, 3003, 3065,
    3012, 3075, 3021, 3082, 3030, 3086, 3059, 3092, 3117, 3124, 3131, 3128, 3154, 3131, 3181, 3132, 3190, 3130, 3197, 3125, 3200, 3117, 3200, 3109, 3198, 3103, 3177, 3086, 3151, 3075, 3133, 3063, 3116, 3050, 3103, 3037, 3099, 3028, 3097,
    3016, 3099, 3007, 3107, 2990, 3109, 2980, 3110, 2971, 3109, 2956, 3106, 2944, 3102, 2936, 3072, 2900, 3061, 2880, 3061, 2872, 3063, 2865, 3097, 2816, 3103, 2797, 3109, 2757, 3113, 2743, 3121, 2733, 3136, 2721, 3144, 2705, 3146, 2696,
    3152, 2681, 3173, 2656, 3203, 2602, 3213, 2572, 3227, 2550, 3242, 2514, 3249, 2493, 3256, 2481, 3262, 2476, 3267, 2475, 3271, 2478, 3274, 2483, 3290, 2521, 3288, 2541, 3289, 2549, 3300, 2568, 3302, 2575, 3298, 2589, 3282, 2611, 3274,
    2626, 3256, 2669, 3254, 2680, 3261, 2740, 3264, 2746, 3268, 2749, 3278, 2746, 3286, 2735, 3295, 2726, 3332, 2698, 3339, 2695] },
  { nom: 'D186A', demi: 1.95, L93: [2020, 926, 2006, 946, 1984, 965, 1972, 972, 1953, 978, 1927, 980, 1907, 986] },
  { nom: 'route des Chavannes', demi: 1.75, L93: [3241, 2418, 3244, 2400, 3263, 2368, 3269, 2350, 3273, 2331, 3288, 2301, 3285, 2280, 3286, 2271, 3290, 2255, 3298, 2234, 3306, 2227, 3319, 2225, 3324, 2228, 3330, 2236, 3333, 2248, 3333, 2259, 3335, 2266, 3349, 2284, 3359, 2293, 3365,
    2306, 3373, 2317, 3378, 2320, 3390, 2323, 3427, 2329, 3449, 2327, 3459, 2324] },
];
// Un seul endroit où l'axe s'écarte du vrai, de 12 m réels au plus : la maison des Nants, entre la route et la trace, est plus grande que sa place réduite. La chaussée passe 3,5 u plus au nord derrière elle, à sa vraie altitude, et le lacet du dessous s'écarte un peu. Point vrai -> point du jeu
const ECART = { '2653,1848': [2655, 1853.5], '2659,1843': [2661, 1852], '2667,1840': [2669, 1851.5], '2686,1840': [2685, 1851], '2698,1838': [2698, 1841], '2701,1858': [2702.5, 1861], '2696,1862': [2697.5, 1866] };
const PAS = .5, TALUS = 5.6, LOIN = 2.5, CASE = 4, PENTE = .78;   // écart entre deux points de l'axe ; largeur du talus au-delà du bord ; la carte s'arrête à LOIN demi-largeurs de l'axe ; talus le plus raide, 38 degrés : au-delà de 44 les peaux décrochent

export class Chaussee {
  constructor(w, trace) {
    this.hf = w.hf; this.trace = trace.map(([E, N]) => [(E - E0) * S, -(N - N0) * S]); this.P = []; this.g = new Map(); const X = -NEAR.x0 - 4, Z = -NEAR.z0 - 4;
    for (const { demi, L93 } of ROUTES) {
      let L = []; const X4 = ([E, N]) => [(E + O[0] - E0) * S, -(N + O[1] - N0) * S]; for (let i = 0; i < L93.length; i += 2) { const v = [L93[i], L93[i + 1]]; L.push([...X4(ECART[v] || v), ...X4(v)]); }   // place dans le jeu, vraie place
      for (let k = 0; k < 2; k++) L = [L[0], ...L.slice(1).flatMap((b, i) => { const a = L[i]; return [a.map((v, k) => v * .75 + b[k] * .25), a.map((v, k) => v * .25 + b[k] * .75)]; }), L.at(-1)];   // angles arrondis
      const Q = []; let r = 0; for (let i = 1; i < L.length; i++) { const [ax, az] = L[i - 1], [bx, bz] = L[i], l = Math.hypot(bx - ax, bz - az); for (; r < l; r += PAS) Q.push(L[i - 1].map((v, k) => v + (L[i][k] - v) * r / l)); r -= l; }
      const y = Q.map((q) => w.hf.height(q[2], q[3])); Q.forEach(([x, z], i) => { // profil en long lissé sur 6 u
        if (Math.abs(x) > X || Math.abs(z) > Z) return; let h = 0, n = 0; for (let j = Math.max(0, i - 14); j <= Math.min(Q.length - 1, i + 14); j++) { const p = Math.exp(-(((j - i) * PAS / 3) ** 2)); h += y[j] * p; n += p; }
        const A = Q[Math.max(0, i - 2)], B = Q[Math.min(Q.length - 1, i + 2)], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, o = { x, z, y: h / n, demi, tx: (B[0] - A[0]) / l, tz: (B[1] - A[1]) / l, k: smooth(0, 14, Math.min(X - Math.abs(x), Z - Math.abs(z))) }, c = Math.floor(x / CASE) * 4096 + Math.floor(z / CASE); (this.g.get(c) || this.g.set(c, []).get(c)).push(o); this.P.push(o); });
    }
    this.pres = new Set(); for (const c of this.g.keys()) for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) this.pres.add(c + u * 4096 + v);
    this._tailler(w);
  }
  // La chaussée la plus proche, à moins de 8 u : e = distance à son bord (négative dessus), sinon null
  proche(x, z) {
    const a = Math.floor(x / CASE), b = Math.floor(z / CASE); if (!this.pres.has(a * 4096 + b)) return null; let m = null, e = 9; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of this.g.get((a + i) * 4096 + b + j) || []) { const d = Math.hypot(p.x - x, p.z - z) - p.demi; if (d < e) { e = d; m = p; } }
    return m && e < 8 ? { e, p: m } : null;
  }
  sur(x, z, r = 0) { const q = this.proche(x, z); return !!q && q.e < r; }   // à moins de r du bord
  dTrace(x, z) { let m = 1e9; const T = this.trace; for (let i = 1; i < T.length; i++) { const ax = T[i - 1][0], az = T[i - 1][1], ux = T[i][0] - ax, uz = T[i][1] - az, t = clamp(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)); m = Math.min(m, (x - ax - ux * t) ** 2 + (z - az - uz * t) ** 2); } return Math.sqrt(m); }
  // Le bourrelet du chasse-neige : hauteur (u) à e du bord. Irrégulier, mince en bas de la vallée, tassé là où la trace passe, absent du parking
  bourrelet(x, z, e, alt) {
    if (e < -.35 || e > 2.6) return 0; const n = fbm(x / 3.4, z / 3.4, 3, 211), c = .62 + .5 * n, l = e < c ? .46 : .72;
    return (.20 + .62 * fbm(x / 2.1 + 7, z / 2.1, 3, 213)) * lerp(.5, .85, smooth(1040, 1220, alt)) * Math.exp(-(((e - c) / l) ** 2)) * lerp(.10, 1, smooth(2, 5.5, this.dTrace(x, z))) * smooth(7, 12, Math.hypot(x - this.trace[0][0] - 5.6, z - this.trace[0][1]));
  }
  _tailler(w) {
    const { a, w: W, h: H, cell, x0, z0 } = w.hf.near, raide = (k) => Math.hypot(a[k + 1] - a[k - 1], a[k + W] - a[k - W]) / (2 * cell), pris = new Uint8Array(W * H), K = [], M = []; let V = [];
    for (const p of this.P) { const r = p.demi + TALUS, n = Math.ceil(r / cell), i0 = Math.round((p.x - x0) / cell - .5), j0 = Math.round((p.z - z0) / cell - .5); for (let j = Math.max(2, j0 - n); j <= Math.min(H - 3, j0 + n); j++) for (let i = Math.max(2, i0 - n); i <= Math.min(W - 3, i0 + n); i++) { const k = j * W + i; if (!pris[k] && (x0 + (i + .5) * cell - p.x) ** 2 + (z0 + (j + .5) * cell - p.z) ** 2 <= r * r) { pris[k] = 1; K.push(k); } } }
    for (const k of K) { // hauteur visée : celle de l'axe, moyenne des points voisins pesée par leur proximité, si bien que deux lacets serrés se raccordent sans marche
      const x = x0 + (k % W + .5) * cell, z = z0 + ((k / W | 0) + .5) * cell, i = Math.floor(x / CASE), j = Math.floor(z / CASE); let e = 9, y = 0, n = 0, f = 0; for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) { const L = this.g.get((i + u) * 4096 + j + v); if (L) for (const p of L) { const q = (p.x - x) ** 2 + (p.z - z) ** 2, c = q + .12, g = 1 / (c * c * c); e = Math.min(e, Math.sqrt(q) - p.demi); y += p.y * g; f += p.k * g; n += g; } }
      const d = this.dTrace(x, z); V.push(lerp(a[k], y / n, .8 * lerp(.62, 1, smooth(1.5, 5, d)) * smooth(TALUS, -.1, e) * f / n) + this.bourrelet(x, z, e, toAlt(a[k])) * f / n); M.push(lerp(.6, Math.max(PENTE, raide(k)), smooth(4, 10, d)));
    }
    K.forEach((k, i) => { a[k] = V[i]; });
    for (let t = 0; t < 90; t++) { const D = []; V = []; for (let i = 0; i < K.length; i++) { const k = K[i]; if (raide(k) > M[i]) { D.push(k); V.push(a[k] * .4 + (a[k - 1] + a[k + 1] + a[k - W] + a[k + W]) * .15); } } if (!D.length) break; D.forEach((k, i) => { a[k] = V[i]; }); }   // aucun talus plus raide que PENTE, ou que le versant d'avant ; 31 degrés là où la trace passe
    const { w: w2, h: h2, cell: c2, x0: X0, z0: Z0 } = SNOW; for (const p of this.P) { const r = p.demi + .9, n = Math.ceil(r / c2), i0 = Math.floor((p.x - X0) / c2), j0 = Math.floor((p.z - Z0) / c2); for (let j = Math.max(0, j0 - n); j <= Math.min(h2 - 1, j0 + n); j++) for (let i = Math.max(0, i0 - n); i <= Math.min(w2 - 1, i0 + n); i++) if ((X0 + (i + .5) * c2 - p.x) ** 2 + (Z0 + (j + .5) * c2 - p.z) ** 2 < r * r) { const k = j * w2 + i; w.canopyMap[k] = 0; if (w.stat) w.stat[k * 4] = w.stat[k * 4 + 1] = 0; } }   // ni arbre, ni caillou, ni eau
  }
  // Neige de la route, à la fin de Snow._initial : pellicule damée sur la chaussée, plus épaisse au passage de la trace, mottes sur les bourrelets. sn.route : 1 sur la chaussée ; texB.a : distance à l'axe, lue par le shader ; son dernier bit dit de quel côté, sans quoi l'interpolation écrase l'axe entre deux cases
  enneiger(sn) {
    const { w: W, h: H, cell: C, x0, z0 } = SNOW, r = sn.route = new Float32Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = x0 + (i + .5) * C, z = z0 + (j + .5) * C, q = this.proche(x, z); if (!q || q.e > 4) continue; const k = j * W + i, { e, p } = q, dx = x - p.x, dz = z - p.z, c = dx * p.tz - dz * p.tx, t = Math.abs(dx * p.tx + dz * p.tz) < PAS ? Math.abs(c) / p.demi : 1 + e / p.demi, n = fbm(x / 4, z / 4, 2, 217), pas = smooth(3.2, 1.4, this.dTrace(x, z)), dessus = smooth(.55, -.35, e) * p.k;
      r[k] = dessus; { const v = Math.round(127 * clamp(1 - t / LOIN) * p.k); sn.texB[k * 4 + 3] = v && 2 * v + (c > 0); } const bas = smooth(1040, 1160, this.hf ? toAlt(p.y) : 1200);
      sn.depth[k] = lerp(Math.max(sn.depth[k], lerp(.10, .62, bas) * smooth(3, 1.2, e) * (.7 + .6 * n)), lerp(.15, .28, pas), dessus); sn.wet[k] = lerp(sn.wet[k], .30, dessus); sn.crust[k] = lerp(sn.crust[k], .56, dessus); sn.wind[k] *= 1 - dessus; sn.track[k] = Math.max(sn.track[k], .7 * dessus);
      sn.debris[k] = Math.max(sn.debris[k], .36 * smooth(-.2, .3, e) * smooth(2.1, 1.3, e) * smooth(.36, .5, n));
    }
  }
}
// Part de goudron nu sous un point (0 à 1) d'après la neige qui reste : la même dans le jeu et à l'écran
export const nu = (route, d) => route * smooth(.38, .16, d);

// Dessin, dans pres() : a = texB.a, d = épaisseur, dn = les quatre bruits. Deux ornières de goudron mouillé, neige tassée et sale entre elles et sur les bords, bavures de fonte
export const CHAUSSEE = /* glsl */`
float axe(ivec2 q){ float b=floor(texelFetch(tSnowB,q,0).a*255.+.5), s=mod(b,2.); return (1.-(b-s)/254.)*(s>.5?${LOIN}:-${LOIN}); }      // distance signée, en demi-largeurs
// Fondue dans le sol nu tassé (sol) et dans la part de neige (cover), avant le calcul de la neige : rien de plus à garder en vie, donc rien à payer là où il n'y a pas de route. La neige tassée garde
// une part du relief de la neige, sa teinte est corrigée d'autant (S : neige moyenne) ; sous le goudron nu cover tombe à zéro et la neige n'est pas calculée du tout
void chaussee(vec2 p, float a, float d, vec4 dn, inout uvec3 sol, inout float cover){
  float t=(1.-a)*${LOIN}; if(t<1.1){ vec2 u=(p-NEAR_O)/${SNOW.cell.toFixed(4)}-.5; ivec2 i=ivec2(floor(u)); u=fract(u); t=abs(mix(mix(axe(i),axe(i+ivec2(1,0)),u.x),mix(axe(i+ivec2(0,1)),axe(i+ivec2(1,1)),u.x),u.y)); }
  float k=clamp(FP*.6,.02,.5), q=t+.10*dn.w+.09*dn.z, m=smoothstep(1.07+k,.95-k,q), pr=smoothstep(2.05,1.05,q)*(1.-m)*clamp(.55+1.1*dn.z+.9*dn.w,0.,1.), o=0., c=0., g=smoothstep(.38,.16,d); if(m+pr<=0.) return;      // pr : projections sur le bourrelet
  vec3 T=vec3(0.); if(m>0.){ float l=mt(0.,vec2(t*3.1,.09*(p.x+p.y)),2.7,vec2(1.,0.),1.).z, e=abs(t-.40-.05*dn.y)+.10*dn.w+.07*l;      // l : filets dans le sens de la marche ; r : cordon de neige entre les roues
    o=smoothstep(.27+k,.13-k,e-.10*(g-.6)); float b=smoothstep(.62,.95,t+.12*dn.z)*.9, r=smoothstep(.30,.12,t+.10*dn.w+.05*l); c=clamp(o+(1.-o)*smoothstep(.34,.56,.42*g+.55*dn.z+.55*l+.7*(dn.x-.5)-.42*b-.34*r-.10),0.,1.)*g;      // c : goudron nu
    vec3 n=mix(vec3(.70,.715,.735),vec3(.40,.385,.365),clamp(.45+.8*dn.z+.7*l+.5*o,0.,1.)*.85), h=vec3(.050,.052,.057)*(.75+.5*dn.x);      // neige tassée et grise ; goudron mouillé
    h=mix(h,vec3(.34,.345,.35),smoothstep(.55,.95,dn.x+.35*l+.2*dn.w)*.35); T=mix(n,h,c); }
  const vec3 S=vec3(.835,.85,.873); vec4 A=detasse(sol.x), B=detasse(sol.z); vec3 f=1.-vec3(.20,.225,.26)*pr; float v=1.-m, nu=(1.-cover)*v, c1=cover*(v*(1.-.26*pr)+m*max(min(.55-.6*c,1.12*T.b-.07),0.)), i=1./max(1.-c1,1e-3);
  sol=uvec3(tasse(vec4(sqrt(max(((cover*v*f-c1)*S+nu*f*A.rgb*A.rgb+m*T)*i,0.)),((cover*v-c1)*.6+nu*A.a+m*mix(.62,.30,c))*i)),packHalf2x16(unpackHalf2x16(sol.y)*nu*i),
    tasse(vec4((B.x-.5)*nu*i+.5,(nu*B.y+m*.10*(1.-c)*o)*i,(nu*B.z+m*.6*mix(.02,.30,c*(.5+.5*o)))*i,(nu*B.w+m*8.*mix(.012,.05,c))*i))); cover=c1; }`;
