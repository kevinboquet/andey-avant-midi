// Les bruits du génépi : le bouchon qui saute, une gorgée, le souffle qui suit, et le hoquet de la descente. Fabriqués avec les outils de banque.js, dans le même travailleur.
import { mulberry } from '../core/noise.js';
import { BOIRE } from '../sim/genepi.js';

const SONS = (o) => { const { N, F, SR, TAU, bq, blanc, mix, mul, env, grain, balaye } = o; return {
  bouchon: [2, .30, (o, r) => { const f = 520 + 60 * r(); grain(o, 0, f, .016, 1, .06, r, .9); grain(o, N(.002), f * 2.6, .007, .4, .1, r); mix(o, mul(bq(blanc(N(.05), r), 'hp', 2600), (i) => Math.exp(-i / SR / .006)), .35); for (let i = 0; i < 3; i++) grain(o, N(.05 + .035 * i + .01 * r()), 3100 + 900 * r(), .010, .12, .2, r); }],     // le vide qui lâche, puis la patte en métal
  gorgee: [3, .34, (o, r) => { const n = N(.30), k = .9 + .2 * r(), s = mul(bq(blanc(n, r), 'lp', 900), (i) => env(i / SR, .02, .03, .05) * .25); mix(o, s); for (const [t, f, g] of [[.02, 210, 1], [.105, 330, .75], [.155, 270, .4]]) grain(o, N(t), f * k, .022, g, .05, r, 1.1); mix(o, mul(bq(blanc(N(.03), r), 'bp', 1900, 1.2), (i) => Math.exp(-i / SR / .005)), .3, N(.17)); }],
  aah: [2, .95, (o, r) => { const n = N(.9), w = blanc(n, r), h = F(n); const e = (i) => { const t = i / SR; return Math.min(1, t / .05) * Math.exp(-Math.max(0, t - .12) / .20); }; balaye(w, (i) => 1050 - 330 * i / n, 3.2, h, 1.2); balaye(w, (i) => 2500 - 500 * i / n, 4, h, .5); mix(h, bq(blanc(n, r), 'hp', 4200), .10); mix(o, mul(h, e)); }],
  hoquet: [3, .30, (o, r) => { const n = N(.24), f0 = 175 + 22 * r(), w = F(n), h = F(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / SR; p += TAU * f0 * (1 + 1.1 * Math.min(1, t / .075) - .25 * Math.max(0, t - .075) / .1) / SR; w[i] = Math.sin(p) + .55 * Math.sin(2 * p + .4) + .35 * Math.sin(3 * p + 1) + .18 * Math.sin(5 * p) + .12 * (r() * 2 - 1); } balaye(w, () => 620, 3, h, 1); balaye(w, (i) => 1150 + 500 * i / n, 4, h, .55); mix(o, mul(h, (i) => { const t = i / SR; return Math.min(1, t / .010) * (t < .085 ? 1 : Math.exp(-(t - .085) / .012)); })); }],   // une voix qui monte, coupée net
}; };
// [nom, variante, fabrique], à la suite de celles de banque.js et avec leur propre hasard : les autres sons restent les mêmes
export function recettes(o) { const L = [], S = SONS(o); for (const k in S) for (let v = 0; v < S[k][0]; v++) L.push([k, v, () => { const a = o.F(o.N(S[k][1])); S[k][2](a, mulberry(8461 + L.findIndex((e) => e[0] === k) * 131 + v * 17)); return o.bref(a); }]); return L; }
// Le geste entier est prévu d'un coup, à l'heure exacte. J(nom, délai, gain, balance, vitesse), celle de audio.js
export function bruits(type, v, J) {
  if (type === 'genepi') { J('tissu', .18, .8, .3); J('tissu', .52, .7, .2); J('bouchon', BOIRE.bouchon, 1.5, .1, 1); BOIRE.gorgees.forEach((t, i) => J('gorgee', t, 1.25 - .2 * i, .05, 1.02 - .06 * i)); J('aah', BOIRE.baisse + .02, 1.05, 0, .96); J('tissu', 2.70, .7, .3); }
  else if (type === 'hoquet') { J('hoquet', 0, .95, 0, .97); J('tissu', .02, .5, 0); }
}
