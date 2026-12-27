// Poses du skieur : chaque fonction écrit un vecteur de paramètres (repère local : x droite, F avant, Y haut). skier.js les mélange puis résout le squelette.
import { clamp, lerp, smooth, vnoise } from '../core/noise.js';

const NAMES = ('PX PY PF PP PR PW SP SR SY HP HY HR SH SF ' +           // bassin (décalages, penché avant, roulis droite, lacet droite), dos, tête (absolue, + = regard haut), épaules (haussées, avancées)
  'LX LY LF RX RY RF EL ER GL GR ' +                                     // mains par rapport au milieu des épaules, coudes écartés, main posée au sol
  'LTX LTF LTH LPL LDX LDY LDF RTX RTF RTH RPL RDX RDY RDF PARK ' +      // bâtons : pointe au sol (x, avant, hauteur), planté, direction libre ; plantés à côté
  'LFX LFF LFL LFY LFP LFR LFH RFX RFF RFL RFY RFP RFR RFH GA SINK ' +   // pieds/skis : x, avant, levé, lacet, spatule haute, carre droite, talon ; adhérence au sol ; enfoncement
  'KX KO ' +                                                             // genoux : poussés à droite, serrés l'un vers l'autre (0 = ouverts, 1 = parallèles)
  'TP TR TY').split(' ');                                                // culbute du corps entier
export const K = Object.fromEntries(NAMES.map((n, i) => [n, i]));
export const NP = NAMES.length;
const { PX, PY, PF, PP, PR, PW, SP, SR, SY, HP, HY, HR, SH, SF, LX, LY, LF, RX, RY, RF, EL, ER, GL, GR, LTX, LTF, LTH, LPL, LDX, LDY, LDF, RTX, RTF, RTH, RPL, RDX, RDY, RDF, PARK, LFX, LFF, LFL, LFY, LFP, LFR, LFH, RFX, RFF, RFL, RFY, RFP, RFR, RFH, GA, SINK, KX, KO, TP, TR, TY } = K;
const FOOT = [LFX, RFX], HAND = [LX, RX], POLE = [LTX, RTX], PI2 = Math.PI * 2, frac = (v) => v - Math.floor(v), ease = (v) => smooth(0, 1, v), bump = (a, b, c, d, v) => smooth(a, b, v) * (1 - smooth(c, d, v));
// Appui et retour, u = phase 0..1 : tenu sur la neige pendant la part d du cycle (il recule de A à -A à la vitesse de la marche), puis ramené d'un élan. PH reçoit la part d'appui (0..1) ou de retour (1..2)
let PH = 0;
const pas = (u, A, d) => { let w = u - .25 + d * .5; if (w < 0) w++; if (w < d) { PH = w / d; return A * (1 - 2 * PH); } const v = (w - d) / (1 - d), x = v + .10 * Math.sin(Math.PI * v), y = x * x * (3 - 2 * x); PH = 1 + v; return A * (2 * y - 1) - .5 * A * (1 - d) / d * x * (1 - x) * (1 - 2 * x); };
const wob = (t, s) => (vnoise(t, s * 7.3, 91) - .5) * 2;
const mele = (s, k, v, w) => { s[k] += (v - s[k]) * w; };
// Images clés [t, v, t, v...], fondues de l'une à l'autre
const cle = (T, k) => { let i = 0; while (i < k.length - 4 && T > k[i + 2]) i += 2; return lerp(k[i + 1], k[i + 3], smooth(k[i], k[i + 2], T)); };

function hand(s, i, x, y, f) { const h = HAND[i]; s[h] = x; s[h + 1] = y; s[h + 2] = f; }
function foot(s, i, x, f, lift = 0, yaw = 0, pitch = 0, roll = 0, heel = 0) { const k = FOOT[i]; s[k] = x; s[k + 1] = f; s[k + 2] = lift; s[k + 3] = yaw; s[k + 4] = pitch; s[k + 5] = roll; s[k + 6] = heel; }
function tip(s, i, x, f, h, plant) { const k = POLE[i]; s[k] = x; s[k + 1] = f; s[k + 2] = h; s[k + 3] = plant; }
function pdir(s, i, x, y, f) { const k = POLE[i]; s[k + 4] = x; s[k + 5] = y; s[k + 6] = f; }

