// Chalets, fermes, granges, auberges et église de Brizon. Les places, les tailles et les caps viennent de l'IGN (world/chalets.js) ; ici on les bâtit.
// Chaque bâtiment a son plan (plan()), tiré de son numéro : étages, baies, balcon, matières. Trois maillages en sortent, avec les mêmes baies aux mêmes places :
// de près (sculpté à la demande dans quelques cases réutilisées), à moyenne distance et de loin (tous d'avance, par paquets). Portes et fenêtres sont à la taille du skieur, quelle que soit l'échelle.
// Sommets de 16 octets : aP (repère du chalet, 1/512 u, puis numéro x 32 + matière), aN (normale, ciel visible), aQ (quatre nombres dont le sens dépend de la matière, voir POSE et PIERRES).
import * as THREE from 'three';
import { propUniforms, HEAD, COVER, DISS } from './trees.js';
import { DEPTH_GLSL, depthUniforms, FX } from './post.js';
import { LEGER } from '../core/ecran.js';
import { clamp, lerp, smooth, hash2, mulberry, fbm, table } from '../core/noise.js';

const PRES = LEGER ? 26 : 44, MI = LEGER ? 110 : 170, CASES = LEGER ? 6 : 10, NV = LEGER ? 10400 : 16200, NI = LEGER ? 23600 : 36000, MATN = LEGER ? 256 : 384;   // distances de changement de détail (u), cases de près et leur taille, côté des tuiles de matière
const M = { ENDUIT: 0, PIERRE: 1, PLV: 2, PLH: 3, BOIS: 4, FEN: 5, CLOS: 6, TOIT: 7, NEIGE: 8, GLACE: 9, BUCHE: 10, ZINC: 11, PORTE: 12, SOUS: 13, BAIE: 14, COLLET: 15, PALIS: 16 };
const B = { MUR: 0, VOLET: 1, POUTRE: 2, CLAIR: 3, PIERRE: 4, ENDUIT: 5 };                    // teintes des pièces (matière BOIS)
// Toits relevés un à un sur la photo aérienne de l'IGN, dans l'ordre de BATIMENTS : b tuile brune, o tuile orange, g ardoise ou tôle grise, u tôle bleutée, c tôle claire, m tôle rapiécée, ? caché par les arbres
const TOITS = 'bbbbbugguguggbgb?bbmgccgcbgbbcbmbgmccbcgbgmgbbgbbcub?gbbbbbbbgbgbbbbbcbgbbbbbgbggbggg?gbubgb?cbgcbbgggbbbgbgcbububgmc?ubgbgbgggggbcgbbbg?gg?bbbcgggbcb?gb?ggbbbgbbbgbbb?bgmbbbc?gcbbgbgbgbugbbggcbbbbbgcbgbmggbmbbbbgbbbggbbcbgbbgbbbbbbggbmm?guggbmgbbbbcmubgbbbbggbbbb?gbggbgggg?c?bgbgbgbbgbbggmbgggggbbbcb?bgbgggbbbbgbggcgbbbgbbbggbggbbubbbbbgggcbg?bbbbbbcbbg?gbcbbg?ggggbbgb?ggbgbgcgbbmbbbbbbbbbbbgbcbbbgbbbbggcbbgbb?bcbbbbbbbccbbggc?bb?bmcggbgcubgbg?cgbcbbbbbccbbbbbbbbbbbbbubcbgbcbbubbcmbbgcccccugcbbbbggogb?mubobbgcbbbbbgcbbbbbucg?gbugbbbbc??gbocggbgbbcc?gcbcgbmbbbcg?cg?ggbuccbgcccbgbg?cgbbgugucucuggcgbgbcbcgc?cggggcgbgucggbggccgugguccgggggug?ugcbgcbgggcmccbggc?ucgmc?umccgcbbgucgmugccubcggcgucccuc?cugbbcgg?ggccuucucbccbubmuccbg?bccccbcgccggugcuucccccuguccgcmccbugbucbucbbbbmcc';

// ---------------------------------------------------------------- matières : cinq tuiles périodiques. rg pente, b hauteur, a : tirage propre à la pièce (enduit : grand bruit doux, qui sert partout)
function matieres() {
  const n = MATN, D = new Uint8Array(n * n * 20), H = new Float32Array(n * n), A = new Float32Array(n * n), i0 = new Int32Array(n), i1 = new Int32Array(n), w = new Float32Array(n);
  const oct = (O, fx, fy, amp, s) => { // une octave de bruit, périodique
    const G = new Float32Array(fx * fy), t = new Float32Array(fx); for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) G[j * fx + i] = (hash2(i, j, s) - .5) * amp;
    for (let i = 0; i < n; i++) { const u = (i + .5) / n * fx, a = Math.floor(u), f = u - a; i0[i] = a; i1[i] = (a + 1) % fx; w[i] = f * f * (3 - 2 * f); }
    for (let j = 0; j < n; j++) { const v = (j + .5) / n * fy, a = Math.floor(v), b = (a + 1) % fy; let f = v - a; f = f * f * (3 - 2 * f); for (let i = 0; i < fx; i++) t[i] = G[a * fx + i] + (G[b * fx + i] - G[a * fx + i]) * f; for (let i = 0, k = j * n; i < n; i++, k++) O[k] += t[i0[i]] + (t[i1[i]] - t[i0[i]]) * w[i]; }
  };
  const poser = (l, kx, ky) => { const o = l * n * n * 4; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, x = (H[j * n + (i + 1) % n] - H[j * n + (i + n - 1) % n]) * kx, y = (H[((j + 1) % n) * n + i] - H[((j + n - 1) % n) * n + i]) * ky, q = o + k * 4; D[q] = 127.5 - 127 * clamp(x, -1, 1); D[q + 1] = 127.5 - 127 * clamp(y, -1, 1); D[q + 2] = 255 * clamp(H[k]); D[q + 3] = 255 * clamp(A[k]); } H.fill(0); A.fill(0); }, m = n / 512;
  // Bois : fibres le long de y, gerces, quelques noeuds
  H.fill(.55); A.fill(.5); oct(H, 23, 2, .34, 1); oct(H, 61, 3, .34, 2); oct(H, 127, 5, .30, 3); oct(H, n >> 1, 11, .20, 4); const F = new Float32Array(n * n); oct(F, 71, 2, 1, 5); oct(F, 19, 5, .7, 6); oct(A, 5, 3, .5, 7); oct(A, 13, 7, .4, 8);
  for (let k = 0; k < H.length; k++) { const g = smooth(.52, .66, F[k]); H[k] -= .5 * g; A[k] -= .2 * g; }
  for (let q = 0; q < 4; q++) { const x = hash2(q, 1, 9) * n, y = hash2(q, 2, 9) * n, r = (5 + 7 * hash2(q, 3, 9)) * m; for (let j = -3 * r | 0; j < 3 * r; j++) for (let i = -2 * r | 0; i < 2 * r; i++) { const d = Math.hypot(i / r, j / r / 1.5); if (d > 1.6) continue; const k = ((y + j | 0) + n) % n * n + ((x + i | 0) + n) % n, f = smooth(1.5, .8, d); H[k] = lerp(H[k], .36 + .07 * Math.sin(d * 13) - .12 * smooth(.5, .1, d), f * .8); A[k] = lerp(A[k], .22, f); } }
  poser(0, 1.1 * m, 1.6 * m);
  // Enduit gratté ; a : grand bruit
  H.fill(.5); A.fill(.5); oct(H, 37, 37, .30, 11); oct(H, 83, 83, .42, 12); oct(H, 171, 171, .40, 13); oct(A, 3, 3, .52, 14); oct(A, 7, 7, .42, 15); oct(A, 16, 16, .27, 16); oct(A, 37, 37, .17, 17); oct(A, 79, 79, .10, 18); poser(1, 1.7 * m, 1.7 * m);
  // Moellons : cellules étirées, joints de mortier
  const vor = (gx, gy, dec, ec, f) => { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = (i + .5) / n * gx, v = (j + .5) / n * gy, a = Math.floor(u), b = Math.floor(v); let d1 = 9, d2 = 9, id = 0, px = 0, py = 0; for (let y = b - 1; y < b + 2; y++) for (let x = a - 1; x < a + 2; x++) { const X = (x + gx * 2) % gx, Y = (y + gy * 2) % gy, dx = x + .5 + (hash2(X, Y, 21) - .5) * ec + (Y & 1 ? dec : 0) - u, dy = y + .5 + (hash2(X, Y, 22) - .5) * ec * .8 - v, d = Math.max(Math.abs(dx) * .92, Math.abs(dy)) * .55 + Math.hypot(dx, dy) * .5 + .16 * hash2(X, Y, 26); if (d < d1) { d2 = d1; d1 = d; id = hash2(X, Y, 23); px = dx; py = dy; } else if (d < d2) d2 = d; } f(j * n + i, d1, d2, id, px, py); } };
  vor(9, 17, .5, .86, (k, d1, d2, id) => { const e = d2 - d1; H[k] = .14 + .60 * smooth(.02, .16 + .10 * id, e) + .10 * smooth(.2, .6, e); A[k] = id; }); oct(H, 43, 43, .12, 24); oct(H, 109, 109, .12, 25); poser(2, 1.5 * m, 1.5 * m);
  // Tuiles à emboîtement : huit par rang, rangs décalés, y vers le bas du toit
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = (j + .5) / n * 8, r = Math.floor(v), q = v - r, u = ((i + .5) / n * 8 + (r & 1 ? .5 : 0)) % 8, c = Math.floor(u), p = u - c, k = j * n + i, h = hash2(c, r, 31); H[k] = .22 + .52 * q + .22 * Math.exp(-(((p < .5 ? p : p - 1) / .10) ** 2)) + .07 * Math.cos((p - .5) * 9) - .7 * smooth(.955, .985, q) - .25 * smooth(.035, .0, Math.abs(p - .16)); A[k] = h; } oct(H, 97, 97, .10, 32); poser(3, 1.1 * m, 1.0 * m);
  // Bûches vues par le bout, la moitié fendues
  vor(9, 10, .5, .34, (k, d1, d2, id, px, py) => { const a = id * 44, s = px * Math.cos(a) + py * Math.sin(a), d = Math.max(Math.hypot(px, py) / (.40 + .10 * (id * 7 % 1)), id > .5 ? (s + .12) / .34 : 0), b = smooth(1.03, .93, d); H[k] = b * (.62 + .10 * Math.sin(d * 22) * (1 - d * .5) - .18 * smooth(.80, .95, d)); A[k] = .15 + .85 * (id * 13 % 1); }); oct(H, 91, 91, .12, 42); poser(4, 1.0 * m, 1.0 * m);
  const t = new THREE.DataArrayTexture(D, n, n, 5); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = LEGER ? 2 : 6; t.needsUpdate = true; return t;
}

// ---------------------------------------------------------------- maçon : des sommets dans des tableaux d'avance, aucune allocation en jeu
const E = 512;
class Macon {
  constructor(nv, ni) { this.P = new Int16Array(nv * 4); this.N = new Int8Array(nv * 4); this.Q = new Uint8Array(nv * 4); this.I = new Uint16Array(ni); this.nv = nv; this.ni = ni; this.zero(0); }
  zero() { this.v = this.i = 0; this.w = 0; this.plein = false; }
  place(nv, ni) { const ok = this.v + nv <= this.nv && this.i + ni <= this.ni; if (!ok) this.plein = true; return ok; }
  s(x, y, z, nx, ny, nz, m, a = 0, b = 0, c = 0, d = 0, ao = 1) { const v = this.v++, k = v * 4, P = this.P, N = this.N, Q = this.Q; P[k] = Math.round(x * E); P[k + 1] = Math.round(y * E); P[k + 2] = Math.round(z * E); P[k + 3] = this.w + m; N[k] = nx * 127; N[k + 1] = ny * 127; N[k + 2] = nz * 127; N[k + 3] = ao * 127; Q[k] = a * 255 + .5; Q[k + 1] = b * 255 + .5; Q[k + 2] = c * 255 + .5; Q[k + 3] = d * 255 + .5; return v; }
  // Le sens de chaque triangle se règle seul, d'après la normale de ses sommets
  t(a, b, c) { const P = this.P, N = this.N, A = a * 4, B = b * 4, C = c * 4, x = P[B] - P[A], y = P[B + 1] - P[A + 1], z = P[B + 2] - P[A + 2], u = P[C] - P[A], v = P[C + 1] - P[A + 1], w = P[C + 2] - P[A + 2], nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u; if (!nx && !ny && !nz) return; const f = nx * (N[A] + N[B] + N[C]) + ny * (N[A + 1] + N[B + 1] + N[C + 1]) + nz * (N[A + 2] + N[B + 2] + N[C + 2]) < 0; this.I[this.i++] = a; this.I[this.i++] = f ? c : b; this.I[this.i++] = f ? b : c; }
  q(a, b, c, d) { this.t(a, b, c); this.t(a, c, d); }
  // Nappe de n x m sommets à partir de b : sens donné, car la neige des bords ne se gonfle que dans le shader
  nappe(b, n, m, f) { for (let i = 0; i + 1 < n; i++) for (let j = 0; j + 1 < m; j++) { const a = b + i * m + j, c = a + m, I = this.I; let k = this.i; I[k++] = a; I[k++] = f ? c + 1 : c; I[k++] = f ? c : c + 1; I[k++] = a; I[k++] = f ? a + 1 : c + 1; I[k++] = f ? c + 1 : a + 1; this.i = k; } }
  // Pièce de bois ou de pierre : du point p au point q, largeur 2 l le long de L, hauteur 2 h le long de U ; bouts : 0 sans, 1 le second, 2 les deux
  piece(p, q, L, l, U, h, teinte, g, bouts = 2, ao = 1, sans = 0, mat = M.BOIS) {
    if (!this.place(24, 36)) return; let X = q[0] - p[0], Y = q[1] - p[1], Z = q[2] - p[2]; const n = Math.hypot(X, Y, Z) || 1; X /= n; Y /= n; Z /= n; const t = (teinte * 32 + (g * 31.9 | 0)) / 255, lo = Math.min(n / 12, 1), pt = (o, a, b, N, c, d) => this.s(o[0] + L[0] * a * l + U[0] * b * h, o[1] + L[1] * a * l + U[1] * b * h, o[2] + L[2] * a * l + U[2] * b * h, N[0], N[1], N[2], mat, t, c, d, 0, ao);
    for (let f = 0; f < 4; f++) { if (sans >> f & 1) continue; const s = f & 1 ? 1 : -1, V = f < 2 ? U : L, N = [V[0] * s, V[1] * s, V[2] * s], r = f < 2 ? l * 2 : h * 2, a = f < 2 ? [-1, s, 1, s] : [s, -1, s, 1]; this.q(pt(p, a[0], a[1], N, 0, 0), pt(p, a[2], a[3], N, 0, r), pt(q, a[2], a[3], N, lo, r), pt(q, a[0], a[1], N, lo, 0)); }
    for (let f = 2 - bouts; f < 2; f++) { const s = f ? 1 : -1, o = f ? q : p, N = [X * s, Y * s, Z * s]; this.q(pt(o, -1, -1, N, 0, 0), pt(o, 1, -1, N, 0, l * 2), pt(o, 1, 1, N, Math.min(h / 6, 1), l * 2), pt(o, -1, 1, N, Math.min(h / 6, 1), 0)); }
  }
}
const HAUT = [0, 1, 0], codH = (h) => clamp((h + .15) / 1.15);                 // codage d'une épaisseur de neige, de -0,15 à 1 u (POSE fait l'inverse)

