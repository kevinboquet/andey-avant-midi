// Ce que le cadreur sait du monde : la piste du skieur lissée (l'avenir est connu, la caméra n'est donc jamais en retard),
// les obstacles, le brouillard, et ce qu'on voit dans un cadre.
import { CLOUD, toAlt, toY } from '../core/constants.js';
import { angDiff, clamp, smooth } from '../core/noise.js';
import { sunDir } from '../sim/snow.js';
import { mur } from '../render/camera.js';
import { CLK, NT, PH, T, TETE } from './journal.js';

export const BANDE = 2.39, PAS = .1;                                            // format de l'image ; la piste est à 10 points par seconde
export const dir = (a) => [Math.sin(a), -Math.cos(a)];
const gauss = (a, s) => { // lissage gaussien, bords prolongés
  const n = a.length, r = Math.ceil(s * 2.6), w = Float32Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-.5 * ((i - r) / s) ** 2)), k = 1 / w.reduce((x, y) => x + y, 0), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (let q = -r; q <= r; q++) v += a[i + q < 0 ? 0 : i + q >= n ? n - 1 : i + q] * w[q + r]; o[i] = v * k; } return o;
};

export class Piste {
  constructor(j, world) {
    this.fin = j.fin; const n = this.n = Math.max(2, Math.floor(j.fin / PAS) + 1), f = ['x', 'y', 'z', 'speed', 'lean', 'brake', 'airborne', 'type', 'actionT'], c = f.map((k) => j.cles[0].indexOf(k)), ca = j.cles[0].indexOf('action'), cm = j.cles[0].indexOf('mode'), o = this;
    for (const k of [...f, 'ph', 'nt', 'clk', 'px', 'pz', 'pi']) o[k] = new Float32Array(n); o.action = new Array(n); o.mode = new Array(n); const cx = j.cles[1].indexOf('x'), cz = j.cles[1].indexOf('z'); let i = 0;
    for (let k = 0; k < n; k++) {
      const t = k * PAS; while (i < j.n - 2 && j.temps(i + 1) <= t) i++; const A = j.ligne(i), a = j.o, B = j.ligne(Math.min(i + 1, j.n - 1)), b = j.o, u = clamp((t - A[a + T]) / Math.max(1e-4, B[b + T] - A[a + T]));
      f.forEach((q, m) => { const p = A[a + TETE + c[m]], r = B[b + TETE + c[m]]; o[q][k] = q === 'airborne' ? (j.lire(p) ? 1 : 0) : p < 9e29 && r < 9e29 ? p + (r - p) * u : 0; }); o.ph[k] = A[a + PH]; o.nt[k] = A[a + NT]; o.clk[k] = A[a + CLK]; o.action[k] = j.lire(A[a + TETE + ca]); o.mode[k] = j.lire(A[a + TETE + cm]);
      if (cx >= 0 && A[a + 5]) { o.pi[k] = 1; o.px[k] = A[a + TETE + 96 + cx]; o.pz[k] = A[a + TETE + 96 + cz]; }
    }
    this.alt = this.y.map(toAlt); this.net = { x: gauss(this.x, 3), y: gauss(this.y, 3), z: gauss(this.z, 3) }; this.doux = { x: gauss(this.x, 14), y: gauss(this.y, 14), z: gauss(this.z, 14) };
    // Cap de déplacement, déroulé puis lissé ; à l'arrêt il garde le dernier
    const h = new Float32Array(n); let g = 0; for (let k = 0; k < n; k++) { const a = Math.max(0, k - 5), b = Math.min(n - 1, k + 5), dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a]; if (Math.hypot(dx, dz) > .6) { const q = Math.atan2(dx, -dz); g = k ? g + angDiff(q, g) : q; } h[k] = g; } this.cap = gauss(h, 14); this.capNet = gauss(h, 5); void world;
  }
  k(t) { return clamp(Math.round(t / PAS), 0, this.n - 1); }
  lit(a, t) { const f = clamp(t / PAS, 0, this.n - 1.001), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); }
  point(o, q, t) { o[0] = this.lit(q.x, t); o[1] = this.lit(q.y, t) + 1; o[2] = this.lit(q.z, t); return o; }   // au niveau de la poitrine
}

