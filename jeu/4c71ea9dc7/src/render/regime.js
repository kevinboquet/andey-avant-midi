// Finesse et cadence sur téléphone. On ne sait rien de sa carte graphique ni de sa chaleur : on regarde seulement si les images arrivent à l'heure.
// Trop de retards : la finesse descend d'un cran. Longtemps à l'heure : elle remonte, à l'essai ; un essai manqué ne se retente que de plus en plus tard, donc pas de va-et-vient à l'écran.
// Au plus bas et toujours en retard : 30 images par seconde, régulières, avec une finesse rendue. On ne retente 60 que si 30 laisse beaucoup de marge.
// Rien ici ne touche au jeu, qui avance toujours de 120 pas par seconde. Essayé sans navigateur par tools/iphone.mjs --regime.
const LOT = 40, CALME = 5, ESSAI = 8;                        // images par jugement ; secondes sans retard avant de monter ; durée d'un essai (s)
export class Regime {
  constructor(crans, depart) { this.crans = crans; this.depart = this.i = depart; this.trente = false; this.t = this.sain = this.n = this.tard = this.pause = 0; this.non = new Map(); this.essai = null; }
  get finesse() { return this.crans[this.i]; }
  eco() { this.trente = true; this._refus('60', 60); }     // l'écran lui-même ne va qu'à 30
  zero() { this.n = this.tard = 0; }
  _change(i) { this.i = i; this.sain = 0; this.pause = 20; this.zero(); return true; }                       // la toile vient de changer : les premières images ne comptent pas
  _refus(k, d) { const r = this.non.get(k) || { d: d / 2, t: 0 }; r.d = Math.min(r.d * 2, 600); r.t = this.t + r.d; this.non.set(k, r); }
  _permis(k) { return !(this.non.get(k)?.t > this.t); }
  // e : secondes depuis l'image précédente ; ecran : secondes entre deux rafraîchissements de l'écran. Vrai : finesse ou cadence à appliquer
  voir(e, ecran) {
    if (e > .25) { this.zero(); return false; } this.t += e; if (this.pause > 0) { this.pause--; return false; }
    this.n++; if (e > (this.trente ? .0425 : .0212)) this.tard++; if (this.n < LOT && this.tard < LOT * .4) return false;
    const p = this.tard / this.n, d = this.n * (this.trente ? 1 / 30 : 1 / 60); this.zero();
    if (p > .22) return this._baisse(p); this.sain = p < .05 ? this.sain + d : 0; if (this.essai && this.t - this.essai.t > ESSAI) this.essai = null;
    return this.sain >= CALME && this._monte(ecran);
  }
  _baisse(p) {
    const x = this.essai; this.essai = null;
    if (x) { this._refus(x.k, x.k === '60' ? 90 : 20); if (x.k === '60') { this.trente = true; return this._change(x.i); } return this._change(this.i - 1); }
    if (this.i > 0) return this._change(Math.max(0, this.i - (p > .6 ? 2 : 1)));
    if (this.trente) { this.sain = 0; return false; } this.trente = true; this._refus('60', 90); return this._change(Math.max(0, this.depart - 1));
  }
  _monte(ecran) {
    const i = this.i, k = (this.trente ? 'b' : 'a') + (i + 1), haut = this.trente ? this.depart : this.crans.length - 1;
    if (i < haut) { if (!this._permis(k)) return false; this.essai = { k, t: this.t }; return this._change(i + 1); }
    if (!this.trente || ecran > .021 || !this._permis('60')) return false; this.essai = { k: '60', t: this.t, i }; this.trente = false; return this._change(Math.min(1, i));
  }
}