// ---------------------------------------------------------------- plan d'un bâtiment. X le long du faîtage, Z en travers, y = 0 au plancher
const ENDUITS = [[.60, .58, .53], [.60, .55, .45], [.46, .45, .42], [.50, .43, .33], [.66, .65, .62], [.44, .41, .36], [.56, .52, .45]];
const BOISES = [[.098, .068, .046], [.160, .102, .060], [.210, .194, .170], [.250, .168, .094], [.132, .092, .062], [.064, .049, .038], [.112, .074, .046]];
const VOLETS = [[.36, .21, .090], [.050, .092, .064], [.175, .034, .025], [.115, .062, .036], [.150, .185, .210], [.30, .26, .20], [.24, .125, .055]];
const TUILE = { b: [[.205, .122, .090], [.235, .135, .096], [.170, .108, .086]], o: [[.36, .165, .085], [.40, .19, .10]], g: [[.150, .160, .168], [.100, .105, .112], [.190, .198, .200]], u: [[.120, .170, .215], [.150, .190, .225]], c: [[.40, .42, .43], [.34, .36, .375]], r: [[.215, .105, .064], [.180, .098, .068]], m: [[.36, .37, .375], [.31, .325, .33]] };
const FACES = [[1, 0], [-1, 0], [0, 1], [0, -1]];                                // normale de chaque mur (X, Z) : deux pignons, deux longs pans
class Plan {
  constructor(o, ctx, t, voisins) {
    const w = ctx.world, q = {}; this.o = o; this.hf = w.hf; this.sn = ctx.snow; w.hf.sample(o.x, o.z, q); const su = Math.sin(o.cap), cu = -Math.cos(o.cap), gu = q.gx * su + q.gz * cu, gv = -q.gx * cu + q.gz * su, alt = this.alt = o.y / .3 + 1000;
    // Plan presque carré : le faîtage se met dans la pente, pour que le pignon regarde la vallée
    const tour = o.type !== 'E' && o.b / o.a > .84 && Math.abs(gv) > Math.abs(gu); this.cap = o.cap + (tour ? Math.PI / 2 : 0); this.A = tour ? o.b : o.a; this.B = tour ? o.a : o.b; this.s = Math.sin(this.cap); this.c = Math.cos(this.cap); this.H = o.h; this.k = o.k / .74;
    // Deux voisins ne se ressemblent pas : on retire tant que l'un d'eux a le même enduit, le même bois ou les mêmes volets
    let r, n = 0; do { r = mulberry(o.id * 7919 + 17 + n * 131); this._style(r, t, alt); } while (++n < 9 && voisins.some((v) => (v.iE === this.iE) + (v.iB === this.iB) + (v.iV === this.iV) + (v.genre === this.genre) > 1));
    this.r = r; this.g = (o.id * .754877 + n * .13) % 1; this.expo = FACES.map((_, k) => { let s = 0; for (const e of [-.8, 0, .8]) s += this.solF(k, e * this.L(k)); return s / 3; });
    this.princ = 0; let m = -1e9; FACES.forEach(([x, z], k) => { const wx = x * this.s + z * this.c, wz = -x * this.c + z * this.s, v = -this.expo[k] + (k < 2 ? .9 : 0) + .3 * wz + .15 * wx; if (v > m) { m = v; this.princ = k; } });
    this._volumes(r); this._serrer(w.chalets); this.ouv = [[], [], [], []]; this.balcons = []; if (this.genre === 'eglise') this._eglise(); else { this._porte(r); this._balcons(); this._baies(r); this.balcons = this.balcons.filter((b) => this.ouv[b.k].some((u) => Math.abs(u.y - b.y - 1) < .7 && Math.abs(u.e) < b.l)); this._bucher(r); }
  }
  L(k) { return k < 2 ? this.B : this.A; } D(k) { return k < 2 ? this.A : this.B; }
  monde(X, Z) { return [this.o.x + X * this.s + Z * this.c, this.o.z - X * this.c + Z * this.s]; }
  sol(X, Z) { const x = this.o.x + X * this.s + Z * this.c, z = this.o.z - X * this.c + Z * this.s; return this.hf.height(x, z) + this.sn.surface(x, z) - this.o.y; }
  P(k, e, d = 0) { const [x, z] = FACES[k], D = this.D(k) + d; return [x * D + z * e, z * D - x * e]; }      // point du mur k, à l'abscisse e, d devant lui
  solF(k, e, d = .1) { const [X, Z] = this.P(k, e, d); return this.sol(X, Z); }
  pignon(k, e) { return k < 2 ? this.H + this.t * (this.B - Math.abs(e)) : this.H; }          // haut du mur
  _style(r, t, alt) {
    const T = this.o.type, haut = smooth(1120, 1330, alt), d = r(); this.genre = T === 'E' ? 'eglise' : T === 'M' ? 'auberge' : T === 'G' ? 'grange' : T === 'L' ? 'remise' : T === 'A' ? (d < .55 ? 'remise' : 'grange') : d < lerp(.50, .06, haut) ? 'maison' : d < lerp(.86, .52, haut) ? 'ferme' : 'bois'; const G = this.genre;
    const pris = (n) => Math.min(n - 1, r() * n | 0); this.iE = pris(7); this.iB = G === 'maison' ? [1, 3, 4, 6][pris(4)] : G === 'grange' || G === 'remise' ? [2, 5, 0, 2, 4][pris(5)] : pris(7); this.iV = pris(7);
    this.toit = t === 'b' && alt > 1240 ? 'r' : t === '?' ? (alt > 1240 ? 'gcr'[pris(3)] : 'bbg'[pris(3)]) : t; if (G === 'eglise') this.toit = 'b'; this.tuile = this.toit === 'b' || this.toit === 'o'; const L = TUILE[this.toit]; this.iT = pris(L.length); this.cT = L[this.iT];
    this.pierre = G === 'bois' ? r() < .75 : G === 'ferme' ? r() < .45 : G === 'grange' ? true : G === 'auberge' && r() < .5; this.horiz = G === 'bois' ? r() < .6 : G === 'auberge' && r() < .4; this.use = G === 'maison' ? .25 * r() : clamp(.35 + .65 * r()); this.clos = r() < .3; this.feu = !this.clos && r() < .42; this.larg = this.horiz ? .17 + .06 * r() : .13 + .09 * r(); this.cj = r() < .5;
  }
  _volumes(r) {
    const G = this.genre, k = Math.sqrt(this.k), petit = G === 'remise' || G === 'grange'; this.t = G === 'eglise' ? .92 : this.tuile ? .42 + .14 * r() : .34 + .12 * r(); this.ep = petit ? .10 : .16;
    this.nf = petit || G === 'eglise' ? 1 : Math.max(1, Math.round(this.H / 2.6)); if (this.nf > 1 && this.H / this.nf < 2.12) this.nf--; this.he = this.nf > 1 ? this.H / this.nf : Math.min(this.H, 2.55);
    this.hb = G === 'maison' ? (r() < .6 ? this.H : this.he) : G === 'bois' ? .5 : G === 'remise' ? .08 : G === 'grange' ? (this.H > 3 && r() < .6 ? this.H * .45 : .3) : G === 'eglise' ? 99 : this.he; this.oe = (petit ? .42 : G === 'eglise' ? .35 : .85 + .25 * r()) * k; this.og = (petit ? .45 : G === 'eglise' ? .3 : 1.15 + .3 * r()) * k;
    this.T0 = table([[1000, .40], [1150, .44], [1300, .50], [1480, .58], [1700, .62]], this.alt) * lerp(.55, 1, clamp((this.k - .55) / .45)); this.glisse = !this.tuile && r() < .35 ? (r() < .5 ? 1 : -1) : 0; this.az = (r() - .5) * .3;
    this.chem = petit || G === 'eglise' ? [] : Array.from({ length: G === 'auberge' || this.A * this.B > 26 ? 2 : 1 }, (_, i) => ({ x: (i ? -1 : 1) * (.18 + .42 * r()) * this.A, z: (r() < .5 ? -1 : 1) * (.12 + .25 * r()) * this.B, l: .24 + .08 * r(), h: .45 + .35 * r() }));
  }
  _serrer(L) { // deux toits voisins ne s'emboîtent pas : chacun s'arrête avant la moitié du passage
    for (const q of L) { const dx = q.x - this.o.x, dz = q.z - this.o.z; if (q === this.o || dx * dx + dz * dz > 400) continue; const a = q.cap - this.cap, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), X = Math.abs(dx * this.s - dz * this.c) - this.A - q.a * c - q.b * s, Z = Math.abs(dx * this.c + dz * this.s) - this.B - q.a * s - q.b * c; if (X > Z) this.og = Math.min(this.og, Math.max(.15, X / 2 - .08)); else this.oe = Math.min(this.oe, Math.max(.15, Z / 2 - .08)); }
  }
  libre(k, e, y, hw, hh, m = .12) { return !this.ouv[k].some((u) => Math.abs(u.e - e) < u.lx + hw + m && Math.abs(u.y - y) < u.hh + hh + m); }
  ouvre(k, e, y, hw, hh, t, vol = false, clos = false) { const o = { k, e, y, hw, hh, t, vol, clos, lx: vol && !clos ? hw * 2 + .07 : hw, g: hash2(Math.round(e * 16) + k * 97, Math.round(y * 16), this.o.id) }; this.ouv[k].push(o); return o; }
  _porte(r) { // là où le terrain arrive au niveau du plancher ; quelques marches au besoin
    const petit = this.genre === 'grange' || this.genre === 'remise', gros = petit && this.B > 1.5 && this.H > 2.1, hw = gros ? Math.min(1.1, this.B * .55) : .46, hh = Math.min(gros ? 1.15 : 1.02, this.H / 2 - .06); let b = null, m = 1e9;
    for (let k = 0; k < 4; k++) for (let e = -this.L(k) + hw + .35; e <= this.L(k) - hw - .35 + 1e-6; e += .45) { const s = Math.max(this.solF(k, e - hw), this.solF(k, e + hw)); if (s > .12) continue; const c = Math.abs(s) * (s < -1.5 ? 3 : 1) + (k === this.princ ? 0 : .25) + (petit && k > 1 ? .4 : 0) + .12 * Math.abs(e) / this.L(k) + .1 * hash2(k, e * 9 | 0, this.o.id); if (c < m) { m = c; b = [k, e, s]; } }
    if (b) { this.porte = this.ouvre(b[0], b[1], hh + .02, hw, hh, 'p'); this.porte.marches = clamp(Math.ceil((-b[2] - .06) / .19), 0, 9); }
    // Côté aval, le soubassement découvert loge une cave ou un garage
    const k = this.princ, s = this.expo[k]; if (!petit && s < -2.2) { const g = this.genre === 'maison' && this.L(k) > 2.4, e = (r() - .5) * (this.L(k) - 1.4), y = this.solF(k, e); if (y < -2.15) this.ouvre(k, e, y + 1.0, g ? 1.12 : .5, .98, 'p').cave = true; }
  }
  _balcons() {
    const G = this.genre, k = this.princ; if (G === 'remise' || G === 'grange') return; const L = this.L(k), prof = Math.min(.95, (k < 2 ? this.og : this.oe) - .02); if (prof < .5) return;
    for (let j = 0; j <= this.nf; j++) { const y = j * this.he; if (j === 0 && this.expo[k] > -1.5 || G !== 'auberge' && this.balcons.length || y + 2.1 > this.pignon(k, 0) - .1) continue; if (y - this.expo[k] < 1.5) continue; let l = k < 2 ? Math.min(L, this.B - (y + 1.15 - this.H) / this.t) : L * .75; l = Math.min(L, l) - .04; if (l > 1.1) this.balcons.push({ k, y, l, prof, j }); }
  }
  _baies(r) {
    const G = this.genre, petit = G === 'grange' || G === 'remise', dens = petit ? .25 : G === 'ferme' ? .74 : .9, pas = 1.95 + .5 * r(), vol = !petit && r() < .85, F = [[.40, .54], [.36, .48], [.52, .56]][r() * 3 | 0];
    for (let k = 0; k < 4; k++) { const L = this.L(k), n = Math.max(1, Math.floor((2 * L - .5) / pas)), p = Math.min((2 * L - .5) / n, 2.9); for (let j = -1; j <= this.nf + 1; j++) { const y0 = j * this.he, ba = this.balcons.find((b) => b.k === k && b.j === j); if (j < 0 && this.expo[k] > -2) continue;
      for (let i = 0; i < n; i++) { const h = hash2(i + k * 8, j + 3, this.o.id), e = (i - (n - 1) / 2) * p, pf = ba && Math.abs(i - (n - 1) / 2) < .8 && Math.abs(e) < ba.l - .55, pet = j < 0 || !pf && h < .16 || petit; if (!pf && h > dens) continue;
        const hw = pf ? .48 : pet ? .24 : F[0], hh = pf ? 1.0 : pet ? .25 : F[1], y = y0 + (pf ? 1.02 : pet ? 1.5 : .92 + hh), v = vol && !pet && p > hw * 4 + .3, lx = v ? hw * 2 + .07 : hw; if (Math.abs(e) + lx > L - .12 || y + hh > this.pignon(k, Math.abs(e) + lx) - .16 || y - hh < Math.max(this.solF(k, e - hw), this.solF(k, e + hw)) + .32 || !this.libre(k, e, y, lx, hh)) continue; this.ouvre(k, e, y, hw, hh, 'f', v, v && (this.clos || h * 7 % 1 < .13)); } } }
  }
  _bucher(r) { // tas de bûches contre un mur, sous l'avancée
    if (this.genre === 'maison' ? r() > .45 : r() > .85 || this.k < .7) return; let m = null; for (const k of [2, 3, this.princ, 1 - Math.min(this.princ, 1)]) for (let e = -this.L(k) + .9; e < this.L(k) - .9; e += .3) { let l = 0; const s0 = this.solF(k, e); if (s0 > .3 || s0 < -2.6) continue; for (; l < 1.7; l += .15) { const a = e - l - .15, b = e + l + .15; if (b > this.L(k) - .08 || a < -this.L(k) + .08 || Math.abs(this.solF(k, a) - this.solF(k, b)) > .8 || this.ouv[k].some((u) => u.e + u.lx > a - .1 && u.e - u.lx < b + .1 && u.y - u.hh < s0 + 1.15)) break; } if (l > .55 && (!m || l > m.l)) m = { k, e, l }; }
    if (m) { m.y = Math.min(this.solF(m.k, m.e - m.l), this.solF(m.k, m.e + m.l)) - .06; m.h = .85 + .4 * r(); m.p = Math.min(.5, this.oe * .7); this.bucher = m; }
  }
  _eglise() { for (const k of [2, 3]) for (let i = 0; i < 4; i++) this.ouvre(k, (i - 1.5) * this.A * .44, 1.9, .28, .85, 'b'); this.ouvre(0, 0, 1.12, .55, 1.1, 'p'); this.ouvre(0, 0, this.H + 1.1, .4, .4, 'b'); this.tour = { x: -this.A + .8, z: this.B - .1, l: 1.15, h: this.H * 2.35 }; }
}

