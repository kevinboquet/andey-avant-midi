// Le génépi du sommet : la question, la gorgée, puis la descente un peu de travers.
// Rien ici ne touche au hasard de la partie, et qui dit non (ou ne dit rien) joue exactement la même partie qu'avant.
// game.ivresse 0..1 est la seule valeur que lisent la vision, la caméra et le son ; player.boire et papi.boire : secondes écoulées du geste (0 = rien), rejouées par le film.
import { clamp, lerp, smooth } from '../core/noise.js';
import { PAPI } from './phrases.js';

export const BOIRE = { dur: 3, leve: 1.18, bec: 1.62, gorgees: [1.72, 2.06], baisse: 2.36, bouchon: 1.0 };      // le geste, en secondes : flasque levée, au bec, reposée
const VUE = 1.5, MONTE = 5, BAS = .4;                                            // secondes de vue pure avant la question ; durée de la montée ; ce qui reste au parking
Object.assign(PAPI, {
  genepi: ['Génépi de 84. Comme la combinaison.', 'Le thermos est vide. La flasque, non.', 'J’ai du génépi dans la banane. Il voyage bien.', 'Quarante brins, quarante sucres, quarante jours. Et moi.'],
  ivre: ['C’est pas la pente qui tourne.', 'Si tu vois deux papis, suis celui de gauche.', 'Ta trace, on dirait ma signature.', 'Le sapin, lui, il a rien bu.'],
});
// Au sommet, temps de la caméra : elle finit son mouvement pendant qu'il boit, puis tient son cadre jusqu'à ce que l'horloge la rattrape
export const tempsVue = (p) => p.actionT * 10 + (p.boire || 0) * clamp((8.5 - p.actionT * 10) / 3.58);

export class Genepi {
  constructor(game) { this.g = game; this.auto = false; this.reset(); }
  reset() { this.g.ivresse = 0; this.reponse = null; this.bu = this.fait = this.offre = this.dit = false; this.duree = 0; this.n = 0; this.t = 0; this.avant = { trees: 0, touches: 0 }; this.g.player.boire = this.g.guide.p.boire = 0; }
  // Vues de test et pilotes (genepi=1) : il dit toujours oui ; posé en pleine descente, il a déjà bu
  forcer() { this.auto = true; if (this.g.phase === 'descent') { this.bu = this.fait = true; this.g.ivresse = this.cible(); } }

  get question() { const g = this.g; return g.phase === 'summit' && this.reponse === null && g.player.at >= VUE; }
  repondre(oui) { if (!this.question) return false; this.reponse = !!oui; return true; }

  // Horloge du sommet : dt, ou 0 pendant qu'il boit. Il attend d'avoir les skis aux pieds et les mains libres, et le papi s'il trinque avec lui
  pause(dt) {
    const g = this.g, p = g.player; if (!this.reponse || this.fait) return dt;
    if (!this.bu) { const a = p.at, q = this.offre && a < 6.6 ? g.papi : null; if (q?.action || !(a >= 4.92 && a < 4.94 || a >= 5.3 && a < 8.4 || a >= 9.45)) return dt; this.bu = true; this.avant = { trees: g.stats.trees, touches: g.stats.touches }; if (this.offre && g.papi?.phase === 'summit') g.papi.boire = 1e-3; g.emit('genepi'); }
    this.duree += dt; p.boire = Math.min(BOIRE.dur, p.boire + dt); if (p.boire >= BOIRE.dur) this.fait = true; return 0;
  }
  // Ce qu'il en reste : net tant qu'on est haut, moins de la moitié au parking
  cible() { const w = this.g.world, a = w.start.y, b = w.summit.y; return lerp(BAS, 1, smooth(-.06, .62, (this.g.player.y - a) / (b - a))); }