const CASE = 6, B0 = toY(CLOUD.base), B1 = toY(CLOUD.dense0), B2 = toY(CLOUD.dense1), B3 = toY(CLOUD.top);
export const MER = B3, SEUIL = B3 - 6.5, nappe = (y) => (y > SEUIL ? B3 - 5 : B3);   // la percée (atmosphere.js) : l'oeil passé ce seuil, la nappe se tasse sous lui
export class Scene {
  constructor(world, props, snow) { this.n = snow;
    this.w = world; this.hf = world.hf; const g = this.hf.near, t = world.trees, n = t.length; this.x0 = g.x0; this.z0 = g.z0; this.W = Math.ceil(g.w * g.cell / CASE); this.H = Math.ceil(g.h * g.cell / CASE);
    // Cailloux, buissons et bois mort : ce que le décor a semé, s'il le dit
    const ob = []; for (const s of props?.scatters || []) for (const e of s.it || []) if (e.s > .2 && Number.isFinite(e.x + e.y + e.z)) ob.push(e); for (const p of [...(world.poles || []), world.holePole]) if (p) ob.push({ x: p.x, y: p.y + .9, z: p.z, s: .5 }); const pose = (o, L) => { const c = Math.cos(o.cap), s = Math.sin(o.cap); for (const [a, h, b, q] of L) ob.push({ x: o.x + s * a + c * b, y: o.y + h, z: o.z - c * a + s * b, s: q }); };   // a devant elle, b à sa droite, h au-dessus du sol
    this.vierge = world.vierge; pose(world.vierge, [[0, .3, 0, 1.5], [0, 1, 0, 1.2], [-1, .4, -.4, 1], [0, 1.9, 0, .65], [0, 2.4, 0, .5], [.1, 2.8, 0, .45], [0, 3.2, 0, .35]]); pose(world.croix, [[0, .4, 0, .15], [0, .9, 0, .15], [0, 1.5, 0, .3], [0, 1.5, .4, .15], [0, 1.5, -.4, .15], [0, 2.1, 0, .15]]);   // la Vierge sur son socle, la croix de fer
    this.auto = props?.carAt || null; const sg = props?.signAt; if (sg) for (const e of [-1.2, 0, 1.2]) ob.push({ x: sg.x + Math.cos(sg.yaw) * e, y: sg.y, z: sg.z - Math.sin(sg.yaw) * e, s: 1.7 }); if (this.auto) for (const e of [-1.4, 0, 1.4]) ob.push({ x: this.auto.x + Math.cos(this.auto.yaw) * e, y: this.auto.y + .6, z: this.auto.z - Math.sin(this.auto.yaw) * e, s: 1.1, auto: true }); this.ob = ob;
    const range = (l) => { const c = new Uint32Array(this.W * this.H + 1), id = new Uint32Array(l.length), k = (e) => clamp((e.z - this.z0) / CASE | 0, 0, this.H - 1) * this.W + clamp((e.x - this.x0) / CASE | 0, 0, this.W - 1); for (const e of l) c[k(e) + 1]++; for (let i = 1; i < c.length; i++) c[i] += c[i - 1]; const p = c.slice(); l.forEach((e, i) => { id[p[k(e)]++] = i; }); return { c, id }; };
    this.arbres = range(t); this.objets = range(ob);
    // Ce que dessine trees.js : hauteur tirée au sort, et en altitude une part des petits feuillus sont de jeunes sapins, opaques
    this.ha = Float32Array.from(t, (e) => { const s = this.sapin(e); return e.h * (.74 + .56 * ((e.seed * 311) % 1) ** 1.4) * (e.conifer || !s ? 1 : 1.05); }); this.plein = Uint8Array.from(t, (e) => (this.sapin(e) ? 1 : 0)); void n;
    let b = -1, bi = 0; const F = this.hf.far; for (let i = 0; i < F.a.length; i++) if (F.a[i] > b) { b = F.a[i]; bi = i; } this.blanc = [F.x0 + (bi % F.w + .5) * F.cell, b, F.z0 + ((bi / F.w | 0) + .5) * F.cell]; this.s = {};
  }
  sapin(e) { return e.conifer || e.h < 2.9 && (e.seed * 977) % 1 < .4 * smooth(1300, 1420, toAlt(e.y)); }
  sol(x, z) { const h = this.hf.height(x, z), n = this.n ? this.n.surface(x, z) : 0; return h + (n > .3 ? n : .3); }   // la neige est celle de la fin de partie, à peu de chose près
  // Opacité de la végétation en un point ; m : marge ajoutée au rayon du houppier
  bois(x, y, z, m = 0) {
    const G = this.arbres, a = clamp((x - this.x0) / CASE | 0, 0, this.W - 1), b = clamp((z - this.z0) / CASE | 0, 0, this.H - 1), T_ = this.w.trees; let o = 0;
    for (let j = Math.max(0, b - 1); j <= Math.min(this.H - 1, b + 1); j++) for (let i = Math.max(0, a - 1); i <= Math.min(this.W - 1, a + 1); i++) for (let q = G.c[j * this.W + i], e = G.c[j * this.W + i + 1]; q < e; q++) {
      const k = G.id[q], t = T_[k], h = this.ha[k], s = this.plein[k], r = (y - t.y) / h; if (r > 1.03 + m / h || r < -.1) continue; const d = (x - t.x) ** 2 + (z - t.z) ** 2, R = (s ? (r < .06 ? .2 : h * .19 * (1.02 - r) + .15) : r < .25 ? .22 : h * .24) + m; if (d < R * R) o += s || r < .25 ? 1 : .4; }
    return o;
  }
  // Objets du décor dont la boule (rayon s x f + m) contient le point
  objet(x, y, z, f, m, sans) {
    const G = this.objets, a = clamp((x - this.x0) / CASE | 0, 1, this.W - 2), b = clamp((z - this.z0) / CASE | 0, 1, this.H - 2);
    for (let j = b - 1; j <= b + 1; j++) for (let i = a - 1; i <= a + 1; i++) for (let q = G.c[j * this.W + i], e = G.c[j * this.W + i + 1]; q < e; q++) { const o = this.ob[G.id[q]], r = o.s * f + m; if (sans && o.auto) continue; if ((x - o.x) ** 2 + (y - o.y) ** 2 + (z - o.z) ** 2 < r * r) return true; } return false;
  }
  maison(x, y, z, m) { const o = this.w.chaletNear?.(x, z, 3); return !!o && mur(o, x, y, z, x, y, z, m) === 0; }   // murs ou toit d'un chalet à moins de m
  dedans(x, y, z) { return this.bois(x, y, z, 1.1) > 0 || this.objet(x, y, z, 1.2, .55) || this.maison(x, y, z, 1.6); }          // l'oeil touche-t-il quelque chose ?
  // Rien entre l'oeil et le skieur ? 1 = net, 0 = caché. Les arbres ne font que 12 m : on ne les cherche que près du sol
  libre(C, S, sans) {   // sans : la voiture ne se cache pas elle-même
    const dx = S[0] - C[0], dy = S[1] - C[1], dz = S[2] - C[2], L = Math.hypot(dx, dy, dz), n = clamp(Math.ceil(L / .3), 8, 900), e = L / n; let o = 0, g = 0;
    for (let i = n - 1; i > 0; i--) { const t = i / n; if ((1 - t) * L < .45) continue; if (t * L < .3) break; const x = C[0] + dx * t, y = C[1] + dy * t, z = C[2] + dz * t; if (i % 5 === 0 || !g) { g = this.sol(x, z); if (y < g - .05) return 0; } if (y - g > 12.5) continue; if (i % 2 && this.maison(x, y, z, .15)) return 0; o += this.bois(x, y, z) * e * 1.7; if (y - g < 4 && this.objet(x, y, z, .8, 0, sans)) o += e * .7; if (o >= 1) return 0; } return 1 - o * .6;
  }
  // Part de la voiture qu'on voit : ses deux bouts, en bas et au toit
  voiture(C, yaw, pitch, tH) {
    const A = this.auto; let v = 0; for (const e of [-1.5, 1.5]) for (const h of [.1, 1]) { const S = [A.x + Math.cos(A.yaw) * e, A.y + h, A.z - Math.sin(A.yaw) * e], q = this.projeter(C[0], C[1], C[2], yaw, pitch, tH, S); if (q.f > 3 && Math.abs(q.x) < .92 && Math.abs(q.y) < .86 && this.libre(C, S, true) > .6) v += .25; } return v;
  }
  // Un piquet, ou le papi, passe-t-il devant lui ? P : ceux des environs ; l : demi-largeur
  barre(P, C, S, l = .42) { const dx = S[0] - C[0], dz = S[2] - C[2], d = Math.hypot(dx, dz); for (const p of P) { const a = ((p.x - C[0]) * dx + (p.z - C[2]) * dz) / d; if (a < .5 || a > d - .2) continue; if (Math.abs((p.x - C[0]) * dz - (p.z - C[2]) * dx) / a > l) continue; const y = C[1] + (S[1] - C[1]) * a / d - p.y; if (y > -.6 && y < 2.3) return true; } return false; }
  // Le skieur se détache-t-il de ce qu'il y a derrière lui ? 1 = neige, nuages ou ciel, 0 = sapins
  fond(C, S) { const dx = S[0] - C[0], dy = S[1] - C[1], dz = S[2] - C[2], k = 1 / Math.hypot(dx, dy, dz); let o = 0; for (let d = 1.2; d < 70; d += .5 + d * .03) { const x = S[0] + dx * k * d, y = S[1] + dy * k * d, z = S[2] + dz * k * d; if (y < this.sol(x, z)) break; o += this.bois(x, y, z); if (o > 1) return 0; } return 1 - o; }
  // Transparence du brouillard, même calcul que le ciel (atmosphere.js). clair : éclaircie 0..1
  brume(C, S, clair = 0) {
    const B3 = nappe(C[1]), B = .14 * (1 - .8 * clair), F = (y) => { const a = clamp(y, B0, B1) - B0, b = clamp(y, B1, B2) - B1, c = clamp(y, B2, B3) - B2; return B * (a * a / (2 * (B1 - B0)) + b + c - c * c / (2 * (B3 - B2))); }, d = Math.hypot(S[0] - C[0], S[1] - C[1], S[2] - C[2]);
    const a = C[1], b = Math.abs(S[1] - a) < .1 ? a + .1 : S[1]; return Math.exp(-Math.abs(F(b) - F(a)) / Math.abs(b - a) * d);
  }
  soleil(clock) { const s = sunDir(clock, this.s); return { cap: Math.atan2(s.x, -s.z), haut: Math.asin(s.y) }; }
  // Le skieur est-il au soleil ? 0 = dans l'ombre du relief ou des arbres
  jour(S, clock) { const s = sunDir(clock, this.s), k = 1 / Math.hypot(s.x, s.y, s.z); let o = 0; if (s.y < .02) return 0; for (let d = 1; d < 420; d += .8 + d * .05) { const x = S[0] + s.x * k * d, y = S[1] + s.y * k * d, z = S[2] + s.z * k * d; if (this.hf.height(x, z) > y) return 0; if (d < 45 && (o += this.bois(x, y, z)) >= 1) return .15; } return 1 - o * .6; }
  // Ce que montre un cadre (la nappe est transparente à moins de 60 u : la pente s'y voit) : parts de ciel, de mer de nuages, de montagnes lointaines, de neige proche, de forêt
  regard(x, y, z, yaw, pitch, tH) {
    const B3 = nappe(y), tV = tH / BANDE, cp = Math.cos(pitch), sp = Math.sin(pitch), [sx, sz] = dir(yaw), o = { ciel: 0, mer: 0, loin: 0, proche: 0, foret: 0, blanc: 0 }, NX = 9, NY = 5, k = 1 / (NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const u = ((i + .5) / NX * 2 - 1) * tH, v = ((j + .5) / NY * 2 - 1) * tV, f = cp - sp * v, dx = sx * f - sz * u, dz = sz * f + sx * u, dy = sp + cp * v, l = 1 / Math.hypot(dx, dy, dz); let t = 1.5, r = 'ciel';
      for (; t < 27000; t *= 1.3) { const X = x + dx * l * t, Y = y + dy * l * t, Z = z + dz * l * t; if (y > B3 && Y < B3 && t > 60) { r = this.hf.height(X, Z) > Y ? (t < 400 ? 'proche' : 'loin') : 'mer'; break; } if (y < B0 && Y > B1) break; if (this.hf.height(X, Z) > Y) { r = t > 900 ? 'loin' : this.w.canopy(X, Z) > 1.5 ? 'foret' : 'proche'; break; } if (dy > .35 && t > 3000) break; }
      o[r] += k;
    }
    const M = this.blanc, p = this.projeter(x, y, z, yaw, pitch, tH, M); o.blanc = y > B3 && p.f > 0 && Math.abs(p.x) < .92 && Math.abs(p.y) < .95 ? 1 : 0; return o;
  }
  // Part du cadre bouchée par des branches ou un piquet tout proches
  bouche(x, y, z, yaw, pitch, tH) {
    if (y - this.sol(x, z) > 14) return 0; const cp = Math.cos(pitch), sp = Math.sin(pitch), [sx, sz] = dir(yaw); let n = 0;
    for (let j = -1; j < 2; j++) for (let i = -2; i < 3; i++) { const u = i * .42 * tH, v = j * .7 * tH / BANDE, f = cp - sp * v, dx = sx * f - sz * u, dz = sz * f + sx * u, dy = sp + cp * v; for (let t = 1.2; t < 13; t *= 1.22) { const X = x + dx * t, Y = y + dy * t, Z = z + dz * t; if (this.bois(X, Y, Z, .2) >= 1) { n++; break; } if (this.maison(X, Y, Z, .1)) { n += t < 6 ? 1.5 : .8; break; } if (t < 7 && this.objet(X, Y, Z, .8, .1)) { n += 1.5; break; } } } return n / 15;
  }
  // Chalets qu'on voit en entier dans un cadre, à une distance où l'on reconnaît une maison ; 1 : deux ou trois
  maisons(x, y, z, yaw, pitch, tH) {
    let v = 0; for (const o of this.w.chalets || []) { const d = Math.hypot(o.x - x, o.z - z); if (d < 12 || d > 95) continue; const p = this.projeter(x, y, z, yaw, pitch, tH, [o.x, o.y + o.h * .6, o.z]); if (p.f < 8 || Math.abs(p.x) > .85 || Math.abs(p.y) > .8) continue;
      const q = (d - o.a - .8) / d; let b = 0; for (let t = .1; t < q && b < 1; t += .05) { const X = x + (o.x - x) * t, Y = y + (o.y + o.h * .8 - y) * t, Z = z + (o.z - z) * t; if (Y < this.hf.height(X, Z)) b = 1; else b += this.bois(X, Y, Z) * .5; } v += clamp(1 - b) * clamp(p.f ? o.a * 2 / (p.f * tH) * 9 : 0, .2, 1); } return clamp(v / 2);
  }
  // Position dans la bande : -1..1 en largeur et en hauteur ; f : distance dans l'axe
  projeter(x, y, z, yaw, pitch, tH, S) {
    const dx = S[0] - x, dy = S[1] - y, dz = S[2] - z, [sx, sz] = dir(yaw), h = dx * sx + dz * sz, r = -dx * sz + dz * sx, cp = Math.cos(pitch), sp = Math.sin(pitch), f = h * cp + dy * sp, u = -h * sp + dy * cp; return { x: r / (f * tH), y: u / (f * tH / BANDE), f };
  }
}