// ---------------------------------------------------------------- bâtir : niveau 0 de près, 1 à moyenne distance, 2 de loin
const cEau = (v) => clamp((v + 4) / 16);                                         // hauteur au-dessus du sol, codée pour les murs
function panneau(g, p, k, e, y, hw, hh, d, mat, id, u = e, gx = hw, gy = hh) { // rectangle posé sur le mur k ; aQ : place par rapport au centre de la baie, puis ses demi-côtés ; à la place du ciel visible, le tirage de la baie
  if (!g.place(4, 6)) return; const [nx, nz] = FACES[k], v = (x, z) => { const P = p.P(k, e + x, d); return g.s(P[0], y + z, P[1], nx, 0, nz, mat, (e + x - u + 2) / 4, (z + 2) / 4, gx / 2, gy / 2, id); }; g.q(v(-hw, -hh), v(hw, -hh), v(hw, hh), v(-hw, hh));
}
function murs(g, p, lv) {
  const base = p.pierre ? M.PIERRE : M.ENDUIT, haut = p.genre === 'eglise' ? M.ENDUIT : p.horiz ? M.PLH : M.PLV;
  for (let k = 0; k < 4; k++) {
    const L = p.L(k), [nx, nz] = FACES[k], O = p.ouv[k].slice().sort((a, b) => a.e - b.e), top = p.pignon(k, 0); let bas = 0, ha = -9; for (let i = 0; i <= 8; i++) { const y = p.solF(k, (i / 4 - 1) * L, 0); bas = Math.min(bas, y); ha = Math.max(ha, y); } bas -= lv ? 1.3 : .7;
    const Y = [bas, Math.min(p.hb, top), top]; if (k < 2) Y.push(p.H); for (const u of O) Y.push(u.y - u.hh, u.y + u.hh); if (!lv && !k) Y.push(bas + .5); const ys = [...new Set(Y.map((v) => Math.round(clamp(v, bas, top) * E) / E))].sort((a, b) => a - b), W = (y) => (k < 2 && y > p.H ? Math.max(0, L - (y - p.H) / p.t) : L), lx = (u) => (lv ? u.lx : u.hw);
    const v = (e, y, m) => { const P = p.P(k, e); return g.s(P[0], y, P[1], nx, 0, nz, m, cEau(y - p.solF(k, e)), 0, 0, 0); };
    for (let i = 0; i + 1 < ys.length; i++) { const y0 = ys[i], y1 = ys[i + 1], m = (y0 + y1) / 2 < p.hb ? base : haut, a = y0 - (i ? .006 : 0), w0 = W(a), w1 = W(y1); let c0 = -w0, c1 = -w1;
      const pan = (d0, d1) => { if (d0 - c0 < 1e-3 && d1 - c1 < 1e-3) return; const n = y0 < ha + 1.2 ? Math.ceil((d0 - c0) / (lv ? lv * 1.8 : .9)) : 1; if (!g.place(n * 2 + 2, n * 6)) return; let q0, q1; for (let j = 0; j <= n; j++) { const f = j / n, r0 = v(lerp(c0, d0, f), a, m), r1 = v(lerp(c1, d1, f), y1, m); if (j) g.q(q0, r0, r1, q1); q0 = r0; q1 = r1; } }; // le bas suit le sol, qui n'est pas droit
      for (const u of O) if (u.y - u.hh < y0 + .004 && u.y + u.hh > y1 - .004) { pan(u.e - lx(u), u.e - lx(u)); c0 = c1 = u.e + lx(u); } pan(w0, w1); }
    for (const u of O) baie(g, p, u, lv);
  }
  if (p.tour) clocher(g, p, lv); if (lv < 2 && p.genre !== 'eglise' && p.hb < p.H - .3) habiller(g, p);
}
// Où le bois se pose sur la maçonnerie : une sablière ; aux angles, des planches de rive
function habiller(g, p) {
  const { A, B: Z, hb, H } = p, a = .035, r = mulberry(p.o.id + 21); for (let k = 0; k < 4; k++) { const L = p.L(k), [nx, nz] = FACES[k], P = p.P(k, -L - a, a / 2), Q = p.P(k, L + a, a / 2), D = p.ouv[k].filter((u) => u.y - u.hh < hb + .06 && u.y + u.hh > hb - .06).sort((u, v) => u.e - v.e); let c = 0; const seg = (u, v) => { if (v - u > .05) g.piece([lerp(P[0], Q[0], u / (2 * L)), hb, lerp(P[1], Q[1], u / (2 * L))], [lerp(P[0], Q[0], v / (2 * L)), hb, lerp(P[1], Q[1], v / (2 * L))], HAUT, .075, [nx, 0, nz], a, B.POUTRE, r(), 0, .9, 1); }; for (const u of D) { seg(c, u.e + L - u.hw - .08); c = u.e + L + u.hw + .08; } seg(c, 2 * L); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.piece([x * (A - .045), hb + .07, z * (Z - .045)], [x * (A - .045), H + .02, z * (Z - .045)], [1, 0, 0], .07, [0, 0, 1], .07, B.POUTRE, r(), 0, .85);
}
function baie(g, p, u, lv) {
  const { k, e, y, hw, hh } = u, mur = y < p.hb, mat = u.t === 'p' ? M.PORTE : u.t === 'b' ? M.BAIE : u.clos ? M.CLOS : M.FEN; if (lv || u.t === 'b') { panneau(g, p, k, e, y, lv ? u.lx : hw, hh, 0, mat, u.g, e, hw, hh); if (lv !== 1 || u.t === 'b') return; // moyenne distance : linteau et appui enneigé, à plat
    const [nx, nz] = FACES[k], li = (w, y0, y1, m, a, b, N) => { if (!g.place(4, 6)) return; const v = (x, Y, c) => { const P = p.P(k, e + x, .03); return g.s(P[0], Y, P[1], ...N, m, a, b, c, 0, 1); }; g.q(v(-w, y0, 0), v(w, y0, w), v(w, y1, w), v(-w, y1, 0)); }; li(hw + .13, y + hh, y + hh + .14, M.BOIS, ((mur ? B.POUTRE : B.CLAIR) * 32 + 12) / 255, .2, [nx, 0, nz]); if (u.t === 'f' && hh > .3) li(hw + .07, y - hh - .02, y - hh + .06, M.NEIGE, codH(.08), 0, [nx * .5, .87, nz * .5]); return; }
  const [nx, nz] = FACES[k], n = [nx, 0, nz], t = [nz, 0, -nx], pt = (a, b, d) => { const P = p.P(k, a, d); return [P[0], b, P[1]]; }, dp = u.t === 'p' ? .13 : mur ? .15 : .06, te = mur ? B.ENDUIT : B.POUTRE;
  panneau(g, p, k, e, y, hw, hh, -dp, u.t === 'p' ? M.PORTE : M.FEN, u.g);
  if (g.place(16, 24)) for (const [s, V] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { const N = V ? HAUT.map((v) => -v * s) : t.map((v) => -v * s), a = V ? [[-hw, s * hh], [hw, s * hh]] : [[s * hw, -hh], [s * hw, hh]], q = (i, d, c) => { const P = pt(e + a[i][0], y + a[i][1], d); return g.s(...P, ...N, M.BOIS, (te * 32 + 9) / 255, i * .15, c, 0, d < 0 ? .5 : .9); }; g.q(q(0, 0, 0), q(1, 0, 0), q(1, -dp, .15), q(0, -dp, .15)); }
  const lat = (a, b, l, d, h, teinte, bouts = 0) => g.piece(pt(e + a, b[0], d), pt(e + a, b[1], d), t, l, n, h, teinte, u.g * 7 % 1, bouts, 1, 1), tra = (b, a, l, d, h, teinte, bouts = 2) => g.piece(pt(e + a[0], y + b, d), pt(e + a[1], y + b, d), HAUT, l, n, h, teinte, u.g * 11 % 1, bouts, 1, 1);
  if (u.t === 'p') { if (!u.cave) { for (const s of [-1, 1]) lat(s * (hw + .05), [y - hh, y + hh + .1], .05, .012, .022, B.POUTRE); tra(hh + .06, [-hw - .1, hw + .1], .06, .018, .03, B.POUTRE); } else tra(hh + .08, [-hw - .16, hw + .16], .08, .0, .03, B.POUTRE);
    for (let i = 0; i < (u.marches || 0); i++) { const Y = -.02 - i * .19, d = .34 + (i ? .17 + i * .29 : 0), l = i ? .16 : .36, w = hw + .16, m = Math.max(.12, (Y - Math.min(p.solF(k, e - w, d + l), p.solF(k, e + w, d + l)) + .25) / 2); g.piece(pt(e - w, Y - m, d), pt(e + w, Y - m, d), HAUT, m, n, l, B.PIERRE, u.g); if (p.alt > 1150) for (const s of [-1, 1]) coussinMur(g, p, k, e + s * (w - .1), .11, d, l, Y, .10 + .05 * i % .07); } return; }
  if (mur) tra(hh + .07, [-hw - .14, hw + .14], .07, .0, .025, B.POUTRE); else { for (const s of [-1, 1]) lat(s * (hw + .04), [y - hh - .04, y + hh + .04], .04, .012, .02, B.CLAIR); tra(hh + .04, [-hw - .1, hw + .1], .045, .014, .024, B.CLAIR); }
  tra(-hh - .03, [-hw - .09, hw + .09], .03, .045, .075, mur ? B.PIERRE : B.CLAIR); if (hh > .3) coussinMur(g, p, k, e, hw + .07, .055, .055, y - hh, .075);
  if (u.vol && !LEGER) for (const s of [-1, 1]) { const c = u.clos ? s * hw / 2 : s * (hw * 1.5 + .055), d = u.clos ? -.02 : .042; lat(c, [y - hh + .01, y + hh - .01], hw / 2 - .006, d, .016, B.VOLET, 2); for (const b of [-.62, .62]) tra(b * hh, [c - hw / 2 + .03, c + hw / 2 - .03], .032, d + .028, .012, B.VOLET, 0); }
  else if (u.vol) for (const s of [-1, 1]) lat(u.clos ? s * hw / 2 : s * (hw * 1.5 + .055), [y - hh, y + hh], hw / 2 - .006, u.clos ? -.02 : .03, .016, B.VOLET, 0);
}
// Neige posée sur une petite surface : coussin aux bords ronds. X et Z : demi-côtés ; T : épaisseur
function coussin(g, x, z, X, Z, y, T, nu = 1, nv = 1) {
  const L = (c, r, n) => { const a = Math.min(T * .8, r * .7), o = [[c - r, 0], [c - r - .012, .5], [c - r + a * .35, .86]]; for (let i = 0; i < n; i++) o.push([c + (n > 1 ? (i / (n - 1) - .5) * 2 * (r - a) : 0), 1]); return o.concat([[c + r - a * .35, .86], [c + r + .012, .5], [c + r, 0]]); }, U = L(x, X, nu), V = L(z, Z, nv), nx = U.length, nz = V.length; if (!g.place(nx * nz, (nx - 1) * (nz - 1) * 6)) return;
  const h = (i, j) => { const a = U[i][1] * V[j][1]; return T * a * (.8 + .4 * hash2(i + x * 9 | 0, j + z * 9 | 0, 5) * (a > .9 ? 1 : 0)); }, b = g.v;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1); let a = -(h(i1, j) - h(i0, j)) * (V[j1][0] - V[j0][0]), c = -(h(i, j1) - h(i, j0)) * (U[i1][0] - U[i0][0]), n = Math.max(1e-4, (U[i1][0] - U[i0][0]) * (V[j1][0] - V[j0][0])); if (i === 0) a = -.05; if (i === nx - 1) a = .05; if (j === 0) c = -.05; if (j === nz - 1) c = .05; const l = Math.hypot(a, n, c), q = h(i, j); g.s(U[i][0], y + q, V[j][0], a / l, n / l, c / l, M.NEIGE, codH(q)); }
  for (let i = 0; i + 1 < nx; i++) for (let j = 0; j + 1 < nz; j++) { const a = b + i * nz + j; g.q(a, a + nz, a + nz + 1, a + 1); }
}
function coussinMur(g, p, k, e, he, d, hd, y, T, n = 1) { const P = p.P(k, e, d), f = k < 2; coussin(g, P[0], P[1], f ? hd : he, f ? he : hd, y, T, f ? 1 : n, f ? n : 1); }
// Épaisseur de neige du toit au point (x, z) : plus forte vers l'égout, vagues, creux de fonte autour des cheminées, plaque partie d'un côté sur la tôle
function neigeToit(p, x, z) {
  const Z = p.B + p.oe, v = Math.abs(z) / Z; let T = p.T0 * (.70 + .60 * fbm(x * .33 + p.g * 90, z * .33 + 7, 2, 3)) * (.84 + .26 * v + (z > 0 ? p.az : -p.az)); for (const c of p.chem) T *= smooth(.30, 1.15, Math.hypot(x - c.x, z - c.z));
  if (p.glisse && z * p.glisse > 0) { const b = .42 + .26 * fbm(x * .5 + p.g * 40, 3, 2, 9); T *= smooth(b - .02, b + .10, v) * 1.35; } return T;
}
function toit(g, p, lv) {
  const { A, B: Bz, H, t, ep } = p, XR = A + p.og, ZR = Bz + p.oe, yt = (z) => H + t * (Bz - Math.abs(z)) + ep, ce = 1 / Math.hypot(1, t), se = t * ce, pas = LEGER ? .8 : .5;
  const nx = lv ? (lv > 1 ? 2 : Math.max(3, Math.round(XR * 2 / 2.2))) : Math.round(XR * 2 / pas), nz = lv ? (lv > 1 ? 1 : 3) : Math.max(4, Math.round(ZR / pas)), fr = lv ? 0 : 1;
  const RX = lv > 1 ? [[.04, .8], [.05, 0]] : lv ? [[.02, .92], [.09, .55], [.04, 0]] : [[.0, .97], [.055, .82], [.095, .48], [.045, 0]], RZ = lv > 1 ? [[.12, .8], [.10, -.05]] : lv ? [[.05, .95], [.21, .50], [.05, -.06]] : [[.0, .98], [.12, .87], [.215, .50], [.18, .05], [.03, -.06]];
  const C = []; for (const [l, f] of RX.slice().reverse()) C.push([-XR, -l, f]); for (let i = fr ? 1 : 0; i < nx + (fr ? 0 : 1); i++) C.push([(i / nx * 2 - 1) * XR * (fr || i % nx ? 1 : .985), 0, 1]); for (const [l, f] of RX) C.push([XR, l, f]);
  const R = []; for (let j = 0; j < nz + (fr ? 0 : 1); j++) R.push([j / nz * ZR * (j === nz ? .985 : 1), 0, 1]); for (const [l, f] of RZ) R.push([ZR, l, f]); const nc = C.length, nr = R.length, h = new Float32Array(nc * nr * 3);
  for (const s of [-1, 1]) { if (!g.place(nc * nr, (nc - 1) * (nr - 1) * 6)) break; const b = g.v, th = new Float32Array(nc * nr);
    for (let i = 0; i < nc; i++) for (let j = 0; j < nr; j++) { const [x, lx, fx] = C[i], [z, lz, fz] = R[j], k = i * nr + j, T = neigeToit(p, x, z * s), q = th[k] = (fz < 0 ? fz * (fx > 0 ? 1 : 0) : fx * fz * T) - (j ? 0 : Math.min(.05, T * .2)); h[k * 3] = x + lx; h[k * 3 + 1] = yt(z) + q; h[k * 3 + 2] = s * (z + lz); }
    for (let i = 0; i < nc; i++) for (let j = 0; j < nr; j++) { const k = (i * nr + j) * 3, a = Math.max(0, i - 1) * nr * 3 + j * 3, c = Math.min(nc - 1, i + 1) * nr * 3 + j * 3, d = (i * nr + Math.max(0, j - 1)) * 3, e = (i * nr + Math.min(nr - 1, j + 1)) * 3, ux = h[c] - h[a], uy = h[c + 1] - h[a + 1], uz = h[c + 2] - h[a + 2], vx = h[e] - h[d], vy = h[e + 1] - h[d + 1], vz = h[e + 2] - h[d + 2]; let X = (uy * vz - uz * vy) * -s, Y = (uz * vx - ux * vz) * -s, Z = (ux * vy - uy * vx) * -s; if (!j) Z = 0; const l = Math.hypot(X, Y, Z) || 1;
      g.s(C[i][0], yt(R[j][0]), s * R[j][0], X / l, Y / l, Z / l, M.TOIT, codH(th[k / 3]), R[j][1] * 2, Math.abs(C[i][1]) * 2, C[i][2] < 1 || R[j][2] < 1 ? 1 : 0); }
    g.nappe(b, nc, nr, s > 0); }
  // Sous-face, rives, pannes et chevrons
  const T = (te, s) => (te * 32 + s) / 255, X0 = A - .02, Z0 = Bz - .02;
  for (const s of [-1, 1]) { if (!g.place(40, 60)) break; const N = [0, -ce, -s * se], d = (x, z, a) => g.s(x, yt(z) - ep - .03, s * z, ...N, M.SOUS, 0, 0, 0, 0, a); g.q(d(-XR, Z0, .55), d(XR, Z0, .55), d(XR, ZR, .85), d(-XR, ZR, .85)); for (const x of [-1, 1]) g.q(d(x * X0, 0, .5), d(x * XR, 0, .8), d(x * XR, Z0, .8), d(x * X0, Z0, .5));
    const f = (x, y) => g.s(x, y, s * ZR, 0, 0, s, M.BOIS, T(B.POUTRE, 5), (x + XR) / 14, yt(ZR) - y, 0, .9); g.q(f(-XR, yt(ZR) + .005), f(XR, yt(ZR) + .005), f(XR, yt(ZR) - ep), f(-XR, yt(ZR) - ep));
    for (const x of [-1, 1]) if (lv > 1) { const r = (z, y) => g.s(x * XR, yt(z) + y, s * z, x, 0, 0, M.BOIS, T(B.POUTRE, 9), z / 12, y + .3, 0, .95); g.q(r(0, .005), r(ZR, .005), r(ZR, -ep - .05), r(0, -ep - .05)); } else { const y = -ep / 2 - .02; g.piece([x * (XR + .012), yt(0) + y, 0], [x * (XR + .012), yt(ZR) + y, s * (ZR + .012)], [1, 0, 0], .022, [0, ce, s * se], ep / 2 + .035, B.POUTRE, .3 + .2 * s * x, 2); } }
  if (!lv) charpente(g, p, yt, XR, ZR, ce, se); if (lv < 2 && (p.genre === 'maison' || p.genre === 'auberge')) cheneau(g, p, yt, XR, ZR, lv);
  for (const c of p.chem) { const y0 = yt(c.z) - .4, y1 = yt(0) + c.h + (p.T0 > .3 ? .1 : 0); g.piece([c.x, y0, c.z], [c.x, y1, c.z], [1, 0, 0], c.l, [0, 0, 1], c.l * .85, p.pierre ? B.PIERRE : B.ENDUIT, .5, 1); const l = c.l + .09; if (!lv) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.piece([c.x + a * c.l * .75, y1, c.z + b * c.l * .62], [c.x + a * c.l * .75, y1 + .16, c.z + b * c.l * .62], [1, 0, 0], .045, [0, 0, 1], .045, B.PIERRE, .2, 0); const y = y1 + (lv ? .06 : .19); g.piece([c.x - l, y, c.z], [c.x + l, y, c.z], [0, 0, 1], l * .88, HAUT, .035, B.PIERRE, .7); if (lv < 2) coussin(g, c.x, c.z, l * .97, l * .85, y + .035, p.T0 * .62 + .04); }
}
function charpente(g, p, yt, XR, ZR, ce, se) {
  const { A, B: Bz, ep } = p, petit = p.genre === 'remise' || p.genre === 'grange', r = mulberry(p.o.id + 5), e = petit ? .7 : 1;
  if (p.genre !== 'eglise') { for (const x of [-1, 1]) for (const z of [0, -.52, .52, -1, 1]) { const Z = z * (Bz - .09), y = yt(Z) - ep - .11 * e; g.piece([x * (A - .05), y, Z], [x * (XR - .06), y, Z], [0, 0, 1], .075 * e, HAUT, .10 * e, B.POUTRE, r(), 1, .7); if (!petit && Math.abs(z) > .9 && p.H > 2.4) g.piece([x * A, y - .95, Z], [x * (A + p.og * .62), y - .08, Z], [0, 0, 1], .055, [.7, .7, 0], .055, B.POUTRE, r(), 0, .75); }
    const n = Math.round(XR * 2 / (petit ? 1 : .85)); if (!LEGER) for (const s of [-1, 1]) for (let i = 0; i <= n; i++) { const x = (i / n * 2 - 1) * (XR - .1), a = Bz - .05, b = ZR - .05; g.piece([x, yt(a) - ep - .05, s * a], [x, yt(b) - ep - .05, s * b], [1, 0, 0], .04, [0, ce, s * se], .05, B.POUTRE, r(), 1, .75, 2); } }
}
function cheneau(g, p, yt, XR, ZR, lv) { // chéneau, puis la descente contre l'angle du mur
  const { A, B: Bz, ep } = p; for (const s of [-1, 1]) { const y = yt(ZR) - ep * .6, z = s * (ZR + .075), n = lv ? 3 : 6; if (!g.place(n * 2, (n - 1) * 6)) return; const b = g.v; for (let i = 0; i < n; i++) { const a = Math.PI * i / (n - 1); for (const x of [-1, 1]) g.s(x * (XR - .03), y - Math.sin(a) * .07, z + Math.cos(a) * .075, 0, -Math.sin(a), Math.cos(a), M.ZINC, 0, 0, 0, 0, .9); } for (let i = 0; i + 1 < n; i++) g.q(b + i * 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2);
    const x = (s > 0 ? 1 : -1) * (A - .12), w = s * (Bz + .05), y1 = p.H - .35, y0 = p.sol(x, w); if (!lv) g.piece([x, y - .06, z], [x, y1, w], [1, 0, 0], .038, [0, .7, s * .7], .038, 0, .5, 0, .8, 0, M.ZINC); if (y0 < y1) g.piece([x, y1 + .02, w], [x, y0, w], [1, 0, 0], .038, [0, 0, 1], .038, 0, .5, 0, .9, 0, M.ZINC); }
}
function balcon(g, p, b, lv) {
  const { k, y, l, prof } = b, [nx, nz] = FACES[k], n = [nx, 0, nz], t = [nz, 0, -nx], pt = (e, h, d) => { const P = p.P(k, e, d); return [P[0], y + h, P[1]]; }, r = mulberry(p.o.id + b.j * 31), st = p.g * 5 % 1, HR = .98;
  g.piece(pt(-l, -.05, prof / 2), pt(l, -.05, prof / 2), n, prof / 2, HAUT, .045, B.POUTRE, .4, 2, .8);
  if (lv) { const c = [[-l, 0], [-l, prof], [l, prof], [l, 0]]; for (let i = 0; i < 3; i++) { if (!g.place(8, 12)) return; for (const s of [1, -1]) { const N = (i === 1 ? n : t.map((v) => v * (i ? 1 : -1))).map((v) => v * s), v = (j, h, q) => g.s(...pt(c[j][0], h, c[j][1]), ...N, M.PALIS, q, 0, 0, 0, s > 0 ? 1 : .6); g.q(v(i, .02, 0), v(i + 1, .02, 0), v(i + 1, HR + .04, 1), v(i, HR + .04, 1)); } } return; }
  const np = Math.max(3, Math.round(l * 2 / 1.35)), re = prof - .045; for (let i = 0; i <= np; i++) { const e = (i / np * 2 - 1) * (l - .05); g.piece(pt(e, -.12, .0), pt(e, -.12, prof - .02), t, .05, HAUT, .075, B.POUTRE, r(), 1, .6); g.piece(pt(e, -.02, re), pt(e, HR, re), t, .045, n, .045, B.POUTRE, r(), 0); }
  const cote = (a, c, N, V) => { // un garde-corps, du point a au point c (abscisse, avancée)
    const Q = (f, h) => pt(lerp(a[0], c[0], f), h, lerp(a[1], c[1], f)), D = Math.hypot(c[0] - a[0], c[1] - a[1]), li = (h, u, w, te) => g.piece(Q(0, h), Q(1, h), HAUT, u, N, w, te, r()); li(HR + .02, .03, .065, B.POUTRE); li(.10, .03, .025, B.POUTRE); li(HR - .10, .03, .025, B.POUTRE);
    if (st > .8) { for (const h of [.27, .48, .69]) li(h, .075, .014, B.MUR); return; } const pl = st < .5, m = Math.round(D / (pl ? .145 : .125)) * (LEGER ? .7 : 1) | 0, w = pl ? .058 : .022;
    for (let i = 0; i < m; i++) { const f = (i + .5) / m; if (!pl || LEGER) { g.piece(Q(f, .08), Q(f, HR - .06), V, w, N, w * .4 + .006, pl ? B.MUR : B.POUTRE, r(), 0, 1); continue; } // planches chantournées, comme aux fermes de Brizon
      if (!g.place(20, 48)) return; const y0 = .04 - .03 * r(), G = [[y0, .75], [.26, 1], [.42, .62], [.58, 1], [HR - .04, .85]], g0 = (B.MUR * 32 + (r() * 31 | 0)) / 255; for (const s of [1, -1]) { const b0 = g.v; for (const [h, q] of G) for (const x of [-1, 1]) { const P = Q(f, h); g.s(P[0] + V[0] * x * q * w + N[0] * .012 * s, P[1], P[2] + V[2] * x * q * w + N[2] * .012 * s, N[0] * s, 0, N[2] * s, M.BOIS, g0, h / 12, .06 + x * q * w, 0, s > 0 ? 1 : .7); } for (let q = 0; q < 4; q++) g.q(b0 + q * 2, b0 + q * 2 + 1, b0 + q * 2 + 3, b0 + q * 2 + 2); } } };
  cote([-l, re], [l, re], n, t); cote([-l + .03, .03], [-l + .03, re], t.map((v) => -v), n); cote([l - .03, .03], [l - .03, re], t, n);
  if (p.T0 > .28) { const P = p.P(k, 0, re), f = k < 2; coussin(g, P[0], P[1], f ? .06 : l, f ? l : .06, y + HR + .05, .10 + .08 * p.T0, f ? 1 : 7, f ? 7 : 1); }
}
function bucher(g, p, lv) {
  const { k, e, l, y, h, p: d } = p.bucher, [nx, nz] = FACES[k], n = [nx, 0, nz], t = [nz, 0, -nx]; if (!g.place(20, 30)) return; const pt = (a, b, c) => { const P = p.P(k, a, c); return [P[0], b, P[1]]; }, f = (a, b, c, N, q) => g.s(...pt(a, b, c), ...N, M.BUCHE, (a - e) / 6 + .5, (b - y) / 3, q, 0, clamp(.55 + (b - y) * .4));
  g.q(f(e - l, y, d, n, 0), f(e + l, y, d, n, 0), f(e + l, y + h, d, n, 0), f(e - l, y + h, d, n, 0)); for (const s of [-1, 1]) { const N = t.map((v) => v * s); g.q(f(e + s * l, y, 0, N, 1), f(e + s * l, y, d, N, 1), f(e + s * l, y + h, d, N, 1), f(e + s * l, y + h, 0, N, 1)); } g.q(f(e - l, y + h, 0, HAUT, 1), f(e + l, y + h, 0, HAUT, 1), f(e + l, y + h, d, HAUT, 1), f(e - l, y + h, d, HAUT, 1)); if (lv) return;
  const r = mulberry(p.o.id + 77); for (const s of [-1, 1]) g.piece(pt(e + s * (l + .05), y - .2, d - .04), pt(e + s * (l + .05), y + h + .22, d - .04), t, .035, n, .035, B.POUTRE, r(), 2); // la rangée du dessus, bûche par bûche
  for (let a = e - l + .07; a < e + l - .05;) { const R = .05 + .035 * r(), m = 7, c = [a, y + h + R * .55]; a += R * 1.95; if (!g.place(m * 3, m * 9)) return; const b = g.v, dd = d + .03 * (r() - .5), id = r(); for (let i = 0; i < m; i++) { const q = i / m * Math.PI * 2, x = Math.cos(q), z = Math.sin(q), N = [t[0] * x, z, t[2] * x]; g.s(...pt(c[0] + x * R, c[1] + z * R, dd), ...N, M.BUCHE, 0, 0, 1, id, .9); g.s(...pt(c[0] + x * R, c[1] + z * R, .05), ...N, M.BUCHE, 0, 0, 1, id, .4); g.s(...pt(c[0] + x * R, c[1] + z * R, dd), ...n, M.BUCHE, x * .5 + .5, z * .5 + .5, .5, id, 1); }
    for (let i = 0; i < m; i++) { const q = b + i * 3, u = b + (i + 1) % m * 3; g.q(q, q + 1, u + 1, u); if (i && i < m - 1) g.t(b + 2, q + 2, u + 2); } }
}
// La neige du sol s'arrête au mur : elle y remonte en langue, plus haute sous l'égout où le toit se décharge ; dégagée devant la porte
function collet(g, p) {
  const T = [], w = p.o, D = p.porte, tas = p.tuile ? .5 : 1; const tour = (X, Z, nx, nz, c) => T.push([X, Z, nx, nz, c]); for (const k of [0, 3, 1, 2]) { const L = p.L(k), [nx, nz] = FACES[k], n = Math.max(3, Math.round(L * 2 / (LEGER ? 1.1 : .5))); for (let i = 0; i <= n; i++) { const e = (i / n * 2 - 1) * L, P = p.P(k, e, -.04); tour(P[0], P[1], nx, nz, D && D.k === k ? smooth(D.hw + .25, D.hw + 1.1, Math.abs(e - D.e)) : 1); T[T.length - 1].push(k > 1 ? tas : .45, k); } }
  T.sort((a, b) => Math.atan2(a[1] / p.B, a[0] / p.A) - Math.atan2(b[1] / p.B, b[0] / p.A)); const N = T.length, R = [-.02, .10, .26, .48, .74, 1], nr = R.length; if (!g.place((N + 1) * nr, N * (nr - 1) * 6)) return; const h = new Float32Array((N + 1) * nr * 4), b = g.v;
  for (let i = 0; i <= N; i++) { const [X, Z, nx, nz, c, ta] = T[i % N], pr = T[(i + N - 1) % N], su = T[(i + 1) % N]; let mx = nx * 2 + pr[2] + su[2], mz = nz * 2 + pr[3] + su[3]; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l; const f = fbm(X * .45 + w.id, Z * .45, 2, 5), la = (.40 + .40 * f) * (.75 + .45 * ta), s0 = p.sol(X, Z), [wx, wz] = p.monde(X + mx * .3, Z + mz * .3), ep = p.sn.surface(wx, wz), H = smooth(.03, .22, ep) * c * (.05 + .24 * f * ta + .06 * ta);
    for (let j = 0; j < nr; j++) { const k = (i * nr + j) * 4, x = X + mx * la * R[j], z = Z + mz * la * R[j], so = p.sol(x, z), q = H * (1 - R[j]) ** 1.7 - .10 * smooth(.4, 1, R[j]) - (H < .03 ? .12 : 0); h[k] = x; h[k + 1] = (j ? so : s0) + q; h[k + 2] = z; h[k + 3] = q; } }
  for (let i = 0; i <= N; i++) for (let j = 0; j < nr; j++) { const k = (i * nr + j) * 4, a = ((i ? i - 1 : N - 1) * nr + j) * 4, c = ((i < N ? i + 1 : 1) * nr + j) * 4, d = (i * nr + Math.max(0, j - 1)) * 4, e = (i * nr + Math.min(nr - 1, j + 1)) * 4, ux = h[c] - h[a], uy = h[c + 1] - h[a + 1], uz = h[c + 2] - h[a + 2], vx = h[e] - h[d], vy = h[e + 1] - h[d + 1], vz = h[e + 2] - h[d + 2]; let X = uy * vz - uz * vy, Y = uz * vx - ux * vz, Z = ux * vy - uy * vx; let l = (Math.hypot(X, Y, Z) || 1) * (Y < 0 ? -1 : 1); X /= l; Y /= l; Z /= l; const x = h[k], z = h[k + 2], m = smooth(.2, .75, R[j]), ex = p.sol(x - .3, z) - p.sol(x + .3, z), ez = p.sol(x, z - .3) - p.sol(x, z + .3), en = Math.hypot(ex, .6, ez); X = lerp(X, ex / en, m); Y = lerp(Y, .6 / en, m); Z = lerp(Z, ez / en, m); l = Math.hypot(X, Y, Z); g.s(h[k], h[k + 1], h[k + 2], X / l, Y / l, Z / l, M.COLLET, codH(Math.max(0, h[k + 3])), Math.max(0, R[j]), 0, 0, .86 + .14 * R[j]); }
  for (let i = 0; i < N; i++) for (let j = 0; j + 1 < nr; j++) { const a = b + i * nr + j; g.q(a, a + nr, a + nr + 1, a + 1); }
}
function glacons(g, p) {
  const r = mulberry(p.o.id + 9), ZR = p.B + p.oe, XR = p.A + p.og, y = p.H - p.t * p.oe + p.ep * .4, n = LEGER ? 10 : 34; for (const s of [-1, 1]) { const o = r() * 9; for (let i = 0; i < n; i++) { const x = (r() * 2 - 1) * (XR - .1), f = fbm(x * .9 + o, s * 4, 2, 6), l = (.06 + .62 * smooth(.42, .78, f)) * (.35 + .8 * r()) * p.T0 * 1.7; if (l < .07 || !g.place(12, 9)) continue; const R = .014 + l * .035, z = s * (ZR + (p.genre === 'maison' || p.genre === 'auberge' ? .15 : .03)); for (let q = 0; q < 3; q++) { const a = q * 2.094 + i, b = a + 2.094, m = (a + b) / 2, N = [Math.cos(m), .08, Math.sin(m)]; g.t(g.s(x + Math.cos(a) * R, y, z + Math.sin(a) * R, ...N, M.GLACE), g.s(x + Math.cos(b) * R, y, z + Math.sin(b) * R, ...N, M.GLACE), g.s(x + .1 * l * (r() - .5), y - l, z, ...N, M.GLACE, 1)); } } }
}
// Clocher de Saint-Théodule : tour carrée enduite, baies jumelles, flèche basse de tôle aux rives relevées, croix
function clocher(g, p, lv) {
  const { x, z, l, h } = p.tour, bas = Math.min(p.sol(x - l, z + l), p.sol(x + l, z + l), p.sol(x - l, z - l), -1) - 1; for (const [nx, nz] of FACES) { if (!g.place(40, 60)) return; const v = (e, y, m, a = .9, b = 1, c = 0, d = 0) => g.s(x + nx * l + nz * e, y, z + nz * l - nx * e, nx, 0, nz, m, a, b, c, d), y0 = h - 1.75, y1 = h - .35, w = .36, S = .47; g.q(v(-l, bas, 0), v(l, bas, 0), v(l, y0, 0), v(-l, y0, 0)); g.q(v(-l, y1, 0), v(l, y1, 0), v(l, h, 0), v(-l, h, 0)); let c = -l; for (const s of [-S, S]) { g.q(v(c, y0, 0), v(s - w, y0, 0), v(s - w, y1, 0), v(c, y1, 0)); const H = (y1 - y0) / 2, q = (a, b) => v(s + a * w, (y0 + y1) / 2 + b * H, M.BAIE, (a * w + 2) / 4, (b * H + 2) / 4, w / 2, H / 2); g.q(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)); c = s + w; } g.q(v(c, y0, 0), v(l, y0, 0), v(l, y1, 0), v(c, y1, 0)); }
  const R = [[l + .28, h - .05], [l * .72, h + .62], [.03, h + 2.35]]; for (let i = 0; i < 2; i++) for (const [nx, nz] of FACES) { if (!g.place(4, 6)) return; const [a, y0] = R[i], [b, y1] = R[i + 1], n = Math.hypot(y1 - y0, a - b), c = (y1 - y0) / n, s = (a - b) / n, v = (r, e, y) => g.s(x + nx * r + nz * e * r, y, z + nz * r - nx * e * r, nx * c, s, nz * c, M.ZINC, 1); g.q(v(a, -1, y0), v(a, 1, y0), v(b, 1, y1), v(b, -1, y1)); }
  if (g.place(4, 6)) { const v = (a, b) => g.s(x + a * (l + .28), h - .05, z + b * (l + .28), 0, -1, 0, M.SOUS, 0, 0, 0, 0, .5); g.q(v(-1, -1), v(1, -1), v(1, 1), v(-1, 1)); } g.piece([x, h + 2.2, z], [x, h + 3.15, z], [1, 0, 0], .022, [0, 0, 1], .022, 0, .5, 1, 1, 0, M.ZINC); g.piece([x - .2, h + 2.86, z], [x + .2, h + 2.86, z], [0, 0, 1], .02, HAUT, .02, 0, .5, 2, 1, 0, M.ZINC);
}
function batir(g, p, lv) { g.w = p.n * 32; murs(g, p, lv); toit(g, p, lv); for (const b of p.balcons) balcon(g, p, b, lv); if (p.bucher && lv < 2) bucher(g, p, lv); if (!lv) { glacons(g, p); g.pied = g.i; collet(g, p); } }