function base(s) {
  s.fill(0); s[GA] = 1; s[PY] = -.012; s[PP] = .05; s[SP] = .08;
  for (let i = 0; i < 2; i++) { const g = i ? 1 : -1; hand(s, i, .29 * g, -.40, .20); foot(s, i, .11 * g, 0); tip(s, i, .40 * g, .20, 0, 1); pdir(s, i, .12 * g, -.92, -.35); }
}
// Souffle : dos rond, tête basse, épaules qui montent
function fatigue(s, c) {
  const k = c.tired, b = c.b; s[PP] += .22 * k + b * .012; s[SP] += .50 * k - b * lerp(.012, .075, k); s[HP] -= .62 * k - b * .07 * k; s[SH] += .20 * k + b * lerp(.10, .75, k); s[SF] += .6 * k; s[PY] -= .070 * k; s[PF] -= .03 * k;
}
// Halte, r = 0..1 : un ski (un pied) devant, genou souple, buste penché, les deux mains en appui sur des bâtons plantés loin devant. av : 1 = pied gauche devant, -1 = pied droit
function halte(s, c, r) {
  if (r < .001) return; const a = c.avant, b = Math.abs(a), t = c.t, V = c.papi ? .5 : 1, sl = clamp(c.slope, 0, .6), bal = .5 + .5 * wob(t * .19, 21) * V;
  for (let i = 0; i < 2; i++) { const g = i ? 1 : -1, d = -g * a, k = FOOT[i], h = HAND[i], q = POLE[i], j = .5 - .5 * d; // d = 1 : ce pied est devant ; la main opposée avance avec lui
    s[k] += (.122 * g - s[k]) * r; s[k + 1] += .205 * d * r; s[k + 3] += .012 * g * r; s[k + 6] = Math.max(s[k + 6], r * .30 * clamp(-d) * (1 - sl));
    mele(s, h, lerp(.31, .25, j) * g, r); mele(s, h + 1, lerp(-.37, -.27, j) + sl * .28 + c.side * .28 * g + .012 * wob(t * .3, 31 + i) * V, r); mele(s, h + 2, lerp(.27, .43, j) + .02 * wob(t * .26, 33 + i) * V, r); mele(s, q, lerp(.52, .37, j) * g, r); mele(s, q + 1, lerp(.36, .74, j) - sl * .10, r); s[q + 2] *= 1 - r; mele(s, i ? ER : EL, lerp(.10, .22, j), r); }
  s[PP] += .15 * r; s[SP] += .17 * r; s[PF] += (.045 - .05 * bal) * r; s[PY] -= (.030 + .02 * b) * r; s[PX] += (-.045 + .03 * bal) * a * r; s[PR] += .05 * a * r; s[SR] += -.035 * a * r; s[PW] += .10 * a * r; s[SY] += -.16 * a * r; s[HP] += .10 * r; s[HY] += .20 * wob(t * .13, 23) * V * r; s[KO] += .35 * r;
}
export const POSES = {
  // Pas glissé : le ski d'appui tient, l'autre glisse sans décoller, talon levé ; le bassin passe d'un pied à l'autre, le bâton opposé se plante quand le pied arrive
  skins(s, c) {
    base(s); const { m, A, slope, side } = c, ph = c.ph, fL = frac(ph), sl = Math.max(0, slope), wedge = clamp((slope - .16) * 1.1, 0, .17), w = c.gait, V = c.vie, k = c.tired, d = clamp(2 * A / c.len, .16, .5), D = Math.min(.42 * c.len, 1.02) * w, dp = clamp(D / c.len, .16, .5), hm = lerp(.05, .70, m);
    for (let i = 0; i < 2; i++) {
      const g = i ? 1 : -1, u = frac(ph + (i ? .5 : 0)), z = V * wob(ph * .5, 11 + i), f = pas(u, A, d), h1 = PH < 1 ? hm * smooth(.40, 1, PH) : hm * (1 - smooth(0, .62, PH - 1));
      foot(s, i, (.105 + .012 * m + .008 * z) * g, f - .02, 0, (.02 + .015 * z) * g, 0, 0, Math.max(wedge, h1));
      // Bras opposé : la pointe reste où elle s'est plantée, la main pousse, puis pendule vers l'avant
      const j = 1 - i, h = -g, tf = .30 - D * .5 + pas(u, D * .5, dp), lift = PH < 1 ? 0 : .15 * Math.sin(Math.PI * (PH - 1)) * w, hf = .13 + pas(u, .28, dp); hand(s, j, (.265 - .02 * w + .012 * z) * h, lerp(-.42, lerp(-.50, -.35, smooth(-.15, .40, hf)) - .05 * k, w) + sl * .30 + side * .28 * h + .015 * z, lerp(.22, hf, w));
      tip(s, j, (.35 + .02 * z) * h, lerp(.16, tf, w), lift, 1); s[j ? ER : EL] = -.16 + .10 * w * smooth(.1, -.15, hf);
    }
    const sn = Math.sin(PI2 * fL), cs = Math.cos(PI2 * fL), sR = -cs * m, dbl = cs * cs; s[PW] = -.17 * sR; s[SY] = .33 * sR; s[PX] = -(.044 + .030 * k) * sn * m; s[PR] = .040 * sn * m; s[SR] = -(.085 + .07 * k) * sn * m;
    s[PY] -= (.012 + .026 * dbl + .05 * sl) * m; s[PP] += slope * .42 + (.10 + .03 * dbl) * m; s[SP] += .07 * m + sl * .16 - .025 * dbl * m; s[HP] = -.06 + slope * .35 + .03 * dbl * m; s[PF] = -.02 + (.03 + .018 * Math.sin(2 * PI2 * fL - 1.2)) * m + slope * .10; s[HY] = c.turn * .35 + c.look * (1 - m * .8) * .5; s[HR] = .03 * sn * m; s[SH] = .10 * m * dbl; halte(s, c, 1 - w); fatigue(s, c);
  },
  // Marche en chaussures, skis sur le sac : lourde, chaloupée, genoux hauts dans la neige profonde
  foot(s, c) {
    base(s); const { m, A, slope, side } = c, ph = c.ph, fL = frac(ph), deep = clamp(c.depth * 1.3) * (c.soft), sl = Math.max(0, slope);
    for (let i = 0; i < 2; i++) {
      const g = i ? 1 : -1, u = frac(ph + (i ? .5 : 0)), st = u < .5, v = st ? u * 2 : u * 2 - 1, f = A * (st ? 1 - 2 * v : -1 + 2 * ease(v)), up = Math.pow(Math.sin(Math.PI * Math.pow(v, .88)), 1.5);
      foot(s, i, .115 * g, f, st ? 0 : up * (.11 + .20 * deep + sl * .10) * m, .10 * g, m * (st ? .35 * (1 - sl * 1.4) * (1 - smooth(0, .24, v)) : .35 * smooth(.55, .95, v) * (1 - sl * 1.4) - .30 * bump(0, .2, .3, .7, v)), 0, m * (st ? .62 * smooth(.6, 1, v) : .62 * (1 - smooth(0, .35, v))));
      const j = 1 - i, h = -g, w = c.gait, D = .42 * c.len * w, tf = st ? .30 - D * v / .92 : .30 - D * (1 - ease(v)), hf = st ? lerp(.40, -.02, v) : lerp(-.02, .40, ease(v));
      hand(s, j, .28 * h, lerp(-.42, lerp(-.46, -.33, smooth(0, .4, hf)), w) + sl * .30 + side * .28 * h, lerp(.22, hf, w)); tip(s, j, .38 * h, lerp(.16, tf, w), st ? 0 : .12 * Math.sin(Math.PI * v) * w, 1);
    }
    const sn = Math.sin(PI2 * fL), sR = -Math.cos(PI2 * fL) * m; s[PW] = -.12 * sR; s[SY] = .22 * sR; s[PX] = -.055 * sn * m; s[PR] = -.085 * sn * m; s[SR] = .10 * sn * m; s[PY] -= .03 * m + .03 * Math.abs(Math.cos(PI2 * fL)) * m;
    s[SINK] = c.soft * Math.min(.16, c.depth * .30); s[PP] += .09 + slope * .50 + .06 * m; s[SP] += .14 + sl * .18; s[HP] = -.10 + slope * .35; s[PF] = .02 + slope * .14; s[HY] = c.turn * .35 + c.look * (1 - m) * .5; halte(s, c, 1 - c.gait); fatigue(s, c);
  },
  // Arrêt forcé : plié sur les bâtons, épaules qui pompent
  rest(s, c) {
    base(s); const b = c.b, out = smooth(.86, 1, c.T.rest), k = 1 - out * .7;
    s[PF] = -.17 * k; s[PY] = -.075 * k; s[PP] = .05 + .62 * k + b * .03; s[SP] = .10 + .62 * k - b * .10; s[HP] = -.10 - .95 * k + b * .07; s[SH] = .55 * k + b * .75 * k; s[SF] = .9 * k; s[HR] = .06 * wob(c.t * .25, 3);
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1; foot(s, i, .17 * g, i ? .05 : -.05, 0, .10 * g); hand(s, i, lerp(.29, .125, k) * g, lerp(-.36, -.215, k), lerp(.22, .24, k)); tip(s, i, lerp(.38, .20, k) * g, lerp(.25, .42, k), 0, 1); s[i ? ER : EL] = .9 * k; }
  },
  // Conversion amont : le ski amont se lève, pivote autour du pied, claque à plat à T = .552 ; l'autre suit
  kick(s, c) {
    base(s); const T = c.T.kick, p = c.p, sg = p.kickSide || 1, lead = sg > 0 ? 1 : 0, tr = 1 - lead, a0 = c.a0, th = c.th;
    const e1 = smooth(.09, .43, T), up1 = smooth(.02, .16, T) * (1 - .12 * smooth(.40, .47, T)) * (1 - ease(clamp((T - .492) / .060)) ** 1.4), e2 = smooth(.66, .93, T), up2 = smooth(.585, .70, T) * (1 - smooth(.90, .985, T)), load = smooth(.545, .66, T), body = a0 + th * (.42 * smooth(.12, .52, T) + .58 * smooth(.62, .95, T));
    // Positions dans le repère du départ, puis ramenées dans le repère courant
    const rot = (x, f, k) => { const C = Math.cos(a0), S = Math.sin(a0); s[k] = x * C + f * S; s[k + 1] = f * C - x * S; }, put = (i, x, f, lift, yaw, pitch, roll, heel) => { foot(s, i, 0, 0, lift, yaw, pitch, roll, heel); rot(x, f, FOOT[i]); };
    const lx = sg * .20, r1x = Math.cos(th), r1f = -Math.sin(th);
    put(lead, lerp(sg * .11, lx, e1), .10 * up1 + .02, .54 * up1, a0 + th * e1, .66 * up1, sg * .10 * up1, .12 * up1);
    put(tr, lerp(-sg * .11, lx - sg * .25 * r1x, e2), lerp(0, .02 - sg * .25 * r1f, e2), .34 * up2, a0 + th * e2, .75 * bump(.60, .70, .82, .95, T), 0, .12 + .5 * bump(.58, .64, .68, .76, T));
    rot(lerp(-sg * .10 * smooth(0, .15, T), sg * .15, load), -.02, PX); const px = s[PX], pf = s[PX + 1]; s[PX] = px; const choc = bump(.535, .565, .58, .70, T); s[PY] = -.03 - .062 * choc + .02 * bump(.12, .30, .46, .52, T); s[PF] = pf;
    s[PW] = body; s[SY] = th * .10 * bump(.15, .4, .7, .95, T); s[HY] = clamp(body + th * .28 * bump(.02, .2, .6, .95, T), -3, 3); s[PP] = .12 + c.slope * .15 + .09 * choc - .05 * up1; s[SP] = .16 + .10 * choc; s[SH] = .25 * choc; s[PR] = -sg * .10 * up1 + sg * .06 * up2; s[SR] = sg * .10 * up1; s[HP] = -.30 * (1 - smooth(.6, .9, T));
    // Bâtons plantés de part et d'autre, repris un par un pour suivre la rotation
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1, inner = i === lead, q = inner ? smooth(.10, .34, T) * .55 + smooth(.62, .85, T) * .45 : smooth(.56, .90, T), an = a0 + th * q, lf = inner ? bump(.10, .18, .26, .34, T) + bump(.62, .70, .78, .85, T) : bump(.56, .68, .80, .90, T), X = .60 * g, F = .16; tip(s, i, X * Math.cos(an) + F * Math.sin(an) + px, F * Math.cos(an) - X * Math.sin(an) + pf, .12 * lf, 1); const d = an - body; hand(s, i, .42 * g * Math.cos(d) + .16 * Math.sin(d), -.30, .16 * Math.cos(d) - .42 * g * Math.sin(d)); s[i ? ER : EL] = .35; }
    const k = c.tired; s[SP] += .18 * k; s[SH] += .1 * k + c.b * .3 * k;
  },
  // Chausser / déchausser : accroupi, un genou bas, mains à la fixation puis au sac
  swap(s, c) {
    base(s); const T = c.T.swap, un = c.unski, lo = un ? 1 - smooth(.46, .62, T) : smooth(.40, .54, T) * (1 - smooth(.90, 1, T)), pk = un ? bump(.60, .72, .86, .98, T) : bump(.03, .14, .26, .40, T), w = Math.sin(c.t * 9) * .02, side = Math.sin(T * 14) > 0 ? 1 : -1;
    const dn = lo * smooth(0, un ? .12 : .01, T + (un ? 0 : 1)); s[PY] = -.012 - .46 * dn; s[PP] = .05 + .52 * dn - .02 * pk; s[SP] = .08 + .62 * dn - .10 * pk; s[HP] = -.05 - .75 * dn + .10 * pk; s[PF] = -.02 - .14 * dn; s[SF] = .5 * dn; s[HY] = .55 * pk; s[SY] = .12 * pk;
    foot(s, 0, -.13, lerp(.02, .24, dn), 0, -.06); foot(s, 1, .13, lerp(-.02, -.26, dn), 0, .06, 0, 0, .95 * dn);
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1; hand(s, i, lerp(lerp(.27, .07, dn), .27, pk) * g - .10 * dn, lerp(lerp(-.44, -.62 + w * g, dn), .02 + w, pk), lerp(lerp(.12, .14 + (i ? -.06 : .05) + w * side, dn), -.10, pk)); s[i ? ER : EL] = 1.2 * pk; }
    s[PARK] = smooth(0, .06, T) * (1 - smooth(.94, 1, T)); fatigue(s, c);
  },
  // Les peaux décrochent : les skis partent en arrière, il se rattrape à quatre pattes
  slip(s, c) {
    base(s); const T = c.T.slip, k = smooth(0, .24, T) * (1 - smooth(.70, 1, T)), sl = Math.max(.12, c.slope), q = c.t * 11, z = (1 - T) * k;
    s[PY] = -.012 - .30 * k; s[PF] = .02 - .04 * k; s[PP] = .05 + .98 * k; s[SP] = .08 + .30 * k; s[HP] = -.05 + .22 * k; s[PR] = .12 * Math.sin(q * .7) * z; s[PW] = .16 * Math.sin(q * .6 + 1) * z; s[SH] = .35 * k;
    for (let i = 0; i < 2; i++) {
      const g = i ? 1 : -1, o = Math.sin(q + i * Math.PI); foot(s, i, (.13 + .05 * k) * g, (-.42 + .17 * o * (1 - T)) * k, .03 * Math.max(0, o) * k, .22 * g * k, -.10 * k, -.20 * g * k, .62 * k);
      hand(s, i, .27 * g, lerp(-.40, -.52, k), lerp(.2, .36 + .10 * o * (1 - T), k)); s[i ? GR : GL] = smooth(.05, .16, T) * (1 - smooth(.72, .92, T)); s[i ? ER : EL] = .5 * k; tip(s, i, .45 * g, .1, 0, 1 - smooth(0, .15, T) * (1 - smooth(.8, 1, T))); pdir(s, i, .75 * g, -.12 + sl * .2, -.55);
    }
  },
  // Culbute : une roulade désarticulée, étalé sur le flanc, puis il se relève
  fall(s, c) {
    base(s); const T = c.T.fall, n = c.rolls, u = clamp(T / .54), e = 1 - (1 - u * u * 1.16 / (u + .16)) ** 1.5, up = smooth(.70, .97, T), k = smooth(0, .13, T) * (1 - up), ini = 1 - smooth(.02, .16, T), fly = 1 - smooth(.40, .56, T), q = c.t * 13, sg = c.fallSide;
    s[TP] = u < 1 ? PI2 * n * e : 0; /* tours entiers retirés une fois la pose seule en jeu */ s[TR] = sg * (1.28 * smooth(.30, .50, T) * (1 - smooth(.66, .86, T)) + .35 * Math.sin(e * PI2 * n) * fly); s[TY] = sg * .5 * Math.sin(e * Math.PI) * fly;
    s[GA] = 1 - k; s[PY] = -.012 - lerp(.52, .74, 1 - fly) * smooth(0, .13, T) * (1 - smooth(.72, .97, T)); s[PY] -= .34 * ini; s[PF] = -.10 * ini; s[PP] = .35 * k + .80 * ini + .45 * bump(.66, .78, .84, .98, T); s[SP] = .55 * k + .45 * ini * (1 - k); s[SR] = .3 * wob(c.t * 5, 1) * k * fly; s[SY] = .4 * wob(c.t * 4, 2) * k * fly; s[HP] = -.15; s[SH] = .3 * k; const re = bump(.66, .76, .90, .99, T), fin = smooth(.84, .97, T), mou = Math.sin(c.t * 2.2) * (1 - fly) * k; s[PP] += .22 * fin; s[SP] += .18 * fin + .05 * mou; s[PY] -= .10 * fin; s[HY] = .25 * mou;
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1, o = Math.sin(q + i * 2.2) * fly; foot(s, i, lerp(.13, .24 + .12 * wob(c.t * 4, 5 + i) * fly, k) * g, lerp(0, .20 + .22 * o - .10 * i, k), lerp(0, .24 + .12 * o, k), .35 * g * k, .30 * o * k, .20 * g * k, .2 * k);
      hand(s, i, lerp(.29, .52, k) * g, lerp(-.40, -.02 + .26 * o, k), lerp(.2, .22 + .2 * o, k)); s[i ? ER : EL] = .6 * k; tip(s, i, .4 * g, lerp(.2, .42, re), 0, Math.max(1 - k, re)); pdir(s, i, .7 * g, .1 + .4 * o - .9 * (1 - fly), -.5); if (re > .001) hand(s, i, lerp(s[HAND[i]], .24 * g, re), lerp(s[HAND[i] + 1], -.18, re), lerp(s[HAND[i] + 2], .36, re)); }
  },
  // Emporté par la plaque : à demi enseveli, il nage ; puis immobile, il s'extirpe
  avalanche(s, c) {
    base(s); const T = c.T.avalanche, run = 1 - smooth(.44, .54, T), out = smooth(.72, .97, T), k = smooth(0, .05, T) * (1 - out), q = c.t * 6.5;
    s[GA] = 1 - k; s[SINK] = k * (.80 + .15 * Math.sin(c.t * 4.1) * run + .08 * (1 - run)) - .30 * k * smooth(.55, .74, T); s[TP] = -.50 * k * run + .20 * k * (1 - run) + .20 * Math.sin(c.t * 3.3) * k * run; s[TR] = (.55 * Math.sin(c.t * 2.6) * run + .28 * (1 - run)) * k; s[TY] = .5 * Math.sin(c.t * 1.7) * k * run;
    s[PP] = .15 * k; s[SP] = .25 * k; s[SH] = .5 * k; s[HP] = .25 * k; s[SF] = .3 * k; s[HY] = .3 * Math.sin(c.t * 2) * k;
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1, o = Math.sin(q + i * Math.PI), h = Math.cos(q + i * Math.PI); foot(s, i, .20 * g, .10 * g * k, .12 * k, .3 * g * k, .5 * k); hand(s, i, lerp(.29, .46, k) * g, lerp(-.4, run * (.18 + .30 * o) + (1 - run) * (.02 + .04 * o), k), lerp(.2, run * (.22 + .28 * h) + (1 - run) * .34, k)); s[i ? ER : EL] = .8 * k; tip(s, i, .4 * g, .2, 0, 1 - k); pdir(s, i, .8 * g, .25 * o, -.45); }
  },
  // Au sommet : il déchausse, plante ses deux skis à sa droite et ses bâtons à sa gauche, arrache une peau puis l'autre, rechausse, et regarde
  peel(s, c) {
    base(s); const T = c.T.peel, w = c.peel, b = w.b, q = w.tire, d = cle(T, [0, 0, .022, .8, .050, .8, .075, .30, .088, .8, .108, .75, .145, 0]) + cle(T, [.345, 0, .375, .30, .43, .25, .46, .45, .50, 0]) + cle(T, [.850, 0, .875, .9, .905, .9, .935, 0]), g0 = cle(T, [.48, 0, .545, 1]), tete = cle(T, [.12, 0, .15, 1, .34, 1, .38, 0]);
    s[PARK] = cle(T, [0, 0, .03, 1, .492, 1, .53, 0]);
    s[PW] = .50 * b; s[SY] = .34 * b; s[SR] = .05 * b; s[PX] = .05 * b; s[PF] = -.02 - .12 * d + .05 * b; s[PY] = -.02 - .24 * d - b * (.03 + .11 * q); s[PP] = .09 + .46 * d + b * (.07 + .16 * q); s[SP] = .12 + .52 * d + b * (.08 + .28 * q); s[HP] = lerp(-.06 - .55 * d, .10 - .62 * q, tete); s[HY] = .80 * b + .12 * tete * (1 - 2 * w.i); s[SH] = .15 * b; s[KO] = .3;
    for (let i = 0; i < 2; i++) { const g = i ? 1 : -1, ch = i ? w.c1 : w.c0, lf = i ? w.l1 : w.l0; foot(s, i, (.125 + .03 * b) * g + .05 * b, (i ? -.10 : .07) * b, .20 * lf, .06 * g + .55 * b * (1 - ch), .35 * lf); hand(s, i, lerp(.30, .16, d) * g, lerp(-.42, -.66, d), lerp(.16, .30, d) + .06 * b); s[i ? ER : EL] = .25 * b; }
    if (g0 > .001) { halte(s, c, g0); s[HP] += .05 * g0; s[SP] -= .05 * g0; s[PP] -= .03 * g0; } fatigue(s, c);
  },
  // Descente : grand et avancé, mains larges devant soi, genoux parallèles poussés dans la courbe, buste face à la pente. Inclinaison calée sur la force du virage, flexion au creux et allègement
  // entre deux courbes, planté de bâton, dérapage, recherche de vitesse (ramassé, jamais plié en deux), vol, bras qui battent quand ça part
  ski(s, c) {
    base(s); const v = c.speed, vif = smooth(1.2, 6, v), ti = c.tilt, li = c.lean * smooth(.5, 7, v), L = Math.abs(li), br = c.brake * smooth(.2, 2.5, v), tk = c.tuck * (1 - br) * smooth(2.5, 9, v), pa = c.papi, V = c.vie, air = c.air, fl = c.flail, sg = c.brakeSide, push = c.push, sl = clamp(c.slope, -.8, .5), dv = clamp(c.side, -.7, .7) * vif * (1 - br) * (1 - .6 * L), cal = (1 - vif) * (1 - push) * (1 - br);
    const fx = clamp(.24 * vif + .14 + .20 * Math.abs(dv) + .75 * c.crouch + .16 * smooth(3, 14, v) + .24 * L + .16 * tk - .26 * c.entre) * (1 - .45 * pa), H = .80 - .20 * fx, u = frac(c.ph), st = u < .5 ? ease(u * 2) : 1 - ease(u * 2 - 1), bu = c.aval * (1 - .5 * br), o1 = wob(c.t * 1.1, 41) * V * vif, o2 = wob(c.t * .9, 43) * V * vif; // bu : du ski vers l'aval, tourné par les épaules
    s[PY] = -.02 - .25 * fx - H * (1 - Math.cos(ti)) - .14 * br - .05 * tk - .05 * push * st; s[PF] = -.085 - .055 * fx + .02 * tk - .20 * br + Math.sin(-sl * .82) * .84 * H / .72; s[PP] = .13 + .13 * fx - sl * .50 + .15 * tk + .22 * push * st - .10 * br; s[SP] = .20 + .12 * fx + .13 * tk + .22 * push * st + .04 * br; s[HP] = -.03 + sl * .42 + .03 * tk; s[SF] = .5;
    s[PX] = Math.sin(ti) * H * 1.06 + dv * .10 + .012 * o1; s[PR] = ti * .66 + dv * .10; s[SR] = -ti * .44 - dv * .34 + .03 * o1; s[PW] = li * .06 + sg * br * .74 + bu * .22; s[SY] = -li * .10 - sg * br * .60 + bu * .42 + .04 * o2; s[HY] = li * .42 + bu * .42 + .06 * o2; s[HR] = -ti * .10; s[KX] = ti * .80 + dv * .50 + sg * br * .5; s[KO] = lerp(1.12, 1.5, pa);
    for (let i = 0; i < 2; i++) {
      const g = i ? 1 : -1, inn = g * li, am = clamp(inn + g * dv * .9, -1, 1), ecart = lerp(.112 + .03 * br + .018 * L + .02 * cal, .074, pa), tas = .22 * c.jambes, pret = smooth(.08, .55, -am) * (1 - air) * (1 - tk * .6); // am > 0 : ski intérieur ou amont, avancé et plus fléchi ; pret : la main aval s'avance, pointe prête à planter
      foot(s, i, ecart * g, .13 * am + .02 * g * br * sg + (i ? -.02 : .02) * (1 - L), tas * air + .05 * air * g * c.jambes, .10 * li + sg * br * 1.22, .16 * air, ti * 1.04 + sg * br * .46 + .04 * g * fl, .0); // en vol les jambes se groupent, puis se tendent vers la neige
      hand(s, i, (.415 - .055 * tk + .05 * br + .10 * air - .02 * pret) * g + .04 * li, -.325 + .035 * tk + .12 * air + .03 * inn + .05 * br + .020 * (i ? o1 : o2) + c.side * .12 * g * vif, .37 + .05 * tk + .05 * am + .09 * pret - .02 * air - .05 * br + .02 * (i ? o2 : -o1)); s[i ? ER : EL] = .34 - .10 * tk; s[POLE[i] + 3] = 0; pdir(s, i, lerp(.34, .22, Math.max(tk, pret)) * g, lerp(lerp(-.66, -.50, tk), -.94, pret) + .15 * br, lerp(-.66 - .16 * tk, .02, pret));
      if (cal > .001) { mele(s, HAND[i], .33 * g, cal); mele(s, HAND[i] + 1, i ? -.33 : -.38, cal); mele(s, HAND[i] + 2, i ? .38 : .30, cal); s[i ? ER : EL] -= .16 * cal; }
      const pt = c.plante * (i === c.planteI ? 1 : 0) * (1 - tk) * (1 - air); if (pt > .001) { mele(s, HAND[i], .36 * g, pt); mele(s, HAND[i] + 1, -.25, pt); mele(s, HAND[i] + 2, .56, pt); const q = POLE[i] + 4; mele(s, q, .10 * g, pt); mele(s, q + 1, -.95, pt); mele(s, q + 2, .26, pt); }
      if (push > .001) { mele(s, HAND[i], .26 * g, push); mele(s, HAND[i] + 1, lerp(-.24, -.52, st), push); mele(s, HAND[i] + 2, lerp(.44, -.10, st), push); }
      const ap = cal * (1 - air), pl = ap + push, a = push / Math.max(pl, 1e-3); if (pl > .001) tip(s, i, lerp(i ? .42 : .50, .36, a) * g, lerp(i ? .62 : .40, lerp(.24, -1.0, st), a), u < .5 ? 0 : .10 * a * Math.sin((u * 2 - 1) * Math.PI), pl); // appui d'arrêt et poussée se fondent
      if (fl > .001) { const o = Math.sin(c.t * 10.5 + i * 2.5), h = Math.cos(c.t * 10.5 + i * 2.5); mele(s, HAND[i], (.56 + .06 * h) * g, fl); mele(s, HAND[i] + 1, .02 + .34 * o, fl); mele(s, HAND[i] + 2, .10 + .22 * h, fl); const q = POLE[i] + 4; mele(s, q, .85 * g, fl); mele(s, q + 1, -.15 + .4 * o, fl); mele(s, q + 2, -.30, fl); mele(s, i ? ER : EL, .8, fl); }
    }
    if (fl > .001) { s[SR] += .24 * Math.sin(c.t * 7.3) * fl; s[PX] += .06 * Math.sin(c.t * 7.3 + .6) * fl; s[PP] -= .28 * fl; s[SP] -= .10 * fl; s[PF] -= .05 * fl; s[PY] -= .05 * fl; }
    s[PY] += .05 * air * (1.4 - c.jambes); s[SP] += .10 * air * c.jambes; const k = c.tired; s[SP] += .10 * k; s[SH] = .12 * k + c.b * lerp(.08, .4, k);
  },
};
// Le papi : même mécanique, buste droit, gestes courts, coudes au corps, le haut du dos à peine voûté ; à la descente, pieds joints et grand, comme on l'apprenait.
// salut : 0..1, le bâton du côté du joueur se lève. montre : il lève le poignet gauche, y jette un oeil, le tapote en cherchant le retardataire. regard : cap relatif, rg son poids
const DROIT = { skins: 1, foot: 1, ski: .9, kick: .6, peel: .4, swap: .3 };
export function papi(s, c, nom) {
  const k = DROIT[nom] || 0; s[PP] *= 1 - .42 * k; s[SP] *= 1 - .62 * k; s[HP] = lerp(s[HP], .04, .6 * k); s[SH] = -.35 * k; s[SF] = lerp(s[SF], .30, k); s[SR] *= 1 - .5 * k; s[EL] -= .10 * k; s[ER] -= .10 * k;
  if (nom === 'skins' || nom === 'foot') { s[LX] *= .92; s[RX] *= .92; s[LF] = lerp(s[LF], .16, .22); s[RF] = lerp(s[RF], .16, .22); s[PX] *= .7; s[KO] -= .5; }
  const w = c.salut, r = c.rg * (1 - w), M = c.montre * (1 - w);
  if (r > .001) { const d = c.regard, tr = clamp(d * .5, -.95, .95); s[SY] += tr * .62 * r; s[PW] += tr * .38 * r; s[HY] = lerp(s[HY], d, r); s[HR] += .06 * Math.sign(d) * r; }
  if (w > .001) { const i = c.salutI, g = i ? 1 : -1, o = .05 * Math.sin(c.salutT * PI2 * 2.5); hand(s, i, lerp(s[HAND[i]], .34 * g, w), lerp(s[HAND[i] + 1], .13 + o, w), lerp(s[HAND[i] + 2], .30, w)); s[POLE[i] + 3] *= 1 - w; pdir(s, i, .42 * g + o * 2, .62, .52); s[i ? ER : EL] = lerp(s[i ? ER : EL], -.1, w); s[HY] = lerp(s[HY], c.regard, w); s[HP] -= .16 * bump(.35, .5, .6, .8, c.salutT); }
  if (M > .001) { // 5,2 s par tour : l'oeil sur le cadran, puis sur l'autre, en tapotant
    const u = frac(c.t / 5.2), lit = bump(.02, .10, .38, .46, u), tap = bump(.44, .52, .86, .94, u), t3 = .035 * Math.max(0, Math.sin(c.t * 13)) * tap, tor = s[PW] + s[SY];
    mele(s, LX, -.045, M); mele(s, LY, -.12 + .075 * lit, M); mele(s, LF, .285, M); mele(s, EL, .95, M); s[LPL] *= 1 - M; mele(s, LDX, -.62, M); mele(s, LDY, -.74, M); mele(s, LDF, .22, M);     // le bâton pend de travers au poignet levé : le geste se lit de loin
    const q = M * tap; mele(s, RX, .085, q); mele(s, RY, -.045 + t3, q); mele(s, RF, .355, q); mele(s, ER, .35, q); s[RPL] *= 1 - q; mele(s, RDX, .16, q); mele(s, RDY, -1, q); mele(s, RDF, -.05, q);
    const l = M * lit; mele(s, HY, tor - .12, l); mele(s, HP, -.70, l); s[SP] += .12 * l; }
}
// Déroulé du sommet, partagé avec skier.js et le son : T = 0..1 sur dix secondes. h : ski planté (0 = sous le pied, 1 = debout dans la neige), c : chaussé, l : pied levé, s : part de peau encore collée ;
// g = main gauche, d = main droite : i ski tenu (0 gauche, 1 droit), z abscisse le long du ski (avant = négatif), y écart sous la semelle, w poids de la prise ; b : tourné vers ses skis, tire : effort, pend : peau qui pend au poing
const tour = { h1: [.030, 0, .090, 1, .365, 1, .425, 0], h0: [.080, 0, .140, 1, .405, 1, .465, 0], c1: [.012, 1, .032, 0, .430, 0, .450, 1], c0: [.062, 1, .082, 0, .470, 0, .490, 1], l1: [.024, 0, .045, .5, .08, 0, .385, 0, .418, 1, .448, 0], l0: [.074, 0, .095, .5, .13, 0, .425, 0, .458, 1, .488, 0], s1: [.150, 1, .232, 0], s0: [.262, 1, .342, 0],
  b: [.085, 0, .135, 1, .350, 1, .400, 0], gi: [.142, 0, .158, 1, .236, 1, .256, 0], gz: [.140, -.25, .158, -.72, .350, -.72, .372, -.25], gw: [.066, 0, .082, 1, .136, 1, .146, .4, .160, 1, .232, 1, .244, .5, .258, 1, .350, 1, .362, .6, .374, 1, .455, 1, .470, 0], di: [.244, 1, .254, 0, .346, 0, .358, 1], dz: [.092, -.25, .132, -.90, .150, -.90, .232, .02, .254, -.90, .262, -.90, .342, .02, .360, -.25], dy: [.150, .02, .232, .30, .254, .02, .262, .02, .342, .30, .360, .02], dw: [.016, 0, .032, 1, .092, 1, .108, .3, .132, 1, .232, 1, .243, 0, .254, 1, .342, 1, .350, .2, .364, 1, .418, 1, .430, 0], pend: [.228, 0, .234, 1, .250, 0, .338, 0, .344, 1, .358, 0], tire: [.140, 0, .150, .15, .232, 1, .252, 0, .262, .15, .342, 1, .362, 0] }, TOUR = Object.keys(tour);
export function peelState(T, o) { for (const n of TOUR) o[n] = cle(T, tour[n]); o.i = T < .243 ? 1 : 0; return o; }
// Instants des bruits du déroulé : fixations qui s'ouvrent, skis reposés puis enclenchés, crochets des chaussures et bâtons repris
export const SONS_PEEL = { serre: [.022, .072], tombe: [.425, .465], boucle: [.87, .90, .955] };