  step(dt) {
    const g = this.g, G = g.guide, p = g.player, q = g.papi; if (q?.boire > 0) { q.boire += dt; if (q.boire >= BOIRE.dur) q.boire = 0; else if (q.phase === 'summit' && q.boire < BOIRE.baisse) q.regard = G.versJoueur(); }
    if (g.phase === 'summit') {
      if (this.auto && p.at > VUE + .8) this.repondre(true);
      if (this.question && !this.offre && p.at < 4.5 && q && G.etape === 'sommet' && G.D < 14 && G.muet < 10.6) { this.offre = true; this.dire('genepi'); }         // le papi est là, et sa dernière bulle est effacée : c'est lui qui propose
      if (this.offre) for (let i = g.events.length - 1; i >= 0; i--) if (g.events[i].type === 'papi' && g.events[i].cle !== 'genepi') { g.events.splice(i, 1); G.ne = Math.min(G.ne, i); }   // à la place de ce qu'il aurait dit là-haut, jamais en plus
      return;
    }
    if (!this.bu) return; if (g.phase === 'end') { g.ivresse = Math.max(0, g.ivresse - dt / .8); return; }
    p.boire = 0; this.t += dt; g.ivresse += clamp(this.cible() - g.ivresse, -dt / 4, dt / MONTE);
    if (this.n < 3 && this.t > [7, 24, 47][this.n] && !p.action && !p.airborne) { this.n++; g.emit('hoquet', g.ivresse); }
    if (q && !this.dit && g.ivresse > .7 && G.muet <= 0 && G.audible(p)) { this.dit = true; G.prevoir('ivre', 0); }
  }
  // Une phrase du papi, sans toucher à son tirage : dire non doit laisser toute la suite inchangée
  dire(cle) { const L = PAPI[cle], q = this.g.papi; this.g.events.push({ type: 'papi', x: q.x, y: q.y, z: q.z, v: 1, text: L[(this.g.guide.partie * 5 + Math.floor(this.g.stats.climbTime)) % L.length], cle }); }

  // Commandes un peu molles et cap qui flotte, par vagues lentes. Une touche fait toujours ce qu'elle dit, un peu plus tard. l : inclinaison avant ce pas
  tituber(dt, l) {
    const g = this.g, p = g.player, I = g.ivresse; if (!I || p.action || p.airborne) return; const t = this.t, v = smooth(1.5, 6, p.speed);
    p.lean = l + (p.lean - l) * (1 - I * (.36 + .24 * Math.sin(t * .9))); p.heading += I * v * dt * (.20 * Math.sin(t * .83 + .6) + .11 * Math.sin(t * 1.37));
  }
  // Mot de la fin, quand il a bu. Ce qu'il a touché à jeun ne compte pas. Une coulée n'a rien de drôle : elle garde ses phrases
  phrase(r) {
    if (!this.bu) return null; r.genepi = true; const arbres = r.trees - this.avant.trees, cailloux = r.touches - this.avant.touches; if (r.slabs) return null; const n = (l) => l[Math.floor(r.time * 7.3) % l.length];
    if (arbres > 4) return n(['Des sapins en double, et tu as touché les vrais.', 'Entre les deux sapins, il y en avait un troisième.', 'Les sapins ne se sont pas écartés. Tu leur avais pourtant demandé.']);
    if (r.falls > 2) return `Tombé ${r.falls} fois. Le génépi, lui, n’a pas été renversé.`;
    if (cailloux > 15) return 'Tu as compté deux fois les cailloux. Tes semelles aussi.';
    if (r.papi < 0) return this.offre ? 'Tu as battu les deux papis.' : n(['Devant le papi, au génépi. Il demande à voir la flasque.', 'Tu as battu les deux papis.']);
    if (!r.beforeNoon) return 'Midi, tu l’as vu deux fois. Les deux fois, trop tard.';
    if (r.falls === 0 && arbres === 0) return n(['Une trace bien droite, dans une montagne qui penchait.', 'Tu as skié les deux pistes en même temps, et proprement.']);
    return n(['Deux traces à l’arrivée. Tu étais pourtant parti seul.', 'Tu as visé le parking du milieu. C’était le bon.', 'La montagne tanguait. Toi, tu tenais la barre.']);
  }
}