// ---------------------------------------------------------------- lumière et matières
// Fiche d'un chalet (tChalet, 8 texels) : 0 place et hauteur à l'égout ; 1 cap (sin, cos), pente du toit, demi-largeur ; 2 demi-longueur, débords, haut du soubassement ; 3 enduit, grisaille du bois ;
// 4 bois, largeur des planches ; 5 volets, fenêtres allumées ; 6 toit, genre de couverture ; 7 tirage, épaisseur du toit, couvre-joints, menuiseries blanches
const FICHE = /* glsl */`uniform highp sampler2D tChalet, tEtat; const float CE=${(1.7 / DISS).toFixed(3)};
#define TX(i) texelFetch(tChalet,ivec2(i,vId),0)
`;
// Neige posée : elle s'affaisse avec le redoux, son bourrelet rentre ; NIV : 0 de près, 1 moyen, 2 loin
const POSE = /* glsl */`attribute vec4 aP, aN, aQ; flat varying int vM, vId;
vec4 P0, P1; float gS;
vec3 pose(out float h){ int k=int(aP.w+.5); vId=k>>5; vM=k&31; P0=TX(0); P1=TX(1); vec3 p=aP.xyz*${(1 / E).toFixed(9)}; gS=sqrt(clamp(snowLeft(P0.y+p.y),0.,1.)); h=0.;
  if(vM==${M.TOIT}||vM==${M.NEIGE}||vM==${M.COLLET}){ h=aQ.x*1.15-.15; float e=max(h,0.)*gS; if(vM==${M.TOIT}){ float o=smoothstep(.25,.8,gS); p.y+=h<0.?h*o:e; p.z+=sign(p.z)*aQ.y*.5*o; p.x+=sign(p.x)*aQ.z*.5*o; if(aQ.w>.5) e=max(e,.14*gS); } else p.y+=e-max(h,0.); h=e; }
  return p; }
vec3 monde(vec3 p){ return P0.xyz+vec3(p.x*P1.x+p.z*P1.y,p.y,p.z*P1.x-p.x*P1.y); }
float etat(){ return fadeT(texelFetch(tEtat,ivec2(vId,0),0)[NIV]); }
`;
const CH_VS = /* glsl */`${HEAD}${FICHE}${POSE}
varying vec3 vP, vN, vL, vNl; varying vec4 vQ; varying float vSun, vAO, vH, vFa, vG;
void main(){ float h; vec3 p=pose(h); vFa=etat();
#ifdef FONDU
  if(vFa<=0.||vFa>=1.&&vM!=${M.COLLET}){ gl_Position=vec4(0.,0.,-2.,1.); return; }
#else
  if(vFa<1.||vM==${M.COLLET}){ gl_Position=vec4(0.,0.,-2.,1.); return; }
#endif
  vP=monde(p); vL=aP.xyz*${(1 / E).toFixed(9)}; vNl=aN.xyz; vN=vec3(aN.x*P1.x+aN.z*P1.y,aN.y,aN.z*P1.x-aN.x*P1.y); vQ=aQ; vAO=aN.w; vH=h; vG=gS; vSun=atmosSun(vP)*mix(.07,1.,landShade(vP.xz)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const CH_CAST = /* glsl */`${HEAD}${FICHE}${POSE}
void main(){ float h; vec3 p=pose(h); if(etat()<.5||vM==${M.COLLET}||vM==${M.GLACE}){ gl_Position=vec4(0.,0.,-2.,1.); return; } gl_Position=projectionMatrix*viewMatrix*vec4(monde(p),1.); }`;
const CH_FS = /* glsl */`${HEAD}${FICHE} uniform highp sampler2DArray tMat; flat varying int vM, vId;
varying vec3 vP, vN, vL, vNl; varying vec4 vQ; varying float vSun, vAO, vH, vFa, vG;
float h1(float x){ return fract(sin(x*12.9898+4.1)*43758.5453); } float h2(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec4 mt(vec2 p, float l){ return texture(tMat,vec3(p,l)); }
vec3 T, U; float sd, hs, mac, mid; // tangentes de la face, tirage du chalet, hauteur au-dessus du sol, bruits
vec3 pousse(vec3 n, vec2 g, float k){ g=g*2.-1.; return normalize(n+k*(T*g.x+U*g.y)); }
// Planches : p.x en travers, p.y dans le fil. Chacune a son morceau de bois, son ton, son jeu
vec3 planches(vec2 p, float l, vec3 c, float gris, float cj, inout vec3 n, inout float ao, bool cou){
  vec2 dx=dFdx(p), dy=dFdy(p); float x=p.x/l, i=floor(x), f=x-i, w=fwidth(p.x), lo=smoothstep(.18,.7,w/l), a=mix(h1(i+sd*97.),.5,lo), b=mix(h1(i*1.7+sd*31.),.5,lo), j=min(f,1.-f)*l; vec2 e=vec2(.62,.30); vec4 t=textureGrad(tMat,vec3(p*e+vec2(a*7.3,b*5.1),0.),dx*e,dy*e);
  float ton=mix(1.,.70+.62*a,.85), jo=mix(smoothstep(.002,.011+w,j),.88,lo); c*=ton*(.42+1.02*t.b)*(.80+.40*t.a); c=mix(c,c*vec3(1.10,.94,.80),b*.5);
  float g=clamp(gris*(.55+.6*b+.5*(t.b-.5)),0.,1.); c=mix(c,vec3(1.03,1.,.95)*(.030+dot(c,vec3(.45,.42,.13))*1.55),g*.85);
  vec2 s=(t.rg*2.-1.)*.55; if(cj>.5){ float q=mix(smoothstep(.026+w*.7,.026-w*.7,j),.35,lo), bo=mix(smoothstep(.014+w,.0,abs(j-.028)),.30,lo); c*=mix(1.,.84+.3*b,q); ao*=1.-.42*bo*(1.-q); jo=1.; s.x+=(f<.5?1.:-1.)*bo*.5; } else { ao*=mix(.30,1.,jo); s.x+=(f<.5?-1.:1.)*(1.-smoothstep(.0,.016+w,j))*.6; }
  s*=smoothstep(.09,.012,w); n=normalize(n+(cou?U:T)*s.x+(cou?T:U)*s.y); return c; }
vec3 neigeur(float d){ return SNOW_ALB*mix(.90,1.,smoothstep(1150.,1350.,vP.y/.3+1000.))*d; }
vec3 enduit(vec2 p, vec3 c, inout vec3 n){ vec4 t=mt(p*.52+sd,1.); float f=mt(vec2(p.x*.9+sd*3.,p.y*.045+sd),1.).a; n=pousse(n,t.rg,.42); c*=(.78+.44*mac)*(.86+.28*mid)*(.84+.32*t.b); c=mix(c,c*vec3(.72,.70,.68),smoothstep(.56,.80,f)*.45*smoothstep(.62,.38,mac)); return mix(c,c*vec3(.98,.90,.76),smoothstep(.5,.75,mac)*.5); }
vec3 moellons(vec2 p, vec3 e, inout vec3 n, inout float ao){ vec4 t=mt(p*.40+sd*3.,2.); vec3 q=mix(vec3(.300,.280,.245),vec3(.200,.192,.182),t.a); q=mix(q,vec3(.36,.285,.195),smoothstep(.70,.86,fract(t.a*7.3))); q*=.72+.62*t.b; float j=smoothstep(.36,.20,t.b); q=mix(q,e*.78,j); vec3 m=n; n=pousse(n,t.rg,.75); ao*=mix(1.,.80,j); float r=smoothstep(.50,.60,mac*.7+mid*.3); if(r>0.){ vec3 a=enduit(p,e,m); q=mix(q,a,r); n=normalize(mix(n,m,r)); } return q*(.82+.36*mid); }
vec3 vitre(vec3 n, vec3 V, float lit, vec2 q, float rid){ // reflet du ciel et de la lisière, rideau, lampe
  n=normalize(n+T*(mt(q*.21+sd,1.).r-.5)*.05+U*(mt(q*.17,1.).g-.5)*.05); vec3 R=reflect(-V,n); float f=.05+.95*pow(1.-max(dot(n,V),0.),5.), li=.10+.22*mt(vec2(atan(R.z,R.x)*.35,.3),1.).a; vec3 c=mix(uAmbDn*.50,mix(uAmbDn*.10,atmosSky(normalize(vec3(R.x,max(R.y,.04),R.z)))*.85,smoothstep(li-.03,li+.04,R.y)),smoothstep(-.03,.0,R.y));
  vec3 d=atmosAmbient(n)*mix(vec3(.012,.013,.015),vec3(.33,.32,.29),rid); d=mix(d,vec3(1.40,.74,.29)*(.30+.45*rid+.95*exp(-dot(q-vec2(.22,.18),q-vec2(.22,.18))*7.)),lit); return d*(1.-f)+c*f*1.15; }
void main(){
  float fa=1.;
#ifdef FONDU
  fa=vFa; if(vM==${M.COLLET}) fa*=smoothstep(.60,.06,vQ.y+(mt(vP.xz*.9,1.).a-.5)*.35)+(ign(gl_FragCoord.xy)-.5)*.25*step(.02,vQ.y); fa=couv4(fa); if(fa<.03) discard;   // la neige du pied des murs se perd dans celle du sol
#endif
  vec4 t0=TX(0), t1=TX(1), t3=TX(3), t4=TX(4), t7=TX(7); sd=t7.x; vec3 N=normalize(vN), n=N, V=normalize(uCam-vP), alb=vec3(.3), add=vec3(0.); bool pg=abs(vNl.x)>abs(vNl.z); vec2 p=vec2(pg?vL.z:vL.x,vL.y); T=pg?vec3(t1.y,0.,t1.x):vec3(t1.x,0.,-t1.y); U=vec3(0.,1.,0.);
  float ao=vAO, spec=0., gl=24., hr=t0.w+t1.z*(t1.w-abs(vL.z))-vL.y, k0=pg?.31:.77; hs=vQ.x*16.-4.; mac=mt(p*.105+vec2(k0,sd*5.),1.).a; mid=mt(p.yx*.37+vec2(sd,k0),1.).a; bool mur=vM<=${M.PLH}, sn=false; if(mur&&vQ.y>.5) hr=9.; if(!mur) hs=9.;
  float sous=mix(.46,1.,smoothstep(-.05,1.35,hr)); vec3 encadre=t7.w>.5?vec3(.60,.59,.55):vec3(.270,.165,.088);
  if(vM==${M.TOIT}||vM==${M.NEIGE}||vM==${M.COLLET}){
    float a=mt(vP.xz*.137+sd,1.).a, b=mt(vP.zx*.53,1.).a, tr=vM==${M.NEIGE}?1.:smoothstep(0.,.035,vH-(vM==${M.TOIT}?.012+.13*smoothstep(.36,.68,a*.5+b*.5)*(1.-.85*vQ.w)+.2*smoothstep(.42,.28,vG):-1.)); vec4 g=mt(vP.xz*.42,1.); T=vec3(1.,0.,0.); U=vec3(0.,0.,1.);
    vec3 m=pousse(N,g.rg,.22); m.xz+=vec2(a-mt(vP.xz*.137+vec2(sd+.02,sd),1.).a,a-mt(vP.xz*.137+vec2(sd,sd+.02),1.).a)*1.3; float ds=smoothstep(.1,-.5,N.y); m=normalize(vec3(m.x,max(m.y,.22),m.z)); vec3 c=neigeur(.87+.07*a+.06*b)*(1.-.16*ds); float o=vM==${M.TOIT}?mix(.80,1.,smoothstep(-.1,.5,N.y)):vAO; sn=true;
    if(tr<.996){ vec4 t6=TX(6); float ce=inversesqrt(1.+t1.z*t1.z), sg=vL.z<0.?-1.:1., w=abs(vL.z)/ce; vec2 q=vec2(vL.x,w); T=vec3(t1.x,0.,-t1.y); U=vec3(t1.y*sg*ce,-t1.z*ce,t1.x*sg*ce); n=N; vec3 r=t6.rgb; int ge=int(t6.w+.5);
      if(ge==0){ vec4 t=mt(q/vec2(2.4,2.7)+sd,3.); r*=(.58+.80*t.a)*(.42+.92*t.b); n=pousse(n,t.rg,.9); ao=.55+.5*t.b; r=mix(r,vec3(.075,.080,.052),smoothstep(.56,.74,b*.5+a*.5)*.55); spec=.12; }
      else { float l=ge==4?.22:.46, x=q.x/l, f=fract(x), nr=smoothstep(.16,.02,abs(f-.5))*smoothstep(.5,.1,fwidth(x)), ro=smoothstep(.42,.70,a*.6+mt(vec2(q.x*.8,q.y*.09)+sd,1.).a*.5); if(ge==3){ float pl=h2(vec2(floor(q.x/.95),floor(q.y/2.3))+sd*9.); ro=max(ro*.5,step(.52,pl)*(.7+.3*b)); } else ro*=ge==2?.95:.28; r=mix(r*(.82+.36*b),vec3(.185,.088,.050)*(.6+.8*b),ro); r*=.9+.25*nr; n=normalize(n+T*(f<.5?-.45:.45)*nr); ao=1.-.3*smoothstep(.10,.0,abs(f-.33))*step(ge==4?0.:2.,1.); spec=.45*(1.-ro); gl=36.; }
      alb=mix(r*.82,c,tr); n=normalize(mix(n,m,tr)); ao=mix(ao,o,tr); spec*=1.-tr; } else { alb=c; n=m; ao=o; } }
  else if(vM==${M.ENDUIT}){ alb=enduit(p,t3.rgb,n); }
  else if(vM==${M.PIERRE}){ alb=moellons(p,t3.rgb,n,ao); }
  else if(vM==${M.PLV}||vM==${M.PLH}){ bool c=vM==${M.PLH}; float expo=.62+.38*dot(N.xz,vec2(-.55,.83)), g=t3.w*expo*smoothstep(.15,1.9,hr+(mac-.5)*2.2); alb=planches(c?p.yx:p,t4.w,t4.rgb,g,t7.z*(c?0.:1.),n,ao,c); float f=mt(vec2(p.x*1.1+sd*2.,p.y*.05),1.).a; alb*=(.78+.44*mac)*(1.-(c?.16:.42)*smoothstep(.54,.76,f)*smoothstep(.2,1.2,hr)); if(c){ float j=min(fract(vL.y/t4.w),1.-fract(vL.y/t4.w)); ao*=.86+.14*smoothstep(.0,.3,j); } }
  else if(vM==${M.FEN}||vM==${M.CLOS}||vM==${M.PORTE}||vM==${M.BAIE}){
    vec2 q=vQ.xy*4.-2., g=vQ.zw*2., aq=abs(q); float w=fwidth(q.x)+.002, id=vAO; vec4 t5=TX(5); ao=1.;
    if(vM==${M.BAIE}){ float y=q.y-(g.y-g.x), r=y>0.?length(vec2(q.x,y)):aq.x; float d=r-g.x+.07; float f=fract(q.y*7.); alb=mix(vec3(.022,.020,.018)+t4.rgb*.7*smoothstep(.25,.6,f)*(1.-.5*f),vec3(.42,.40,.35)*(.8+.4*mid),smoothstep(-w,w,d)); vec3 a=enduit(p,t3.rgb,n); alb=mix(alb,a,smoothstep(-w,w,r-g.x)); ao*=mix(.6,1.,smoothstep(-.12,.0,d)); }
    else if(vM==${M.PORTE}){ bool gr=g.x>.6; vec3 c=gr?t4.rgb*1.15:mix(t5.rgb,t4.rgb,step(.6,id)); alb=planches(q+vec2(3.,0.),gr?.17:.115,c,gr?t3.w*.8:.15,0.,n,ao,false); vec2 m=gr?vec2(abs(aq.x-g.x*.5),0.):vec2(9.); float ca=min(min(g.x-aq.x,g.y-aq.y),gr?aq.x:9.); ao*=mix(.45,1.,smoothstep(0.,.05+w,ca)); float br=smoothstep(.055+w,.055,abs(aq.y-g.y*.62)); if(gr) alb*=mix(1.,1.18,br); else { float vi=step(id,.55); vec2 d=abs(q-vec2(0.,.48))-vec2(.24,.30); float e=max(d.x,d.y); if(vi>.5){ float cr=min(aq.x,abs(q.y-.48)); vec3 vt=vitre(N,V,0.,q,.35); float k=smoothstep(w,-w,e)*smoothstep(.010,.014+w,cr); alb*=1.-k; add=vt*k; alb*=mix(.55,1.,smoothstep(0.,.03+w,abs(e))); } alb=mix(alb,vec3(.10),smoothstep(.022+w,.022,length((q-vec2(g.x*.80,-.05))*vec2(1.,.45)))); } ao*=.82; }
    else if(aq.x>g.x+.012||vM==${M.CLOS}){ bool cl=vM==${M.CLOS}; float x=cl?aq.x:aq.x-g.x-.055, l=g.x, ca=min(min(x,l-x),g.y-aq.y); alb=planches(vec2(q.x+sd*7.,q.y),.115,t5.rgb*1.12,t3.w*.30,0.,n,ao,false); ao=mix(1.,ao,.45); float b=smoothstep(.034+w,.034,abs(aq.y-g.y*.62)); alb*=mix(1.,1.16,b); ao*=mix(1.,.62,smoothstep(.04,.0,abs(aq.y-g.y*.62+(q.y>0.?.05:-.05)))*(1.-b)); float h=smoothstep(-w,w,ca); vec3 a=vec3(0.); alb*=mix(.25,1.,h); ao*=cl?.86:1.; }
    else { float pet=step(g.x,.3), hy=pet>.5?aq.y:abs(aq.y-g.y*(g.y>.8?.36:.34)), me=min(min(g.x-aq.x,g.y-aq.y)-.045,aq.x-.028), d=min(me,(g.y>.8&&q.y<-g.y*.36)?hy-.03:hy-.013); float cad=smoothstep(w,-w,d); float pli=.55+.45*sin(q.x*46.+3.*sin(q.y*3.+id*9.)), co=step(.35,id)*(1.-pet), ouv=g.x*(.35+.55*fract(id*7.1)), rid=co*max(smoothstep(ouv-.03,ouv+.04,aq.x+.10*smoothstep(.2,-.6,q.y)),step(.72,id)*step(q.y,-g.y*.02))*(.62+.38*pli); // rideaux de dentelle, tirés sur les côtés
      float lit=t5.w*step(fract(id*3.7),.26)*smoothstep(1.30,1.05,uHours+.25*id); vec3 vt=vitre(N,V,lit,q,rid); alb=encadre*(.78+.4*mt(q.yx*.8+id,0.).b); ao*=mix(.62,1.,smoothstep(.0,-.02-w,d)); add=vt*(1.-cad)*mix(.55,1.,sous); alb*=cad; ao*=mix(.70,1.,smoothstep(0.,.18,g.y-q.y)); } }
  else if(vM==${M.BOIS}){ int te=int(vQ.x*255./32.+.001); float g=fract(vQ.x*255./32.+.001); vec2 q=vec2(vQ.z+g*9.,vQ.y*12.+g*5.); if(te==${B.PIERRE}||te==${B.ENDUIT}){ vec4 t=mt(vL.xz*.5+vL.y*.37+g,1.); alb=(te==${B.PIERRE}?vec3(.285,.275,.255):t3.rgb*.92)*(.72+.56*t.a)*(.86+.28*t.b); n=normalize(N+(t.r-.5)*.3*vec3(1.,0.,0.)+(t.g-.5)*.3*vec3(0.,1.,0.)); }
    else { vec4 t=mt(q*vec2(1.1,.34),0.); vec3 c=te==${B.VOLET}?TX(5).rgb:te==${B.CLAIR}?encadre:te==${B.POUTRE}?t4.rgb*.80:t4.rgb; alb=c*(.45+1.02*t.b)*(.74+.52*g)*(.85+.3*t.a); alb=mix(alb,vec3(1.03,1.,.95)*(.03+dot(alb,vec3(.33))*1.45),te==${B.MUR}||te==${B.POUTRE}?t3.w*.55*vAO*vAO:t3.w*.18); } if(te!=${B.ENDUIT}&&te!=${B.PIERRE}&&hr>0.&&hr<2.) ao*=mix(.8,1.,sous); sous=1.; }
  else if(vM==${M.SOUS}){ T=vec3(t1.x,0.,-t1.y); U=vec3(t1.y,0.,t1.x); alb=planches(vec2(vL.x,vL.z),.17,t4.rgb*1.1,.10,0.,n,ao,false); ao*=.80; }
  else if(vM==${M.PALIS}){ float x=p.x/.145, f=fract(x), w=fwidth(x), h=vQ.x; alb=planches(p,.145,t4.rgb,t3.w*.6,0.,n,ao,false); float ga=smoothstep(.40-w,.40+w,abs(f-.5)); alb*=mix(1.,.34,mix(ga,.2,smoothstep(.3,.9,w))*step(h,.92)); ao*=mix(.7,1.,smoothstep(.80,.93,h)+smoothstep(.9,.0,h)*.9); sous=1.; if(h>.95){ float s=smoothstep(.35,.6,vG); alb=mix(alb,neigeur(.92),s); n=normalize(mix(n,vec3(0.,1.,0.),s*.7)); } }
  else if(vM==${M.BUCHE}){ if(vQ.z<.25){ vec4 t=mt(vec2(vQ.x*6.,vQ.y*3.)*.62+sd,4.); alb=mix(vec3(.40,.265,.150),vec3(.235,.175,.120),t.a)*(.25+1.05*t.b); n=pousse(n,t.rg,.6); ao*=.25+.8*smoothstep(.05,.5,t.b); } else if(vQ.z>.75){ vec4 t=mt(vec2(vL.y*1.6+vL.x,vL.z+vL.x*.4),0.); alb=vec3(.12,.095,.07)*(.5+t.b); } else { vec2 q=vQ.xy*2.-1.; float r=length(q); alb=mix(vec3(.42,.28,.16),vec3(.25,.19,.13),vQ.w)*(.75+.25*sin(r*20.))*mix(1.,.35,smoothstep(.86,.96,r)); } }
  else if(vM==${M.GLACE}){ alb=vec3(.50,.60,.68)*.8; spec=1.6; gl=70.; ao=.9; n=normalize(mix(N,vec3(0.,1.,0.),.25)); }
  else if(vM==${M.ZINC}){ alb=vec3(.27,.285,.295)*(.75+.5*mt(vL.xz*.3+vL.y*.2,1.).a); spec=.35; gl=30.; if(vQ.x>.9){ vec2 q=vec2(pg?vL.z:vL.x,vL.y); float f=fract(q.x*2.4+.5); ao*=mix(.7,1.,smoothstep(.0,.08,abs(f-.5))); alb*=.8; float s=smoothstep(.42,.60,mt(q*.35+k0,1.).a+.55*(N.y-.45)+.25*(vG-.6)); alb=mix(alb,neigeur(.95),s*.9); spec*=1.-s; } sous=1.; }
  if(mur){ float a=hs+(mid-.5)*.8; alb*=mix(vec3(.52,.51,.50),vec3(1.),smoothstep(.0,.95,a)); ao*=mix(.80,1.,smoothstep(-.05,.75,hs)); // pied humide, puis neige plaquée en bas et du côté du vent
    float ve=smoothstep(.2,.9,dot(N.xz,WIND))*smoothstep(1380.,1620.,vP.y/.3+1000.), fi=mt(p*1.7+sd,1.).a, s=smoothstep(.0,.16,.04+.20*vG+.5*ve*mac-hs-(mid-.45)*.35-(fi-.5)*.30)*smoothstep(.35,.7,vG); s=max(s,ve*smoothstep(.55,.95,mac*.6+fi*.5)*.5); alb=mix(alb,neigeur(.95),s); n=normalize(mix(n,N,s*.6)); }
  if(!sn&&vM!=${M.SOUS}&&vM!=${M.GLACE}){ ao*=sous; if(N.y>.8&&vM!=${M.ZINC}){ vec4 t2=TX(2); float ab=min(t2.x+t2.z-abs(vL.x),t1.w+t2.y-abs(vL.z)), s=smoothstep(.34,.52,mt(vP.xz*.9,1.).a+.55*(vG-.45)-(hr>0.?.75*smoothstep(.02,.45,ab):0.))*.92; alb=mix(alb,neigeur(.96),s); n=normalize(mix(n,N,s)); ao=mix(ao,max(ao,.8),s); } }
  vec3 g=normalize(vN), H=normalize(V+uSunDir); float su=vSun<.01?0.:vSun*castShadow(vP,g)*smoothstep(-.16,.04,dot(g,uSunDir)); vec3 c=propLit(alb,n,su,ao)+atmosDirect(su*spec)*pow(max(dot(n,H),0.),gl)*step(0.,dot(n,uSunDir))+add; if(spec>0.) c+=spec*.10*atmosAmbient(reflect(-V,n));
  gl_FragColor=vec4(atmosApply(c,vP),fa);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// Fumée : bouffées qui montent, se couchent au vent et se perdent. aF : place de la cheminée ; aG : rang de la bouffée, tirage
const FUM_VS = /* glsl */`${HEAD} attribute vec4 aF; attribute vec2 aG; varying vec2 vU; varying float vA; varying vec3 vP; void main(){ float t=fract(uTime*.052+aG.x), s=aG.y*6.283+aG.x*40.; vec3 c=aF.xyz+vec3(.94,0.,.34)*(1.1*t+7.*t*t)+vec3(0.,5.2*pow(t,.72),0.)+vec3(sin(s+uTime*.5+t*4.),.3*sin(s*2.),cos(s*1.3+uTime*.4))*.55*t; float r=.13+1.55*t; vU=position.xy*2.; float a=s+t*1.6; vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*2.*r; vec4 v=viewMatrix*vec4(c,1.); v.xy+=q; vP=c; vA=aF.w*smoothstep(0.,.05,t)*pow(1.-t,1.25)*smoothstep(1.75,1.25,uHours); gl_Position=projectionMatrix*v; if(vA<.002) gl_Position=vec4(0.,0.,-2.,1.); }`;
const FUM_FS = /* glsl */`${HEAD}${DEPTH_GLSL} uniform highp sampler2DArray tMat; varying vec2 vU; varying float vA; varying vec3 vP; void main(){ float r=length(vU), n=texture(tMat,vec3(vU*.22+vP.xz*.03,1.)).a; float a=vA*.8*smoothstep(1.,.15,r+(n-.5)*1.3)*softZ(.5); if(a<.003) discard; vec3 c=atmosAmbient(vec3(0.,.6,0.))*vec3(.80,.83,.88)*(.80+.4*n); gl_FragColor=vec4(atmosApply(c,vP)*a,a); }`;
const CON_VS = `${HEAD} uniform highp sampler2D tEtat; attribute vec4 aU; attribute float aI; varying vec4 vU; varying vec3 vP; void main(){ vec4 e=texelFetch(tEtat,ivec2(int(aI+.5),0),0); vU=aU; vU.w*=max(fadeT(e.x),max(fadeT(e.y),fadeT(e.z))); vP=aU.xyz; gl_Position=projectionMatrix*viewMatrix*vec4(aU.xyz+normalize(cameraPosition-aU.xyz)*.3,1.); }`;
const CON_FS = `${HEAD} varying vec4 vU; varying vec3 vP; void main(){ vec3 T=atmosApply(vec3(1.),vP)-atmosApply(vec3(0.),vP); float k=vU.w*smoothstep(${MI.toFixed(1)},${(MI * .6).toFixed(1)},distance(vP,uCam)); gl_FragColor=vec4(atmosTrameMul(vec3(1.)-k*T.g*vec3(1.,.96,.88),ign(gl_FragCoord.xy)-.5),1.); }`;

// ---------------------------------------------------------------- vue
const NON = 9e9, val = (value) => ({ value });
export class ChaletsView {
  constructor(ctx) {
    const w = ctx.world, L = w.chalets, n = L.length, t = performance.now(); this.ctx = ctx; this.group = new THREE.Group(); this.group.name = 'chalets'; ctx.scene.add(this.group);
    this.plans = []; for (const o of L) { const v = this.plans.filter((p) => Math.hypot(p.o.x - o.x, p.o.z - o.z) < 26), p = new Plan(o, ctx, TOITS[o.id], v); p.n = this.plans.length; this.plans.push(p); }
    this.fiche = new Float32Array(n * 32); this.plans.forEach((p, i) => this._fiche(p, i * 32)); const dt = (d, x, y) => { const t = new THREE.DataTexture(d, x, y, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    this.etat = new Float32Array(n * 4).fill(NON); this.tEtat = dt(this.etat, n, 1); this.niv = new Int8Array(n).fill(-1); this.fin = new Map(); this.U = { ...propUniforms, tChalet: val(dt(this.fiche, 8, n)), tEtat: val(this.tEtat), tMat: val(matieres()) };
    const mat = (NIV, f) => new THREE.ShaderMaterial({ vertexShader: CH_VS, fragmentShader: CH_FS, uniforms: this.U, defines: f ? { NIV, FONDU: 1 } : { NIV }, ...(f ? COVER : {}) }), omb = (NIV) => new THREE.ShaderMaterial({ vertexShader: CH_CAST, fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }', uniforms: this.U, defines: { NIV }, side: THREE.DoubleSide, colorWrite: false }); this.mats = [0, 1, 2].map((i) => [mat(i), mat(i, 1), omb(i)]);
    this.lots = []; const g = new Macon(65000, 130000), loin = (p) => p.o.d < (LEGER ? 110 : 150); this._lots(g, 1, 80, this.plans.filter(loin)); this._lots(g, 2, 420, this.plans); this.aMi = this.plans.map(loin); this._contacts(this.plans.filter(loin)); this._fumees();
    this.cases = Array.from({ length: CASES }, () => { const m = new Macon(NV, NI), e = this._maillage(m.P, m.N, m.Q, m.I, 0); for (const a of Object.values(e.g.attributes)) a.setUsage(THREE.DynamicDrawUsage); e.g.index.setUsage(THREE.DynamicDrawUsage); return { ...e, m, n: -1, d: 0 }; }); this.ou = new Int8Array(n).fill(-1); this.c = new THREE.Vector3(NaN); this.d = new Float32Array(n); this.pic = 0; this.cuit = performance.now() - t;
  }
  _fiche(p, i) {
    const F = this.fiche, o = p.o, r = mulberry(o.id + 3), va = (c) => { const l = .88 + .24 * r(), t = (r() - .5) * .07; return [c[0] * l * (1 + t), c[1] * l, c[2] * l * (1 - t)]; }, ge = { b: 0, o: 0, g: 1, u: 1, c: 4, r: 2, m: 3 }[p.toit]; F.set([o.x, o.y, o.z, p.H, p.s, p.c, p.t, p.B, p.A, p.oe, p.og, p.hb, ...va(p.genre === 'eglise' ? [.60, .51, .37] : ENDUITS[p.iE]), p.use, ...va(BOISES[p.iB]), p.larg, ...va(VOLETS[p.iV]), p.feu ? 1 : 0, ...va(p.cT), ge, p.g, p.ep, p.cj ? 1 : 0, r() < .4 ? 1 : 0], i);
  }
  _maillage(P, N, Q, I, lv, sph = new THREE.Sphere()) {
    const g = new THREE.BufferGeometry(); g.setAttribute('aP', new THREE.BufferAttribute(P, 4)); g.setAttribute('aN', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aQ', new THREE.BufferAttribute(Q, 4, true)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = sph;
    const h = new THREE.BufferGeometry(); if (!lv) { Object.assign(h.attributes, g.attributes); h.setIndex(g.index); h.boundingSphere = sph; }   // de près : mêmes tampons, réduits d'ordinaire à la neige du pied des murs
    const [a, b] = this.mats[lv].slice(0, 2).map((m, f) => { const x = new THREE.Mesh(f && !lv ? h : g, m); x.matrixAutoUpdate = false; x.visible = false; x.renderOrder = f ? -52 : -150 + lv; x.name = 'chalets' + lv; this.group.add(x); return x; }); this.ctx.shadows?.add(a, this.mats[lv][2]); return { g, h, a, b, sph };
  }
  // Bâtiments d'un même carré, réunis en un maillage
  _lots(g, lv, cote, L) {
    const T = new Map(); for (const p of L) { const k = Math.floor(p.o.x / cote) + ',' + Math.floor(p.o.z / cote); (T.get(k) || T.set(k, []).get(k)).push(p); }
    for (const l of T.values()) { let q = []; g.zero(); const clore = () => { if (!q.length) return; const b = new THREE.Box3(); for (const p of q) { const r = Math.hypot(p.A, p.B) + 2.5; b.expandByPoint(new THREE.Vector3(p.o.x - r, p.o.bas - 2, p.o.z - r)); b.expandByPoint(new THREE.Vector3(p.o.x + r, p.o.y + p.H * 2.4 + p.B + 2, p.o.z + r)); }
        this.lots.push({ ...this._maillage(g.P.slice(0, g.v * 4), g.N.slice(0, g.v * 4), g.Q.slice(0, g.v * 4), g.I.slice(0, g.i), lv, b.getBoundingSphere(new THREE.Sphere())), lv, l: q.map((p) => p.n) }); q = []; g.zero(); };
      for (const p of l) { if (g.v > g.nv - 5000 || g.i > g.ni - 9000) clore(); batir(g, p, lv); q.push(p); } clore(); }
  }
  // Ombre de contact : un anneau qui épouse la neige tout autour, sans soleil comme avec
  _contacts(L) {
    const R = [[-.04, 0, .95], [-.04, .44, .24], [.3, .36, .13], [1.0, .15, .02], [2.5, 0, 0]], pas = 1.4, V = [], N = [], I = []; for (const p of L) { const c = []; for (const k of [0, 3, 1, 2]) { const l = p.L(k), n = Math.max(2, Math.round(l * 2 / pas)), [nx, nz] = FACES[k]; for (let i = 0; i <= n; i++) { const P = p.P(k, (i / n * 2 - 1) * l); c.push([P[0], P[1], nx, nz]); } }
      c.sort((a, b) => Math.atan2(a[1] / p.B, a[0] / p.A) - Math.atan2(b[1] / p.B, b[0] / p.A) || 0); const b = V.length / 4, n = c.length; for (let i = 0; i < n; i++) { const [x, z] = c[i], a = c[(i + n - 1) % n], s = c[(i + 1) % n]; let nx = c[i][2] * 2 + a[2] + s[2], nz = c[i][3] * 2 + a[3] + s[3]; const l = Math.hypot(nx, nz); nx /= l; nz /= l; for (const [d, k, h] of R) { const X = x + nx * d, Z = z + nz * d, W = p.monde(X, Z); V.push(W[0], p.sol(X, Z) + p.o.y + h, W[1], k); N.push(p.n); } }
      for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const u = b + i * 5 + j, v = b + (i + 1) % n * 5 + j; I.push(u, v, v + 1, u, v + 1, u + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('aU', new THREE.Float32BufferAttribute(V, 4)); g.setAttribute('aI', new THREE.Uint16BufferAttribute(N, 1)); g.setIndex(V.length / 4 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1)); const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: CON_VS, fragmentShader: CON_FS, uniforms: this.U, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, side: THREE.DoubleSide })); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = -50; this.group.add(m); this.contact = m;
  }
  _fumees() { // deux ou trois feux du matin, près du départ
    const L = this.plans.filter((p) => p.feu && p.chem.length && p.o.d < 60 && (p.o.s < 60 || p.o.s > 290 && p.o.s < 330)).sort((a, b) => a.o.s - b.o.s || a.o.d - b.o.d), q = L.filter((p, i) => !i || L.slice(0, i).every((o) => Math.hypot(o.o.x - p.o.x, o.o.z - p.o.z) > 14)).slice(0, 4), F = [], G = [], N = LEGER ? 9 : 16; for (const p of q) { const c = p.chem[0], [x, z] = p.monde(c.x, c.z), y = p.o.y + p.H + p.t * p.B + p.ep + c.h + .35; for (let i = 0; i < N; i++) { F.push(x, y, z, 1); G.push(i / N, hash2(i, p.o.id, 4)); } }
    if (!F.length) return; const pl = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = pl.index; g.setAttribute('position', pl.attributes.position); g.setAttribute('aF', new THREE.InstancedBufferAttribute(new Float32Array(F), 4)); g.setAttribute('aG', new THREE.InstancedBufferAttribute(new Float32Array(G), 2)); g.instanceCount = F.length / 4;
    const m = this.fumee = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: FUM_VS, fragmentShader: FUM_FS, uniforms: { ...this.U, ...depthUniforms }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); m.frustumCulled = false; m.renderOrder = 2; m.layers.set(FX); this.group.add(m);
  }
  // Sculpte le chalet n dans une case ; les tampons gardent leur taille, on n'en renvoie que le début
  _sculpter(e, n) {
    if (e.n >= 0) this.ou[e.n] = -1; const p = this.plans[n], m = e.m, t = performance.now(); m.zero(); batir(m, p, 0); e.pied = m.pied; e.n = n; this.ou[n] = this.cases.indexOf(e); const r = Math.hypot(p.A, p.B) + 2.5; e.sph.center.set(p.o.x, p.o.y + p.H * .5, p.o.z); e.sph.radius = Math.hypot(r, p.H + p.B); if (p.tour) e.sph.radius += p.H * 2;
    for (const k of ['aP', 'aN', 'aQ']) { const a = e.g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, m.v * 4); a.needsUpdate = true; } const i = e.g.index; i.clearUpdateRanges(); i.addUpdateRange(0, m.i); i.needsUpdate = true; e.g.setDrawRange(0, m.i); this.pic = Math.max(this.pic, performance.now() - t); this.max = Math.max(this.max || 0, m.v); this.maxi = Math.max(this.maxi || 0, m.i); if (m.plein) this.debord = (this.debord || 0) + 1;
  }
  _met(n, lv, now, net) { // passe le chalet n au détail lv (-1 : caché)
    const o = this.niv[n]; if (o === lv) return; const E = this.etat, k = n * 4; if (net) { E[k] = E[k + 1] = E[k + 2] = NON; if (lv >= 0) E[k + lv] = 0; this.fin.delete(n); } else { for (let i = 0; i < 3; i++) if (i !== o && i !== lv) E[k + i] = NON; if (o >= 0) E[k + o] = -now; if (lv >= 0) E[k + lv] = now; this.fin.set(n, now + DISS); } this.niv[n] = lv; this.sale = true;
  }
  // La vue de la caméra au skieur ne doit pas buter sur un mur : le chalet qui la coupe s'efface
  _coupe(p, a, b) { const X = [], o = p.o; for (const q of [a, b]) { const x = q.x - o.x, z = q.z - o.z; X.push([x * p.s - z * p.c, q.y - o.y, x * p.c + z * p.s]); } let t0 = 0, t1 = 1; const m = [[-p.A - .25, p.A + .25], [-9, p.H + p.t * p.B * .7], [-p.B - .25, p.B + .25]]; for (let i = 0; i < 3; i++) { const u = X[0][i], v = X[1][i] - u; if (Math.abs(v) < 1e-5) { if (u < m[i][0] || u > m[i][1]) return false; continue; } let e = (m[i][0] - u) / v, f = (m[i][1] - u) / v; if (e > f) [e, f] = [f, e]; t0 = Math.max(t0, e); t1 = Math.min(t1, f); } return t0 < t1; }
  update(dt, game, camera) {
    const now = propUniforms.uNow.value, C = camera.position, L = this.plans, D = this.d, net = !(this.c.distanceTo(C) < 20); this.c.copy(C); this.sale = false; const J = this.v3 ||= new THREE.Vector3(); J.set(game.player.x, game.player.y + 1.1, game.player.z);
    for (const [n, f] of this.fin) if (now > f) { const k = n * 4, lv = this.niv[n]; for (let i = 0; i < 3; i++) this.etat[k + i] = i === lv ? 0 : NON; this.fin.delete(n); this.sale = true; }
    let v = null, vd = PRES * 1.45; for (const p of L) { const o = p.o, d = D[p.n] = Math.max(0, Math.hypot(o.x - C.x, o.y + p.H * .5 - C.y, o.z - C.z) - Math.max(p.A, p.B)); if (this.ou[p.n] < 0 && d < vd) { v = p.n; vd = d; } }
    // Une case à remplir par image ; après un saut de la caméra, toutes celles de près d'un coup
    for (let i = net ? CASES : 1; i-- && v !== null;) { let e = null, m = vd + 6; for (const c of this.cases) { const d = c.n < 0 ? 1e9 : this.fin.has(c.n) ? 0 : D[c.n]; if (d > m) { m = d; e = c; } } if (!e) break; if (e.n >= 0 && this.niv[e.n] === 0) this._met(e.n, this.aMi[e.n] ? 1 : 2, now, true); this._sculpter(e, v); if (!i) break; v = null; vd = PRES * 1.45; for (const p of L) if (this.ou[p.n] < 0 && D[p.n] < vd) { v = p.n; vd = D[p.n]; } }
    for (const p of L) { const n = p.n, d = D[n], o = this.niv[n]; let lv = this.ou[n] >= 0 && d < PRES * (o ? 1 : 1.08) ? 0 : this.aMi[n] && d < MI * (o === 1 ? 1.05 : 1) ? 1 : 2; if (d < 14 && game.phase !== 'end' && this._coupe(p, C, J)) lv = -1; if (this.fin.has(n) && !net) continue; this._met(n, lv, now, net); }
    if (this.sale || net) { this.tEtat.needsUpdate = true; const vu = (l, i) => l.some((n) => this.niv[n] === i || this.fin.has(n)), fo = (l) => l.some((n) => this.fin.has(n)); for (const e of this.lots) { e.a.visible = vu(e.l, e.lv); e.b.visible = fo(e.l); } for (const e of this.cases) { e.a.visible = e.n >= 0 && (this.niv[e.n] === 0 || this.fin.has(e.n)); const f = this.fin.has(e.n); e.b.visible = e.n >= 0 && (f || this.niv[e.n] === 0); if (e.n >= 0) f ? e.h.setDrawRange(0, e.m.i) : e.h.setDrawRange(e.pied, e.m.i - e.pied); } }
    if (this.fumee) this.fumee.visible = propUniforms.uHours.value < 1.75;
  }
  // Octets sur la carte : maillages, fiches, matières (avec leurs réductions)
  poids() { let o = this.fiche.byteLength + this.etat.byteLength + MATN * MATN * 20 * 4 / 3; const g = new Set(); this.group.traverse((m) => { if (m.geometry) for (const a of [...Object.values(m.geometry.attributes), m.geometry.index]) if (a) g.add(a.array); }); for (const a of g) o += a.byteLength; return o / 1048576; }
  reset() { for (const e of this.cases) if (e.n >= 0) { this.ou[e.n] = -1; e.n = -1; } this.c.set(NaN, 0, 0); }
}
